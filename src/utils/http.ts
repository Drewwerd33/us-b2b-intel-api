import { ApiError } from '../types';

export interface FetchRetryOptions {
  retries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  userAgent?: string;
  accept?: string;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetches a URL using the Workers Fetch API with timeout, retry, and backoff
 * on HTTP 429, 5xx, and transient network errors.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: FetchRetryOptions = {},
): Promise<Response> {
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const retryDelayMs = options.retryDelayMs ?? 1_000;

  const headers = new Headers(init.headers);
  if (options.userAgent && !headers.has('User-Agent')) {
    headers.set('User-Agent', options.userAgent);
  }
  if (options.accept && !headers.has('Accept')) {
    headers.set('Accept', options.accept);
  }

  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        throw new ApiError(`Upstream HTTP ${res.status} from ${safeHost(url)}`, 502);
      }

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const detail = body.trim().slice(0, 200);
        throw new ApiError(
          `Upstream HTTP ${res.status} from ${safeHost(url)}${detail ? `: ${detail}` : ''}`,
          res.status === 404 ? 404 : 502,
        );
      }

      return res;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        throw err;
      }
      lastErr = err;
      if (attempt < retries) {
        await sleep(retryDelayMs * (attempt + 1));
      }
    }
  }

  if (lastErr instanceof ApiError) throw lastErr;
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw new ApiError(`Failed upstream request to ${safeHost(url)}: ${msg}`, 502);
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'upstream';
  }
}

export function parseOptionalNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseIntSafe(raw: string | null | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.-]/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseOptionalBool(raw: string | null | undefined): boolean | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return null;
}

export function clampLimit(raw: string | number | undefined, defaultVal: number, maxVal: number): number {
  if (raw === undefined || raw === '') return defaultVal;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return defaultVal;
  return Math.min(Math.floor(parsed), maxVal);
}

export function padCik(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.padStart(10, '0');
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

/**
 * Pure-TS HTML-to-plain-text converter (handles double-encoded HTML common in Greenhouse).
 */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  const stripTags = (s: string) =>
    s
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, ' ')
      .replace(/<[^>]+>/g, '');

  const firstPass = decodeHtmlEntities(stripTags(html));
  if (/<\/?(p|div|li|ul|ol|h[1-6]|br|span|strong|em)\b/i.test(firstPass)) {
    return decodeHtmlEntities(stripTags(firstPass)).replace(/\s+/g, ' ').trim();
  }
  return firstPass.replace(/\s+/g, ' ').trim();
}
