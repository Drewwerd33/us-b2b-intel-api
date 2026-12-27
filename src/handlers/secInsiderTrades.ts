import { Env, HandlerResult, SecInsiderTradeRecord } from '../types';
import { clampLimit, fetchWithRetry, padCik } from '../utils/http';
import { fetchAndParseForm4 } from './secForm4Transactions';

export interface SecInsiderTradesParams {
  q?: string;
  cik?: string;
  startDate?: string;
  endDate?: string;
  limit?: number | string;
  includeTransactions?: boolean | string;
}

interface EftsHitSource {
  ciks?: string[];
  display_names?: string[];
  form?: string;
  file_date?: string;
  period_ending?: string;
  adsh?: string;
  sics?: string[];
}

interface EftsHit {
  _id: string;
  _source?: EftsHitSource;
}

interface EftsResponse {
  hits?: { hits?: EftsHit[] };
}

const EFTS_BASE = 'https://efts.sec.gov/LATEST/search-index';

interface ParsedName {
  name: string;
  tickers: string[];
  cik: string;
}

/** Parses EDGAR display names like "ALUMIS INC.  (ALMS)  (CIK 0001847367)". */
export function parseEdgarDisplayName(raw: string): ParsedName {
  const cikMatch = raw.match(/\(CIK\s+(\d+)\)/i);
  const cik = cikMatch ? padCik(cikMatch[1]) : '';
  let rest = raw.replace(/\s*\(CIK\s+\d+\)\s*/gi, ' ').trim();
  const tickers: string[] = [];
  const tickerMatch = rest.match(/^(.*?)\s+\(([A-Z0-9.,\-\s]+)\)$/);
  if (tickerMatch) {
    const candidates = tickerMatch[2].split(',').map((t) => t.trim()).filter(Boolean);
    if (candidates.length > 0 && candidates.every((t) => /^[A-Z0-9.-]{1,12}$/.test(t))) {
      tickers.push(...candidates);
      rest = tickerMatch[1].trim();
    }
  }
  return { name: rest.replace(/\s+/g, ' ').trim(), tickers, cik };
}

function buildFilingUrl(cik: string, accessionNumber: string, hitId: string): string {
  const cikNum = String(Number(cik) || cik.replace(/^0+/, '') || cik);
  const adshNoDashes = accessionNumber.replace(/-/g, '');
  const colonIdx = hitId.indexOf(':');
  const filename = colonIdx !== -1 ? hitId.slice(colonIdx + 1).trim() : '';
  const doc = filename || `${accessionNumber}-index.htm`;
  return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDashes}/${doc}`;
}

function normalizeHit(hit: EftsHit): SecInsiderTradeRecord | null {
  const src = hit._source;
  if (!src) return null;
  const accessionNumber = (src.adsh ?? hit._id.split(':')[0] ?? '').trim();
  const filingDate = (src.file_date ?? '').trim();
  if (!accessionNumber || !filingDate) return null;

  const names = (src.display_names ?? []).map(parseEdgarDisplayName);
  const ciks = (src.ciks ?? []).map((c) => padCik(c));
  names.forEach((n, i) => {
    if (!n.cik && ciks[i]) n.cik = ciks[i];
  });
  if (names.length === 0) return null;

  // The issuer is the entity whose securities were traded: prefer the entry carrying a ticker,
  // otherwise the last listed entity (EDGAR lists reporting owners first, issuer last).
  let issuerIdx = names.findIndex((n) => n.tickers.length > 0);
  if (issuerIdx === -1) issuerIdx = names.length - 1;
  const issuer = names[issuerIdx];
  const owners = names.filter((_, i) => i !== issuerIdx);
  const cik = issuer.cik || ciks[issuerIdx] || '';
  if (!cik) return null;

  return {
    filingDate,
    entityName: issuer.name,
    issuerName: issuer.name,
    issuerCik: cik,
    cik,
    tickers: issuer.tickers,
    reportingOwners: owners.map((o) => ({ name: o.name, cik: o.cik || null })),
    formType: (src.form ?? '4').trim(),
    accessionNumber,
    periodOfReport: src.period_ending?.trim() || null,
    sic: src.sics?.find((s) => s && s.trim())?.trim() || null,
    edgarUrl: buildFilingUrl(cik, accessionNumber, hit._id),
    filingIndexUrl: `https://www.sec.gov/Archives/edgar/data/${String(Number(cik) || cik)}/${accessionNumber.replace(/-/g, '')}/${accessionNumber}-index.htm`,
  };
}

export async function handleSecInsiderTrades(
  params: SecInsiderTradesParams,
  env: Env,
): Promise<HandlerResult<SecInsiderTradeRecord>> {
  const query = (params.q ?? '').trim();
  const paddedCik = params.cik ? padCik(params.cik) : '';
  let startDate = (params.startDate ?? '').trim();
  let endDate = (params.endDate ?? '').trim();
  if (!startDate && !endDate) {
    const now = new Date();
    const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    startDate = past.toISOString().slice(0, 10);
    endDate = now.toISOString().slice(0, 10);
  }
  const limit = clampLimit(params.limit, 10, 50);

  const sp = new URLSearchParams({
    forms: '4',
    from: '0',
    size: String(Math.min(100, Math.max(limit * 2, 25))),
  });
  if (query) sp.set('q', query);
  if (paddedCik) sp.set('ciks', paddedCik);
  sp.set('dateRange', 'custom');
  if (startDate) sp.set('startdt', startDate);
  if (endDate) sp.set('enddt', endDate);

  const res = await fetchWithRetry(
    `${EFTS_BASE}?${sp.toString()}`,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
  );
  const data = (await res.json()) as EftsResponse;
  const hits = Array.isArray(data.hits?.hits) ? data.hits!.hits! : [];

  const seen = new Set<string>();
  const results: SecInsiderTradeRecord[] = [];
  for (const hit of hits) {
    const record = normalizeHit(hit);
    if (!record || seen.has(record.accessionNumber)) continue;
    seen.add(record.accessionNumber);
    results.push(record);
  }
  results.sort((a, b) => b.filingDate.localeCompare(a.filingDate));

  const sliced = results.slice(0, limit);
  const wantTx =
    params.includeTransactions === true ||
    String(params.includeTransactions ?? '').toLowerCase() === 'true' ||
    String(params.includeTransactions ?? '') === '1';

  if (wantTx && sliced.length > 0) {
    const toEnrich = sliced.slice(0, 5);
    await Promise.all(
      toEnrich.map(async (rec) => {
        try {
          const parsed = await fetchAndParseForm4(
            { cik: rec.cik, accession: rec.accessionNumber, xmlUrl: rec.edgarUrl },
            env,
          );
          rec.transactions = parsed.transactions;
          rec.totalBuyUsd = parsed.totalBuyUsd;
          rec.totalSellUsd = parsed.totalSellUsd;
        } catch {
          rec.transactions = [];
          rec.totalBuyUsd = 0;
          rec.totalSellUsd = 0;
        }
      }),
    );
  }

  return { source: 'sec-edgar-form-4', data: sliced };
}
