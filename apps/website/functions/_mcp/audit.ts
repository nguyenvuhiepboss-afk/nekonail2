import type { AuditEvent } from './types';

const encoder = new TextEncoder();

export async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(ip));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 6; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function logAudit(event: AuditEvent): void {
  // Never log Authorization headers, tokens, or raw secrets.
  console.log(JSON.stringify({ source: 'nekonail-mcp', ...event }));
}
