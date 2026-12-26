import { ApiError, Env, HandlerResult, Sec13FHoldingRecord } from '../types';
import { clampLimit, fetchWithRetry, padCik, parseIntSafe, parseOptionalNumber } from '../utils/http';
import { decodeXmlEntities, getAllBlocks, getPathText, getTagText, stripXmlNamespaces } from '../utils/xml';

export interface Sec13FParams {
  cik?: string;
  manager?: string;
  minValueUsd?: number | string;
  limit?: number | string;
}

interface EftsHit {
  _id: string;
  _source?: {
    ciks?: string[];
    display_names?: string[];
    file_date?: string;
    period_ending?: string;
    form?: string;
    adsh?: string;
  };
}

interface EftsResponse {
  hits?: {
    total?: { value?: number };
    hits?: EftsHit[];
  };
}

interface SubmissionsResponse {
  cik?: string;
  name?: string;
  filings?: {
    recent?: {
      accessionNumber?: string[];
      filingDate?: string[];
      reportDate?: string[];
      form?: string[];
      primaryDocument?: string[];
    };
  };
}

interface DirectoryIndexResponse {
  directory?: {
    item?: Array<{
      name?: string;
      size?: string | number;
      type?: string;
    }>;
  };
}

const EFTS_BASE = 'https://efts.sec.gov/LATEST/search-index';

function buildFilingUrl(cikNumeric: string, adsh: string): string {
  const adshNoDash = adsh.replace(/-/g, '');
  return `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshNoDash}/${adsh}-index.htm`;
}

interface ManagerCandidate {
  cik: string;
  name: string;
}

function nameTokens(s: string): string[] {
  return decodeXmlEntities(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Resolve a 13F manager name to a CIK.
 * Primary: SEC company-name search (browse-edgar atom), which matches the FILER name.
 * Secondary: EFTS full-text hits, kept only when the filer display name contains every query token.
 * Candidates are ranked so exact / prefix name matches win over looser matches.
 */
async function resolveManagerCikByName(managerQuery: string, env: Env): Promise<string[]> {
  const tokens = nameTokens(managerQuery);
  if (tokens.length === 0) {
    throw new ApiError('Invalid manager parameter.', 400);
  }
  const queryNorm = tokens.join(' ');
  const candidates = new Map<string, ManagerCandidate>();

  const atomParams = new URLSearchParams({
    company: managerQuery,
    type: '13F-HR',
    owner: 'include',
    count: '100',
    action: 'getcompany',
    output: 'atom',
  });

  const companySearch = (async () => {
    try {
      const res = await fetchWithRetry(
        `https://www.sec.gov/cgi-bin/browse-edgar?${atomParams.toString()}`,
        {},
        { userAgent: env.SEC_USER_AGENT, accept: 'application/atom+xml', timeoutMs: 20_000, retries: 1 },
      );
      const xml = await res.text();
      for (const block of getAllBlocks(xml, 'company-info')) {
        const cik = getTagText(block, 'cik');
        // Single-company feeds nest <formerly-names><names><name>…; prefer the current conformed name.
        const current = block.replace(/<formerly-names[\s\S]*?<\/formerly-names>/gi, '');
        const name = getTagText(current, 'conformed-name') ?? getTagText(current, 'name');
        if (cik && name) candidates.set(padCik(cik), { cik: padCik(cik), name });
      }
      // Single-company result: <company-info> is at feed level with <conformed-name>.
      if (candidates.size === 0) {
        const cik = getTagText(xml, 'cik');
        const name = getTagText(xml, 'conformed-name');
        if (cik && name) candidates.set(padCik(cik), { cik: padCik(cik), name });
      }
    } catch {
      // Fall through to EFTS name matching.
    }
  })();

  const eftsSearch = (async () => {
    try {
      const sp = new URLSearchParams({ forms: '13F-HR', from: '0', size: '100', q: managerQuery });
      const res = await fetchWithRetry(
        `${EFTS_BASE}?${sp.toString()}`,
        {},
        { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 1 },
      );
      const data = (await res.json()) as EftsResponse;
      for (const hit of data.hits?.hits ?? []) {
        const cik = hit._source?.ciks?.[0];
        const display = hit._source?.display_names?.[0];
        if (!cik || !display) continue;
        const name = display.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        const key = padCik(cik);
        if (!candidates.has(key)) candidates.set(key, { cik: key, name });
      }
    } catch {
      // Ignore; company-name search may already have candidates.
    }
  })();

  // Popularity ranks from SEC entity autocomplete, used only to break ties between
  // equally good name matches (e.g. "berkshire" -> BERKSHIRE HATHAWAY INC).
  const ranks = new Map<string, number>();
  const rankSearch = (async () => {
    try {
      const sp = new URLSearchParams({ keysTyped: managerQuery });
      const res = await fetchWithRetry(
        `${EFTS_BASE}?${sp.toString()}`,
        {},
        { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
      );
      const data = (await res.json()) as {
        hits?: { hits?: Array<{ _id?: string; _source?: { rank?: number } }> };
      };
      for (const hit of data.hits?.hits ?? []) {
        if (hit._id) ranks.set(padCik(hit._id), Number(hit._source?.rank ?? 0) || 0);
      }
    } catch {
      // Ranking is optional.
    }
  })();

  await Promise.all([companySearch, eftsSearch, rankSearch]);

  const scored: Array<{ cik: string; score: number }> = [];
  for (const c of candidates.values()) {
    const nTokens = nameTokens(c.name);
    if (!tokens.every((t) => nTokens.includes(t))) continue;
    const nNorm = nTokens.join(' ');
    let score = 0;
    if (nNorm === queryNorm) score += 1000;
    if (nNorm.startsWith(queryNorm)) score += 200;
    score += Math.max(0, 50 - Math.max(0, nTokens.length - tokens.length) * 10);
    const rank = ranks.get(c.cik) ?? 0;
    score += Math.min(9, Math.log10(1 + Math.max(0, rank)));
    scored.push({ cik: c.cik, score });
  }

  if (scored.length === 0) {
    throw new ApiError(
      `No 13F-HR filer found whose name matches manager "${managerQuery}". Try the manager's SEC CIK instead.`,
      404,
    );
  }
  scored.sort((a, b) => b.score - a.score);
  const ordered = scored.map((x) => x.cik);

  // Among comparably good name matches, prefer the filer with the most recent 13F-HR
  // holdings report (e.g. "citadel" -> CITADEL ADVISORS LLC, not the dormant CITADEL L P).
  const topScore = scored[0].score;
  const shortlist = scored.filter((x) => x.score >= topScore - 60).slice(0, 6);
  if (shortlist.length > 1) {
    const dated = await Promise.all(
      shortlist.map(async (x) => {
        try {
          const res = await fetchWithRetry(
            `https://data.sec.gov/submissions/CIK${x.cik}.json`,
            {},
            { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
          );
          const sub = (await res.json()) as SubmissionsResponse;
          const forms = sub.filings?.recent?.form ?? [];
          const dates = sub.filings?.recent?.filingDate ?? [];
          let latest = '';
          for (let i = 0; i < forms.length; i++) {
            if (forms[i] === '13F-HR' && (dates[i] ?? '') > latest) latest = dates[i] ?? '';
          }
          return { cik: x.cik, score: x.score, latest };
        } catch {
          return { cik: x.cik, score: x.score, latest: '' };
        }
      }),
    );
    dated.sort((a, b) => (a.latest === b.latest ? b.score - a.score : a.latest < b.latest ? 1 : -1));
    const head = dated.map((x) => x.cik);
    return [...head, ...ordered.filter((c) => !head.includes(c))];
  }
  return ordered;
}

async function loadSec13FForCik(
  forcedCik: string,
  params: Sec13FParams,
  env: Env,
): Promise<HandlerResult<Sec13FHoldingRecord>> {
  const rawCik = (params.cik ?? '').trim();
  const managerQuery = (params.manager ?? '').trim();
  const minValueParsed = parseOptionalNumber(
    params.minValueUsd !== undefined ? String(params.minValueUsd) : undefined,
  );
  const minValueUsd = minValueParsed !== null && minValueParsed > 0 ? minValueParsed : null;
  const limit = clampLimit(params.limit, 15, 100);

  let targetCik = forcedCik || (rawCik ? padCik(rawCik) : '');
  let managerCandidates: string[] = [];
  if (rawCik && !targetCik) {
    throw new ApiError('Invalid CIK parameter: must contain digits.', 400);
  }

  if (!targetCik) {
    const searchParams = new URLSearchParams({
      forms: '13F-HR',
      from: '0',
      size: '5',
    });
    if (managerQuery) {
      searchParams.set('q', managerQuery);
    }

    if (managerQuery) {
      // EFTS `q` is a FULL-TEXT search over filing contents, so e.g. manager=berkshire
      // matched filers that merely HOLD Berkshire stock. Resolve by filer NAME instead.
      managerCandidates = await resolveManagerCikByName(managerQuery, env);
      targetCik = managerCandidates[0];
    } else {
      const eftsRes = await fetchWithRetry(
        `${EFTS_BASE}?${searchParams.toString()}`,
        {},
        { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
      );
      const eftsData = (await eftsRes.json()) as EftsResponse;
      const firstCik = eftsData.hits?.hits?.[0]?._source?.ciks?.[0];
      if (!firstCik) {
        throw new ApiError('Could not resolve a recent 13F-HR filer from SEC EDGAR.', 404);
      }
      targetCik = padCik(firstCik);
    }
  }

  const subUrl = `https://data.sec.gov/submissions/CIK${targetCik}.json`;
  const subRes = await fetchWithRetry(
    subUrl,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
  );
  const subData = (await subRes.json()) as SubmissionsResponse;
  const managerName = (subData.name ?? `CIK ${targetCik}`).trim();
  const recent = subData.filings?.recent;
  const forms = recent?.form ?? [];

  const idx = forms.findIndex((f) => f === '13F-HR' || f === '13F-HR/A');
  if (idx < 0) {
    throw new ApiError(
      `No recent 13F-HR filing found for CIK ${targetCik} (${managerName}).`,
      404,
    );
  }

  const adsh = recent?.accessionNumber?.[idx] ?? '';
  const filingDate = recent?.filingDate?.[idx] ?? '';
  const periodOfReport = recent?.reportDate?.[idx] || null;
  if (!adsh) {
    throw new ApiError(`Missing accession number for CIK ${targetCik} 13F-HR filing.`, 502);
  }

  const cikNumeric = String(Number(targetCik));
  const adshNoDash = adsh.replace(/-/g, '');
  const filingUrl = buildFilingUrl(cikNumeric, adsh);

  const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshNoDash}/index.json`;
  const indexRes = await fetchWithRetry(
    indexUrl,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
  );
  const indexData = (await indexRes.json()) as DirectoryIndexResponse;
  const items = indexData.directory?.item ?? [];

  const xmlCandidates = items
    .filter((item) => {
      const name = (item.name ?? '').toLowerCase();
      return (
        name.endsWith('.xml') &&
        !name.includes('primary_doc') &&
        !name.includes('filingsummary') &&
        !/^r\d+\.xml$/.test(name)
      );
    })
    .sort((a, b) => {
      const aInfo = (a.name ?? '').toLowerCase().includes('info') ? 1 : 0;
      const bInfo = (b.name ?? '').toLowerCase().includes('info') ? 1 : 0;
      if (aInfo !== bInfo) return bInfo - aInfo;
      return Number(b.size ?? 0) - Number(a.size ?? 0);
    });

  if (xmlCandidates.length === 0) {
    throw new ApiError(`No 13F infotable XML found in filing ${adsh} for CIK ${targetCik}.`, 404);
  }

  let infotableXml = '';
  for (const cand of xmlCandidates) {
    if (!cand.name) continue;
    const xmlUrl = `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshNoDash}/${cand.name}`;
    const xmlRes = await fetchWithRetry(
      xmlUrl,
      {},
      {
        userAgent: env.SEC_USER_AGENT,
        accept: 'application/xml,text/xml',
        timeoutMs: 25_000,
        retries: 1,
      },
    );
    const text = await xmlRes.text();
    if (/infotable/i.test(text)) {
      infotableXml = text;
      break;
    }
  }

  if (!infotableXml) {
    throw new ApiError(`Could not locate valid 13F informationTable XML in filing ${adsh}.`, 404);
  }

  const cleanedXml = stripXmlNamespaces(infotableXml);
  const rows = getAllBlocks(cleanedXml, 'infoTable');

  // Since Jan 2023 (period_ending >= 2022-12-31), SEC 13F XML reports <value> in whole USD.
  const isWholeDollars = !periodOfReport || periodOfReport >= '2022-12-31';
  const holdings: Sec13FHoldingRecord[] = [];

  for (const rowXml of rows) {
    if (holdings.length >= limit) break;

    const nameOfIssuer = getTagText(rowXml, 'nameOfIssuer') ?? '';
    const cusip = getTagText(rowXml, 'cusip') ?? '';
    if (!nameOfIssuer && !cusip) continue;

    const rawVal = parseIntSafe(getTagText(rowXml, 'value'));
    const valueUsd = isWholeDollars ? rawVal : rawVal * 1000;
    if (minValueUsd !== null && valueUsd < minValueUsd) continue;

    const valueUsdThousands = isWholeDollars
      ? Math.round((rawVal / 1000) * 100) / 100
      : rawVal;

    holdings.push({
      nameOfIssuer,
      titleOfClass: getTagText(rowXml, 'titleOfClass'),
      cusip,
      valueUsd,
      valueUsdThousands,
      shares: parseIntSafe(
        getPathText(rowXml, ['shrsOrPrnAmt', 'sshPrnamt']) ?? getTagText(rowXml, 'sshPrnamt'),
      ),
      shareType:
        getPathText(rowXml, ['shrsOrPrnAmt', 'sshPrnamtType']) ??
        getTagText(rowXml, 'sshPrnamtType'),
      putCall: getTagText(rowXml, 'putCall'),
      investmentDiscretion: getTagText(rowXml, 'investmentDiscretion'),
      votingSole: parseIntSafe(
        getPathText(rowXml, ['votingAuthority', 'Sole']) ?? getTagText(rowXml, 'Sole'),
      ),
      votingShared: parseIntSafe(
        getPathText(rowXml, ['votingAuthority', 'Shared']) ?? getTagText(rowXml, 'Shared'),
      ),
      votingNone: parseIntSafe(
        getPathText(rowXml, ['votingAuthority', 'None']) ?? getTagText(rowXml, 'None'),
      ),
      filingDate,
      periodOfReport,
      managerName,
      cik: targetCik,
      accessionNumber: adsh,
      filingUrl,
    });
  }

  return {
    source: 'sec-edgar-13f',
    data: holdings,
  };
}

export async function handleSec13F(
  params: Sec13FParams,
  env: Env,
): Promise<HandlerResult<Sec13FHoldingRecord>> {
  const rawCik = (params.cik ?? '').trim();
  const managerQuery = (params.manager ?? '').trim();
  if (rawCik || !managerQuery) {
    return loadSec13FForCik(rawCik ? padCik(rawCik) : '', params, env);
  }

  // Try name-matched candidates in ranked order; skip filers whose latest 13F has no holdings table.
  const candidates = await resolveManagerCikByName(managerQuery, env);
  let lastError: unknown = null;
  for (const cik of candidates.slice(0, 4)) {
    try {
      return await loadSec13FForCik(cik, { ...params, cik }, env);
    } catch (err) {
      lastError = err;
      if (!(err instanceof ApiError) || err.status !== 404) throw err;
    }
  }
  if (lastError instanceof ApiError) throw lastError;
  throw new ApiError(`No 13F-HR holdings found for manager "${managerQuery}".`, 404);
}
