import { ApiError, Env, FederalRegisterDocumentRecord, HandlerResult } from '../types';
import { clampLimit, fetchWithRetry, parseOptionalBool } from '../utils/http';

export interface FederalRegisterParams {
  q?: string;
  type?: string;
  agency?: string;
  significant?: boolean | string;
  startDate?: string;
  endDate?: string;
  limit?: number | string;
}

interface FrRawAgency {
  name?: string;
  slug?: string;
}

interface FrRawCfr {
  title?: number;
  part?: number;
}

interface FrRawDoc {
  document_number?: string;
  title?: string;
  type?: string;
  publication_date?: string;
  agencies?: FrRawAgency[];
  abstract?: string | null;
  citation?: string | null;
  docket_ids?: string[];
  cfr_references?: FrRawCfr[];
  significant?: boolean | null;
  html_url?: string;
  pdf_url?: string | null;
}

interface FrResponse {
  results?: FrRawDoc[];
}

const VALID_TYPES = new Set(['RULE', 'PRORULE', 'NOTICE', 'PRESDOCU']);

export async function handleFederalRegister(
  params: FederalRegisterParams,
  env: Env,
): Promise<HandlerResult<FederalRegisterDocumentRecord>> {
  const limit = clampLimit(params.limit, 10, 50);
  const sp = new URLSearchParams();
  sp.set('per_page', String(limit));
  sp.set('order', 'newest');

  const q = (params.q ?? '').trim();
  if (q) {
    sp.set('conditions[term]', q);
  }

  const rawType = (params.type ?? '').trim().toUpperCase();
  if (rawType) {
    if (!VALID_TYPES.has(rawType)) {
      throw new ApiError(
        `Invalid type "${params.type}". Expected one of: RULE, PRORULE, NOTICE, PRESDOCU.`,
        400,
      );
    }
    sp.append('conditions[type][]', rawType);
  }

  const agency = (params.agency ?? '').trim().toLowerCase();
  if (agency) {
    for (const slug of agency.split(',').map((s) => s.trim()).filter(Boolean)) {
      sp.append('conditions[agencies][]', slug);
    }
  }

  const significant = typeof params.significant === 'boolean' ? params.significant : parseOptionalBool(params.significant);
  if (significant === true) {
    sp.set('conditions[significant]', '1');
  }

  const startDate = (params.startDate ?? '').trim();
  const endDate = (params.endDate ?? '').trim();
  if (startDate) sp.set('conditions[publication_date][gte]', startDate);
  if (endDate) sp.set('conditions[publication_date][lte]', endDate);

  const url = `https://www.federalregister.gov/api/v1/documents.json?${sp.toString()}`;
  const res = await fetchWithRetry(
    url,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 2 },
  );
  const payload = (await res.json()) as FrResponse;
  const rawDocs = Array.isArray(payload.results) ? payload.results : [];

  const data: FederalRegisterDocumentRecord[] = rawDocs.map((doc) => ({
    documentNumber: (doc.document_number ?? '').trim(),
    title: (doc.title ?? '').trim(),
    type: (doc.type ?? '').trim(),
    publicationDate: (doc.publication_date ?? '').trim(),
    agencies: Array.isArray(doc.agencies)
      ? doc.agencies
          .map((a) => (a.name ?? a.slug ?? '').trim())
          .filter(Boolean)
      : [],
    abstract: doc.abstract?.trim() || null,
    citation: doc.citation?.trim() || null,
    docketIds: Array.isArray(doc.docket_ids) ? doc.docket_ids.filter(Boolean) : [],
    cfrReferences: Array.isArray(doc.cfr_references)
      ? doc.cfr_references
          .filter((r) => r.title !== undefined && r.part !== undefined)
          .map((r) => `${r.title} CFR ${r.part}`)
      : [],
    significant: typeof doc.significant === 'boolean' ? doc.significant : null,
    htmlUrl: (doc.html_url ?? '').trim(),
    pdfUrl: doc.pdf_url?.trim() || null,
  }));

  return {
    source: 'federal-register-gov',
    data,
  };
}
