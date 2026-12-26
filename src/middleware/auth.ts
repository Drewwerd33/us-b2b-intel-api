import { Env } from '../types';

const WINDOW_MS = 60_000;
const MAX_BUCKETS = 5_000;

// In-memory per-isolate sliding window timestamps (ms) keyed by API key or client IP.
const requestLog = new Map<string, number[]>();

export interface AuthIdentity {
  authenticated: boolean;
  source: 'rapidapi' | 'api-key' | 'none';
  rateLimitKey: string;
}

export interface AuthCheckResult {
  allowed: boolean;
  authenticated: boolean;
  headers: Record<string, string>;
  status?: number;
  error?: string;
}

/**
 * Constant-time string comparison to avoid timing side channels on secrets.
 */
function timingSafeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'anonymous';
}

function extractApiKey(request: Request): string | null {
  const headerKey = request.headers.get('x-api-key')?.trim();
  if (headerKey) return headerKey;

  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader && /^bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^bearer\s+/i, '').trim();
    if (token) return token;
  }

  return null;
}

/**
 * Evaluates whether the incoming request carries a valid RapidAPI proxy secret
 * or valid API key from env.API_KEYS. Does not reject unauthenticated requests.
 */
export function resolveAuthIdentity(request: Request, env: Env): AuthIdentity {
  const rapidSecret = env.RAPIDAPI_PROXY_SECRET?.trim() ?? '';
  const reqRapidSecret = request.headers.get('x-rapidapi-proxy-secret')?.trim() ?? '';
  if (rapidSecret && reqRapidSecret && timingSafeEqual(reqRapidSecret, rapidSecret)) {
    const rapidUser = request.headers.get('x-rapidapi-user')?.trim() || getClientIp(request);
    return {
      authenticated: true,
      source: 'rapidapi',
      rateLimitKey: `rapidapi:${rapidUser}`,
    };
  }

  const configuredKeys = (env.API_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const providedKey = extractApiKey(request);

  if (providedKey && configuredKeys.length > 0) {
    let matchedIndex = -1;
    for (let i = 0; i < configuredKeys.length; i++) {
      if (timingSafeEqual(providedKey, configuredKeys[i])) {
        matchedIndex = i;
      }
    }
    if (matchedIndex >= 0) {
      return {
        authenticated: true,
        source: 'api-key',
        rateLimitKey: `key:${matchedIndex}`,
      };
    }
  }

  return {
    authenticated: false,
    source: 'none',
    rateLimitKey: `ip:${getClientIp(request)}`,
  };
}

function getRateLimitRpm(env: Env): number {
  const n = Number(env.RATE_LIMIT_RPM);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 60;
}

function applyRateLimit(key: string, limitRpm: number): {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
} {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  // Periodic bounded cleanup if many distinct keys accumulate in one isolate.
  if (requestLog.size >= MAX_BUCKETS && !requestLog.has(key)) {
    for (const [bucketKey, timestamps] of requestLog) {
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (latest <= cutoff) requestLog.delete(bucketKey);
    }
    if (requestLog.size >= MAX_BUCKETS) {
      const oldestKey = requestLog.keys().next().value;
      if (oldestKey !== undefined) requestLog.delete(oldestKey);
    }
  }

  const existing = requestLog.get(key) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= limitRpm) {
    const oldest = active[0] ?? now;
    const resetSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    requestLog.set(key, active);
    return { allowed: false, limit: limitRpm, remaining: 0, resetSeconds };
  }

  active.push(now);
  requestLog.set(key, active);

  const oldest = active[0] ?? now;
  const resetSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
  return {
    allowed: true,
    limit: limitRpm,
    remaining: Math.max(0, limitRpm - active.length),
    resetSeconds,
  };
}

/**
 * Auth & rate-limit middleware.
 * - When `env.AUTH_ENABLED !== "true"`, allows unauthenticated requests through
 *   while still enforcing the per-isolate sliding window and attaching rate-limit headers.
 * - When `env.AUTH_ENABLED === "true"`, requires a valid RapidAPI proxy secret or API key.
 */
export function checkAuthAndRateLimit(request: Request, env: Env): AuthCheckResult {
  const identity = resolveAuthIdentity(request, env);
  const authEnabled = env.AUTH_ENABLED === 'true';

  if (authEnabled && !identity.authenticated) {
    return {
      allowed: false,
      authenticated: false,
      headers: {},
      status: 401,
      error: 'Unauthorized. Provide a valid X-API-Key, Authorization: Bearer token, or X-RapidAPI-Proxy-Secret.',
    };
  }

  const limitRpm = getRateLimitRpm(env);
  const rl = applyRateLimit(identity.rateLimitKey, limitRpm);
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(rl.limit),
    'X-RateLimit-Remaining': String(rl.remaining),
    'X-RateLimit-Reset': String(rl.resetSeconds),
  };

  if (!rl.allowed) {
    headers['Retry-After'] = String(rl.resetSeconds);
    return {
      allowed: false,
      authenticated: identity.authenticated,
      headers,
      status: 429,
      error: `Rate limit exceeded (${rl.limit} requests per minute). Retry in ${rl.resetSeconds}s.`,
    };
  }

  return {
    allowed: true,
    authenticated: identity.authenticated,
    headers,
  };
}
