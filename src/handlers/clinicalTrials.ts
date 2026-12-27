import { ApiError, ClinicalTrialRecord, Env, HandlerResult } from '../types';
import { clampLimit, fetchWithRetry } from '../utils/http';

export interface ClinicalTrialsParams {
  q?: string;
  condition?: string;
  sponsor?: string;
  status?: string;
  phase?: string;
  limit?: number | string;
}

interface CtStudy {
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string; officialTitle?: string };
    statusModule?: {
      overallStatus?: string;
      startDateStruct?: { date?: string };
      completionDateStruct?: { date?: string };
      primaryCompletionDateStruct?: { date?: string };
    };
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string; class?: string } };
    conditionsModule?: { conditions?: string[] };
    designModule?: { studyType?: string; phases?: string[]; enrollmentInfo?: { count?: number; type?: string } };
  };
}

interface CtResponse {
  studies?: CtStudy[];
  nextPageToken?: string;
  totalCount?: number;
}

const CT_BASE = 'https://clinicaltrials.gov/api/v2/studies';

export const CT_STATUSES = [
  'RECRUITING',
  'NOT_YET_RECRUITING',
  'ACTIVE_NOT_RECRUITING',
  'COMPLETED',
  'ENROLLING_BY_INVITATION',
  'SUSPENDED',
  'TERMINATED',
  'WITHDRAWN',
  'AVAILABLE',
  'NO_LONGER_AVAILABLE',
  'TEMPORARILY_NOT_AVAILABLE',
  'APPROVED_FOR_MARKETING',
  'WITHHELD',
  'UNKNOWN',
] as const;

/** Maps user phase input to the ClinicalTrials.gov aggFilters phase code. */
const PHASE_CODES: Record<string, string> = {
  '0': '0',
  EARLY1: '0',
  EARLY_PHASE1: '0',
  EARLYPHASE1: '0',
  '1': '1',
  PHASE1: '1',
  '2': '2',
  PHASE2: '2',
  '3': '3',
  PHASE3: '3',
  '4': '4',
  PHASE4: '4',
  NA: 'na',
  'N/A': 'na',
};

function normalizeStudy(study: CtStudy): ClinicalTrialRecord | null {
  const ps = study.protocolSection;
  const nctId = ps?.identificationModule?.nctId?.trim();
  if (!ps || !nctId) return null;
  const phases = Array.isArray(ps.designModule?.phases) ? ps.designModule!.phases!.filter(Boolean) : [];
  const enrollment = ps.designModule?.enrollmentInfo?.count;
  return {
    nctId,
    title: (ps.identificationModule?.briefTitle ?? ps.identificationModule?.officialTitle ?? '').trim(),
    officialTitle: ps.identificationModule?.officialTitle?.trim() || null,
    sponsor: ps.sponsorCollaboratorsModule?.leadSponsor?.name?.trim() || null,
    sponsorClass: ps.sponsorCollaboratorsModule?.leadSponsor?.class?.trim() || null,
    phases,
    phase: phases.length > 0 ? phases.join(' / ') : null,
    status: ps.statusModule?.overallStatus?.trim() || null,
    studyType: ps.designModule?.studyType?.trim() || null,
    enrollment: typeof enrollment === 'number' ? enrollment : null,
    enrollmentType: ps.designModule?.enrollmentInfo?.type?.trim() || null,
    startDate: ps.statusModule?.startDateStruct?.date?.trim() || null,
    completionDate: ps.statusModule?.completionDateStruct?.date?.trim() || null,
    primaryCompletionDate: ps.statusModule?.primaryCompletionDateStruct?.date?.trim() || null,
    conditions: Array.isArray(ps.conditionsModule?.conditions)
      ? ps.conditionsModule!.conditions!.map((c) => c.trim()).filter(Boolean)
      : [],
    url: `https://clinicaltrials.gov/study/${encodeURIComponent(nctId)}`,
  };
}

export async function handleClinicalTrials(
  params: ClinicalTrialsParams,
  env: Env,
): Promise<HandlerResult<ClinicalTrialRecord>> {
  const limit = clampLimit(params.limit, 10, 50);
  const sp = new URLSearchParams();
  sp.set('pageSize', String(limit));
  sp.set('sort', 'LastUpdatePostDate:desc');
  sp.set(
    'fields',
    'NCTId,BriefTitle,OfficialTitle,LeadSponsorName,LeadSponsorClass,Phase,OverallStatus,StudyType,EnrollmentCount,EnrollmentType,StartDate,CompletionDate,PrimaryCompletionDate,Condition',
  );

  const q = (params.q ?? '').trim();
  const condition = (params.condition ?? '').trim();
  if (q) sp.set('query.term', q);
  if (condition) sp.set('query.cond', condition);
  const sponsor = (params.sponsor ?? '').trim();
  if (sponsor) sp.set('query.spons', sponsor);

  const statuses = (params.status ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase().replace(/[\s-]+/g, '_'))
    .filter(Boolean);
  for (const s of statuses) {
    if (!(CT_STATUSES as readonly string[]).includes(s)) {
      throw new ApiError(`Invalid status "${s}". Expected one of: ${CT_STATUSES.join(', ')}.`, 400);
    }
  }
  if (statuses.length > 0) sp.set('filter.overallStatus', statuses.join(','));

  const phaseCodes: string[] = [];
  for (const raw of (params.phase ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const key = raw.toUpperCase().replace(/[\s-]+/g, '_');
    const code = PHASE_CODES[key] ?? PHASE_CODES[key.replace(/^PHASE_/, 'PHASE')];
    if (!code) {
      throw new ApiError(
        `Invalid phase "${raw}". Expected one of: EARLY_PHASE1, PHASE1, PHASE2, PHASE3, PHASE4, NA (or 0-4).`,
        400,
      );
    }
    if (!phaseCodes.includes(code)) phaseCodes.push(code);
  }
  if (phaseCodes.length > 0) sp.set('aggFilters', `phase:${phaseCodes.join(' ')}`);

  const res = await fetchWithRetry(
    `${CT_BASE}?${sp.toString()}`,
    {},
    { userAgent: env.SEC_USER_AGENT, accept: 'application/json', timeoutMs: 15_000, retries: 2 },
  );
  const payload = (await res.json()) as CtResponse;
  const studies = Array.isArray(payload.studies) ? payload.studies : [];
  const data: ClinicalTrialRecord[] = [];
  for (const s of studies) {
    if (data.length >= limit) break;
    const rec = normalizeStudy(s);
    if (rec) data.push(rec);
  }
  return { source: 'clinicaltrials-gov-v2', data };
}
