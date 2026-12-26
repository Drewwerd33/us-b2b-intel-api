import { ApiError, AwardGroup, Env, HandlerResult, UsaSpendingAwardRecord } from '../types';
import { clampLimit, fetchWithRetry, parseOptionalNumber } from '../utils/http';

export interface UsaSpendingParams {
  q?: string;
  agency?: string;
  state?: string;
  minAmount?: number | string;
  startDate?: string;
  endDate?: string;
  awardType?: string;
  limit?: number | string;
}

interface RawAward {
  internal_id?: number;
  'Award ID'?: string;
  'Recipient Name'?: string;
  'Recipient UEI'?: string;
  'Start Date'?: string;
  'End Date'?: string;
  'Award Amount'?: number;
  'Total Outlays'?: number;
  'Awarding Agency'?: string;
  'Awarding Sub Agency'?: string;
  'Contract Award Type'?: string;
  'Award Type'?: string;
  Description?: string;
  'NAICS Code'?: string | null;
  'PSC Code'?: string | null;
  'Place of Performance State Code'?: string | null;
  'Place of Performance Country Code'?: string | null;
  generated_internal_id?: string;
}

interface UsaSpendingResponse {
  results?: RawAward[];
  page_metadata?: {
    page?: number;
    hasNext?: boolean;
  };
}

const API_URL = 'https://api.usaspending.gov/api/v2/search/spending_by_award/';

const AWARD_TYPE_CODES: Record<AwardGroup, string[]> = {
  contracts: ['A', 'B', 'C', 'D'],
  grants: ['02', '03', '04', '05'],
  idvs: ['IDV_A', 'IDV_B', 'IDV_B_A', 'IDV_B_B', 'IDV_B_C', 'IDV_C', 'IDV_D', 'IDV_E'],
  loans: ['07', '08'],
};

const FIELDS_CONTRACT = [
  'Award ID',
  'Recipient Name',
  'Recipient UEI',
  'Start Date',
  'End Date',
  'Award Amount',
  'Total Outlays',
  'Awarding Agency',
  'Awarding Sub Agency',
  'Contract Award Type',
  'Description',
  'NAICS Code',
  'PSC Code',
  'Place of Performance State Code',
  'Place of Performance Country Code',
  'generated_internal_id',
];

const FIELDS_ASSISTANCE = [
  'Award ID',
  'Recipient Name',
  'Recipient UEI',
  'Start Date',
  'End Date',
  'Award Amount',
  'Total Outlays',
  'Awarding Agency',
  'Awarding Sub Agency',
  'Award Type',
  'Description',
  'Place of Performance State Code',
  'Place of Performance Country Code',
  'generated_internal_id',
];

function resolveAwardGroup(raw: string | undefined): AwardGroup {
  const normalized = (raw ?? 'contracts').trim().toLowerCase();
  if (!normalized) return 'contracts';
  if (normalized in AWARD_TYPE_CODES) return normalized as AwardGroup;
  throw new ApiError(
    `Invalid awardType "${raw}". Expected one of: contracts, grants, idvs, loans.`,
    400,
  );
}

function normalizeAward(raw: RawAward, awardGroup: AwardGroup): UsaSpendingAwardRecord | null {
  const genId =
    raw.generated_internal_id?.trim() || (raw.internal_id ? String(raw.internal_id) : '');
  const awardId = raw['Award ID']?.trim() || genId;
  if (!genId || !awardId) return null;

  return {
    awardId,
    generatedInternalId: genId,
    recipientName: (raw['Recipient Name'] ?? 'Unknown Recipient').trim(),
    recipientUei: raw['Recipient UEI']?.trim() || null,
    awardAmount: Number(raw['Award Amount'] ?? 0),
    totalOutlays: Number(raw['Total Outlays'] ?? 0),
    awardingAgency: (raw['Awarding Agency'] ?? 'Unknown Agency').trim(),
    awardingSubAgency: raw['Awarding Sub Agency']?.trim() || null,
    awardType: (raw['Contract Award Type'] ?? raw['Award Type'] ?? awardGroup).trim(),
    description: (raw.Description ?? '').replace(/\s+/g, ' ').trim(),
    startDate: raw['Start Date']?.trim() || null,
    endDate: raw['End Date']?.trim() || null,
    placeOfPerformanceState: raw['Place of Performance State Code']?.trim() || null,
    placeOfPerformanceCountry: raw['Place of Performance Country Code']?.trim() || null,
    naicsCode: raw['NAICS Code']?.trim() || null,
    pscCode: raw['PSC Code']?.trim() || null,
    awardUrl: `https://www.usaspending.gov/award/${encodeURIComponent(genId)}`,
  };
}

export async function handleUsaSpending(
  params: UsaSpendingParams,
  _env: Env,
): Promise<HandlerResult<UsaSpendingAwardRecord>> {
  const awardGroup = resolveAwardGroup(params.awardType);
  const query = (params.q ?? '').trim();
  const agency = (params.agency ?? '').trim();
  const stateCode = (params.state ?? '').trim().toUpperCase();
  const minAmountParsed = parseOptionalNumber(
    params.minAmount !== undefined ? String(params.minAmount) : undefined,
  );
  const minAmount = minAmountParsed !== null && minAmountParsed > 0 ? minAmountParsed : 0;

  const currentYear = new Date().getUTCFullYear();
  const startDate = (params.startDate ?? '').trim() || `${currentYear}-01-01`;
  const endDate = (params.endDate ?? '').trim() || `${currentYear}-12-31`;
  const limit = clampLimit(params.limit, 10, 50);

  const filters: Record<string, unknown> = {
    award_type_codes: AWARD_TYPE_CODES[awardGroup],
    time_period: [{ start_date: startDate, end_date: endDate }],
  };
  if (query) {
    filters.keywords = query
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
  }
  if (agency) {
    filters.agencies = [{ type: 'awarding', tier: 'toptier', name: agency }];
  }
  if (stateCode) {
    filters.place_of_performance_locations = [{ country: 'USA', state: stateCode }];
  }
  if (minAmount > 0) {
    filters.award_amounts = [{ lower_bound: minAmount }];
  }

  const fields =
    awardGroup === 'contracts' || awardGroup === 'idvs' ? FIELDS_CONTRACT : FIELDS_ASSISTANCE;

  const body = {
    fields,
    filters,
    limit,
    page: 1,
    sort: 'Award Amount',
    order: 'desc',
  };

  const res = await fetchWithRetry(
    API_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    {
      userAgent: 'Mozilla/5.0 (compatible; USB2BIntelAPI/1.0)',
      accept: 'application/json',
      timeoutMs: 25_000,
      retries: 2,
    },
  );

  const data = (await res.json()) as UsaSpendingResponse;
  const rows = data.results ?? [];

  const seen = new Set<string>();
  const results: UsaSpendingAwardRecord[] = [];
  for (const raw of rows) {
    if (results.length >= limit) break;
    const item = normalizeAward(raw, awardGroup);
    if (!item || seen.has(item.generatedInternalId)) continue;
    seen.add(item.generatedInternalId);
    results.push(item);
  }

  return {
    source: 'usaspending-gov',
    data: results,
  };
}
