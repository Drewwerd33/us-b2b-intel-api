import { ApiError, AtsJobRecord, AtsProvider, Env, HandlerResult } from '../types';
import { clampLimit, fetchWithRetry, htmlToPlainText, parseOptionalBool } from '../utils/http';

export interface AtsJobsParams {
  provider?: string;
  company?: string;
  q?: string;
  remoteOnly?: boolean | string;
  limit?: number | string;
}

const VALID_PROVIDERS: AtsProvider[] = ['greenhouse', 'lever', 'ashby'];
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface GreenhouseJob {
  id?: number | string;
  title?: string;
  content?: string;
  location?: { name?: string };
  departments?: Array<{ name?: string }>;
  absolute_url?: string;
  first_published?: string;
  updated_at?: string;
}

interface LeverJob {
  id?: string;
  text?: string;
  descriptionPlain?: string;
  description?: string;
  workplaceType?: string;
  salaryRange?: { min?: number; max?: number; currency?: string };
  categories?: {
    location?: string;
    department?: string;
    team?: string;
    commitment?: string;
  };
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
}

interface AshbyJob {
  id?: string;
  title?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  department?: string;
  team?: string;
  location?: string;
  workplaceType?: string;
  isRemote?: boolean;
  employmentType?: string;
  compensation?: {
    compensationTierSummary?: string;
    summaryComponents?: Array<{ minValue?: number; maxValue?: number; currencyCode?: string }>;
  };
  jobUrl?: string;
  applyUrl?: string;
  publishedAt?: string;
}

function detectWorkplaceType(
  rawWorkplace: string | null | undefined,
  location: string | null,
  isRemoteFlag?: boolean,
): AtsJobRecord['workplaceType'] {
  const combined = `${rawWorkplace ?? ''} ${location ?? ''}`.toLowerCase();
  if (isRemoteFlag === true || /\bremote\b/.test(combined)) return 'remote';
  if (/\bhybrid\b/.test(combined)) return 'hybrid';
  if (/\bon[- ]?site\b|\bin[- ]?office\b/.test(combined)) return 'onsite';
  return 'unspecified';
}

function extractSalaryFromText(text: string): {
  min: number | null;
  max: number | null;
  currency: string | null;
  summary: string | null;
} {
  if (!text) return { min: null, max: null, currency: null, summary: null };
  const m = text.match(
    /\$\s*(\d{2,3}(?:,\d{3})+|\d{2,3}k)\s*(?:-|–|—|to)\s*\$?\s*(\d{2,3}(?:,\d{3})+|\d{2,3}k)/i,
  );
  if (!m) return { min: null, max: null, currency: null, summary: null };
  const parseNum = (s: string) => {
    const lower = s.toLowerCase().replace(/,/g, '');
    if (lower.endsWith('k')) return Number(lower.slice(0, -1)) * 1000;
    return Number(lower);
  };
  const min = parseNum(m[1]);
  const max = parseNum(m[2]);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 20_000 || max > 2_000_000) {
    return { min: null, max: null, currency: null, summary: null };
  }
  return {
    min,
    max,
    currency: 'USD',
    summary: `$${min.toLocaleString('en-US')} - $${max.toLocaleString('en-US')} USD`,
  };
}

async function fetchGreenhouse(company: string): Promise<AtsJobRecord[]> {
  const res = await fetchWithRetry(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company)}/jobs?content=true`,
    {},
    { userAgent: BROWSER_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
  );
  const data = (await res.json()) as { jobs?: GreenhouseJob[] };
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];

  return jobs.map((j) => {
    const plain = htmlToPlainText(String(j.content ?? ''));
    const sal = extractSalaryFromText(plain);
    const loc = j.location?.name ?? null;
    const dept =
      Array.isArray(j.departments) && j.departments[0]?.name
        ? String(j.departments[0].name)
        : null;
    return {
      jobId: `gh_${company}_${j.id ?? ''}`,
      ats: 'greenhouse',
      company,
      title: String(j.title ?? '').trim(),
      department: dept,
      team: null,
      location: loc,
      workplaceType: detectWorkplaceType(null, loc),
      employmentType: null,
      salaryMin: sal.min,
      salaryMax: sal.max,
      salaryCurrency: sal.currency,
      compensationSummary: sal.summary,
      applyUrl: String(j.absolute_url ?? ''),
      postedAt: j.first_published ?? j.updated_at ?? null,
      descriptionExcerpt: plain.slice(0, 400),
    };
  });
}

async function fetchLever(company: string): Promise<AtsJobRecord[]> {
  const res = await fetchWithRetry(
    `https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`,
    {},
    { userAgent: BROWSER_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
  );
  const jobs = (await res.json()) as LeverJob[];
  if (!Array.isArray(jobs)) return [];

  return jobs.map((j) => {
    const plain = String(j.descriptionPlain ?? htmlToPlainText(String(j.description ?? '')))
      .replace(/\s+/g, ' ')
      .trim();
    const sr = j.salaryRange;
    let salMin: number | null = typeof sr?.min === 'number' ? sr.min : null;
    let salMax: number | null = typeof sr?.max === 'number' ? sr.max : null;
    let salCur: string | null = sr?.currency ?? null;
    let compSummary: string | null =
      salMin !== null && salMax !== null
        ? `${salMin.toLocaleString('en-US')} - ${salMax.toLocaleString('en-US')} ${salCur ?? ''}`.trim()
        : null;

    if (salMin === null) {
      const parsed = extractSalaryFromText(compSummary || plain);
      salMin = parsed.min;
      salMax = parsed.max;
      salCur = parsed.currency;
      compSummary = parsed.summary;
    }

    const loc = j.categories?.location ?? null;
    return {
      jobId: `lever_${company}_${j.id ?? ''}`,
      ats: 'lever',
      company,
      title: String(j.text ?? '').trim(),
      department: j.categories?.department ?? null,
      team: j.categories?.team ?? null,
      location: loc,
      workplaceType: detectWorkplaceType(j.workplaceType, loc),
      employmentType: j.categories?.commitment ?? null,
      salaryMin: salMin,
      salaryMax: salMax,
      salaryCurrency: salCur,
      compensationSummary: compSummary,
      applyUrl: String(j.hostedUrl ?? j.applyUrl ?? ''),
      postedAt: typeof j.createdAt === 'number' ? new Date(j.createdAt).toISOString() : null,
      descriptionExcerpt: plain.slice(0, 400),
    };
  });
}

async function fetchAshby(company: string): Promise<AtsJobRecord[]> {
  const res = await fetchWithRetry(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company)}?includeCompensation=true`,
    {},
    { userAgent: BROWSER_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
  );
  const data = (await res.json()) as { jobs?: AshbyJob[] };
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];

  return jobs.map((j) => {
    const plain = String(j.descriptionPlain ?? htmlToPlainText(String(j.descriptionHtml ?? '')))
      .replace(/\s+/g, ' ')
      .trim();
    const comp = j.compensation;
    let salMin: number | null = null;
    let salMax: number | null = null;
    let salCur: string | null = null;
    let compSummary: string | null = comp?.compensationTierSummary ?? null;
    const firstComp = comp?.summaryComponents?.[0];

    if (firstComp && typeof firstComp.minValue === 'number') {
      salMin = firstComp.minValue;
      salMax = typeof firstComp.maxValue === 'number' ? firstComp.maxValue : null;
      salCur = firstComp.currencyCode ?? 'USD';
    } else {
      const parsed = extractSalaryFromText(compSummary || plain);
      salMin = parsed.min;
      salMax = parsed.max;
      salCur = parsed.currency;
      if (!compSummary) compSummary = parsed.summary;
    }

    const loc = j.location ?? null;
    return {
      jobId: `ashby_${company}_${j.id ?? ''}`,
      ats: 'ashby',
      company,
      title: String(j.title ?? '').trim(),
      department: j.department ?? null,
      team: j.team ?? null,
      location: loc,
      workplaceType: detectWorkplaceType(j.workplaceType, loc, j.isRemote),
      employmentType: j.employmentType ?? null,
      salaryMin: salMin,
      salaryMax: salMax,
      salaryCurrency: salCur,
      compensationSummary: compSummary,
      applyUrl: String(j.jobUrl ?? j.applyUrl ?? ''),
      postedAt: j.publishedAt ?? null,
      descriptionExcerpt: plain.slice(0, 400),
    };
  });
}

async function fetchByProvider(provider: AtsProvider, company: string): Promise<AtsJobRecord[]> {
  if (provider === 'greenhouse') return fetchGreenhouse(company);
  if (provider === 'lever') return fetchLever(company);
  return fetchAshby(company);
}

export async function handleAtsJobs(
  params: AtsJobsParams,
  _env: Env,
): Promise<HandlerResult<AtsJobRecord>> {
  const rawProvider = (params.provider ?? '').trim().toLowerCase();
  const rawCompany = (params.company ?? '').trim().toLowerCase();
  const query = (params.q ?? '').trim().toLowerCase();
  const remoteOnly =
    typeof params.remoteOnly === 'boolean'
      ? params.remoteOnly
      : (parseOptionalBool(params.remoteOnly) ?? false);
  const limit = clampLimit(params.limit, 20, 100);

  if (rawProvider && !VALID_PROVIDERS.includes(rawProvider as AtsProvider)) {
    throw new ApiError(
      `Invalid provider "${rawProvider}". Expected one of: greenhouse, lever, ashby.`,
      400,
    );
  }

  const company = rawCompany || 'stripe';
  let resolvedProvider: AtsProvider;
  let jobs: AtsJobRecord[] = [];

  if (rawProvider) {
    resolvedProvider = rawProvider as AtsProvider;
    jobs = await fetchByProvider(resolvedProvider, company);
  } else if (!rawCompany) {
    // Zero-param default: greenhouse/stripe
    resolvedProvider = 'greenhouse';
    jobs = await fetchGreenhouse(company);
  } else {
    // Auto-detect provider: try greenhouse, lever, then ashby.
    let found = false;
    let lastError: unknown;
    resolvedProvider = 'greenhouse';

    for (const candidate of VALID_PROVIDERS) {
      try {
        const fetched = await fetchByProvider(candidate, company);
        if (fetched.length > 0) {
          resolvedProvider = candidate;
          jobs = fetched;
          found = true;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (!found) {
      const detail = lastError instanceof Error ? ` (${lastError.message})` : '';
      throw new ApiError(
        `No active job board found for company "${company}" on greenhouse, lever, or ashby${detail}.`,
        404,
      );
    }
  }

  const filtered = jobs.filter((job) => {
    if (remoteOnly && job.workplaceType !== 'remote') return false;
    if (query) {
      const hay =
        `${job.title} ${job.department ?? ''} ${job.team ?? ''} ${job.location ?? ''} ${job.descriptionExcerpt}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  return {
    source: `ats-${resolvedProvider}`,
    data: filtered.slice(0, limit),
  };
}
