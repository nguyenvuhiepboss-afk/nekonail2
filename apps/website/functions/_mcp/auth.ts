import type { McpEnv } from './types';

const encoder = new TextEncoder();

export interface AuthFailure {
  ok: false;
  status: 401 | 503;
  code: 'ADMIN_AUTH_NOT_CONFIGURED' | 'UNAUTHORIZED' | 'INVALID_TOKEN';
  jsonRpcCode: number;
  message: string;
  wwwAuthenticate?: string;
}

export interface AuthSuccess {
  ok: true;
}

export type AuthResult = AuthSuccess | AuthFailure;

/**
 * Constant-time string comparison using SHA-256 digests so neither token content
 * nor token length is leaked through timing side channels.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);

  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  if (bytesA.length !== bytesB.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) {
    return null;
  }
  const match = header.trim().match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    return null;
  }
  return match[1];
}

/**
 * Fail-closed Bearer token verification against Cloudflare Secret MCP_ADMIN_TOKEN.
 * - Missing or blank secret in env -> 503 (never opens admin tools).
 * - Missing Authorization Bearer header -> 401.
 * - Token mismatch -> 401.
 */
export async function verifyAdminAuth(request: Request, env: McpEnv): Promise<AuthResult> {
  const expected = env.MCP_ADMIN_TOKEN;
  if (typeof expected !== 'string' || expected.trim().length === 0) {
    return {
      ok: false,
      status: 503,
      code: 'ADMIN_AUTH_NOT_CONFIGURED',
      jsonRpcCode: -32003,
      message: 'Admin authentication is not configured on this server.',
    };
  }

  const provided = extractBearerToken(request);
  if (!provided) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      jsonRpcCode: -32001,
      message: 'Authorization: Bearer token is required for this tool.',
      wwwAuthenticate: 'Bearer realm="nekonail-mcp"',
    };
  }

  const valid = await timingSafeEqual(provided, expected.trim());
  if (!valid) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOKEN',
      jsonRpcCode: -32001,
      message: 'Invalid bearer token.',
      wwwAuthenticate: 'Bearer realm="nekonail-mcp", error="invalid_token"',
    };
  }

  return { ok: true };
}
