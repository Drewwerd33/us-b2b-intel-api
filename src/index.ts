import { handleAtsJobs } from './handlers/atsJobs';
import { handleFdaRecalls } from './handlers/fdaRecalls';
import { handleClinicalTrials } from './handlers/clinicalTrials';
import { handleFederalRegister } from './handlers/federalRegister';
import { handleSecInsiderTrades } from './handlers/secInsiderTrades';
import { handleSecForm4Transactions } from './handlers/secForm4Transactions';
import { handleSec13F } from './handlers/sec13f';
import { handleSec8K } from './handlers/sec8k';
import { handleSecFormD } from './handlers/secFormD';
import { handleUsaSpending } from './handlers/usaspending';
import { getMcpServerInfo, handleMcpPost } from './mcp';
import { checkAuthAndRateLimit } from './middleware/auth';
import { checkX402Payment } from './middleware/x402';
import { buildOpenApiSpec } from './openapi';
import { renderLandingPage } from './landing';
import { MCP_TOOLS, MCP_SERVER_NAME, MCP_SERVER_VERSION, DEFAULT_PROTOCOL_VERSION } from './mcp';
import { ApiError, ApiErrorResponse, ApiSuccessResponse, Env, HandlerResult } from './types';

const SERVICE_NAME = 'us-b2b-intel-api';
const SERVICE_VERSION = '1.4.0';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-API-Key, X-RapidAPI-Proxy-Secret, X-PAYMENT, MCP-Protocol-Version',
  'Access-Control-Expose-Headers':
    'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Payment-Required, X-Payment-Status, X-Cache, MCP-Protocol-Version',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(v: string): boolean {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Returns an error message if any provided date param is not a real YYYY-MM-DD date. */
function validateDateParams(url: URL, keys: string[]): string | null {
  for (const key of keys) {
    const v = url.searchParams.get(key);
    if (v !== null && v !== '' && !isValidIsoDate(v.trim())) {
      return `Invalid ${key} "${v}". Expected a valid date in YYYY-MM-DD format.`;
    }
  }
  const start = url.searchParams.get('startDate')?.trim();
  const end = url.searchParams.get('endDate')?.trim();
  if (start && end && isValidIsoDate(start) && isValidIsoDate(end) && start > end) {
    return `Invalid date range: startDate ${start} is after endDate ${end}.`;
  }
  return null;
}

function wantsHtml(request: Request, url: URL): boolean {
  const fmt = url.searchParams.get('format');
  if (fmt === 'json') return false;
  if (fmt === 'html') return true;
  return (request.headers.get('accept') ?? '').includes('text/html');
}

function buildMcpServerCard(baseUrl: string) {
  return {
    serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
    description:
      'Structured US corporate filings (SEC Form D, 8-K, 13F), USASpending federal awards, and Greenhouse/Lever/Ashby job postings for AI agents.',
    homepage: `${baseUrl}/`,
    transport: { type: 'streamable-http', endpoint: `${baseUrl}/mcp` },
    protocolVersion: DEFAULT_PROTOCOL_VERSION,
    authentication: { required: false },
    tools: MCP_TOOLS,
    resources: [],
    prompts: [],
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function errorJson(
  message: string,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  const payload: ApiErrorResponse = { ok: false, error: message, status };
  return jsonResponse(payload, status, extraHeaders);
}

function getParam(url: URL, key: string): string | undefined {
  const v = url.searchParams.get(key);
  return v !== null && v !== '' ? v : undefined;
}

async function runDataEndpoint<T>(
  request: Request,
  env: Env,
  pathname: string,
  description: string,
  exec: () => Promise<HandlerResult<T>>,
): Promise<Response> {
  const x402Active = env.X402_ENABLED === 'true' && Boolean(env.X402_PAY_TO?.trim());
  const auth = checkAuthAndRateLimit(request, env);
  if (!auth.allowed) {
    if (x402Active && auth.status === 401) {
      const x402 = checkX402Payment(request, env, pathname, description);
      if (!x402.allowed) {
        return jsonResponse(x402.body, x402.status ?? 402, {
          ...auth.headers,
          ...x402.headers,
        });
      }
      // Valid X-PAYMENT accepted; continue with x402 headers attached.
      const startedAt = Date.now();
      try {
        const result = await exec();
        const payload: ApiSuccessResponse<T> = {
          ok: true,
          source: result.source,
          count: result.data.length,
          latencyMs: Date.now() - startedAt,
          data: result.data,
        };
        return jsonResponse(payload, 200, { ...auth.headers, ...x402.headers });
      } catch (err) {
        if (err instanceof ApiError) {
          return errorJson(err.message, err.status, { ...auth.headers, ...x402.headers });
        }
        const message = err instanceof Error ? err.message : 'Internal server error';
        return errorJson(message, 500, { ...auth.headers, ...x402.headers });
      }
    }
    return errorJson(auth.error ?? 'Unauthorized', auth.status ?? 401, auth.headers);
  }

  const x402 = checkX402Payment(request, env, pathname, description);
  if (!x402.allowed) {
    return jsonResponse(x402.body, x402.status ?? 402, {
      ...auth.headers,
      ...x402.headers,
    });
  }

  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.sort();
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
  const cache = (caches as unknown as { default?: Cache }).default;

  if (cache && request.method === 'GET' && !x402Active) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        for (const [k, v] of Object.entries({ ...CORS_HEADERS, ...auth.headers, ...x402.headers })) {
          hitHeaders.set(k, v);
        }
        hitHeaders.set('X-Cache', 'HIT');
        return new Response(cached.body, { status: cached.status, headers: hitHeaders });
      }
    } catch {
      // Cache API unavailable in some local runtimes; fall through.
    }
  }

  const startedAt = Date.now();
  try {
    const result = await exec();
    const payload: ApiSuccessResponse<T> = {
      ok: true,
      source: result.source,
      count: result.data.length,
      latencyMs: Date.now() - startedAt,
      data: result.data,
    };
    const resp = jsonResponse(payload, 200, {
      ...auth.headers,
      ...x402.headers,
      'Cache-Control': 'public, max-age=300',
      'X-Cache': 'MISS',
    });
    if (cache && request.method === 'GET' && !x402Active) {
      try {
        await cache.put(cacheKey, resp.clone());
      } catch {
        // Ignore cache write errors.
      }
    }
    return resp;
  } catch (err) {
    if (err instanceof ApiError) {
      return errorJson(err.message, err.status, { ...auth.headers, ...x402.headers });
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorJson(message, 500, { ...auth.headers, ...x402.headers });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (err) {
      if (err instanceof ApiError) {
        return errorJson(err.message, err.status > 0 ? err.status : 500);
      }
      return errorJson('Internal server error', 500);
    }
  },
};

async function route(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const baseUrl = url.origin;

    if (request.method === 'GET' && (pathname === '/' || pathname === '/docs')) {
      if (pathname === '/docs' || wantsHtml(request, url)) {
        return new Response(renderLandingPage(baseUrl), {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
            Vary: 'Accept',
          },
        });
      }
      return jsonResponse({
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        description:
          'US B2B & Government Intelligence API (SEC Form D, 8-K, 13F, Form 4 insider filings, USASpending, openFDA recalls, Federal Register, ClinicalTrials.gov, Multi-ATS Jobs) with OpenAPI 3.1 & MCP support.',
        endpoints: [
          'GET /health',
          'GET /openapi.json',
          'GET /mcp',
          'POST /mcp',
          'GET /v1/sec/form-d?q=&startDate=&endDate=&state=&minAmount=&limit=',
          'GET /v1/sec/8k?q=&startDate=&endDate=&items=&cik=&limit=',
          'GET /v1/sec/13f?cik=&manager=&minValueUsd=&limit=',
          'GET /v1/usaspending/contracts?q=&agency=&state=&minAmount=&startDate=&endDate=&awardType=&limit=',
          'GET /v1/ats/jobs?provider=&company=&q=&remoteOnly=&limit=',
          'GET /v1/fda/recalls?category=&q=&classification=&status=&state=&startDate=&endDate=&limit=',
          'GET /v1/federal-register/documents?q=&type=&agency=&significant=&startDate=&endDate=&limit=',
          'GET /v1/clinical-trials?q=&condition=&sponsor=&status=&phase=&limit=',
          'GET /v1/sec/insider-trades?q=&cik=&startDate=&endDate=&limit=',
        ],
        authEnabled: env.AUTH_ENABLED === 'true',
        x402Enabled: env.X402_ENABLED === 'true' && Boolean(env.X402_PAY_TO?.trim()),
      });
    }

    if (request.method === 'GET' && pathname === '/health') {
      return jsonResponse({
        ok: true,
        status: 'healthy',
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
      });
    }

    if (request.method === 'GET' && pathname === '/openapi.json') {
      return jsonResponse(buildOpenApiSpec(baseUrl));
    }

    if (
      request.method === 'GET' &&
      (pathname === '/.well-known/mcp.json' ||
        pathname === '/.well-known/mcp/server-card.json' ||
        pathname === '/.well-known/mcp')
    ) {
      return jsonResponse(buildMcpServerCard(baseUrl), 200, { 'Cache-Control': 'public, max-age=3600' });
    }

    if (pathname === '/mcp') {
      if (request.method === 'GET') {
        return jsonResponse(getMcpServerInfo(baseUrl));
      }
      if (request.method === 'POST') {
        const auth = checkAuthAndRateLimit(request, env);
        if (!auth.allowed) {
          return errorJson(auth.error ?? 'Unauthorized', auth.status ?? 401, auth.headers);
        }
        return handleMcpPost(request, env, { ...CORS_HEADERS, ...auth.headers });
      }
      return errorJson(`Method ${request.method} not allowed on /mcp`, 405);
    }

    if (request.method !== 'GET') {
      return errorJson(`Method ${request.method} not allowed on ${pathname}`, 405);
    }

    const dateError = validateDateParams(url, ['startDate', 'endDate']);
    if (dateError && pathname.startsWith('/v1/')) {
      return errorJson(dateError, 400);
    }

    switch (pathname) {
      case '/v1/sec/form-d':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'SEC Form D private placement filings search',
          () =>
            handleSecFormD(
              {
                q: getParam(url, 'q'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                state: getParam(url, 'state'),
                minAmount: getParam(url, 'minAmount'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/sec/8k':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'SEC Form 8-K material events search',
          () =>
            handleSec8K(
              {
                q: getParam(url, 'q'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                items: getParam(url, 'items'),
                cik: getParam(url, 'cik'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/sec/13f':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'SEC Form 13F institutional holdings lookup',
          () =>
            handleSec13F(
              {
                cik: getParam(url, 'cik'),
                manager: getParam(url, 'manager'),
                minValueUsd: getParam(url, 'minValueUsd'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/usaspending/contracts':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'USASpending federal contract & award search',
          () =>
            handleUsaSpending(
              {
                q: getParam(url, 'q'),
                agency: getParam(url, 'agency'),
                state: getParam(url, 'state'),
                minAmount: getParam(url, 'minAmount'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                awardType: getParam(url, 'awardType'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/ats/jobs':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'Multi-ATS job board search (Greenhouse, Lever, Ashby)',
          () =>
            handleAtsJobs(
              {
                provider: getParam(url, 'provider'),
                company: getParam(url, 'company'),
                q: getParam(url, 'q'),
                remoteOnly: getParam(url, 'remoteOnly'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/fda/recalls':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'openFDA drug, medical device, and food enforcement recall search',
          () =>
            handleFdaRecalls(
              {
                category: getParam(url, 'category'),
                q: getParam(url, 'q'),
                classification: getParam(url, 'classification'),
                status: getParam(url, 'status'),
                state: getParam(url, 'state'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/federal-register/documents':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'US Federal Register rules, proposed rules, and notices search',
          () =>
            handleFederalRegister(
              {
                q: getParam(url, 'q'),
                type: getParam(url, 'type'),
                agency: getParam(url, 'agency'),
                significant: getParam(url, 'significant'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/clinical-trials':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'ClinicalTrials.gov clinical study search',
          () =>
            handleClinicalTrials(
              {
                q: getParam(url, 'q'),
                condition: getParam(url, 'condition'),
                sponsor: getParam(url, 'sponsor'),
                status: getParam(url, 'status'),
                phase: getParam(url, 'phase'),
                limit: getParam(url, 'limit'),
              },
              env,
            ),
        );

      case '/v1/sec/insider-trades':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'SEC EDGAR Form 4 insider filing search',
          () =>
            handleSecInsiderTrades(
              {
                q: getParam(url, 'q'),
                cik: getParam(url, 'cik'),
                startDate: getParam(url, 'startDate'),
                endDate: getParam(url, 'endDate'),
                limit: getParam(url, 'limit'),
                includeTransactions: getParam(url, 'includeTransactions'),
              },
              env,
            ),
        );

      case '/v1/sec/form4-transactions':
        return runDataEndpoint(
          request,
          env,
          pathname,
          'SEC EDGAR Form 4 XML structured insider buy/sell transaction parser',
          () =>
            handleSecForm4Transactions(
              {
                cik: getParam(url, 'cik'),
                accession: getParam(url, 'accession'),
                xmlUrl: getParam(url, 'xmlUrl'),
              },
              env,
            ),
        );

      default:
        return errorJson(`Route not found: ${pathname}`, 404);
    }
  }
