import { Env, HandlerResult, Sec8KRecord } from '../types';
import { clampLimit, fetchWithRetry, padCik } from '../utils/http';

export interface Sec8KParams {
  q?: string;
  startDate?: string;
  endDate?: string;
  items?: string;
  cik?: string;
  limit?: number | string;
}

interface EftsHitSource {
  ciks?: string[];
  display_names?: string[];
  form?: string;
  file_date?: string;
  period_ending?: string;
  items?: string[];
  sics?: string[];
  inc_states?: string[];
  adsh?: string;
}

interface EftsHit {
  _id: string;
  _source?: EftsHitSource;
}

interface EftsResponse {
  hits?: {
    total?: { value?: number };
    hits?: EftsHit[];
  };
}

const EFTS_BASE = 'https://efts.sec.gov/LATEST/search-index';

export const SEC_8K_ITEM_DESCRIPTIONS: Record<string, string> = {
  '1.01': 'Entry into a Material Definitive Agreement',
  '1.02': 'Termination of a Material Definitive Agreement',
  '1.03': 'Bankruptcy or Receivership',
  '1.04': 'Mine Safety - Reporting of Shutdowns and Patterns of Violations',
  '1.05': 'Material Cybersecurity Incidents',
  '2.01': 'Completion of Acquisition or Disposition of Assets',
  '2.02': 'Results of Operations and Financial Condition',
  '2.03': 'Creation of a Direct Financial Obligation or an Obligation under an Off-Balance Sheet Arrangement',
  '2.04': 'Triggering Events That Accelerate or Increase a Direct Financial Obligation',
  '2.05': 'Costs Associated with Exit or Disposal Activities',
  '2.06': 'Material Impairments',
  '3.01': 'Notice of Delisting or Failure to Satisfy a Continued Listing Rule or Standard',
  '3.02': 'Unregistered Sales of Equity Securities',
  '3.03': 'Material Modification to Rights of Security Holders',
  '4.01': "Changes in Registrant's Certifying Accountant",
  '4.02': 'Non-Reliance on Previously Issued Financial Statements or a Related Audit Report',
  '5.01': 'Changes in Control of Registrant',
  '5.02': 'Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers',
  '5.03': 'Amendments to Articles of Incorporation or Bylaws; Change in Fiscal Year',
  '5.04': 'Temporary Suspension of Trading Under Registrant Employee Benefit Plans',
  '5.05': "Amendments to the Registrant's Code of Ethics",
  '5.06': 'Change in Shell Company Status',
  '5.07': 'Submission of Matters to a Vote of Security Holders',
  '5.08': 'Shareholder Director Nominations',
  '6.01': 'ABS Informational and Computational Material',
  '6.02': 'Change of Servicer or Trustee',
  '6.03': 'Change in Credit Enhancement or Other External Support',
  '6.04': 'Failure to Make a Required Distribution',
  '6.05': 'Securities Act Updating Disclosure',
  '6.06': 'Static Pool',
  '6.10': 'Alternative Filings of Asset-Backed Issuers',
  '7.01': 'Regulation FD Disclosure',
  '8.01': 'Other Events',
  '9.01': 'Financial Statements and Exhibits',
};

function parseDisplayName(rawDisplayName: string): { companyName: string; tickers: string[] } {
  const cleaned = rawDisplayName.replace(/\s*\(CIK\s+\d+\)\s*$/i, '').trim();
  const tickerMatch = cleaned.match(/^(.*?)\s+\(([A-Z0-9.,\-\s]+)\)$/);
  if (tickerMatch) {
    const companyName = tickerMatch[1].trim();
    const tickers = tickerMatch[2]
      .split(',')
      .map((t) => t.trim())
      .filter((t) => /^[A-Z0-9.-]{1,12}$/.test(t));
    if (companyName && tickers.length > 0) {
      return { companyName, tickers };
    }
  }
  return { companyName: cleaned || rawDisplayName.trim(), tickers: [] };
}

function buildFilingUrl(cik: string, accessionNumber: string, hitId: string): string {
  const cikNum = String(Number(cik) || cik.replace(/^0+/, '') || cik);
  const adshNoDashes = accessionNumber.replace(/-/g, '');
  const colonIdx = hitId.indexOf(':');
  if (colonIdx !== -1 && colonIdx < hitId.length - 1) {
    const filename = hitId.slice(colonIdx + 1).trim();
    if (filename) {
      return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDashes}/${filename}`;
    }
  }
  return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDashes}/${accessionNumber}-index.htm`;
}

function normalizeHit(hit: EftsHit): Sec8KRecord | null {
  const src = hit._source;
  if (!src) return null;

  const accessionNumber = (src.adsh ?? hit._id.split(':')[0] ?? '').trim();
  const rawCik = (src.ciks?.[0] ?? '').trim();
  const cik = rawCik ? padCik(rawCik) : '';
  const filingDate = (src.file_date ?? '').trim();
  if (!accessionNumber || !cik || !filingDate) return null;

  const rawDisplay = src.display_names?.[0] ?? '';
  const { companyName, tickers } = parseDisplayName(rawDisplay);
  if (!companyName) return null;

  const items = Array.isArray(src.items)
    ? src.items.map((item) => item.trim()).filter(Boolean)
    : [];
  const itemDescriptions = items.map(
    (code) => SEC_8K_ITEM_DESCRIPTIONS[code] ?? `Item ${code}`,
  );

  return {
    companyName,
    tickers,
    cik,
    accessionNumber,
    formType: (src.form ?? '8-K').trim(),
    filingDate,
    periodOfReport: src.period_ending?.trim() || null,
    items,
    itemDescriptions,
    sic: src.sics?.[0]?.trim() || null,
    stateOfIncorp: src.inc_states?.[0]?.trim() || null,
    filingUrl: buildFilingUrl(cik, accessionNumber, hit._id),
  };
}

export async function handleSec8K(
  params: Sec8KParams,
  env: Env,
): Promise<HandlerResult<Sec8KRecord>> {
  const query = (params.q ?? '').trim();
  const paddedCik = params.cik ? padCik(params.cik) : '';
  let startDate = (params.startDate ?? '').trim();
  let endDate = (params.endDate ?? '').trim();
  if (!startDate && !endDate && !paddedCik) {
    const now = new Date();
    const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    startDate = past.toISOString().slice(0, 10);
    endDate = now.toISOString().slice(0, 10);
  }
  const itemCodes = (params.items ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  const itemCodeSet = new Set(itemCodes);
  const limit = clampLimit(params.limit, 10, 50);

  // Request a slightly larger page when filtering by item codes client-side.
  const pageSize = itemCodeSet.size > 0 ? 100 : Math.min(100, Math.max(limit * 2, 25));

  const searchParams = new URLSearchParams({
    forms: '8-K',
    from: '0',
    size: String(pageSize),
  });
  if (query) searchParams.set('q', query);
  if (paddedCik) searchParams.set('ciks', paddedCik);
  if (startDate || endDate) {
    searchParams.set('dateRange', 'custom');
    if (startDate) searchParams.set('startdt', startDate);
    if (endDate) searchParams.set('enddt', endDate);
  }

  const url = `${EFTS_BASE}?${searchParams.toString()}`;
  const res = await fetchWithRetry(
    url,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
  );
  const data = (await res.json()) as EftsResponse;
  const rawHits = data.hits?.hits;
  const hits = Array.isArray(rawHits) ? rawHits : [];

  const seen = new Set<string>();
  const results: Sec8KRecord[] = [];

  for (const hit of hits) {
    if (results.length >= limit) break;
    const record = normalizeHit(hit);
    if (!record || seen.has(record.accessionNumber)) continue;

    if (itemCodeSet.size > 0 && !record.items.some((code) => itemCodeSet.has(code))) {
      continue;
    }
    if (paddedCik && record.cik !== paddedCik) {
      continue;
    }

    seen.add(record.accessionNumber);
    results.push(record);
  }

  results.sort((a, b) => b.filingDate.localeCompare(a.filingDate));

  return {
    source: 'sec-edgar-8k',
    data: results,
  };
}
