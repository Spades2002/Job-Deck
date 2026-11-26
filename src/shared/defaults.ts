import type { AppSettings, FetchSourceId, LlmSettings, ProfileData, SavedSearchConfig, SearchPlan } from './types';

export const DEFAULT_COVER_LETTER_TEMPLATE = `{{fullName}}
{{phone}}
{{email}}

Dear Hiring Team at {{company}},

I am writing to express my interest in the {{role}} position ({{location}}). I am keen to apply my education and project experience to practical, technically demanding work. What particularly attracts me to this role is the opportunity to contribute to a team where reliable systems and thorough testing are valued. {{company}} provides an exciting environment in which to develop these skills.

My technical toolkit aligns closely with your requirements, including {{matchedSkills}}. I have developed this experience through internships, university projects and personal work, each of which required me to turn a technical requirement into a working, tested solution.

In particular, my previous work demonstrates relevant impact:

- {{topBullet}}

Across this work, I have learned to approach unfamiliar problems methodically and to adapt when initial solutions do not work as intended. Systematic testing, careful fault-finding and clear collaboration with colleagues have been central to every project I have completed. I am available to start from {{earliestStart}}, and I would welcome the opportunity to continue developing my practical knowledge through your graduate programme, while working towards professional engineering registration.

Thank you for considering my application. I would welcome the opportunity to discuss how my background could contribute to the work of {{company}}.

Yours faithfully,
{{fullName}}`;

export const DEFAULT_PROFILE: ProfileData = {
  fullName: '',
  email: '',
  phone: '',
  locationUk: '',
  locationIndia: '',
  linkedinUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  nationality: '',
  cvFile: null,
  cvExtractedText: '',
  educationLevel: '',
  jobTitles: [],
  skills: [],
  keywords: [],
  eligibility: {
    degreeClass: '',
    percentage: '',
    cgpa: '',
    graduationDate: '',
    finalYearOnlyEligible: false,
    earliestStartDate: '',
  },
  coverLetterTemplate: DEFAULT_COVER_LETTER_TEMPLATE,
};

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  enabled: false,
  baseUrl: 'http://host.docker.internal:11434',
  model: 'llama3.2:3b',
  timeoutSeconds: 120,
  aiWeightPct: 50,
  maxJobsToScore: 60,
};

export const DEFAULT_SEARCH_PLAN: SearchPlan = {
  countries: ['UK'],
  terms: ['Graduate Engineer'],
  depth: 'fast',
  customPages: 2,
  areaMode: 'cities',
  center: null,
  radiusMiles: 50,
  cities: { UK: ['London'], India: [] },
  arrangements: ['remote', 'hybrid', 'onsite'],
  prioritiseText: '',
  sources: ['adzuna', 'reed', 'jooble', 'ats_boards', 'gradcracker', 'brightnetwork'],
  locationScope: 'selected',
  strictness: 'exact',
  maxJobs: 300,
  maxAgeDays: 30,
};

export const DEFAULT_FETCH_SETTINGS: AppSettings['fetchSettings'] = {
  scheduleEnabled: true,
  scheduleIntervalHours: 6,
  atsBoards: [],
  jobspy: {
    enabled: false,
    sites: ['indeed', 'glassdoor'],
    resultsWanted: 8,
    hoursOld: 72,
    delaySecondsBetweenRuns: 180,
  },
  snoozedSourcesUntil: {},
  snoozedHostsUntil: {},
};

export const DEFAULT_SAVED_SEARCHES: SavedSearchConfig[] = [
  {
    id: 'search-uk-grad-robotics',
    name: 'UK Graduate Robotics, Control & Automation',
    enabled: true,
    keywords: 'graduate control engineer, robotics engineer, automation engineer',
    country: 'UK',
    locationText: 'London, United Kingdom',
    radiusKm: 50,
    maxAgeDays: 14,
    sources: ['adzuna', 'reed', 'jooble', 'ats_boards', 'gradcracker', 'brightnetwork'],
  },
  {
    id: 'search-uk-early-mechatronics',
    name: 'UK Early Careers Embedded & Mechatronics',
    enabled: true,
    keywords: 'graduate robotics, embedded systems engineer, mechatronics engineer',
    country: 'UK',
    locationText: 'United Kingdom',
    radiusKm: 80,
    maxAgeDays: 14,
    sources: ['adzuna', 'reed', 'jooble', 'ats_boards', 'gradcracker'],
  },
  {
    id: 'search-india-robotics-get',
    name: 'India Entry-Level Robotics & Control Engineering',
    enabled: true,
    keywords: 'robotics engineer, automation engineer, graduate engineer trainee, control engineer',
    country: 'India',
    locationText: 'Bengaluru, Chennai, Hyderabad, Pune, Mumbai',
    radiusKm: 40,
    maxAgeDays: 14,
    sources: ['adzuna', 'jooble', 'ats_boards'],
  },
];

export const FETCH_SOURCE_META: Record<
  FetchSourceId,
  { label: string; markets: string; kind: 'api' | 'ats' | 'playwright' | 'jobspy' }
> = {
  adzuna: { label: 'Adzuna', markets: 'UK & India', kind: 'api' },
  reed: { label: 'Reed', markets: 'UK', kind: 'api' },
  jooble: { label: 'Jooble', markets: 'UK & India', kind: 'api' },
  ats_boards: { label: 'Company ATS Boards', markets: 'UK & India', kind: 'ats' },
  gradcracker: { label: 'Gradcracker', markets: 'UK', kind: 'playwright' },
  brightnetwork: { label: 'BrightNetwork', markets: 'UK', kind: 'playwright' },
  jobspy: { label: 'JobSpy (LinkedIn / Indeed / Glassdoor)', markets: 'UK & India', kind: 'jobspy' },
};

export const DEFAULT_SETTINGS: AppSettings = {
  exchangeRateGbpToInr: 107.5,
  preferredCities: {
    UK: [
      { canonical: 'London', aliases: ['Greater London', 'Central London'] },
      { canonical: 'Manchester', aliases: ['Greater Manchester'] },
      { canonical: 'Cambridge', aliases: [] },
      { canonical: 'Bristol', aliases: [] },
      { canonical: 'Edinburgh', aliases: [] },
      { canonical: 'Oxford', aliases: [] },
      { canonical: 'Birmingham', aliases: [] },
      { canonical: 'Leeds', aliases: [] },
      { canonical: 'Remote', aliases: ['Hybrid', 'UK Remote'] },
    ],
    India: [
      { canonical: 'Bengaluru', aliases: ['Bangalore', 'BLR'] },
      { canonical: 'Gurugram', aliases: ['Gurgaon'] },
      { canonical: 'Hyderabad', aliases: ['HYD'] },
      { canonical: 'Mumbai', aliases: ['Bombay'] },
      { canonical: 'Pune', aliases: [] },
      { canonical: 'Chennai', aliases: ['Madras'] },
      { canonical: 'Noida', aliases: [] },
      { canonical: 'Delhi NCR', aliases: ['New Delhi', 'Delhi', 'NCR'] },
      { canonical: 'Remote', aliases: ['India Remote'] },
    ],
  },
  aliases: [
    { id: 'al-1', from: 'cv', to: 'resume' },
    { id: 'al-2', from: 'beng', to: 'b.e.' },
    { id: 'al-3', from: 'beng', to: 'b.tech' },
    { id: 'al-4', from: 'b.e.', to: 'b.tech' },
    { id: 'al-5', from: 'msc', to: 'm.sc' },
    { id: 'al-6', from: 'bsc', to: 'b.sc' },
    { id: 'al-7', from: 'js', to: 'javascript' },
    { id: 'al-8', from: 'ts', to: 'typescript' },
    { id: 'al-9', from: 'py', to: 'python' },
    { id: 'al-10', from: 'postgres', to: 'postgresql' },
    { id: 'al-11', from: 'k8s', to: 'kubernetes' },
    { id: 'al-12', from: 'ml', to: 'machine learning' },
  ],
  scoringWeights: {
    relevance: 30,
    skills: 28,
    tfidf: 10,
    level: 12,
    location: 15,
    bonus: 5,
  },
  topMatchThreshold: 75,
  salaryThresholds: [
    {
      id: 'thr-general',
      label: 'Skilled Worker General Threshold',
      amountGbp: 41700,
      effectiveFrom: '2025-07-22',
      sourceNote: 'UK Immigration Rules Appendix Skilled Worker — general threshold (verify on gov.uk)',
    },
  ],
  rememberedChallengeHosts: [],
  browserPerHostDelaySeconds: 5,
  browserMaxFetchesPerHour: 20,
  fetchSettings: DEFAULT_FETCH_SETTINGS,
};

export const JOB_SOURCES = [
  'Gradcracker',
  'BrightNetwork',
  'Adzuna',
  'Reed',
  'Jooble',
  'Greenhouse',
  'Lever',
  'Ashby',
  'JobSpy',
  'Naukri',
  'LinkedIn',
  'Indeed',
  'TargetJobs',
  'Wellfound',
  'Company Site',
  'Other',
];
