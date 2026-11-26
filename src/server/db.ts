import { Pool } from 'pg';
import crypto from 'crypto';
import {
  DEFAULT_FETCH_SETTINGS,
  DEFAULT_LLM_SETTINGS,
  DEFAULT_PROFILE,
  DEFAULT_SAVED_SEARCHES,
  DEFAULT_SEARCH_PLAN,
  DEFAULT_SETTINGS,
} from '../shared/defaults';
import type {
  AppSettings,
  FetchSourceId,
  JobFetchSettings,
  JobRecord,
  LlmSettings,
  ProfileData,
  SavedSearchConfig,
  SearchPlan,
  SourceRunLogEntry,
} from '../shared/types';

let pool: Pool | null = null;
let schemaPromise: Promise<void> | null = null;

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function getPool(): Pool {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!pool) {
    const connStr = process.env.DATABASE_URL!.trim();
    const needsSsl =
      connStr.includes('sslmode=require') ||
      connStr.includes('neon.tech') ||
      connStr.includes('supabase.co') ||
      connStr.includes('vercel-storage.com') ||
      process.env.NODE_ENV === 'production';

    pool = new Pool({
      connectionString: connStr,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: needsSsl && !connStr.includes('localhost') && !connStr.includes('127.0.0.1')
        ? { rejectUnauthorized: false }
        : undefined,
    });
  }
  return pool;
}

export async function ensureDb(): Promise<Pool> {
  const p = getPool();
  if (!schemaPromise) {
    schemaPromise = initializeSchema(p).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
  return p;
}

export const PROFILE_PUBLIC_COLUMNS = `
  id, full_name, email, phone, location_uk, location_india,
  linkedin_url, github_url, portfolio_url, nationality,
  cv_file_name, cv_mime_type, cv_file_size, cv_uploaded_at, cv_extracted_text,
  education_level, job_titles, skills, keywords, eligibility, cover_letter_template, updated_at
`;

async function initializeSchema(p: Pool): Promise<void> {
  await p.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      claimed_password_hash TEXT,
      session_salt TEXT NOT NULL,
      exchange_rate_gbp_to_inr DOUBLE PRECISION NOT NULL DEFAULT 107.5,
      preferred_cities JSONB NOT NULL,
      aliases JSONB NOT NULL,
      scoring_weights JSONB NOT NULL,
      top_match_threshold INTEGER NOT NULL DEFAULT 75,
      salary_thresholds JSONB NOT NULL,
      remembered_challenge_hosts JSONB NOT NULL DEFAULT '[]'::jsonb,
      browser_per_host_delay_seconds INTEGER NOT NULL DEFAULT 5,
      browser_max_fetches_per_hour INTEGER NOT NULL DEFAULT 20,
      fetch_settings JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS top_match_threshold INTEGER NOT NULL DEFAULT 75;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS remembered_challenge_hosts JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS browser_per_host_delay_seconds INTEGER NOT NULL DEFAULT 5;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS browser_max_fetches_per_hour INTEGER NOT NULL DEFAULT 20;
    ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS fetch_settings JSONB;
    ALTER TABLE app_settings DROP COLUMN IF EXISTS visa_warning_days;
    ALTER TABLE app_settings DROP COLUMN IF EXISTS important_dates;

    CREATE TABLE IF NOT EXISTS profile (
      id INTEGER PRIMARY KEY DEFAULT 1,
      full_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      location_uk TEXT NOT NULL DEFAULT '',
      location_india TEXT NOT NULL DEFAULT '',
      linkedin_url TEXT NOT NULL DEFAULT '',
      github_url TEXT NOT NULL DEFAULT '',
      portfolio_url TEXT NOT NULL DEFAULT '',
      nationality TEXT NOT NULL DEFAULT 'Indian',
      cv_file_name TEXT NOT NULL DEFAULT '',
      cv_mime_type TEXT NOT NULL DEFAULT '',
      cv_file_size INTEGER NOT NULL DEFAULT 0,
      cv_file_data BYTEA,
      cv_uploaded_at TIMESTAMPTZ,
      cv_extracted_text TEXT NOT NULL DEFAULT '',
      education_level TEXT NOT NULL DEFAULT '',
      job_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
      skills JSONB NOT NULL DEFAULT '[]'::jsonb,
      keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
      eligibility JSONB NOT NULL,
      cover_letter_template TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE profile DROP COLUMN IF EXISTS visa_status;
    ALTER TABLE profile DROP COLUMN IF EXISTS date_of_birth;
    ALTER TABLE profile DROP COLUMN IF EXISTS photo_data_url;
    ALTER TABLE profile DROP COLUMN IF EXISTS summary;
    ALTER TABLE profile DROP COLUMN IF EXISTS education;
    ALTER TABLE profile DROP COLUMN IF EXISTS experience;
    ALTER TABLE profile DROP COLUMN IF EXISTS projects;
    ALTER TABLE profile DROP COLUMN IF EXISTS certifications;
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_file_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_mime_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_file_size INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_file_data BYTEA;
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_uploaded_at TIMESTAMPTZ;
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS cv_extracted_text TEXT NOT NULL DEFAULT '';
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS education_level TEXT NOT NULL DEFAULT '';
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS job_titles JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE profile ADD COLUMN IF NOT EXISTS keywords JSONB NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS sponsors (
      id SERIAL PRIMARY KEY,
      organisation_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      town_city TEXT NOT NULL DEFAULT '',
      county TEXT NOT NULL DEFAULT '',
      type_rating TEXT NOT NULL DEFAULT '',
      route TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_sponsors_normalized ON sponsors (normalized_name);
    CREATE INDEX IF NOT EXISTS idx_sponsors_org_lower ON sponsors (lower(organisation_name));

    CREATE TABLE IF NOT EXISTS sponsor_meta (
      id INTEGER PRIMARY KEY DEFAULT 1,
      total_count INTEGER NOT NULL DEFAULT 0,
      filename TEXT NOT NULL DEFAULT '',
      uploaded_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id SERIAL PRIMARY KEY,
      market TEXT NOT NULL DEFAULT 'UK',
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'Manual',
      other_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
      posted_at TEXT NOT NULL DEFAULT '',
      is_new BOOLEAN NOT NULL DEFAULT FALSE,
      dedupe_key TEXT NOT NULL DEFAULT '',
      salary_raw TEXT NOT NULL DEFAULT '',
      salary_min DOUBLE PRECISION,
      salary_max DOUBLE PRECISION,
      salary_currency TEXT NOT NULL DEFAULT 'GBP',
      salary_period TEXT NOT NULL DEFAULT 'annual',
      soc_code TEXT NOT NULL DEFAULT '',
      soc_going_rate_gbp DOUBLE PRECISION,
      closing_date TEXT NOT NULL DEFAULT '',
      deadline TEXT NOT NULL DEFAULT '',
      follow_up_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Saved',
      notes TEXT NOT NULL DEFAULT '',
      manual_bonus DOUBLE PRECISION NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      checked_missing_terms JSONB NOT NULL DEFAULT '[]'::jsonb,
      selected_bullet_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      cover_letter_draft TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS other_sources JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS posted_at TEXT NOT NULL DEFAULT '';
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS is_new BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS dedupe_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS ai_fit INTEGER;
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS ai_fit_reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE jobs ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE INDEX IF NOT EXISTS idx_jobs_dedupe_key ON jobs (dedupe_key);
    CREATE INDEX IF NOT EXISTS idx_jobs_url ON jobs (url);

    CREATE TABLE IF NOT EXISTS saved_searches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      keywords TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'UK',
      location_text TEXT NOT NULL DEFAULT '',
      radius_km INTEGER NOT NULL DEFAULT 50,
      max_age_days INTEGER NOT NULL DEFAULT 14,
      sources JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS job_ai_analysis (
      job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
      model TEXT NOT NULL DEFAULT '',
      analysis JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS source_logs (
      id SERIAL PRIMARY KEY,
      run_id TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      fetched_count INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_source_logs_finished ON source_logs (finished_at DESC, id DESC);
  `);

  const salt = crypto.randomBytes(24).toString('hex');
  await p.query(
    `INSERT INTO app_settings (
      id, session_salt, exchange_rate_gbp_to_inr, preferred_cities, aliases,
      scoring_weights, top_match_threshold, salary_thresholds,
      remembered_challenge_hosts, browser_per_host_delay_seconds, browser_max_fetches_per_hour,
      fetch_settings
    ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9::jsonb, $10, $11, $12::jsonb)
    ON CONFLICT (id) DO NOTHING`,
    [
      1,
      salt,
      DEFAULT_SETTINGS.exchangeRateGbpToInr,
      JSON.stringify(DEFAULT_SETTINGS.preferredCities),
      JSON.stringify(DEFAULT_SETTINGS.aliases),
      JSON.stringify(DEFAULT_SETTINGS.scoringWeights),
      DEFAULT_SETTINGS.topMatchThreshold,
      JSON.stringify(DEFAULT_SETTINGS.salaryThresholds),
      JSON.stringify(DEFAULT_SETTINGS.rememberedChallengeHosts),
      DEFAULT_SETTINGS.browserPerHostDelaySeconds,
      DEFAULT_SETTINGS.browserMaxFetchesPerHour,
      JSON.stringify(DEFAULT_FETCH_SETTINGS),
    ]
  );

  await p.query(
    `INSERT INTO profile (
      id, full_name, email, phone, location_uk, location_india,
      linkedin_url, github_url, portfolio_url, nationality,
      education_level, job_titles, skills, keywords, eligibility, cover_letter_template
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10,
      $11, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16
    )
    ON CONFLICT (id) DO NOTHING`,
    [
      1,
      DEFAULT_PROFILE.fullName,
      DEFAULT_PROFILE.email,
      DEFAULT_PROFILE.phone,
      DEFAULT_PROFILE.locationUk,
      DEFAULT_PROFILE.locationIndia,
      DEFAULT_PROFILE.linkedinUrl,
      DEFAULT_PROFILE.githubUrl,
      DEFAULT_PROFILE.portfolioUrl,
      DEFAULT_PROFILE.nationality,
      DEFAULT_PROFILE.educationLevel,
      JSON.stringify(DEFAULT_PROFILE.jobTitles),
      JSON.stringify(DEFAULT_PROFILE.skills),
      JSON.stringify(DEFAULT_PROFILE.keywords),
      JSON.stringify(DEFAULT_PROFILE.eligibility),
      DEFAULT_PROFILE.coverLetterTemplate,
    ]
  );

  await p.query(
    `INSERT INTO sponsor_meta (id, total_count, filename, uploaded_at)
     VALUES (1, 0, '', NULL)
     ON CONFLICT (id) DO NOTHING`
  );

  const searchCountRes = await p.query('SELECT COUNT(*)::int AS cnt FROM saved_searches');
  if (Number(searchCountRes.rows[0]?.cnt || 0) === 0) {
    for (const s of DEFAULT_SAVED_SEARCHES) {
      await p.query(
        `INSERT INTO saved_searches (id, name, enabled, keywords, country, location_text, radius_km, max_age_days, sources)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          s.id,
          s.name,
          s.enabled,
          s.keywords,
          s.country,
          s.locationText,
          s.radiusKm,
          s.maxAgeDays,
          JSON.stringify(s.sources),
        ]
      );
    }
  }
}

export function getMidnightTonightIso(now = new Date()): string {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  ).toISOString();
}

export function normalizeSnoozeMap<K extends string>(
  raw: unknown,
  allowedKeys?: readonly K[]
): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const nowMs = Date.now();
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().toLowerCase();
    if (!key) continue;
    if (allowedKeys && !allowedKeys.includes(key as K)) continue;
    const ts = Date.parse(String(v || ''));
    if (Number.isFinite(ts) && ts > nowMs) {
      out[key] = new Date(ts).toISOString();
    }
  }
  return out;
}

const VALID_FETCH_SOURCE_IDS: readonly FetchSourceId[] = [
  'adzuna',
  'reed',
  'jooble',
  'ats_boards',
  'gradcracker',
  'brightnetwork',
  'jobspy',
];

export function normalizeSearchPlan(raw: unknown): SearchPlan {
  const d = DEFAULT_SEARCH_PLAN;
  if (!raw || typeof raw !== 'object') return JSON.parse(JSON.stringify(d)) as SearchPlan;
  const o = raw as Partial<SearchPlan>;
  const strList = (v: unknown, max: number): string[] =>
    Array.isArray(v)
      ? Array.from(new Set(v.map((x) => String(x).trim()).filter(Boolean))).slice(0, max)
      : [];
  const center =
    o.center && typeof o.center === 'object' && Number.isFinite(Number(o.center.lat)) && Number.isFinite(Number(o.center.lng))
      ? {
          lat: Number(o.center.lat),
          lng: Number(o.center.lng),
          label: String(o.center.label || '').trim() || 'United Kingdom',
          country: (o.center.country === 'India' ? 'India' : 'UK') as 'UK' | 'India',
        }
      : null;
  const validSources = (Array.isArray(o.sources) ? o.sources : d.sources).filter((x): x is FetchSourceId =>
    VALID_FETCH_SOURCE_IDS.includes(x as FetchSourceId)
  );
  const arrangements = (Array.isArray(o.arrangements) ? o.arrangements : d.arrangements).filter(
    (x): x is 'remote' | 'hybrid' | 'onsite' => ['remote', 'hybrid', 'onsite'].includes(String(x))
  );
  const countries = (Array.isArray(o.countries) ? o.countries : d.countries).filter((x): x is 'UK' | 'India' => x === 'UK' || x === 'India');
  return {
    countries: countries.length > 0 ? Array.from(new Set(countries)) : [...d.countries],
    terms: strList(o.terms, 12).length > 0 ? strList(o.terms, 12) : [...d.terms],
    depth: ['fast', 'balanced', 'detailed', 'custom'].includes(String(o.depth)) ? (o.depth as SearchPlan['depth']) : d.depth,
    customPages: Math.max(1, Math.min(5, Math.round(Number(o.customPages)) || d.customPages)),
    areaMode: o.areaMode === 'map' ? 'map' : 'cities',
    center,
    radiusMiles: Math.max(5, Math.min(300, Math.round(Number(o.radiusMiles)) || d.radiusMiles)),
    cities: {
      UK: strList(o.cities?.UK, 8),
      India: strList(o.cities?.India, 8),
    },
    arrangements: arrangements.length > 0 ? arrangements : [...d.arrangements],
    prioritiseText: String(o.prioritiseText || '').slice(0, 600),
    sources: validSources,
    locationScope: ['selected', 'selected_remote', 'remote_worldwide'].includes(String(o.locationScope))
      ? (o.locationScope as SearchPlan['locationScope'])
      : d.locationScope,
    strictness: o.strictness === 'likely' ? 'likely' : 'exact',
    maxJobs: Math.max(10, Math.min(2000, Math.round(Number(o.maxJobs)) || d.maxJobs)),
    maxAgeDays: Math.max(1, Math.min(120, Math.round(Number(o.maxAgeDays)) || d.maxAgeDays)),
  };
}

export function normalizeFetchSettings(raw: unknown): JobFetchSettings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<JobFetchSettings>;
  const rawJobSpy = (obj.jobspy && typeof obj.jobspy === 'object'
    ? obj.jobspy
    : {}) as Partial<JobFetchSettings['jobspy']>;
  const rawLlm = (obj.llm && typeof obj.llm === 'object' ? obj.llm : {}) as Partial<LlmSettings>;
  const baseUrl = String(rawLlm.baseUrl || '').trim().replace(/\/+$/, '');
  return {
    llm: {
      enabled: rawLlm.enabled === true,
      baseUrl: /^https?:\/\//i.test(baseUrl) ? baseUrl : DEFAULT_LLM_SETTINGS.baseUrl,
      model: String(rawLlm.model || '').trim().slice(0, 120) || DEFAULT_LLM_SETTINGS.model,
      timeoutSeconds: Math.max(10, Math.min(600, Math.round(Number(rawLlm.timeoutSeconds)) || DEFAULT_LLM_SETTINGS.timeoutSeconds)),
      aiWeightPct: Number.isFinite(Number(rawLlm.aiWeightPct))
        ? Math.max(0, Math.min(100, Math.round(Number(rawLlm.aiWeightPct))))
        : DEFAULT_LLM_SETTINGS.aiWeightPct,
      maxJobsToScore: Math.max(5, Math.min(300, Math.round(Number(rawLlm.maxJobsToScore)) || DEFAULT_LLM_SETTINGS.maxJobsToScore)),
    },
    searchPlan: normalizeSearchPlan(obj.searchPlan),
    scheduleEnabled:
      typeof obj.scheduleEnabled === 'boolean'
        ? obj.scheduleEnabled
        : DEFAULT_FETCH_SETTINGS.scheduleEnabled,
    scheduleIntervalHours: Math.max(
      1,
      Math.min(168, Number(obj.scheduleIntervalHours) || DEFAULT_FETCH_SETTINGS.scheduleIntervalHours)
    ),
    atsBoards: Array.isArray(obj.atsBoards) ? obj.atsBoards : [],
    jobspy: {
      enabled: Boolean(rawJobSpy.enabled), // strictly defaults to false
      sites:
        Array.isArray(rawJobSpy.sites) && rawJobSpy.sites.length > 0
          ? rawJobSpy.sites.filter((x): x is 'linkedin' | 'indeed' | 'glassdoor' =>
              ['linkedin', 'indeed', 'glassdoor'].includes(String(x))
            )
          : [...DEFAULT_FETCH_SETTINGS.jobspy.sites],
      resultsWanted: Math.max(
        1,
        Math.min(25, Number(rawJobSpy.resultsWanted) || DEFAULT_FETCH_SETTINGS.jobspy.resultsWanted)
      ),
      hoursOld: Math.max(
        1,
        Math.min(720, Number(rawJobSpy.hoursOld) || DEFAULT_FETCH_SETTINGS.jobspy.hoursOld)
      ),
      delaySecondsBetweenRuns: Math.max(
        30,
        Math.min(3600, Number(rawJobSpy.delaySecondsBetweenRuns) || DEFAULT_FETCH_SETTINGS.jobspy.delaySecondsBetweenRuns)
      ),
    },
    snoozedSourcesUntil: normalizeSnoozeMap(
      obj.snoozedSourcesUntil,
      VALID_FETCH_SOURCE_IDS
    ) as Partial<Record<FetchSourceId, string>>,
    snoozedHostsUntil: normalizeSnoozeMap(obj.snoozedHostsUntil),
  };
}

export async function updateDbSnooze(params: {
  source?: FetchSourceId;
  host?: string;
  untilIso: string | null;
}): Promise<AppSettings> {
  const p = await ensureDb();
  const sRes = await p.query('SELECT * FROM app_settings WHERE id = 1');
  const current = mapSettingsRow(sRes.rows[0]);
  const nextFetch = normalizeFetchSettings(current.fetchSettings);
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

  const updRes = await p.query(
    'UPDATE app_settings SET fetch_settings = $1::jsonb, updated_at = NOW() WHERE id = 1 RETURNING *',
    [JSON.stringify(nextFetch)]
  );
  return mapSettingsRow(updRes.rows[0]);
}

export function mapSettingsRow(row: Record<string, unknown>): AppSettings {
  const rawThresh = row.top_match_threshold;
  const parsedThresh =
    rawThresh !== undefined && rawThresh !== null && Number.isFinite(Number(rawThresh))
      ? Math.max(0, Math.min(100, Math.round(Number(rawThresh))))
      : DEFAULT_SETTINGS.topMatchThreshold;
  return {
    exchangeRateGbpToInr: Number(row.exchange_rate_gbp_to_inr) || DEFAULT_SETTINGS.exchangeRateGbpToInr,
    preferredCities: (row.preferred_cities as AppSettings['preferredCities']) || DEFAULT_SETTINGS.preferredCities,
    aliases: (row.aliases as AppSettings['aliases']) || DEFAULT_SETTINGS.aliases,
    scoringWeights: (row.scoring_weights as AppSettings['scoringWeights']) || DEFAULT_SETTINGS.scoringWeights,
    topMatchThreshold: parsedThresh,
    salaryThresholds: (row.salary_thresholds as AppSettings['salaryThresholds']) || DEFAULT_SETTINGS.salaryThresholds,
    rememberedChallengeHosts: (row.remembered_challenge_hosts as string[]) || [],
    browserPerHostDelaySeconds: Math.max(5, Number(row.browser_per_host_delay_seconds) || 5),
    browserMaxFetchesPerHour: Math.max(1, Number(row.browser_max_fetches_per_hour) || 20),
    fetchSettings: normalizeFetchSettings(row.fetch_settings),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : undefined,
  };
}

export function mapProfileRow(row: Record<string, unknown>): ProfileData {
  const cvFilename = String(row.cv_file_name || '');
  const cvSize = Number(row.cv_file_size || 0);
  const cvFile =
    cvFilename && cvSize > 0
      ? {
          filename: cvFilename,
          mimeType: String(row.cv_mime_type || 'application/pdf'),
          sizeBytes: cvSize,
          uploadedAt: row.cv_uploaded_at ? new Date(String(row.cv_uploaded_at)).toISOString() : null,
        }
      : null;

  return {
    fullName: String(row.full_name || ''),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    locationUk: String(row.location_uk || ''),
    locationIndia: String(row.location_india || ''),
    linkedinUrl: String(row.linkedin_url || ''),
    githubUrl: String(row.github_url || ''),
    portfolioUrl: String(row.portfolio_url || ''),
    nationality: String(row.nationality || ''),
    cvFile,
    cvExtractedText: String(row.cv_extracted_text || ''),
    educationLevel: String(row.education_level || ''),
    jobTitles: Array.isArray(row.job_titles) ? (row.job_titles as string[]) : [],
    skills: Array.isArray(row.skills) ? (row.skills as ProfileData['skills']) : [],
    keywords: Array.isArray(row.keywords) ? (row.keywords as string[]) : [],
    eligibility: (row.eligibility as ProfileData['eligibility']) || DEFAULT_PROFILE.eligibility,
    coverLetterTemplate: String(row.cover_letter_template || DEFAULT_PROFILE.coverLetterTemplate),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : undefined,
  };
}

export function mapJobRow(row: Record<string, unknown>): JobRecord {
  return {
    id: Number(row.id),
    market: row.market === 'India' ? 'India' : 'UK',
    title: String(row.title || ''),
    company: String(row.company || ''),
    location: String(row.location || ''),
    url: String(row.url || ''),
    source: String(row.source || 'Manual'),
    otherSources: Array.isArray(row.other_sources) ? (row.other_sources as JobRecord['otherSources']) : [],
    postedAt: String(row.posted_at || ''),
    isNew: Boolean(row.is_new),
    salaryRaw: String(row.salary_raw || ''),
    salaryMin: row.salary_min != null ? Number(row.salary_min) : null,
    salaryMax: row.salary_max != null ? Number(row.salary_max) : null,
    salaryCurrency: row.salary_currency === 'INR' ? 'INR' : 'GBP',
    salaryPeriod: row.salary_period === 'monthly' ? 'monthly' : 'annual',
    socCode: String(row.soc_code || ''),
    socGoingRateGbp: row.soc_going_rate_gbp != null ? Number(row.soc_going_rate_gbp) : null,
    closingDate: String(row.closing_date || ''),
    deadline: String(row.deadline || ''),
    followUpDate: String(row.follow_up_date || ''),
    status: (row.status as JobRecord['status']) || 'Saved',
    notes: String(row.notes || ''),
    manualBonus: Number(row.manual_bonus) || 0,
    description: String(row.description || ''),
    checkedMissingTerms: (row.checked_missing_terms as JobRecord['checkedMissingTerms']) || [],
    selectedBulletIds: (row.selected_bullet_ids as string[]) || [],
    coverLetterDraft: String(row.cover_letter_draft || ''),
    aiFit: row.ai_fit != null ? Number(row.ai_fit) : null,
    aiFitReason: String(row.ai_fit_reason || ''),
    archived: Boolean(row.archived),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

export function mapSavedSearchRow(row: Record<string, unknown>): SavedSearchConfig {
  const c = String(row.country || 'UK');
  const country = c === 'India' || c === 'Both' ? c : 'UK';
  return {
    id: String(row.id),
    name: String(row.name || ''),
    enabled: Boolean(row.enabled),
    keywords: String(row.keywords || ''),
    country,
    locationText: String(row.location_text || ''),
    radiusKm: Number(row.radius_km) || 50,
    maxAgeDays: Number(row.max_age_days) || 14,
    sources: Array.isArray(row.sources) ? (row.sources as FetchSourceId[]) : [],
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : undefined,
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : undefined,
  };
}

export function mapSourceLogRow(row: Record<string, unknown>): SourceRunLogEntry {
  const st = String(row.status || 'ok');
  const status: SourceRunLogEntry['status'] =
    st === 'warning' ||
    st === 'error' ||
    st === 'disabled' ||
    st === 'skipped' ||
    st === 'needs_verification' ||
    st === 'waiting_for_verification'
      ? st
      : 'ok';
  return {
    id: Number(row.id),
    runId: String(row.run_id || ''),
    source: String(row.source || ''),
    status,
    fetchedCount: Number(row.fetched_count || 0),
    newCount: Number(row.new_count || 0),
    duplicateCount: Number(row.duplicate_count || 0),
    errorMessage: String(row.error_message || ''),
    durationMs: Number(row.duration_ms || 0),
    startedAt: row.started_at ? new Date(String(row.started_at)).toISOString() : new Date().toISOString(),
    finishedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : new Date().toISOString(),
  };
}
