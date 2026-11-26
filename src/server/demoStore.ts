import crypto from 'crypto';
import {
  classifySponsorCandidates,
  extractProfileFromCvText,
  normalizeCompanyName,
} from '../shared/analysis';
import {
  DEFAULT_COVER_LETTER_TEMPLATE,
  DEFAULT_FETCH_SETTINGS,
  DEFAULT_SAVED_SEARCHES,
  DEFAULT_SETTINGS,
} from '../shared/defaults';
import type {
  AppSettings,
  FetchSourceId,
  JobRecord,
  ProfileData,
  SavedSearchConfig,
  SourceRunLogEntry,
  SponsorMatchResult,
} from '../shared/types';
import type { ParsedCvUpload } from './cvParser';
import { normalizeFetchSettings } from './db';
import type { FetchedAdapterJob } from './fetchers/types';

export interface DemoSponsorRow {
  organisationName: string;
  normalizedName: string;
  townCity: string;
  county: string;
  typeRating: string;
  route: string;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isoDateDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function buildMinimalSamplePdf(textLine: string): Buffer {
  const escaped = textLine.replace(/([()\\])/g, '\\$1');
  const stream = `BT\n/F1 11 Tf\n50 760 Td\n(${escaped}) Tj\nET\n`;
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

const SAMPLE_CV_TEXT = `Alex Example
+44 7700 900123 | alex.example@example.com | London, United Kingdom

EDUCATION
Example University — MSc in Robotics and Artificial Intelligence (2025 - 2026)
Sample Institute of Technology — BEng in Robotics, Mechatronics and Control Engineering (2:1)

EXPERIENCE & PROJECTS
Robotics & Control Engineering Intern
- Built and validated ROS 2 navigation and PID control pipelines in Python and C++, reducing trajectory tracking error by 28% in Gazebo and hardware trials.
- Implemented automated sensor fusion and HIL fault-finding test scripts for IMU and LiDAR streams using Docker and pytest.
- Designed embedded STM32 firmware interfaces over CAN and UART with deterministic timing checks.

SKILLS
Python, C++, ROS 2, Gazebo, Docker, Linux, Git, MATLAB, Simulink, OpenCV, Control Systems, Embedded Systems, Testing, SLAM`;

const initialDemoCvBuffer = buildMinimalSamplePdf(
  'Alex Example - Demo Sample CV (Upload your own PDF or DOCX on the Profile page)'
);

const DEMO_PROFILE: ProfileData = {
  fullName: 'Alex Example',
  email: 'alex.example@example.com',
  phone: '+44 7700 900123',
  locationUk: 'London, United Kingdom',
  locationIndia: 'Bengaluru, India',
  linkedinUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  nationality: 'Indian',
  cvFile: {
    filename: 'Sample_CV.pdf',
    mimeType: 'application/pdf',
    sizeBytes: initialDemoCvBuffer.length,
    uploadedAt: new Date().toISOString(),
  },
  cvExtractedText: SAMPLE_CV_TEXT,
  educationLevel: 'MSc in Robotics and Artificial Intelligence',
  jobTitles: ['Robotics & Control Engineering Intern'],
  skills: [
    { id: 'sk-1', name: 'Python', category: 'Tools & technical skills' },
    { id: 'sk-2', name: 'C++', category: 'Tools & technical skills' },
    { id: 'sk-3', name: 'ROS 2', category: 'Tools & technical skills' },
    { id: 'sk-4', name: 'Gazebo', category: 'Tools & technical skills' },
    { id: 'sk-5', name: 'Docker', category: 'Tools & technical skills' },
    { id: 'sk-6', name: 'Linux', category: 'Tools & technical skills' },
    { id: 'sk-7', name: 'Git', category: 'Tools & technical skills' },
    { id: 'sk-8', name: 'MATLAB', category: 'Tools & technical skills' },
    { id: 'sk-9', name: 'Simulink', category: 'Tools & technical skills' },
    { id: 'sk-10', name: 'OpenCV', category: 'Tools & technical skills' },
    { id: 'sk-11', name: 'Control Systems', category: 'Tools & technical skills' },
    { id: 'sk-12', name: 'STM32', category: 'Tools & technical skills' },
    { id: 'sk-13', name: 'MSc Robotics and Artificial Intelligence', category: 'Qualifications' },
    { id: 'sk-14', name: '2:1 BEng Robotics', category: 'Qualifications' },
  ],
  keywords: ['robotics', 'control', 'testing', 'simulation', 'embedded', 'sensor fusion', 'slam'],
  eligibility: {
    degreeClass: '2:1',
    percentage: '78',
    cgpa: '8.2',
    graduationDate: isoDateDaysFromNow(-45),
    finalYearOnlyEligible: false,
    earliestStartDate: isoDateDaysFromNow(14),
  },
  coverLetterTemplate: DEFAULT_COVER_LETTER_TEMPLATE,
  updatedAt: new Date().toISOString(),
};

const nowIso = new Date().toISOString();

const DEMO_JOBS: JobRecord[] = [
  {
    id: 1,
    market: 'UK',
    title: 'Graduate Robotics & Control Engineer',
    company: 'Wayve Technologies Ltd',
    location: 'London, United Kingdom (Hybrid)',
    url: '',
    source: 'Gradcracker',
    otherSources: [],
    postedAt: isoDateDaysFromNow(-2),
    isNew: false,
    salaryRaw: '£42,000 - £48,000 per annum',
    salaryMin: 42000,
    salaryMax: 48000,
    salaryCurrency: 'GBP',
    salaryPeriod: 'annual',
    socCode: '2126',
    socGoingRateGbp: 39200,
    closingDate: isoDateDaysFromNow(18),
    deadline: isoDateDaysFromNow(18),
    followUpDate: '',
    status: 'Saved',
    notes: 'Demo UK role showing Skilled Worker salary comparison, wording scan, and ATS match.',
    manualBonus: 2,
    description: `Graduate Robotics & Control Engineer — London, UK (Hybrid)
Salary: £42,000 - £48,000 per annum

About the role:
Join our Early Careers robotics cohort developing control systems, simulation pipelines, and vehicle software validation.

Requirements:
- On track for or holding at least a 2:1 honours degree (BEng or MSc) in Robotics, Mechatronics, Computer Science or related STEM field.
- Hands-on experience with Python, C++, ROS 2, and Linux.
- Familiarity with Gazebo simulation, Docker, Git, and automated testing.
- Strong problem-solving and fault-finding skills in cross-functional teams.

Sponsorship & Right to Work:
Visa sponsorship is available for eligible Skilled Worker candidates where required.`,
    checkedMissingTerms: [],
    selectedBulletIds: [],
    coverLetterDraft: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
  {
    id: 2,
    market: 'India',
    title: 'Robotics Software Engineer (0-2 Years)',
    company: 'GreyOrange India Private Limited',
    location: 'Bengaluru, India',
    url: '',
    source: 'LinkedIn',
    otherSources: [],
    postedAt: isoDateDaysFromNow(-4),
    isNew: false,
    salaryRaw: '14 LPA CTC',
    salaryMin: 1400000,
    salaryMax: 1400000,
    salaryCurrency: 'INR',
    salaryPeriod: 'annual',
    socCode: '',
    socGoingRateGbp: null,
    closingDate: isoDateDaysFromNow(25),
    deadline: isoDateDaysFromNow(25),
    followUpDate: '',
    status: 'Applied',
    notes: 'Demo India role showcasing INR LPA parsing, Bengaluru city matching, and B.Tech/CGPA eligibility.',
    manualBonus: 1,
    description: `Robotics Software Engineer — Bengaluru, India (0 to 2 years / Freshers & 2025-2026 Graduates)
Compensation: 14 LPA CTC

Responsibilities:
- Design and maintain autonomous navigation and control workflows using C++, Python, and ROS 2.
- Build Gazebo test scenarios and containerized integration tests using Docker and Linux.

Qualifications:
- B.Tech / B.E. / BEng or MSc in Robotics or Engineering with CGPA 7.5+ (or 70 percent equivalent).
- Proficiency in Python, C++, Git, and MATLAB.
- Exposure to OpenCV or SLAM is a plus.`,
    checkedMissingTerms: [],
    selectedBulletIds: [],
    coverLetterDraft: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

interface DemoState {
  claimedPasswordHash: string | null;
  sessionSalt: string;
  settings: AppSettings;
  profile: ProfileData;
  cvFileBuffer: Buffer | null;
  jobs: JobRecord[];
  nextJobId: number;
  savedSearches: SavedSearchConfig[];
  sourceLogs: SourceRunLogEntry[];
  nextLogId: number;
  sponsors: DemoSponsorRow[];
  sponsorMeta: {
    totalCount: number;
    filename: string;
    uploadedAt: string | null;
  };
}

const demoState: DemoState = {
  claimedPasswordHash: null,
  sessionSalt: crypto.randomBytes(24).toString('hex'),
  settings: { ...clone(DEFAULT_SETTINGS), updatedAt: nowIso },
  profile: clone(DEMO_PROFILE),
  cvFileBuffer: initialDemoCvBuffer,
  jobs: clone(DEMO_JOBS),
  nextJobId: 3,
  savedSearches: clone(DEFAULT_SAVED_SEARCHES),
  sourceLogs: [],
  nextLogId: 1,
  sponsors: [],
  sponsorMeta: {
    totalCount: 0,
    filename: '',
    uploadedAt: null,
  },
};

export function getDemoAuthSettings(): {
  claimedPasswordHash: string | null;
  sessionSalt: string;
} {
  return {
    claimedPasswordHash: demoState.claimedPasswordHash,
    sessionSalt: demoState.sessionSalt,
  };
}

export function claimDemoPassword(hash: string): boolean {
  if (demoState.claimedPasswordHash !== null) return false;
  demoState.claimedPasswordHash = hash;
  return true;
}

export function getDemoSettings(): AppSettings {
  const copy = clone(demoState.settings);
  copy.fetchSettings = normalizeFetchSettings(copy.fetchSettings);
  return copy;
}

export function saveDemoSettings(body: Record<string, unknown>): AppSettings {
  const perHostDelay = Math.max(5, Number(body.browserPerHostDelaySeconds) || 5);
  const maxPerHour = Math.max(1, Number(body.browserMaxFetchesPerHour) || 20);
  const rememberedHosts = Array.isArray(body.rememberedChallengeHosts)
    ? body.rememberedChallengeHosts.map((h: unknown) => String(h).trim().toLowerCase()).filter(Boolean)
    : demoState.settings.rememberedChallengeHosts;

  const incomingFetch = (body.fetchSettings && typeof body.fetchSettings === 'object'
    ? body.fetchSettings
    : demoState.settings.fetchSettings) as AppSettings['fetchSettings'];

  const rawThreshold = body.topMatchThreshold;
  const topMatchThreshold =
    rawThreshold !== undefined && rawThreshold !== null && Number.isFinite(Number(rawThreshold))
      ? Math.max(0, Math.min(100, Math.round(Number(rawThreshold))))
      : demoState.settings.topMatchThreshold;

  demoState.settings = {
    exchangeRateGbpToInr: Number(body.exchangeRateGbpToInr) || 107.5,
    preferredCities: (body.preferredCities as AppSettings['preferredCities']) || demoState.settings.preferredCities,
    aliases: (body.aliases as AppSettings['aliases']) || demoState.settings.aliases,
    scoringWeights: (body.scoringWeights as AppSettings['scoringWeights']) || demoState.settings.scoringWeights,
    topMatchThreshold,
    salaryThresholds: (body.salaryThresholds as AppSettings['salaryThresholds']) || demoState.settings.salaryThresholds,
    rememberedChallengeHosts: Array.from(new Set(rememberedHosts)),
    browserPerHostDelaySeconds: perHostDelay,
    browserMaxFetchesPerHour: maxPerHour,
    fetchSettings: normalizeFetchSettings(incomingFetch),
    updatedAt: new Date().toISOString(),
  };

  return clone(demoState.settings);
}

export function updateDemoSnooze(params: {
  source?: FetchSourceId;
  host?: string;
  untilIso: string | null;
}): AppSettings {
  const nextFetch = normalizeFetchSettings(demoState.settings.fetchSettings);
  const nextSources = { ...(nextFetch.snoozedSourcesUntil || {}) };
  const nextHosts = { ...(nextFetch.snoozedHostsUntil || {}) };

  if (params.source) {
    if (params.untilIso) nextSources[params.source] = params.untilIso;
    else delete nextSources[params.source];
  }
  if (params.host) {
    const cleanHost = params.host.trim().toLowerCase();
    if (cleanHost) {
      if (params.untilIso) nextHosts[cleanHost] = params.untilIso;
      else delete nextHosts[cleanHost];
    }
  }

  nextFetch.snoozedSourcesUntil = nextSources;
  nextFetch.snoozedHostsUntil = nextHosts;
  demoState.settings.fetchSettings = nextFetch;
  demoState.settings.updatedAt = new Date().toISOString();
  return clone(demoState.settings);
}

export function addDemoRememberedHost(host: string): string[] {
  const normalized = host.trim().toLowerCase();
  if (normalized && !demoState.settings.rememberedChallengeHosts.includes(normalized)) {
    demoState.settings.rememberedChallengeHosts.push(normalized);
    demoState.settings.updatedAt = new Date().toISOString();
  }
  return [...demoState.settings.rememberedChallengeHosts];
}

export function saveDemoProfile(body: Record<string, unknown>): ProfileData {
  demoState.profile = {
    fullName: String(body.fullName || ''),
    email: String(body.email || ''),
    phone: String(body.phone || ''),
    locationUk: String(body.locationUk || ''),
    locationIndia: String(body.locationIndia || ''),
    linkedinUrl: String(body.linkedinUrl || ''),
    githubUrl: String(body.githubUrl || ''),
    portfolioUrl: String(body.portfolioUrl || ''),
    nationality: String(body.nationality || ''),
    // Never overwrite uploaded original CV metadata or raw bytes from profile text edits
    cvFile: demoState.profile.cvFile,
    cvExtractedText: demoState.profile.cvExtractedText,
    educationLevel: String(body.educationLevel || ''),
    jobTitles: Array.isArray(body.jobTitles)
      ? body.jobTitles.map((x) => String(x).trim()).filter(Boolean)
      : [],
    skills: (Array.isArray(body.skills) ? body.skills : []) as ProfileData['skills'],
    keywords: Array.isArray(body.keywords)
      ? body.keywords.map((x) => String(x).trim()).filter(Boolean)
      : [],
    eligibility: (body.eligibility || demoState.profile.eligibility) as ProfileData['eligibility'],
    coverLetterTemplate: String(body.coverLetterTemplate || ''),
    updatedAt: new Date().toISOString(),
  };
  return clone(demoState.profile);
}

export function saveDemoUploadedCv(
  parsed: ParsedCvUpload,
  extracted: ReturnType<typeof extractProfileFromCvText>
): ProfileData {
  const uploadedAt = new Date().toISOString();
  demoState.cvFileBuffer = Buffer.from(parsed.buffer);
  const prev = demoState.profile;
  demoState.profile = {
    ...prev,
    fullName: extracted.fullName || prev.fullName,
    email: extracted.email || prev.email,
    phone: extracted.phone || prev.phone,
    locationUk: extracted.locationUk || prev.locationUk,
    locationIndia: extracted.locationIndia || prev.locationIndia,
    linkedinUrl: extracted.linkedinUrl || prev.linkedinUrl,
    githubUrl: extracted.githubUrl || prev.githubUrl,
    portfolioUrl: extracted.portfolioUrl || prev.portfolioUrl,
    cvFile: {
      filename: parsed.filename,
      mimeType: parsed.mimeType,
      sizeBytes: parsed.sizeBytes,
      uploadedAt,
    },
    cvExtractedText: parsed.extractedText,
    educationLevel: extracted.educationLevel || prev.educationLevel,
    jobTitles: extracted.jobTitles,
    skills: extracted.skills,
    keywords: extracted.keywords,
    eligibility: {
      ...prev.eligibility,
      degreeClass: extracted.eligibilityUpdates.degreeClass || prev.eligibility.degreeClass,
      percentage: extracted.eligibilityUpdates.percentage || prev.eligibility.percentage,
      cgpa: extracted.eligibilityUpdates.cgpa || prev.eligibility.cgpa,
    },
    updatedAt: uploadedAt,
  };
  return clone(demoState.profile);
}

export function getDemoUploadedCv(): {
  filename: string;
  mimeType: string;
  buffer: Buffer;
} | null {
  if (!demoState.profile.cvFile || !demoState.cvFileBuffer) return null;
  return {
    filename: demoState.profile.cvFile.filename,
    mimeType: demoState.profile.cvFile.mimeType,
    buffer: demoState.cvFileBuffer,
  };
}

export function matchDemoCompanies(
  companies: string[]
): Record<string, SponsorMatchResult> {
  const totalCount = demoState.sponsorMeta.totalCount;
  const results: Record<string, SponsorMatchResult> = {};

  if (totalCount === 0) {
    for (const c of companies) {
      results[c] = { status: 'Register not uploaded', candidates: [] };
    }
    return results;
  }

  const uniqueCompanies = Array.from(new Set(companies.map((c) => c.trim()).filter(Boolean)));
  for (const company of uniqueCompanies) {
    const norm = normalizeCompanyName(company);
    if (!norm) {
      results[company] = { status: 'Not found', candidates: [] };
      continue;
    }

    const tokens = norm.split(' ').filter((t) => t.length >= 3);
    const primaryToken = tokens.sort((a, b) => b.length - a.length)[0] || norm;
    const prefix = norm.slice(0, 4);

    const candidates = demoState.sponsors
      .filter(
        (r) =>
          r.normalizedName === norm ||
          r.normalizedName.includes(primaryToken) ||
          r.normalizedName.startsWith(prefix)
      )
      .slice(0, 120);

    results[company] = classifySponsorCandidates(company, candidates, totalCount);
  }

  return results;
}

export function getDemoBootstrap() {
  const sortedJobs = [...demoState.jobs].sort((a, b) => {
    const tDiff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    return tDiff !== 0 ? tDiff : b.id - a.id;
  });
  const ukCompanies = sortedJobs.filter((j) => j.market === 'UK').map((j) => j.company);
  return {
    demoMode: true,
    settings: clone(demoState.settings),
    profile: clone(demoState.profile),
    jobs: clone(sortedJobs),
    savedSearches: clone(demoState.savedSearches),
    sourceLogs: clone(demoState.sourceLogs),
    sponsorMeta: clone(demoState.sponsorMeta),
    sponsorMatches: matchDemoCompanies(ukCompanies),
  };
}

export function getDemoSavedSearches(): SavedSearchConfig[] {
  return clone(demoState.savedSearches);
}

export function saveDemoSearch(item: SavedSearchConfig): SavedSearchConfig {
  const idx = demoState.savedSearches.findIndex((s) => s.id === item.id);
  const now = new Date().toISOString();
  const next: SavedSearchConfig = {
    ...clone(item),
    updatedAt: now,
    createdAt: idx >= 0 ? demoState.savedSearches[idx].createdAt : now,
  };
  if (idx >= 0) demoState.savedSearches[idx] = next;
  else demoState.savedSearches.push(next);
  return clone(next);
}

export function deleteDemoSearch(id: string): boolean {
  const before = demoState.savedSearches.length;
  demoState.savedSearches = demoState.savedSearches.filter((s) => s.id !== id);
  return demoState.savedSearches.length !== before;
}

export function addDemoSourceLog(
  entry: Omit<SourceRunLogEntry, 'id'>
): SourceRunLogEntry {
  const rec: SourceRunLogEntry = {
    ...clone(entry),
    id: demoState.nextLogId++,
  };
  demoState.sourceLogs.unshift(rec);
  if (demoState.sourceLogs.length > 100) demoState.sourceLogs.length = 100;
  return clone(rec);
}

export function getDemoSourceLogs(): SourceRunLogEntry[] {
  return clone(demoState.sourceLogs);
}

export function getDemoJobs(): JobRecord[] {
  return clone(demoState.jobs);
}

export function createDemoJob(
  d: Omit<JobRecord, 'id' | 'createdAt' | 'updatedAt' | 'otherSources' | 'postedAt' | 'isNew'> &
    Partial<Pick<JobRecord, 'otherSources' | 'postedAt' | 'isNew'>>
): JobRecord {
  const ts = new Date().toISOString();
  const job: JobRecord = {
    ...clone(d),
    otherSources: clone(d.otherSources || []),
    postedAt: d.postedAt || '',
    isNew: Boolean(d.isNew),
    id: demoState.nextJobId++,
    createdAt: ts,
    updatedAt: ts,
  };
  demoState.jobs.unshift(job);
  return clone(job);
}

export function updateDemoJob(
  id: number,
  patch: Partial<Omit<JobRecord, 'id' | 'createdAt' | 'updatedAt'>>
): JobRecord | null {
  const idx = demoState.jobs.findIndex((j) => j.id === id);
  if (idx === -1) return null;
  const updated: JobRecord = {
    ...demoState.jobs[idx],
    ...clone(patch),
    id,
    updatedAt: new Date().toISOString(),
  };
  demoState.jobs[idx] = updated;
  return clone(updated);
}

export function setDemoJobAi(id: number, fit: number | null, reason: string): void {
  const idx = demoState.jobs.findIndex((j) => j.id === id);
  if (idx === -1) return;
  demoState.jobs[idx] = { ...demoState.jobs[idx], aiFit: fit, aiFitReason: reason };
}

/** Moves untouched jobs that were not part of the latest run out of Top Matches and into Saved. */
export function archiveDemoJobsExcept(keepIds: number[]): number {
  const keep = new Set(keepIds);
  let n = 0;
  demoState.jobs = demoState.jobs.map((j) => {
    if (keep.has(j.id)) return j.archived ? { ...j, archived: false } : j;
    if (!j.archived && j.status === 'Discovered') {
      n++;
      return { ...j, archived: true };
    }
    return j;
  });
  return n;
}

export function markDemoJobViewed(id: number): JobRecord | null {
  const idx = demoState.jobs.findIndex((j) => j.id === id);
  if (idx === -1) return null;
  if (!demoState.jobs[idx].isNew) return clone(demoState.jobs[idx]);
  demoState.jobs[idx] = { ...demoState.jobs[idx], isNew: false };
  return clone(demoState.jobs[idx]);
}

export function deleteDemoJob(id: number): boolean {
  const prevLen = demoState.jobs.length;
  demoState.jobs = demoState.jobs.filter((j) => j.id !== id);
  return demoState.jobs.length !== prevLen;
}

export function upsertDemoFetchedJobs(
  items: FetchedAdapterJob[],
  helpers: {
    buildDedupeKey: (company: string, title: string, location: string) => string;
    canonicalUrl: (u: string) => string;
    parseSalary: (raw: string, market: 'UK' | 'India') => {
      min: number | null;
      max: number | null;
      currency: 'GBP' | 'INR';
      period: 'annual' | 'monthly';
    };
  }
): { added: number; duplicates: number; jobIds: number[] } {
  let added = 0;
  let duplicates = 0;
  const jobIds: number[] = [];
  const ts = new Date().toISOString();

  for (const item of items) {
    const normUrl = helpers.canonicalUrl(item.url);
    const dedupeKey = helpers.buildDedupeKey(item.company, item.title, item.location);

    const existingIdx = demoState.jobs.findIndex((j) => {
      const existingUrl = helpers.canonicalUrl(j.url);
      if (normUrl && existingUrl && existingUrl === normUrl) return true;
      const existingKey = helpers.buildDedupeKey(j.company, j.title, j.location);
      return Boolean(dedupeKey && existingKey === dedupeKey);
    });

    if (existingIdx >= 0) {
      duplicates++;
      const ex = demoState.jobs[existingIdx];
      jobIds.push(ex.id);
      if (ex.archived) demoState.jobs[existingIdx] = { ...ex, archived: false };
      const existingUrls = new Set([
        helpers.canonicalUrl(ex.url),
        ...(ex.otherSources || []).map((o) => helpers.canonicalUrl(o.url)),
      ]);
      if (normUrl && !existingUrls.has(normUrl)) {
        const nextOther = [...(ex.otherSources || []), { source: item.sourceName, url: item.url }];
        demoState.jobs[existingIdx] = { ...ex, otherSources: nextOther };
      }
      continue;
    }

    const parsedSal = helpers.parseSalary(item.salaryRaw || item.description, item.country);
    const sMin = item.salaryMin ?? parsedSal.min;
    const sMax = item.salaryMax ?? parsedSal.max;

    const job: JobRecord = {
      id: demoState.nextJobId++,
      market: item.country,
      title: item.title.slice(0, 200),
      company: item.company.slice(0, 200),
      location: item.location.slice(0, 200),
      url: item.url.slice(0, 2000),
      source: item.sourceName,
      otherSources: [],
      postedAt: item.postedDate || ts,
      isNew: true,
      salaryRaw: item.salaryRaw.slice(0, 200),
      salaryMin: sMin,
      salaryMax: sMax,
      salaryCurrency: item.salaryCurrency || parsedSal.currency,
      salaryPeriod: parsedSal.period,
      socCode: '',
      socGoingRateGbp: null,
      closingDate: '',
      deadline: '',
      followUpDate: '',
      status: 'Discovered',
      notes: '',
      manualBonus: 0,
      description: item.description.slice(0, 90000),
      checkedMissingTerms: [],
      selectedBulletIds: [],
      coverLetterDraft: '',
      aiFit: null,
      aiFitReason: '',
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    };
    demoState.jobs.unshift(job);
    jobIds.push(job.id);
    added++;
  }

  return { added, duplicates, jobIds: Array.from(new Set(jobIds)) };
}

export function uploadDemoSponsorsChunk(
  mode: 'replace' | 'append',
  filename: string,
  rows: DemoSponsorRow[]
): number {
  if (mode === 'replace') {
    demoState.sponsors = [];
  }
  if (rows.length > 0) {
    demoState.sponsors.push(...rows);
  }
  demoState.sponsorMeta = {
    totalCount: demoState.sponsors.length,
    filename,
    uploadedAt: new Date().toISOString(),
  };
  return demoState.sponsorMeta.totalCount;
}

export function searchDemoSponsors(q: string) {
  const trimmed = q.trim().toLowerCase();
  if (!trimmed) return [];
  const norm = normalizeCompanyName(q);
  return demoState.sponsors
    .filter(
      (r) =>
        r.organisationName.toLowerCase().includes(trimmed) ||
        r.normalizedName.includes(norm || trimmed)
    )
    .sort((a, b) => a.organisationName.length - b.organisationName.length)
    .slice(0, 50)
    .map((r) => ({
      organisationName: r.organisationName,
      townCity: r.townCity,
      county: r.county,
      typeRating: r.typeRating,
      route: r.route,
    }));
}

export function clearDemoSponsors(): void {
  demoState.sponsors = [];
  demoState.sponsorMeta = {
    totalCount: 0,
    filename: '',
    uploadedAt: null,
  };
}
