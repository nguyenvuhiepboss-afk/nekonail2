import { hashIp, logAudit } from './_mcp/audit';
import { verifyAdminAuth } from './_mcp/auth';
import {
  checkRateLimit,
  getClientIp,
  parseRateLimit,
  rateLimitHeaders,
} from './_mcp/rateLimit';
import { MCP_TOOLS, MCP_TOOLS_BY_NAME, dispatchToolCall } from './_mcp/tools';
import {
  DEFAULT_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JsonRpcError,
  type JsonRpcRequest,
  type JsonRpcSuccess,
  type McpContext,
} from './_mcp/types';

const SERVER_NAME = 'nekonail-mcp';
const SERVER_VERSION = '1.0.0';
const MAX_REQUEST_BYTES = 64 * 1024;
const DEFAULT_READ_LIMIT = 60;
const DEFAULT_WRITE_LIMIT = 15;
const RATE_WINDOW_MS = 60_000;

const BASE_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers':
    'Mcp-Session-Id, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset',
  'Access-Control-Max-Age': '86400',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

function safeErrorLabel(value: string): string {
  return value.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 64);
}

async function readBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'too_large' | 'read_error' }> {
  if (!request.body) {
    return { ok: true, text: '' };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: 'read_error' };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(combined) };
}

function makeJsonResponse(
  body: JsonRpcSuccess | JsonRpcError | Record<string, unknown>,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...BASE_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rpcSuccess(id: string | number | null, result: unknown): JsonRpcSuccess {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcError {
  return {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function isValidJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (obj.jsonrpc !== '2.0' || typeof obj.method !== 'string' || obj.method.length === 0) {
    return false;
  }
  if (
    obj.id !== undefined &&
    obj.id !== null &&
    typeof obj.id !== 'string' &&
    typeof obj.id !== 'number'
  ) {
    return false;
  }
  if (
    obj.params !== undefined &&
    (typeof obj.params !== 'object' || obj.params === null || Array.isArray(obj.params))
  ) {
    return false;
  }
  return true;
}

function negotiateProtocolVersion(clientVersion: unknown): string {
  if (
    typeof clientVersion === 'string' &&
    (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(clientVersion)
  ) {
    return clientVersion;
  }
  return DEFAULT_PROTOCOL_VERSION;
}

function publicToolDescriptor(tool: (typeof MCP_TOOLS)[number]) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: tool.annotations,
  };
}

export function onRequestOptions(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...SECURITY_HEADERS,
      ...BASE_CORS_HEADERS,
    },
  });
}

export function onRequestGet(): Response {
  return makeJsonResponse(
    rpcError(null, -32600, 'Method not allowed. Use POST /mcp for Streamable HTTP requests.'),
    405,
    { Allow: 'POST, OPTIONS' },
  );
}

export function onRequestDelete(): Response {
  return makeJsonResponse(
    rpcError(null, -32600, 'Stateless MCP endpoint does not maintain server sessions.'),
    405,
    { Allow: 'POST, OPTIONS' },
  );
}

export async function onRequestPost(context: McpContext): Promise<Response> {
  const { request, env } = context;
  const requestId = crypto.randomUUID();
  const clientIp = getClientIp(request);

  // 1. Per-IP public rate limiting (HTTP 429 + Retry-After)
  const readLimit = parseRateLimit(env.MCP_RATE_LIMIT_READ, DEFAULT_READ_LIMIT, 5, 1_000);
  const readQuota = checkRateLimit(`read:${clientIp}`, readLimit, RATE_WINDOW_MS);
  const quotaHeaders = rateLimitHeaders(readQuota);

  if (!readQuota.allowed) {
    logAudit({
      timestamp: new Date().toISOString(),
      requestId,
      event: 'mcp_rate_limited',
      status: 429,
      ipHash: await hashIp(clientIp),
      detail: 'read_bucket',
    });
    return makeJsonResponse(
      rpcError(null, -32029, 'Rate limit exceeded. Please retry later.'),
      429,
      quotaHeaders,
    );
  }

  // 2. Strict Content-Type media-type validation
  const contentType = request.headers.get('content-type') ?? '';
  const mediaType = contentType.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return makeJsonResponse(
      rpcError(null, -32600, 'Content-Type must be application/json.'),
      415,
      quotaHeaders,
    );
  }

  // 3. Body size guard (declared header + bounded stream read to prevent memory DoS)
  const declaredLength = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return makeJsonResponse(
      rpcError(null, -32600, 'Request payload exceeds 64 KB limit.'),
      413,
      quotaHeaders,
    );
  }

  const bodyResult = await readBodyWithLimit(request, MAX_REQUEST_BYTES);
  if (!bodyResult.ok) {
    if (bodyResult.reason === 'too_large') {
      return makeJsonResponse(
        rpcError(null, -32600, 'Request payload exceeds 64 KB limit.'),
        413,
        quotaHeaders,
      );
    }
    return makeJsonResponse(rpcError(null, -32700, 'Failed to read request body.'), 400, quotaHeaders);
  }
  const rawBody = bodyResult.text;

  // 4. JSON & JSON-RPC 2.0 validation
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return makeJsonResponse(rpcError(null, -32700, 'Parse error: invalid JSON.'), 400, quotaHeaders);
  }

  if (!isValidJsonRpcRequest(parsed)) {
    return makeJsonResponse(
      rpcError(null, -32600, 'Invalid JSON-RPC 2.0 request object.'),
      400,
      quotaHeaders,
    );
  }

  const rpcId = parsed.id ?? null;
  const isNotification = parsed.id === undefined;
  const params = parsed.params ?? {};

  // Handle MCP notifications cleanly (HTTP 202 Accepted, empty body per Streamable HTTP spec).
  if (isNotification && parsed.method.startsWith('notifications/')) {
    return new Response(null, {
      status: 202,
      headers: {
        ...SECURITY_HEADERS,
        ...BASE_CORS_HEADERS,
        ...quotaHeaders,
      },
    });
  }

  try {
    switch (parsed.method) {
      case 'initialize': {
        const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
        return makeJsonResponse(
          rpcSuccess(rpcId, {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: SERVER_NAME,
              title: 'Neko Nail Remote MCP Server',
              version: SERVER_VERSION,
            },
            instructions:
              'Public read-only tools return verified Neko Nail facts (09:00-19:30, 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội), 17 reference VND prices, 6 featured designs, published articles, course overview, and 3 booking links (Facebook, Instagram, Threads). Admin write tools require Authorization: Bearer <MCP_ADMIN_TOKEN>.',
          }),
          200,
          { ...quotaHeaders, 'MCP-Protocol-Version': protocolVersion },
        );
      }

      case 'ping':
        return makeJsonResponse(rpcSuccess(rpcId, {}), 200, quotaHeaders);

      case 'tools/list':
        return makeJsonResponse(
          rpcSuccess(rpcId, { tools: MCP_TOOLS.map(publicToolDescriptor) }),
          200,
          quotaHeaders,
        );

      case 'tools/call': {
        const toolName = params.name;
        if (typeof toolName !== 'string' || toolName.length === 0) {
          return makeJsonResponse(
            rpcError(rpcId, -32602, 'tools/call requires a non-empty string params.name.'),
            400,
            quotaHeaders,
          );
        }

        const tool = MCP_TOOLS_BY_NAME.get(toolName);
        if (!tool) {
          return makeJsonResponse(
            rpcError(rpcId, -32602, `Unknown tool: ${safeErrorLabel(toolName)}`),
            404,
            quotaHeaders,
          );
        }

        if (tool.access === 'admin') {
          const ipHash = await hashIp(clientIp);
          const writeLimit = parseRateLimit(env.MCP_RATE_LIMIT_WRITE, DEFAULT_WRITE_LIMIT, 1, 200);
          const writeQuota = checkRateLimit(`write:${clientIp}`, writeLimit, RATE_WINDOW_MS);
          const writeQuotaHeaders = rateLimitHeaders(writeQuota);

          if (!writeQuota.allowed) {
            logAudit({
              timestamp: new Date().toISOString(),
              requestId,
              event: 'mcp_rate_limited',
              tool: toolName,
              status: 429,
              ipHash,
              detail: 'write_bucket',
            });
            return makeJsonResponse(
              rpcError(rpcId, -32029, 'Admin rate limit exceeded. Please retry later.'),
              429,
              writeQuotaHeaders,
            );
          }

          const auth = await verifyAdminAuth(request, env);
          if (!auth.ok) {
            logAudit({
              timestamp: new Date().toISOString(),
              requestId,
              event:
                auth.code === 'ADMIN_AUTH_NOT_CONFIGURED'
                  ? 'mcp_auth_unconfigured'
                  : auth.code === 'UNAUTHORIZED'
                    ? 'mcp_auth_missing'
                    : 'mcp_auth_invalid',
              tool: toolName,
              status: auth.status,
              ipHash,
            });
            return makeJsonResponse(
              rpcError(rpcId, auth.jsonRpcCode, auth.message),
              auth.status,
              {
                ...writeQuotaHeaders,
                ...(auth.wwwAuthenticate ? { 'WWW-Authenticate': auth.wwwAuthenticate } : {}),
              },
            );
          }

          const result = await dispatchToolCall(toolName, params.arguments, env, request.url);
          logAudit({
            timestamp: new Date().toISOString(),
            requestId,
            event: result.isError ? 'mcp_admin_tool_error' : 'mcp_admin_tool_called',
            tool: toolName,
            status: 200,
            ipHash,
          });
          return makeJsonResponse(rpcSuccess(rpcId, result), 200, writeQuotaHeaders);
        }

        const result = await dispatchToolCall(toolName, params.arguments, env, request.url);
        return makeJsonResponse(rpcSuccess(rpcId, result), 200, quotaHeaders);
      }

      default:
        return makeJsonResponse(
          rpcError(rpcId, -32601, `Method not found: ${safeErrorLabel(parsed.method)}`),
          404,
          quotaHeaders,
        );
    }
  } catch {
    logAudit({
      timestamp: new Date().toISOString(),
      requestId,
      event: 'mcp_internal_error',
      status: 500,
      ipHash: await hashIp(clientIp),
    });
    return makeJsonResponse(
      rpcError(rpcId, -32603, 'Internal server error.'),
      500,
      quotaHeaders,
    );
  }
}
