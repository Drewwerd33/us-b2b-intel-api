import {
  ApiError,
  Env,
  HandlerResult,
  SecForm4ReportingOwnerDetail,
  SecForm4TransactionRecord,
} from '../types';
import { fetchWithRetry, padCik } from '../utils/http';
import { getAllBlocks, getPathText, getTagText, stripXmlNamespaces } from '../utils/xml';

export interface SecForm4TransactionsParams {
  cik?: string;
  accession?: string;
  xmlUrl?: string;
}

const TX_CODE_LABELS: Record<string, string> = {
  P: 'Open market or private purchase',
  S: 'Open market or private sale',
  A: 'Grant, award, or other acquisition',
  D: 'Disposition to the issuer',
  F: 'Payment of exercise price or tax liability by delivering/withholding securities',
  I: 'Discretionary transaction',
  M: 'Exercise or conversion of derivative security',
  C: 'Conversion of derivative security',
  E: 'Expiration of short derivative position',
  H: 'Expiration (or cancellation) of long derivative position with value received',
  O: 'Exercise of out-of-the-money derivative security',
  X: 'Exercise of in-the-money or at-the-money derivative security',
  G: 'Bona fide gift',
  L: 'Small acquisition',
  W: 'Acquisition or disposition by will or laws of descent and distribution',
  Z: 'Deposit into or withdrawal from voting trust',
  J: 'Other acquisition or disposition',
  K: 'Transaction in equity swap or similar instrument',
  U: 'Disposition pursuant to a tender of shares in a change of control',
  V: 'Transaction voluntarily reported earlier than required',
};

function parseBoolFlag(val: string | null): boolean {
  if (!val) return false;
  const v = val.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

function parseNum(val: string | null): number | null {
  if (!val) return null;
  const cleaned = val.replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export interface ParsedForm4Document {
  issuerCik: string;
  issuerName: string | null;
  issuerTicker: string | null;
  documentType: string | null;
  periodOfReport: string | null;
  is10b51Plan: boolean;
  reportingOwners: SecForm4ReportingOwnerDetail[];
  transactions: SecForm4TransactionRecord[];
  totalBuyUsd: number;
  totalSellUsd: number;
}

export function parseForm4Xml(
  rawXml: string,
  meta: { cik: string; accessionNumber: string; xmlUrl: string },
): ParsedForm4Document {
  const xml = stripXmlNamespaces(rawXml);
  const docType = getTagText(xml, 'documentType');
  const periodOfReport = getTagText(xml, 'periodOfReport');
  const is10b51Plan = parseBoolFlag(getTagText(xml, 'aff10b5One'));

  const issuerCikRaw = getPathText(xml, ['issuer', 'issuerCik']);
  const issuerCik = issuerCikRaw ? padCik(issuerCikRaw) : padCik(meta.cik);
  const issuerName = getPathText(xml, ['issuer', 'issuerName']);
  const issuerTicker = getPathText(xml, ['issuer', 'issuerTradingSymbol']);

  const ownerBlocks = getAllBlocks(xml, 'reportingOwner');
  const reportingOwners: SecForm4ReportingOwnerDetail[] = ownerBlocks.map((block) => {
    const rptCik = getPathText(block, ['reportingOwnerId', 'rptOwnerCik']);
    return {
      name: getPathText(block, ['reportingOwnerId', 'rptOwnerName']) ?? 'Unknown',
      cik: rptCik ? padCik(rptCik) : null,
      isDirector: parseBoolFlag(getPathText(block, ['reportingOwnerRelationship', 'isDirector'])),
      isOfficer: parseBoolFlag(getPathText(block, ['reportingOwnerRelationship', 'isOfficer'])),
      isTenPercentOwner: parseBoolFlag(
        getPathText(block, ['reportingOwnerRelationship', 'isTenPercentOwner']),
      ),
      officerTitle: getPathText(block, ['reportingOwnerRelationship', 'officerTitle']),
    };
  });

  const primaryOwner = reportingOwners[0] ?? {
    name: 'Unknown',
    cik: null,
    isDirector: false,
    isOfficer: false,
    isTenPercentOwner: false,
    officerTitle: null,
  };

  const transactions: SecForm4TransactionRecord[] = [];
  let totalBuyUsd = 0;
  let totalSellUsd = 0;

  const parseTxBlock = (block: string, isDerivative: boolean) => {
    const securityTitle =
      getPathText(block, ['securityTitle', 'value']) ?? getTagText(block, 'securityTitle') ?? 'Unknown Security';
    const transactionDate =
      getPathText(block, ['transactionDate', 'value']) ?? getTagText(block, 'transactionDate');
    const codeRaw = getPathText(block, ['transactionCoding', 'transactionCode']);
    const transactionCode = codeRaw ? codeRaw.trim().toUpperCase() : null;
    const transactionCodeLabel = transactionCode ? (TX_CODE_LABELS[transactionCode] ?? transactionCode) : null;

    const shares = parseNum(
      getPathText(block, ['transactionAmounts', 'transactionShares', 'value']) ??
        getPathText(block, ['underlyingSecurity', 'underlyingSecurityShares', 'value']),
    );
    const pricePerShare = parseNum(
      getPathText(block, ['transactionAmounts', 'transactionPricePerShare', 'value']) ??
        getPathText(block, ['conversionOrExercisePrice', 'value']),
    );
    const acquiredDisposedRaw = getPathText(block, [
      'transactionAmounts',
      'transactionAcquiredDisposedCode',
      'value',
    ]);
    const acquiredDisposed =
      acquiredDisposedRaw === 'A' || acquiredDisposedRaw === 'D' ? acquiredDisposedRaw : null;

    const totalValueUsd =
      shares !== null && pricePerShare !== null
        ? Math.round(shares * pricePerShare * 100) / 100
        : null;

    const sharesOwnedFollowing = parseNum(
      getPathText(block, ['postTransactionAmounts', 'sharesOwnedFollowingTransaction', 'value']),
    );
    const directOrIndirectRaw = getPathText(block, [
      'ownershipNature',
      'directOrIndirectOwnership',
      'value',
    ]);
    const directOrIndirect =
      directOrIndirectRaw === 'D' || directOrIndirectRaw === 'I' ? directOrIndirectRaw : null;

    if (totalValueUsd !== null) {
      if (transactionCode === 'P') totalBuyUsd += totalValueUsd;
      if (transactionCode === 'S') totalSellUsd += totalValueUsd;
    }

    transactions.push({
      accessionNumber: meta.accessionNumber,
      cik: issuerCik,
      issuerName,
      issuerTicker,
      documentType: docType,
      periodOfReport,
      is10b51Plan,
      reportingOwnerName: primaryOwner.name,
      reportingOwnerCik: primaryOwner.cik,
      officerTitle: primaryOwner.officerTitle,
      isDirector: primaryOwner.isDirector,
      isOfficer: primaryOwner.isOfficer,
      isTenPercentOwner: primaryOwner.isTenPercentOwner,
      isDerivative,
      securityTitle,
      transactionDate,
      transactionCode,
      transactionCodeLabel,
      acquiredDisposed,
      shares,
      pricePerShare,
      totalValueUsd,
      sharesOwnedFollowing,
      directOrIndirect,
      xmlUrl: meta.xmlUrl,
    });
  };

  for (const block of getAllBlocks(xml, 'nonDerivativeTransaction')) {
    parseTxBlock(block, false);
  }
  for (const block of getAllBlocks(xml, 'derivativeTransaction')) {
    parseTxBlock(block, true);
  }

  return {
    issuerCik,
    issuerName,
    issuerTicker,
    documentType: docType,
    periodOfReport,
    is10b51Plan,
    reportingOwners,
    transactions,
    totalBuyUsd: Math.round(totalBuyUsd * 100) / 100,
    totalSellUsd: Math.round(totalSellUsd * 100) / 100,
  };
}

interface EdgarIndexJson {
  directory?: {
    item?: Array<{ name?: string; type?: string }>;
  };
}

export async function resolveForm4XmlUrl(
  cik: string,
  accession: string,
  env: Env,
): Promise<string> {
  const cikNum = String(Number(cik) || cik.replace(/^0+/, '') || cik);
  const adshClean = accession.trim();
  const adshNoDashes = adshClean.replace(/-/g, '');
  const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDashes}/index.json`;

  const res = await fetchWithRetry(
    indexUrl,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 1 },
  );
  const json = (await res.json()) as EdgarIndexJson;
  const items = Array.isArray(json.directory?.item) ? json.directory!.item! : [];

  const xmlItem = items.find((i) => {
    const name = (i.name ?? '').trim();
    const lower = name.toLowerCase();
    return (
      lower.endsWith('.xml') &&
      lower !== 'filingsummary.xml' &&
      !lower.includes('xsl') &&
      !lower.startsWith('r') // skip XBRL R*.xml if any
    );
  }) ?? items.find((i) => {
    const lower = (i.name ?? '').toLowerCase();
    return lower.endsWith('.xml') && lower !== 'filingsummary.xml';
  });

  if (!xmlItem?.name) {
    throw new ApiError(`No Form 4 XML document found for CIK ${cik} accession ${accession}`, 404);
  }

  return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${adshNoDashes}/${xmlItem.name}`;
}

export async function fetchAndParseForm4(
  params: { cik: string; accession: string; xmlUrl?: string },
  env: Env,
): Promise<ParsedForm4Document> {
  const cik = params.cik.trim();
  const accession = params.accession.trim();
  let xmlUrl = params.xmlUrl?.trim() ?? '';

  if (!xmlUrl || !xmlUrl.toLowerCase().endsWith('.xml')) {
    xmlUrl = await resolveForm4XmlUrl(cik, accession, env);
  }

  const xmlRes = await fetchWithRetry(
    xmlUrl,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/xml, text/xml', timeoutMs: 15_000, retries: 1 },
  );
  const rawXml = await xmlRes.text();
  return parseForm4Xml(rawXml, { cik, accessionNumber: accession, xmlUrl });
}

export async function handleSecForm4Transactions(
  params: SecForm4TransactionsParams,
  env: Env,
): Promise<HandlerResult<SecForm4TransactionRecord>> {
  const cik = (params.cik ?? '').trim();
  const accession = (params.accession ?? '').trim();
  if (!cik || !accession) {
    throw new ApiError('Both "cik" and "accession" query parameters are required (e.g., ?cik=0001847367&accession=0002169876-26-000004)', 400);
  }
  if (!/^\d{1,10}$/.test(cik.replace(/^0+/, '') || '0')) {
    throw new ApiError('Invalid "cik" parameter: expected numeric SEC CIK', 400);
  }
  if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) && !/^\d{18}$/.test(accession)) {
    throw new ApiError('Invalid "accession" parameter: expected format 0000000000-00-000000', 400);
  }

  const parsed = await fetchAndParseForm4({ cik, accession, xmlUrl: params.xmlUrl }, env);
  return {
    source: 'sec-edgar-form-4-xml',
    data: parsed.transactions,
  };
}
