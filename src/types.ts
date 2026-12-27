export interface Env {
  SEC_USER_AGENT: string;
  AUTH_ENABLED: string;
  X402_ENABLED: string;
  X402_NETWORK: string;
  X402_ASSET: string;
  X402_PRICE_USD: string;
  X402_PAY_TO: string;
  RATE_LIMIT_RPM: string;
  /** Optional secret set via `wrangler secret put RAPIDAPI_PROXY_SECRET` */
  RAPIDAPI_PROXY_SECRET?: string;
  /** Optional comma-separated list of API keys set via `wrangler secret put API_KEYS` */
  API_KEYS?: string;
}

export interface ApiSuccessResponse<T> {
  ok: true;
  source: string;
  count: number;
  latencyMs: number;
  data: T[];
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
  status: number;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface RelatedPerson {
  firstName: string;
  middleName: string | null;
  lastName: string;
  fullName: string;
  relationships: string[];
  city: string | null;
  state: string | null;
}

export interface IssuerAddress {
  street1: string | null;
  street2: string | null;
  city: string | null;
  state: string | null;
  stateDescription: string | null;
  zipCode: string | null;
}

export interface FormDRecord {
  entityName: string;
  cik: string;
  accessionNumber: string;
  formType: string;
  isAmendment: boolean;
  filingDate: string;
  dateOfFirstSale: string | null;
  entityType: string | null;
  yearOfIncorporation: string | null;
  jurisdictionOfInc: string | null;
  industryGroupType: string | null;
  revenueRange: string | null;
  totalOfferingAmountRaw: string | null;
  totalOfferingAmountUsd: number | null;
  totalAmountSoldUsd: number | null;
  totalRemainingUsd: number | null;
  minimumInvestmentUsd: number | null;
  totalInvestors: number | null;
  hasNonAccreditedInvestors: boolean | null;
  federalExemptions: string[];
  issuerAddress: IssuerAddress;
  issuerCity: string | null;
  issuerState: string | null;
  issuerPhone: string | null;
  relatedPersons: RelatedPerson[];
  signerName: string | null;
  signerTitle: string | null;
  filingUrl: string;
  xmlUrl: string;
}

export interface Sec8KRecord {
  companyName: string;
  tickers: string[];
  cik: string;
  accessionNumber: string;
  formType: string;
  filingDate: string;
  periodOfReport: string | null;
  items: string[];
  itemDescriptions: string[];
  sic: string | null;
  stateOfIncorp: string | null;
  filingUrl: string;
}

export interface Sec13FHoldingRecord {
  nameOfIssuer: string;
  titleOfClass: string | null;
  cusip: string;
  valueUsd: number;
  valueUsdThousands: number;
  shares: number;
  shareType: string | null;
  putCall: string | null;
  investmentDiscretion: string | null;
  votingSole: number;
  votingShared: number;
  votingNone: number;
  filingDate: string;
  periodOfReport: string | null;
  managerName: string;
  cik: string;
  accessionNumber: string;
  filingUrl: string;
}

export type AwardGroup = 'contracts' | 'grants' | 'idvs' | 'loans';

export interface UsaSpendingAwardRecord {
  awardId: string;
  generatedInternalId: string;
  recipientName: string;
  recipientUei: string | null;
  awardAmount: number;
  totalOutlays: number;
  awardingAgency: string;
  awardingSubAgency: string | null;
  awardType: string;
  description: string;
  startDate: string | null;
  endDate: string | null;
  placeOfPerformanceState: string | null;
  placeOfPerformanceCountry: string | null;
  naicsCode: string | null;
  pscCode: string | null;
  awardUrl: string;
}

export type AtsProvider = 'greenhouse' | 'lever' | 'ashby';

export interface AtsJobRecord {
  jobId: string;
  ats: AtsProvider;
  company: string;
  title: string;
  department: string | null;
  team: string | null;
  location: string | null;
  workplaceType: 'remote' | 'hybrid' | 'onsite' | 'unspecified';
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  compensationSummary: string | null;
  applyUrl: string;
  postedAt: string | null;
  descriptionExcerpt: string;
}

export interface HandlerResult<T> {
  source: string;
  data: T[];
}

export type FdaRecallCategory = 'drug' | 'device' | 'food';

export interface FdaRecallRecord {
  recallNumber: string;
  eventId: string;
  category: FdaRecallCategory;
  classification: string | null;
  status: string | null;
  recallingFirm: string;
  city: string | null;
  state: string | null;
  country: string | null;
  productDescription: string;
  reasonForRecall: string;
  voluntaryMandated: string | null;
  distributionPattern: string | null;
  recallInitiationDate: string | null;
  reportDate: string | null;
  codeInfo: string | null;
}

export interface FederalRegisterDocumentRecord {
  documentNumber: string;
  title: string;
  type: string;
  publicationDate: string;
  agencies: string[];
  abstract: string | null;
  citation: string | null;
  docketIds: string[];
  cfrReferences: string[];
  significant: boolean | null;
  htmlUrl: string;
  pdfUrl: string | null;
}

export interface ClinicalTrialRecord {
  nctId: string;
  title: string;
  officialTitle: string | null;
  sponsor: string | null;
  sponsorClass: string | null;
  phases: string[];
  phase: string | null;
  status: string | null;
  studyType: string | null;
  enrollment: number | null;
  enrollmentType: string | null;
  startDate: string | null;
  completionDate: string | null;
  primaryCompletionDate: string | null;
  conditions: string[];
  url: string;
}

export interface SecForm4ReportingOwnerDetail {
  name: string;
  cik: string | null;
  isDirector: boolean;
  isOfficer: boolean;
  isTenPercentOwner: boolean;
  officerTitle: string | null;
}

export interface SecForm4TransactionRecord {
  accessionNumber: string;
  cik: string;
  issuerName: string | null;
  issuerTicker: string | null;
  documentType: string | null;
  periodOfReport: string | null;
  is10b51Plan: boolean;
  reportingOwnerName: string;
  reportingOwnerCik: string | null;
  officerTitle: string | null;
  isDirector: boolean;
  isOfficer: boolean;
  isTenPercentOwner: boolean;
  isDerivative: boolean;
  securityTitle: string;
  transactionDate: string | null;
  transactionCode: string | null;
  transactionCodeLabel: string | null;
  acquiredDisposed: 'A' | 'D' | null;
  shares: number | null;
  pricePerShare: number | null;
  totalValueUsd: number | null;
  sharesOwnedFollowing: number | null;
  directOrIndirect: 'D' | 'I' | null;
  xmlUrl: string;
}

export interface SecInsiderTradeRecord {
  filingDate: string;
  entityName: string;
  issuerName: string;
  issuerCik: string;
  cik: string;
  tickers: string[];
  reportingOwners: Array<{ name: string; cik: string | null }>;
  formType: string;
  accessionNumber: string;
  periodOfReport: string | null;
  sic: string | null;
  edgarUrl: string;
  filingIndexUrl: string;
  transactions?: SecForm4TransactionRecord[];
  totalBuyUsd?: number;
  totalSellUsd?: number;
}
