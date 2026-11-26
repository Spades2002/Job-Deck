export type Market = 'UK' | 'India';

export type JobStatus =
  | 'Discovered'
  | 'Saved'
  | 'Applied'
  | 'Interview'
  | 'Offer'
  | 'Rejected'
  | 'Dismissed';

export type SkillCategory = 'Tools & technical skills' | 'Qualifications' | 'Verbs & soft skills' | 'Other';

export interface SkillItem {
  id: string;
  name: string;
  category: SkillCategory;
}

export interface CvFileMeta {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string | null;
}

export interface EligibilityProfile {
  degreeClass: string; // e.g. '2:1', '1st', '2:2'
  percentage: string; // e.g. '78'
  cgpa: string; // e.g. '8.2'
  graduationDate: string; // YYYY-MM-DD or YYYY-MM
  finalYearOnlyEligible: boolean;
  earliestStartDate: string; // YYYY-MM-DD
}

export interface ProfileData {
  fullName: string;
  email: string;
  phone: string;
  locationUk: string;
  locationIndia: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  nationality: string;
  cvFile: CvFileMeta | null;
  cvExtractedText: string;
  educationLevel: string;
  jobTitles: string[];
  skills: SkillItem[];
  keywords: string[];
  eligibility: EligibilityProfile;
  coverLetterTemplate: string;
  updatedAt?: string;
}

export interface CityEntry {
  canonical: string;
  aliases: string[];
}

export interface AliasPair {
  id: string;
  from: string;
  to: string;
}

export interface ScoringWeights {
  /** Role relevance: how well the job's field matches the CV (added in scoring v2). */
  relevance?: number;
  skills: number;
  tfidf: number;
  level: number;
  location: number;
  bonus: number;
}

export interface SalaryThreshold {
  id: string;
  label: string;
  amountGbp: number;
  effectiveFrom: string;
  sourceNote: string;
}

export type FetchSourceId =
  | 'adzuna'
  | 'reed'
  | 'jooble'
  | 'ats_boards'
  | 'gradcracker'
  | 'brightnetwork'
  | 'jobspy';

export type SearchCountryScope = 'UK' | 'India' | 'Both';

export interface SavedSearchConfig {
  id: string;
  name: string;
  enabled: boolean;
  keywords: string;
  country: SearchCountryScope;
  locationText: string;
  radiusKm: number;
  maxAgeDays: number;
  sources: FetchSourceId[];
  createdAt?: string;
  updatedAt?: string;
}

export type AtsProvider = 'greenhouse' | 'lever' | 'ashby';

export interface AtsBoardConfig {
  id: string;
  provider: AtsProvider;
  slug: string;
  companyName: string;
  country: SearchCountryScope;
  enabled: boolean;
}

export type JobSpySite = 'linkedin' | 'indeed' | 'glassdoor';

export interface JobSpyConfig {
  enabled: boolean;
  sites: JobSpySite[];
  resultsWanted: number;
  hoursOld: number;
  delaySecondsBetweenRuns: number;
}

export type SearchDepth = 'fast' | 'balanced' | 'detailed' | 'custom';
export type WorkArrangement = 'remote' | 'hybrid' | 'onsite';
export type LocationScope = 'selected' | 'selected_remote' | 'remote_worldwide';
export type MatchStrictness = 'exact' | 'likely';

export interface SearchPlan {
  /** Which countries to search. */
  countries: Market[];
  terms: string[];
  depth: SearchDepth;
  /** Pages per term and source when depth is "custom" (1 to 5). */
  customPages: number;
  areaMode: 'map' | 'cities';
  center: { lat: number; lng: number; label: string; country: Market } | null;
  radiusMiles: number;
  cities: { UK: string[]; India: string[] };
  arrangements: WorkArrangement[];
  /** Plain-English priorities, turned into a small score bonus (no AI). */
  prioritiseText: string;
  sources: FetchSourceId[];
  locationScope: LocationScope;
  strictness: MatchStrictness;
  maxJobs: number;
  maxAgeDays: number;
}

export interface LlmSettings {
  /** Local AI through Ollama. Off by default; JobDeck works fully without it. */
  enabled: boolean;
  baseUrl: string;
  model: string;
  timeoutSeconds: number;
  /** How much the AI fit score counts towards the final score, as a percentage (0 to 100). */
  aiWeightPct: number;
  /** Most jobs scored by the AI at the end of one run, best rule-based scores first. */
  maxJobsToScore: number;
}

export interface AiJobAnalysis {
  summary: string;
  highlights: string[];
  offers: string[];
  wants: string[];
  missingOrUnclear: string[];
  /** The model's own opinion, shown beside the rule-based score and never replacing it. */
  fit: number | null;
  fitReason: string;
  model: string;
  createdAt: string;
}

export interface JobFetchSettings {
  llm?: LlmSettings;
  searchPlan?: SearchPlan;
  scheduleEnabled: boolean;
  scheduleIntervalHours: number;
  atsBoards: AtsBoardConfig[];
  jobspy: JobSpyConfig;
  snoozedSourcesUntil?: Partial<Record<FetchSourceId, string>>;
  snoozedHostsUntil?: Record<string, string>;
}

export interface AppSettings {
  exchangeRateGbpToInr: number;
  preferredCities: {
    UK: CityEntry[];
    India: CityEntry[];
  };
  aliases: AliasPair[];
  scoringWeights: ScoringWeights;
  topMatchThreshold: number;
  salaryThresholds: SalaryThreshold[];
  rememberedChallengeHosts: string[];
  browserPerHostDelaySeconds: number;
  browserMaxFetchesPerHour: number;
  fetchSettings: JobFetchSettings;
  updatedAt?: string;
}

export interface BrowserLogEntry {
  id: string;
  timestamp: string;
  event: string;
  host: string;
  outcome: 'info' | 'ok' | 'warning' | 'error';
  note: string;
}

export interface BrowserRuntimeStatus {
  browserEnabled: boolean;
  fetchesLastHour: number;
  maxFetchesPerHour: number;
  perHostDelaySeconds: number;
  activeSession: {
    token: string;
    host: string;
    reason: string;
    viewerPath: string;
    expiresAt: string;
  } | null;
  logs: BrowserLogEntry[];
}

export interface CheckedMissingTerm {
  term: string;
  category: SkillCategory;
  targetSection: string;
  checked: boolean;
}

export interface AlternateSourceLink {
  source: string;
  url: string;
}

export interface JobRecord {
  id: number;
  market: Market;
  title: string;
  company: string;
  location: string;
  url: string;
  source: string;
  otherSources: AlternateSourceLink[];
  postedAt: string;
  isNew: boolean;
  salaryRaw: string;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: 'GBP' | 'INR';
  salaryPeriod: 'annual' | 'monthly';
  socCode: string;
  socGoingRateGbp: number | null;
  closingDate: string;
  deadline: string;
  followUpDate: string;
  status: JobStatus;
  notes: string;
  manualBonus: number;
  description: string;
  checkedMissingTerms: CheckedMissingTerm[];
  selectedBulletIds: string[];
  coverLetterDraft: string;
  /** Local AI fit score (0 to 100) from the last run, or null when not scored. */
  aiFit?: number | null;
  aiFitReason?: string;
  /** True once a later run has replaced it in Top Matches; such jobs appear under Saved. */
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SourceAvailability {
  id: FetchSourceId;
  label: string;
  markets: string;
  configured: boolean;
  enabled: boolean;
  reason?: string;
  kind: 'api' | 'ats' | 'playwright' | 'jobspy';
}

export interface SourceRunLogEntry {
  id: number;
  runId: string;
  source: string;
  status:
    | 'ok'
    | 'warning'
    | 'error'
    | 'disabled'
    | 'skipped'
    | 'needs_verification'
    | 'waiting_for_verification';
  fetchedCount: number;
  newCount: number;
  duplicateCount: number;
  errorMessage: string;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
}

export interface FetchRunSourceProgress {
  source: FetchSourceId;
  label: string;
  status:
    | 'pending'
    | 'running'
    | 'ok'
    | 'warning'
    | 'error'
    | 'disabled'
    | 'skipped'
    | 'needs_verification'
    | 'waiting_for_verification';
  fetched: number;
  added: number;
  duplicates: number;
  message: string;
}

export interface FetchRunProgress {
  runId: string;
  running: boolean;
  triggeredBy: 'manual' | 'scheduled';
  startedAt: string;
  finishedAt: string | null;
  totalFetched: number;
  totalNew: number;
  totalDuplicates: number;
  runJobIds?: number[];
  /** Set while the local AI is scoring this run's jobs; the run only finishes after it. */
  aiScoring?: { done: number; total: number; failed: number; note: string } | null;
  sources: FetchRunSourceProgress[];
  verification: {
    source: FetchSourceId;
    searchId: string;
    host: string;
    reason: string;
    rule?: string;
    pageTitle?: string;
    sessionToken: string;
    viewerPath: string;
    expiresAt: string;
  } | null;
}

export interface SponsorMatchCandidate {
  organisationName: string;
  townCity: string;
  county: string;
  typeRating: string;
  route: string;
  score: number;
}

export type SponsorMatchStatus = 'Licensed sponsor' | 'Unsure' | 'Not found' | 'Register not uploaded';

export interface SponsorMatchResult {
  status: SponsorMatchStatus;
  candidates: SponsorMatchCandidate[];
}

export type WordingScanStatus =
  | 'Sponsors'
  | 'Does not sponsor'
  | 'Right to work required'
  | 'Not mentioned';

export interface WordingScanResult {
  status: WordingScanStatus;
  triggeringSentence: string;
  note: string;
}

export type SalaryCheckStatus = 'Meets' | 'Below' | 'Unknown';

export interface SalaryCheckResult {
  status: SalaryCheckStatus;
  annualSalaryGbp: number | null;
  applicableThresholdGbp: number;
  thresholdLabel: string;
  socGoingRateGbp: number | null;
  effectiveRequiredGbp: number;
  reason: string;
}

export type EligibilityStatus = 'Meets' | 'Does not meet' | 'Unclear';

export interface EligibilityRuleResult {
  rule: string;
  status: EligibilityStatus;
  triggeringSentence: string;
  detail: string;
}

export interface AtsTermAnalysis {
  term: string;
  normalized: string;
  count: number;
  required: boolean;
  inTitleOrReq: boolean;
  importanceScore: number;
  matchStatus: 'Found exactly' | 'Found as a variant' | 'Missing';
  matchedCvWording: string;
  category: SkillCategory;
  sourceSentence: string;
  suggestedSection: string;
}

export interface CvStructureIssue {
  check: string;
  status: 'Pass' | 'Warning';
  detail: string;
}

export interface ScoreBreakdown {
  total: number;
  relevanceScore?: number;
  relevanceMax?: number;
  relevanceReason?: string;
  sponsorshipNote?: string;
  aiNote?: string;
  skillsScore: number;
  skillsMax: number;
  tfidfScore: number;
  tfidfMax: number;
  levelScore: number;
  levelMax: number;
  levelReason: string;
  locationScore: number;
  locationMax: number;
  locationReason: string;
  bonusScore: number;
  bonusMax: number;
  matchedTerms: string[];
  missingTerms: string[];
}

export interface JobAnalysis {
  score: ScoreBreakdown;
  atsTerms: AtsTermAnalysis[];
  requiredCoveragePct: number;
  requiredFoundCount: number;
  requiredTotalCount: number;
  wordingScan: WordingScanResult;
  salaryCheck: SalaryCheckResult;
  eligibilityRules: EligibilityRuleResult[];
  cvStructureIssues: CvStructureIssue[];
}

export interface RankedBullet {
  id: string;
  section: string;
  parentLabel: string;
  text: string;
  relevanceScore: number;
  matchedKeywords: string[];
}

export interface AuthSessionResponse {
  authenticated: boolean;
  dbConfigured: boolean;
  demoMode: boolean;
  authMode: 'env' | 'claimed' | 'needs_setup';
  dbError?: string;
}
