import { handleAtsJobs, AtsJobsParams } from './handlers/atsJobs';
import { handleFdaRecalls, FdaRecallsParams } from './handlers/fdaRecalls';
import { handleClinicalTrials, ClinicalTrialsParams } from './handlers/clinicalTrials';
import { handleFederalRegister, FederalRegisterParams } from './handlers/federalRegister';
import { handleSecInsiderTrades, SecInsiderTradesParams } from './handlers/secInsiderTrades';
import { handleSecForm4Transactions, SecForm4TransactionsParams } from './handlers/secForm4Transactions';
import { handleSec13F, Sec13FParams } from './handlers/sec13f';
import { handleSec8K, Sec8KParams } from './handlers/sec8k';
import { handleSecFormD, SecFormDParams } from './handlers/secFormD';
import { handleUsaSpending, UsaSpendingParams } from './handlers/usaspending';
import { checkX402Payment } from './middleware/x402';
import { ApiError, Env } from './types';

export const MCP_SERVER_NAME = 'US Corporate & Gov Intel MCP';
export const MCP_SERVER_VERSION = '1.4.0';
export const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'search_sec_form_d',
    description:
      'Search recent SEC Form D private placement filings and extract fundraising amounts, issuer details, industry group, and related persons from primary_doc.xml.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search query (company name, keyword, or industry)' },
        startDate: { type: 'string', description: 'Start date YYYY-MM-DD (default: 7 days ago UTC)' },
        endDate: { type: 'string', description: 'End date YYYY-MM-DD (default: today UTC)' },
        state: { type: 'string', description: 'Two-letter US state code filter (e.g. CA, NY)' },
        minAmount: { type: 'number', description: 'Minimum offering or amount sold in USD' },
        limit: { type: 'integer', minimum: 1, maximum: 25, default: 5, description: 'Max results (1-25)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_sec_8k',
    description:
      'Search SEC Form 8-K material event filings with normalized company names, tickers, item codes, and item descriptions.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Full-text query (e.g. acquisition, CEO, cybersecurity)' },
        startDate: { type: 'string', description: 'Start date YYYY-MM-DD (default: 30 days ago UTC when cik omitted)' },
        endDate: { type: 'string', description: 'End date YYYY-MM-DD' },
        items: { type: 'string', description: 'Comma-separated 8-K item codes (e.g. 1.01,5.02)' },
        cik: { type: 'string', description: 'Optional SEC CIK filter' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max results (1-50)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_sec_13f_holdings',
    description:
      'Retrieve institutional equity holdings from the latest SEC Form 13F-HR filing by manager CIK or manager name.',
    inputSchema: {
      type: 'object',
      properties: {
        cik: { type: 'string', description: 'SEC CIK of the institutional manager (e.g. 0001067983)' },
        manager: { type: 'string', description: 'Manager name search query when CIK is omitted' },
        minValueUsd: { type: 'number', description: 'Minimum holding market value in USD' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 15, description: 'Max holdings (1-100)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_usaspending_contracts',
    description:
      'Search USASpending.gov federal contracts, grants, IDVs, or loans sorted by award amount descending.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Comma-separated keyword search terms' },
        agency: { type: 'string', description: 'Top-tier awarding agency (e.g. Department of Defense)' },
        state: { type: 'string', description: 'Two-letter US place-of-performance state code (e.g. VA)' },
        minAmount: { type: 'number', description: 'Minimum award amount in USD' },
        startDate: { type: 'string', description: 'Start date YYYY-MM-DD' },
        endDate: { type: 'string', description: 'End date YYYY-MM-DD' },
        awardType: {
          type: 'string',
          enum: ['contracts', 'grants', 'idvs', 'loans'],
          default: 'contracts',
          description: 'Type of federal award',
        },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max awards (1-50)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_ats_jobs',
    description:
      'Search live open job postings across Greenhouse, Lever, and Ashby ATS boards with normalized salary and remote/hybrid detection.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: {
          type: 'string',
          enum: ['greenhouse', 'lever', 'ashby'],
          description: 'ATS provider (auto-detected if omitted with company)',
        },
        company: {
          type: 'string',
          default: 'stripe',
          description: 'Company ATS board slug (e.g. stripe, palantir, openai)',
        },
        q: { type: 'string', description: 'Keyword filter across title, department, location, excerpt' },
        remoteOnly: { type: 'boolean', default: false, description: 'Return only remote positions' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20, description: 'Max jobs (1-100)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_fda_recalls',
    description:
      'Search live openFDA drug, medical device, and food enforcement recall reports sorted by report date descending.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['drug', 'device', 'food'],
          default: 'drug',
          description: 'FDA product category (drug, device, or food)',
        },
        q: { type: 'string', description: 'Keyword search across reason, product description, and recalling firm' },
        classification: {
          type: 'string',
          enum: ['Class I', 'Class II', 'Class III'],
          description: 'FDA recall severity classification',
        },
        status: {
          type: 'string',
          enum: ['Ongoing', 'Completed', 'Terminated'],
          description: 'Recall status filter',
        },
        state: { type: 'string', description: 'Two-letter US state code of recalling firm (e.g. CA, NJ)' },
        startDate: { type: 'string', description: 'Start report date YYYY-MM-DD' },
        endDate: { type: 'string', description: 'End report date YYYY-MM-DD' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max recalls (1-50)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_federal_register',
    description:
      'Search live US Federal Register final rules, proposed rules, agency notices, and presidential documents.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Full-text keyword search query' },
        type: {
          type: 'string',
          enum: ['RULE', 'PRORULE', 'NOTICE', 'PRESDOCU'],
          description: 'Document type: RULE (final), PRORULE (proposed), NOTICE, or PRESDOCU',
        },
        agency: {
          type: 'string',
          description: 'Agency slug(s), comma-separated (e.g. securities-and-exchange-commission, food-and-drug-administration)',
        },
        significant: { type: 'boolean', description: 'Only return economically significant rules' },
        startDate: { type: 'string', description: 'Publication start date YYYY-MM-DD' },
        endDate: { type: 'string', description: 'Publication end date YYYY-MM-DD' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max documents (1-50)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_clinical_trials',
    description:
      'Search ClinicalTrials.gov studies by keyword, condition, sponsor, recruitment status, and phase. Returns NCT ID, title, sponsor, phase, status, enrollment, dates, conditions, and study URL.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'General keyword search (intervention, title, condition, etc.)' },
        condition: { type: 'string', description: 'Condition or disease (e.g. diabetes, lung cancer)' },
        sponsor: { type: 'string', description: 'Lead sponsor or collaborator name (e.g. Pfizer)' },
        status: { type: 'string', description: 'Comma-separated overall status values, e.g. RECRUITING, COMPLETED, TERMINATED' },
        phase: { type: 'string', description: 'Comma-separated phases: EARLY_PHASE1, PHASE1, PHASE2, PHASE3, PHASE4, NA (or 0-4)' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max studies (1-50)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_sec_insider_trades',
    description:
      'Search SEC EDGAR Form 4 insider filings (officers, directors, 10% owners) via full-text search. Defaults to the last 30 days, newest first. Returns filing date, issuer, CIK, reporting owners, form type, accession number, and EDGAR URL.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Full-text keyword (issuer name, ticker, insider name)' },
        cik: { type: 'string', description: 'Issuer or reporting-owner CIK' },
        startDate: { type: 'string', description: 'Filing start date YYYY-MM-DD (default: 30 days ago)' },
        endDate: { type: 'string', description: 'Filing end date YYYY-MM-DD (default: today)' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Max filings (1-50)' },
        includeTransactions: { type: 'boolean', default: false, description: 'When true, fetches and parses Form 4 XML buy/sell transactions for up to 5 filings' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_sec_form4_transactions',
    description:
      'Fetch and parse the raw SEC EDGAR Form 4 XML for a specific filing into structured insider buy/sell transactions (reporting owner name, officer title, director/10% owner flags, transaction code P/S/A/M, shares, price per share, total USD value, shares owned following, and 10b5-1 plan flag).',
    inputSchema: {
      type: 'object',
      properties: {
        cik: { type: 'string', description: 'Issuer SEC CIK (e.g., 0001847367 or 320193)' },
        accession: { type: 'string', description: 'SEC accession number (e.g., 0002169876-26-000004)' },
        xmlUrl: { type: 'string', description: 'Optional direct EDGAR Form 4 XML URL if already known' },
      },
      required: ['cik', 'accession'],
      additionalProperties: false,
    },
  },
];

function jsonRpcResult(id: string | number | null, result: unknown) {
  return {
    jsonrpc: '2.0',
    id,
    result,
  };
}

function jsonRpcError(id: string | number | null, code: number, message: string, data?: unknown) {
  const err: Record<string, unknown> = { code, message };
  if (data !== undefined) err.data = data;
  return {
    jsonrpc: '2.0',
    id,
    error: err,
  };
}

function asStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function asStrOrNum(v: unknown): string | number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) return v.trim();
  return undefined;
}

function asStrOrBool(v: unknown): string | boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string' && v.trim()) return v.trim();
  return undefined;
}

async function dispatchTool(
  name: string,
  args: Record<string, unknown>,
  env: Env,
): Promise<unknown> {
  switch (name) {
    case 'search_sec_form_d': {
      const params: SecFormDParams = {
        q: asStr(args.q),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        state: asStr(args.state),
        minAmount: asStrOrNum(args.minAmount),
        limit: asStrOrNum(args.limit),
      };
      return handleSecFormD(params, env);
    }
    case 'search_sec_8k': {
      const params: Sec8KParams = {
        q: asStr(args.q),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        items: asStr(args.items),
        cik: asStr(args.cik),
        limit: asStrOrNum(args.limit),
      };
      return handleSec8K(params, env);
    }
    case 'get_sec_13f_holdings': {
      const params: Sec13FParams = {
        cik: asStr(args.cik),
        manager: asStr(args.manager),
        minValueUsd: asStrOrNum(args.minValueUsd),
        limit: asStrOrNum(args.limit),
      };
      return handleSec13F(params, env);
    }
    case 'search_usaspending_contracts': {
      const params: UsaSpendingParams = {
        q: asStr(args.q),
        agency: asStr(args.agency),
        state: asStr(args.state),
        minAmount: asStrOrNum(args.minAmount),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        awardType: asStr(args.awardType),
        limit: asStrOrNum(args.limit),
      };
      return handleUsaSpending(params, env);
    }
    case 'search_ats_jobs': {
      const params: AtsJobsParams = {
        provider: asStr(args.provider),
        company: asStr(args.company),
        q: asStr(args.q),
        remoteOnly: asStrOrBool(args.remoteOnly),
        limit: asStrOrNum(args.limit),
      };
      return handleAtsJobs(params, env);
    }
        case 'search_fda_recalls': {
      const params: FdaRecallsParams = {
        category: asStr(args.category),
        q: asStr(args.q),
        classification: asStr(args.classification),
        status: asStr(args.status),
        state: asStr(args.state),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        limit: asStrOrNum(args.limit),
      };
      return handleFdaRecalls(params, env);
    }
    case 'search_federal_register': {
      const params: FederalRegisterParams = {
        q: asStr(args.q),
        type: asStr(args.type),
        agency: asStr(args.agency),
        significant: typeof args.significant === 'boolean' ? args.significant : asStr(args.significant),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        limit: asStrOrNum(args.limit),
      };
      return handleFederalRegister(params, env);
    }
    case 'search_clinical_trials': {
      const params: ClinicalTrialsParams = {
        q: asStr(args.q),
        condition: asStr(args.condition),
        sponsor: asStr(args.sponsor),
        status: asStr(args.status),
        phase: asStrOrNum(args.phase) !== undefined ? String(asStrOrNum(args.phase)) : undefined,
        limit: asStrOrNum(args.limit),
      };
      return handleClinicalTrials(params, env);
    }
    case 'search_sec_insider_trades': {
      const params: SecInsiderTradesParams = {
        q: asStr(args.q),
        cik: asStr(args.cik),
        startDate: asStr(args.startDate),
        endDate: asStr(args.endDate),
        limit: asStrOrNum(args.limit),
        includeTransactions: asStrOrBool(args.includeTransactions),
      };
      return handleSecInsiderTrades(params, env);
    }
    case 'get_sec_form4_transactions': {
      const params: SecForm4TransactionsParams = {
        cik: asStr(args.cik),
        accession: asStr(args.accession),
        xmlUrl: asStr(args.xmlUrl),
      };
      return handleSecForm4Transactions(params, env);
    }
    default:
      throw new ApiError(`Unknown MCP tool: ${name}`, -32602);
  }
}

export function getMcpServerInfo(baseUrl: string) {
  return {
    ok: true,
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
    transport: 'streamable-http',
    endpoint: `${baseUrl}/mcp`,
    protocolVersion: DEFAULT_PROTOCOL_VERSION,
    supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  };
}

export async function handleMcpPost(
  request: Request,
  env: Env,
  baseHeaders: Record<string, string>,
): Promise<Response> {
  let payload: JsonRpcRequest;
  try {
    payload = (await request.json()) as JsonRpcRequest;
  } catch {
    return new Response(JSON.stringify(jsonRpcError(null, -32700, 'Parse error: invalid JSON')), {
      status: 400,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!payload || typeof payload !== 'object' || typeof payload.method !== 'string') {
    return new Response(
      JSON.stringify(jsonRpcError(payload?.id ?? null, -32600, 'Invalid Request')),
      {
        status: 400,
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
      },
    );
  }

  const id = payload.id ?? null;
  const method = payload.method;
  const params =
    payload.params && typeof payload.params === 'object' && !Array.isArray(payload.params)
      ? payload.params
      : {};

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return new Response(null, {
      status: 202,
      headers: baseHeaders,
    });
  }

  if (method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
      ? requestedVersion
      : DEFAULT_PROTOCOL_VERSION;

    return new Response(
      JSON.stringify(
        jsonRpcResult(id, {
          protocolVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: MCP_SERVER_NAME,
            version: MCP_SERVER_VERSION,
          },
        }),
      ),
      {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/json',
          'MCP-Protocol-Version': protocolVersion,
        },
      },
    );
  }

  if (method === 'ping') {
    return new Response(JSON.stringify(jsonRpcResult(id, {})), {
      status: 200,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (method === 'tools/list') {
    return new Response(JSON.stringify(jsonRpcResult(id, { tools: MCP_TOOLS })), {
      status: 200,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    if (!toolName) {
      return new Response(
        JSON.stringify(jsonRpcError(id, -32602, 'Invalid params: missing tool name')),
        {
          status: 200,
          headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const toolArgs =
      params.arguments &&
      typeof params.arguments === 'object' &&
      !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    const x402 = checkX402Payment(request, env, `/mcp#${toolName}`, `MCP tool call: ${toolName}`);
    if (!x402.allowed) {
      return new Response(JSON.stringify(x402.body), {
        status: x402.status ?? 402,
        headers: { ...baseHeaders, ...x402.headers, 'Content-Type': 'application/json' },
      });
    }

    const startedAt = Date.now();
    try {
      const outcome = (await dispatchTool(toolName, toolArgs, env)) as {
        source: string;
        data: unknown[];
      };
      const envelope = {
        ok: true,
        source: outcome.source,
        count: outcome.data.length,
        latencyMs: Date.now() - startedAt,
        data: outcome.data,
      };
      return new Response(
        JSON.stringify(
          jsonRpcResult(id, {
            content: [{ type: 'text', text: JSON.stringify(envelope, null, 2) }],
            isError: false,
          }),
        ),
        {
          status: 200,
          headers: { ...baseHeaders, ...x402.headers, 'Content-Type': 'application/json' },
        },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === -32602) {
        return new Response(JSON.stringify(jsonRpcError(id, -32602, err.message)), {
          status: 200,
          headers: { ...baseHeaders, ...x402.headers, 'Content-Type': 'application/json' },
        });
      }
      const message = err instanceof Error ? err.message : String(err);
      return new Response(
        JSON.stringify(
          jsonRpcResult(id, {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ ok: false, error: message }, null, 2),
              },
            ],
            isError: true,
          }),
        ),
        {
          status: 200,
          headers: { ...baseHeaders, ...x402.headers, 'Content-Type': 'application/json' },
        },
      );
    }
  }

  return new Response(
    JSON.stringify(jsonRpcError(id, -32601, `Method not found: ${method}`)),
    {
      status: 200,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    },
  );
}
