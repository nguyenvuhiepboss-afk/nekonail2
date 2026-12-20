import type { ArticleCategory, Locale } from '../../src/data/types';

export interface McpD1PreparedStatement {
  bind(...values: unknown[]): McpD1PreparedStatement;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

export interface McpD1Database {
  prepare(query: string): McpD1PreparedStatement;
}

export interface McpAssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface McpEnv {
  /** Cloudflare Pages static asset binding for reading /data/articles.json */
  ASSETS?: McpAssetsBinding;
  /** Required Cloudflare Secret for write/admin tools (fail-closed when unset) */
  MCP_ADMIN_TOKEN?: string;
  /** Optional Cloudflare Secrets for persisting article drafts via GitHub API */
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  /** Optional D1 binding for future admin.nekonail.vn integration */
  DB?: McpD1Database;
  /** Optional rate-limit overrides (requests per 60s window per IP) */
  MCP_RATE_LIMIT_READ?: string;
  MCP_RATE_LIMIT_WRITE?: string;
  /** Optional environment tag */
  ENVIRONMENT?: string;
}

export interface McpContext {
  request: Request;
  env: McpEnv;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccess {
  jsonrpc: '2.0';
  id: string | number | null;
  result: unknown;
}

export interface JsonRpcError {
  jsonrpc: '2.0';
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  access: 'public' | 'admin';
  annotations: McpToolAnnotations;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: readonly string[];
    additionalProperties?: boolean;
  };
}

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface AuditEvent {
  timestamp: string;
  requestId: string;
  event:
    | 'mcp_rate_limited'
    | 'mcp_auth_missing'
    | 'mcp_auth_invalid'
    | 'mcp_auth_unconfigured'
    | 'mcp_admin_tool_called'
    | 'mcp_admin_tool_error'
    | 'mcp_internal_error';
  tool?: string;
  status: number;
  ipHash: string;
  detail?: string;
}

export const SUPPORTED_LOCALES: readonly Locale[] = ['vi', 'en', 'ko', 'ja'];
export const ARTICLE_CATEGORIES: readonly ArticleCategory[] = [
  'Mẫu nail',
  'Chăm sóc móng',
  'Học nail',
];
export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;
export const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
