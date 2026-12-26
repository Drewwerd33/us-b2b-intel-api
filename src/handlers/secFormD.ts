import { Env, FormDRecord, HandlerResult, RelatedPerson } from '../types';
import {
  clampLimit,
  fetchWithRetry,
  padCik,
  parseOptionalBool,
  parseOptionalNumber,
  sleep,
} from '../utils/http';
import { getAllBlocks, getPathText, getTagText, stripXmlNamespaces } from '../utils/xml';

export interface SecFormDParams {
  q?: string;
  startDate?: string;
  endDate?: string;
  state?: string;
  minAmount?: number | string;
  limit?: number | string;
}

interface EftsHit {
  _id: string;
  _source?: {
    ciks?: string[];
    display_names?: string[];
    file_date?: string;
    biz_states?: string[];
    biz_locations?: string[];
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

const EFTS_BASE = 'https://efts.sec.gov/LATEST/search-index';
const XML_BATCH_SIZE = 3;
const BATCH_DELAY_MS = 150;

function formatDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parsePrimaryDocXml(
  rawXml: string,
  meta: {
    adsh: string;
    cikPadded: string;
    cikNumeric: string;
    fileDate: string;
    formType: string;
    xmlUrl: string;
  },
): FormDRecord {
  const xml = stripXmlNamespaces(rawXml);

  const entityName = getPathText(xml, ['primaryIssuer', 'entityName']) ?? '';
  const street1 = getPathText(xml, ['primaryIssuer', 'issuerAddress', 'street1']);
  const street2 = getPathText(xml, ['primaryIssuer', 'issuerAddress', 'street2']);
  const city = getPathText(xml, ['primaryIssuer', 'issuerAddress', 'city']);
  const state = getPathText(xml, ['primaryIssuer', 'issuerAddress', 'stateOrCountry']);
  const stateDescription = getPathText(xml, [
    'primaryIssuer',
    'issuerAddress',
    'stateOrCountryDescription',
  ]);
  const zipCode = getPathText(xml, ['primaryIssuer', 'issuerAddress', 'zipCode']);

  const relatedPersons: RelatedPerson[] = [];
  const relatedListBlocks = getAllBlocks(xml, 'relatedPersonsList');
  const personBlocks =
    relatedListBlocks.length > 0
      ? getAllBlocks(relatedListBlocks[0], 'relatedPersonInfo')
      : getAllBlocks(xml, 'relatedPersonInfo');

  for (const personXml of personBlocks) {
    const firstName = getPathText(personXml, ['relatedPersonName', 'firstName']) ?? '';
    const middleName = getPathText(personXml, ['relatedPersonName', 'middleName']);
    const lastName = getPathText(personXml, ['relatedPersonName', 'lastName']) ?? '';
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
    if (!fullName) continue;

    const relListBlock = getAllBlocks(personXml, 'relatedPersonRelationshipList')[0] ?? '';
    const relationships = getAllBlocks(relListBlock, 'relationship')
      .map((b) => getTagText(`<relationship>${b}</relationship>`, 'relationship'))
      .filter((r): r is string => Boolean(r));

    relatedPersons.push({
      firstName,
      middleName,
      lastName,
      fullName,
      relationships,
      city: getPathText(personXml, ['relatedPersonAddress', 'city']),
      state: getPathText(personXml, ['relatedPersonAddress', 'stateOrCountry']),
    });
  }

  const exemptionsBlock = getAllBlocks(xml, 'federalExemptionsExclusions')[0] ?? '';
  const federalExemptions = getAllBlocks(exemptionsBlock, 'item')
    .map((b) => getTagText(`<item>${b}</item>`, 'item'))
    .filter((v): v is string => Boolean(v));

  const totalOfferingRaw = getPathText(xml, [
    'offeringData',
    'offeringSalesAmounts',
    'totalOfferingAmount',
  ]);
  const totalSoldRaw = getPathText(xml, [
    'offeringData',
    'offeringSalesAmounts',
    'totalAmountSold',
  ]);
  const totalRemainingRaw = getPathText(xml, [
    'offeringData',
    'offeringSalesAmounts',
    'totalRemaining',
  ]);
  const minInvRaw = getPathText(xml, ['offeringData', 'minimumInvestmentAccepted']);
  const totalInvRaw = getPathText(xml, ['offeringData', 'investors', 'totalNumberAlreadyInvested']);
  const isAmendRaw = getPathText(xml, [
    'offeringData',
    'typeOfFiling',
    'newOrAmendment',
    'isAmendment',
  ]);

  const adshNoDash = meta.adsh.replace(/-/g, '');
  const filingUrl = `https://www.sec.gov/Archives/edgar/data/${meta.cikNumeric}/${adshNoDash}/${meta.adsh}-index.htm`;

  return {
    entityName,
    cik: getPathText(xml, ['primaryIssuer', 'cik']) ?? meta.cikPadded,
    accessionNumber: meta.adsh,
    formType: getTagText(xml, 'submissionType') ?? meta.formType,
    isAmendment: parseOptionalBool(isAmendRaw) ?? meta.formType.includes('/A'),
    filingDate: meta.fileDate,
    dateOfFirstSale: getPathText(xml, ['offeringData', 'typeOfFiling', 'dateOfFirstSale', 'value']),
    entityType: getPathText(xml, ['primaryIssuer', 'entityType']),
    yearOfIncorporation: getPathText(xml, ['primaryIssuer', 'yearOfInc', 'value']),
    jurisdictionOfInc: getPathText(xml, ['primaryIssuer', 'jurisdictionOfInc']),
    industryGroupType: getPathText(xml, ['offeringData', 'industryGroup', 'industryGroupType']),
    revenueRange: getPathText(xml, ['offeringData', 'issuerSize', 'revenueRange']),
    totalOfferingAmountRaw: totalOfferingRaw,
    totalOfferingAmountUsd: parseOptionalNumber(totalOfferingRaw),
    totalAmountSoldUsd: parseOptionalNumber(totalSoldRaw),
    totalRemainingUsd: parseOptionalNumber(totalRemainingRaw),
    minimumInvestmentUsd: parseOptionalNumber(minInvRaw),
    totalInvestors: parseOptionalNumber(totalInvRaw),
    hasNonAccreditedInvestors: parseOptionalBool(
      getPathText(xml, ['offeringData', 'investors', 'hasNonAccreditedInvestors']),
    ),
    federalExemptions,
    issuerAddress: {
      street1,
      street2,
      city,
      state,
      stateDescription,
      zipCode,
    },
    issuerCity: city,
    issuerState: state,
    issuerPhone: getPathText(xml, ['primaryIssuer', 'issuerPhoneNumber']),
    relatedPersons,
    signerName:
      getPathText(xml, ['offeringData', 'signatureBlock', 'signature', 'nameOfSigner']) ??
      getPathText(xml, ['offeringData', 'signatureBlock', 'signature', 'signatureName']),
    signerTitle: getPathText(xml, [
      'offeringData',
      'signatureBlock',
      'signature',
      'signatureTitle',
    ]),
    filingUrl,
    xmlUrl: meta.xmlUrl,
  };
}

export async function handleSecFormD(
  params: SecFormDParams,
  env: Env,
): Promise<HandlerResult<FormDRecord>> {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const startDate = (params.startDate ?? '').trim() || formatDateUtc(sevenDaysAgo);
  const endDate = (params.endDate ?? '').trim() || formatDateUtc(now);
  const query = (params.q ?? '').trim();
  const stateFilter = (params.state ?? '').trim().toUpperCase();
  const minAmountParsed = parseOptionalNumber(
    params.minAmount !== undefined ? String(params.minAmount) : undefined,
  );
  const minAmount = minAmountParsed !== null && minAmountParsed > 0 ? minAmountParsed : null;
  const limit = clampLimit(params.limit, 5, 25);

  const searchParams = new URLSearchParams({
    forms: 'D',
    dateRange: 'custom',
    startdt: startDate,
    enddt: endDate,
    from: '0',
  });
  if (query) {
    searchParams.set('q', query);
  }

  const searchUrl = `${EFTS_BASE}?${searchParams.toString()}`;
  const searchRes = await fetchWithRetry(
    searchUrl,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 20_000, retries: 2 },
  );
  const eftsData = (await searchRes.json()) as EftsResponse;
  const hits = eftsData.hits?.hits ?? [];

  // Deduplicate and apply fast EFTS state pre-filter before XML fetches.
  const seenAdsh = new Set<string>();
  const candidates: Array<{
    adsh: string;
    cikPadded: string;
    cikNumeric: string;
    fileDate: string;
    formType: string;
    xmlUrl: string;
  }> = [];

  // Cap XML subrequests so Workers stay safely below subrequest limits.
  const maxXmlFetches = Math.min(stateFilter || minAmount !== null ? 30 : limit * 2, 30);

  for (const hit of hits) {
    if (candidates.length >= maxXmlFetches) break;
    const src = hit._source ?? {};
    const adsh = src.adsh?.trim();
    const cikRaw = src.ciks?.[0]?.trim();
    if (!adsh || !cikRaw || seenAdsh.has(adsh)) continue;

    if (stateFilter && Array.isArray(src.biz_states) && src.biz_states.length > 0) {
      const hitStates = src.biz_states.map((s) => s.toUpperCase());
      if (!hitStates.includes(stateFilter)) continue;
    }

    const cikPadded = padCik(cikRaw);
    if (!cikPadded) continue;
    const cikNumeric = String(Number(cikPadded));
    const adshNoDash = adsh.replace(/-/g, '');
    seenAdsh.add(adsh);

    candidates.push({
      adsh,
      cikPadded,
      cikNumeric,
      fileDate: src.file_date ?? '',
      formType: src.form ?? 'D',
      xmlUrl: `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${adshNoDash}/primary_doc.xml`,
    });
  }

  const results: FormDRecord[] = [];

  for (let i = 0; i < candidates.length && results.length < limit; i += XML_BATCH_SIZE) {
    if (i > 0) {
      await sleep(BATCH_DELAY_MS);
    }

    const batch = candidates.slice(i, i + XML_BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (cand) => {
        const res = await fetchWithRetry(
          cand.xmlUrl,
          {},
          {
            userAgent: env.SEC_USER_AGENT,
            accept: 'application/xml,text/xml',
            timeoutMs: 15_000,
            retries: 1,
          },
        );
        const xmlText = await res.text();
        return parsePrimaryDocXml(xmlText, cand);
      }),
    );

    for (const item of settled) {
      if (results.length >= limit) break;
      if (item.status !== 'fulfilled') continue;

      const parsed = item.value;
      if (!parsed.entityName) continue;

      if (stateFilter) {
        const stCode = (parsed.issuerState ?? '').toUpperCase();
        const stDesc = (parsed.issuerAddress.stateDescription ?? '').toUpperCase();
        if (stCode !== stateFilter && !stDesc.includes(stateFilter)) continue;
      }

      if (minAmount !== null) {
        const effectiveAmount = Math.max(
          parsed.totalOfferingAmountUsd ?? 0,
          parsed.totalAmountSoldUsd ?? 0,
        );
        if (effectiveAmount < minAmount) continue;
      }

      results.push(parsed);
    }
  }

  return {
    source: 'sec-edgar-form-d',
    data: results,
  };
}
