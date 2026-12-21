#!/usr/bin/env python3
"""E2E harness that loads the real Javis plugin and executes tool calls over HTTP."""

import asyncio
import base64
import importlib.util
import json
import sys
import types
from pathlib import Path


def _install_host_shims(xor_key: bytes):
    secrets_mod = types.ModuleType("secrets_store")

    def encrypt_for_test(plaintext: str) -> str:
        raw = plaintext.encode("utf-8")
        cipher = bytes(b ^ xor_key[i % len(xor_key)] for i, b in enumerate(raw))
        return "enc:" + base64.urlsafe_b64encode(cipher).decode("ascii")

    def decrypt(value: str) -> str:
        if not isinstance(value, str) or not value.startswith("enc:"):
            raise ValueError("Invalid encrypted secret")
        cipher = base64.urlsafe_b64decode(value[4:].encode("ascii"))
        plain = bytes(b ^ xor_key[i % len(xor_key)] for i, b in enumerate(cipher))
        return plain.decode("utf-8")

    secrets_mod.decrypt = decrypt

    turn_state = {"value": None}
    turn_mod = types.ModuleType("turn_context")
    turn_mod.current = lambda: turn_state["value"]

    sys.modules["secrets_store"] = secrets_mod
    sys.modules["turn_context"] = turn_mod
    return encrypt_for_test, turn_state


class _PluginContext:
    def __init__(self, data_dir: Path, slug: str):
        self.data_dir = data_dir
        self.slug = slug
        self.tools = {}

    def register_tool(self, *, name, description, handler, min_mode, schema):
        self.tools[name] = {
            "name": name,
            "description": description,
            "handler": handler,
            "min_mode": min_mode,
            "schema": schema,
        }


async def _run_suite(payload: dict) -> dict:
    plugin_path = Path(payload["pluginPath"]).resolve()
    data_dir = Path(payload["dataDir"]).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)

    encrypt_for_test, turn_state = _install_host_shims(b"e2e-local-test-key-32-bytes-min!")

    creds_path = data_dir / "credentials.json"
    creds_path.write_text(
        json.dumps(
            {
                "bot_id": payload["botId"],
                "page_id": payload["pageId"],
                "token": encrypt_for_test(payload["token"]),
                "assertion_secret": encrypt_for_test(payload["assertionSecret"]),
            }
        ),
        encoding="utf-8",
    )
    creds_path.chmod(0o600)

    spec = importlib.util.spec_from_file_location("neko_appointments_plugin", plugin_path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)

    slug = "neko-appointments-" + payload["appEnv"]
    env, _, prefix, tool_name = module.TARGETS[slug]
    module.TARGETS[slug] = (env, payload["crmUrl"], prefix, tool_name)

    ctx = _PluginContext(data_dir, slug)
    module.register(ctx)
    assert len(ctx.tools) == 1
    tool = ctx.tools[tool_name]
    assert tool["min_mode"] == "readonly", f"Unexpected min_mode: {tool['min_mode']}"
    assert tool["schema"] == {
        "type": "object",
        "properties": {},
        "additionalProperties": False,
    }, f"Unexpected schema: {tool['schema']}"

    results = []
    for item in payload["cases"]:
        turn_state["value"] = item["turn"]
        result = await tool["handler"](item.get("args", {}), ctx)
        results.append({"name": item["name"], "result": result})

    return {
        "tool": {
            "name": tool["name"],
            "min_mode": tool["min_mode"],
            "schema": tool["schema"],
        },
        "results": results,
    }


def main():
    payload = json.load(sys.stdin)
    output = asyncio.run(_run_suite(payload))
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
