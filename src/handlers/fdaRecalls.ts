import { ApiError, Env, FdaRecallCategory, FdaRecallRecord, HandlerResult } from '../types';
import { clampLimit, fetchWithRetry } from '../utils/http';

export interface FdaRecallsParams {
  category?: string;
  q?: string;
  classification?: string;
  status?: string;
  state?: string;
  startDate?: string;
  endDate?: string;
  limit?: number | string;
}

interface OpenFdaRawRecord {
  recall_number?: string;
  event_id?: string;
  classification?: string;
  status?: string;
  recalling_firm?: string;
  city?: string;
  state?: string;
  country?: string;
  product_type?: string;
  product_description?: string;
  reason_for_recall?: string;
  voluntary_mandated?: string;
  distribution_pattern?: string;
  recall_initiation_date?: string;
  center_classification_date?: string;
  report_date?: string;
  code_info?: string;
}

interface OpenFdaResponse {
  results?: OpenFdaRawRecord[];
}

const VALID_CATEGORIES = new Set<FdaRecallCategory>(['drug', 'device', 'food']);

function normalizeFdaDate(raw?: string): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s || null;
}

function escapeOpenFdaTerm(term: string): string {
  return term.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function handleFdaRecalls(
  params: FdaRecallsParams,
  env: Env,
): Promise<HandlerResult<FdaRecallRecord>> {
  const rawCategory = (params.category ?? 'drug').trim().toLowerCase();
  if (!VALID_CATEGORIES.has(rawCategory as FdaRecallCategory)) {
    throw new ApiError(
      `Invalid category "${params.category}". Expected one of: drug, device, food.`,
      400,
    );
  }
  const category = rawCategory as FdaRecallCategory;
  const limit = clampLimit(params.limit, 10, 50);

  const clauses: string[] = [];

  const q = escapeOpenFdaTerm(params.q ?? '');
  if (q) {
    clauses.push(`(reason_for_recall:"${q}"+OR+product_description:"${q}"+OR+recalling_firm:"${q}")`);
  }

  const classification = escapeOpenFdaTerm(params.classification ?? '');
  if (classification) {
    clauses.push(`classification:"${classification}"`);
  }

  const status = escapeOpenFdaTerm(params.status ?? '');
  if (status) {
    clauses.push(`status:"${status}"`);
  }

  const state = (params.state ?? '').trim().toUpperCase();
  if (state) {
    if (!/^[A-Z]{2}$/.test(state)) {
      throw new ApiError(`Invalid state "${params.state}". Expected a 2-letter US state code.`, 400);
    }
    clauses.push(`state:"${state}"`);
  }

  const startDate = (params.startDate ?? '').trim();
  const endDate = (params.endDate ?? '').trim();
  if (startDate || endDate) {
    const fromStr = startDate ? startDate.replace(/-/g, '') : '20120101';
    const toStr = endDate ? endDate.replace(/-/g, '') : new Date().toISOString().slice(0, 10).replace(/-/g, '');
    clauses.push(`report_date:[${fromStr}+TO+${toStr}]`);
  }

  const qsParts: string[] = [];
  if (clauses.length > 0) {
    qsParts.push(`search=${clauses.join('+AND+')}`);
  }
  qsParts.push('sort=report_date:desc');
  qsParts.push(`limit=${limit}`);

  const url = `https://api.fda.gov/${category}/enforcement.json?${qsParts.join('&')}`;

  try {
    const res = await fetchWithRetry(
      url,
      {},
      { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 2 },
    );
    const payload = (await res.json()) as OpenFdaResponse;
    const rawItems = Array.isArray(payload.results) ? payload.results : [];

    const data: FdaRecallRecord[] = rawItems.map((item) => ({
      recallNumber: (item.recall_number ?? '').trim(),
      eventId: (item.event_id ?? '').trim(),
      category,
      classification: (item.classification ?? '').trim() || null,
      status: (item.status ?? '').trim() || null,
      recallingFirm: (item.recalling_firm ?? '').trim(),
      city: (item.city ?? '').trim() || null,
      state: (item.state ?? '').trim() || null,
      country: (item.country ?? '').trim() || null,
      productDescription: (item.product_description ?? '').trim(),
      reasonForRecall: (item.reason_for_recall ?? '').trim(),
      voluntaryMandated: (item.voluntary_mandated ?? '').trim() || null,
      distributionPattern: (item.distribution_pattern ?? '').trim() || null,
      recallInitiationDate: normalizeFdaDate(item.recall_initiation_date),
      reportDate: normalizeFdaDate(item.report_date),
      codeInfo: (item.code_info ?? '').trim() || null,
    }));

    return {
      source: `openfda-${category}-enforcement`,
      data,
    };
  } catch (err) {
    // openFDA returns HTTP 404 when a search query matches zero records.
    if (err instanceof ApiError && err.status === 404) {
      return { source: `openfda-${category}-enforcement`, data: [] };
    }
    throw err;
  }
}
