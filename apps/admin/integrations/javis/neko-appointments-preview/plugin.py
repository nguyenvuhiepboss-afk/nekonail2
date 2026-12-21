"""Shared Javis server tool for the separate Neko Nail CRM environments."""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import stat
import time

import httpx
import secrets_store
import turn_context


TARGETS = {
    "neko-appointments-preview": (
        "preview", "https://admin-password-preview.nekonail-admin.pages.dev/mcp", "prev",
        "neko_preview_my_appointments",
    ),
    "neko-appointments-production": (
        "production", "https://admin.nekonail.vn/mcp", "prod", "neko_my_appointments",
    ),
}
CRM_TOOL = "crm_get_my_appointments"
DENIED = "Không thể tra cứu lịch hẹn. Vui lòng xác minh danh tính hoặc liên hệ nhân viên."
UNAVAILABLE = "Dịch vụ tra lịch tạm thời không khả dụng."
META_ID = re.compile(r"[0-9]{1,128}")


def _signed_assertion(secret, env, service_user, page_id, sender_id):
    now = int(time.time())
    claims = {
        "v": 1,
        "purpose": "customer_appointments.self.read",
        "env": env,
        "serviceUserId": service_user,
        "channel": "messenger",
        "pageId": page_id,
        "senderId": sender_id,
        "chatType": "dm",
        "iat": now,
        "exp": now + 60,
        "jti": secrets.token_urlsafe(24),
    }
    encoded = base64.urlsafe_b64encode(json.dumps(claims, separators=(",", ":")).encode()).rstrip(b"=")
    signed = b"v1." + encoded
    digest = hmac.digest(secret, signed, hashlib.sha256)
    return (signed + b"." + base64.urlsafe_b64encode(digest).rstrip(b"=")).decode("ascii")


def _project_result(body, request_id):
    if body.get("jsonrpc") != "2.0" or body.get("id") != request_id or "error" in body:
        return {"message": UNAVAILABLE}
    result = body["result"]
    structured = result["structuredContent"]
    if result.get("isError") is True and structured.get("code") == "ACCESS_DENIED":
        return {"message": DENIED}
    if result.get("isError") is not False:
        return {"message": UNAVAILABLE}

    data = structured["data"]
    rows = data["appointments"]
    if data["timezone"] != "Asia/Ho_Chi_Minh" or not isinstance(rows, list) or len(rows) > 20:
        return {"message": UNAVAILABLE}
    appointments = []
    for row in rows:
        day, clock, status = row["appointmentDate"], row["appointmentTime"], row["status"]
        if (not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day)
                or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock)
                or status != "active"):
            return {"message": UNAVAILABLE}
        appointments.append({"appointmentDate": day, "appointmentTime": clock, "status": status})
    return {"timezone": "Asia/Ho_Chi_Minh", "appointments": appointments}


def _settings(ctx):
    try:
        creds_path = ctx.data_dir / "credentials.json"
        st = os.lstat(creds_path)
        if not stat.S_ISREG(st.st_mode) or (stat.S_IMODE(st.st_mode) & 0o077) != 0:
            return {}
        config = json.loads(creds_path.read_text(encoding="utf-8"))
        if not isinstance(config, dict):
            return {}
        for field in ("token", "assertion_secret"):
            encrypted = config[field]
            if not isinstance(encrypted, str) or not encrypted.startswith("enc:"):
                return {}
            decrypted = secrets_store.decrypt(encrypted)
            if not isinstance(decrypted, str):
                return {}
            config[field] = decrypted
        return config
    except (OSError, ValueError, KeyError, TypeError):
        return {}


async def lookup(args, ctx):
    # Only the host's verified webhook path may stamp this field on a turn.
    turn = turn_context.current() or {}
    page_id = turn.get("verified_messenger_dm_page_id")
    sender_id = turn.get("sender_id")
    if (args != {} or turn.get("la_chu") is not False or turn.get("kenh") != "messenger"
            or turn.get("chat_type") != "private" or turn.get("chat_id") != sender_id
            or not isinstance(page_id, str) or not META_ID.fullmatch(page_id)
            or not isinstance(sender_id, str) or not META_ID.fullmatch(sender_id)):
        return {"message": DENIED}

    config = _settings(ctx)
    if not config.get("bot_id") or turn.get("bot_id") != config["bot_id"] or page_id != config.get("page_id"):
        return {"message": DENIED}
    token = config.get("token")
    secret_raw = config.get("assertion_secret")
    if not isinstance(token, str) or not isinstance(secret_raw, str):
        return {"message": UNAVAILABLE}

    env, url, prefix, _ = TARGETS[ctx.slug]
    request_id = secrets.token_hex(16)
    try:
        secret = secret_raw.encode("utf-8")
        if not re.fullmatch(rf"nk_mcp_{prefix}_[a-f0-9]{{64}}", token) or len(secret) < 32:
            return {"message": UNAVAILABLE}
        async with httpx.AsyncClient(follow_redirects=False, timeout=5.0, trust_env=False) as client:
            response = await client.post(
                url,
                headers={
                    "Authorization": "Bearer " + token,
                    "X-Neko-Customer-Assertion": _signed_assertion(
                        secret, env, f"javis-self-read-{prefix}", page_id, sender_id,
                    ),
                    "Accept": "application/json",
                },
                json={"jsonrpc": "2.0", "id": request_id, "method": "tools/call",
                      "params": {"name": CRM_TOOL, "arguments": {}}},
            )
            response.raise_for_status()
        return _project_result(response.json(), request_id)
    except (httpx.HTTPError, ValueError, KeyError, AttributeError, TypeError):
        return {"message": UNAVAILABLE}


def register(ctx):
    env, _, _, tool_name = TARGETS[ctx.slug]
    description = "Tra ngày, giờ và trạng thái lịch của người đang nhắn riêng với Neko Nail."
    if env == "preview":
        description = "Tra ngày, giờ và trạng thái lịch của người đang nhắn riêng với Neko Nail trên bản thử."
    ctx.register_tool(
        name=tool_name,
        description=description,
        handler=lookup,
        min_mode="readonly",
        schema={"type": "object", "properties": {}, "additionalProperties": False},
    )
