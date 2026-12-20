export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSec: number;
  retryAfterSec: number;
}

interface BucketEntry {
  timestamps: number[];
}

const DEFAULT_WINDOW_MS = 60_000;
const MAX_BUCKETS = 5_000;

/**
 * In-memory per-isolate sliding-window rate limiter.
 * Note: For high-traffic multi-POP production, pair with Cloudflare Rate Limiting
 * Rules or a Durable Object / KV binding for globally synchronized quotas.
 */
const buckets = new Map<string, BucketEntry>();

export function parseRateLimit(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim().length > 0) {
    return cfIp.trim();
  }
  // Do not blindly trust arbitrary X-Forwarded-For chains to prevent header spoofing.
  return 'unknown';
}

function pruneBuckets(cutoff: number): void {
  for (const [key, entry] of buckets.entries()) {
    const active = entry.timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      entry.timestamps = active;
    }
  }
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number = DEFAULT_WINDOW_MS,
  now: number = Date.now(),
): RateLimitResult {
  const cutoff = now - windowMs;
  if (buckets.size >= MAX_BUCKETS) {
    pruneBuckets(cutoff);
  }
  if (buckets.size >= MAX_BUCKETS && !buckets.has(key)) {
    // Drop oldest entry as bounded-memory safeguard.
    const oldestKey = buckets.keys().next().value;
    if (oldestKey !== undefined) {
      buckets.delete(oldestKey);
    }
  }

  const existing = buckets.get(key);
  const recent = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

  if (recent.length >= limit) {
    const oldestTs = recent[0] ?? now;
    const resetAtMs = oldestTs + windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    buckets.set(key, { timestamps: recent });
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetEpochSec: Math.ceil(resetAtMs / 1000),
      retryAfterSec,
    };
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });
  const resetAtMs = (recent[0] ?? now) + windowMs;

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - recent.length),
    resetEpochSec: Math.ceil(resetAtMs / 1000),
    retryAfterSec: 0,
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetEpochSec),
  };
  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfterSec);
  }
  return headers;
}

/** Test helper to isolate test cases */
export function resetRateLimitStore(): void {
  buckets.clear();
}
