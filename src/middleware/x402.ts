import { Env } from '../types';
import { resolveAuthIdentity } from './auth';

export interface X402AcceptEntry {
  scheme: 'exact';
  network: string;
  maxAmountRequired: string;
  asset: string;
  payTo: string;
  resource: string;
  description: string;
}

export interface X402RequirementBody {
  x402Version: 1;
  accepts: X402AcceptEntry[];
  error: string;
}

export interface X402CheckResult {
  allowed: boolean;
  headers: Record<string, string>;
  status?: number;
  body?: X402RequirementBody;
}

function priceUsdToUsdcAtomic(rawPrice: string): string {
  const usd = Number(rawPrice);
  const safeUsd = Number.isFinite(usd) && usd > 0 ? usd : 0.005;
  // USDC uses 6 decimal places.
  return String(Math.round(safeUsd * 1_000_000));
}

function toBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeBase64Json(rawHeader: string): Record<string, unknown> | null {
  try {
    const normalized = rawHeader.trim().replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const text = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Feature-flagged x402 HTTP 402 Payment Required middleware stub.
 * Active only when `env.X402_ENABLED === "true"` and `env.X402_PAY_TO` is non-empty.
 */
function buildAccept(env: Env, resource: string, description: string): X402AcceptEntry {
  return {
    scheme: 'exact',
    network: env.X402_NETWORK || 'base',
    maxAmountRequired: priceUsdToUsdcAtomic(env.X402_PRICE_USD),
    asset: env.X402_ASSET || 'USDC',
    payTo: env.X402_PAY_TO?.trim() ?? '',
    resource,
    description,
  };
}

export function checkX402Payment(
  request: Request,
  env: Env,
  resource: string,
  description: string,
): X402CheckResult {
  const payTo = env.X402_PAY_TO?.trim() ?? '';
  if (env.X402_ENABLED !== 'true' || !payTo) {
    return { allowed: true, headers: {} };
  }

  // Valid API keys or RapidAPI proxy secrets bypass x402 payment requirement.
  const identity = resolveAuthIdentity(request, env);
  if (identity.authenticated) {
    return { allowed: true, headers: {} };
  }

  const paymentHeader = request.headers.get('x-payment')?.trim() ?? '';
  if (paymentHeader) {
    // SECURITY: this middleware does not verify payments with an x402 facilitator.
    // Never treat an unverified X-PAYMENT header as paid; reject it with 402 instead.
    const decoded = decodeBase64Json(paymentHeader);
    if (decoded) {
      const body: X402RequirementBody = {
        x402Version: 1,
        accepts: [buildAccept(env, resource, description)],
        error:
          'X-PAYMENT received but on-chain payment verification is not configured on this server. Use an API key or RapidAPI subscription.',
      };
      return {
        allowed: false,
        status: 402,
        body,
        headers: {
          'X-Payment-Required': toBase64(JSON.stringify(body)),
          'X-Payment-Status': 'unverified',
        },
      };
    }

    const body: X402RequirementBody = {
      x402Version: 1,
      accepts: [
        {
          scheme: 'exact',
          network: env.X402_NETWORK || 'base',
          maxAmountRequired: priceUsdToUsdcAtomic(env.X402_PRICE_USD),
          asset: env.X402_ASSET || 'USDC',
          payTo,
          resource,
          description,
        },
      ],
      error: 'Invalid X-PAYMENT header: expected base64-encoded JSON object',
    };
    return {
      allowed: false,
      status: 402,
      body,
      headers: {
        'X-Payment-Required': toBase64(JSON.stringify(body)),
      },
    };
  }

  const body: X402RequirementBody = {
    x402Version: 1,
    accepts: [
      {
        scheme: 'exact',
        network: env.X402_NETWORK || 'base',
        maxAmountRequired: priceUsdToUsdcAtomic(env.X402_PRICE_USD),
        asset: env.X402_ASSET || 'USDC',
        payTo,
        resource,
        description,
      },
    ],
    error: 'Payment required',
  };

  return {
    allowed: false,
    status: 402,
    body,
    headers: {
      'X-Payment-Required': toBase64(JSON.stringify(body)),
    },
  };
}
