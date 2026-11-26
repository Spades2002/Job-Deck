import crypto from 'crypto';
import cron, { type ScheduledTask } from 'node-cron';
import { normalizeCompanyName, parseSalaryText } from '../../shared/analysis';
import { DEFAULT_SEARCH_PLAN, FETCH_SOURCE_META } from '../../shared/defaults';
import { analyzeJob } from '../../shared/analysis';
import { checkRequirements, parseRequirements } from '../../shared/requirements';
import { jobMatchesPlan, searchesFromPlan } from '../../shared/searchPlan';
import type {
  SearchPlan,
  AlternateSourceLink,
  AppSettings,
  FetchRunProgress,
  FetchSourceId,
  SavedSearchConfig,
  SourceAvailability,
  SourceRunLogEntry,
} from '../../shared/types';
import {
  closeActiveSession,
  closeSharedBrowserContext,
  evaluateLivePageChallenge,
  getActiveSessionInfo,
  getActiveSessionPage,
  isBrowserEnabled,
  logBrowserAdapterEvent,
  onChallengeSessionEnded,
} from '../browser';
import {
  ensureDb,
  getMidnightTonightIso,
  isDbConfigured,
  mapSavedSearchRow,
  mapSettingsRow,
  mapSourceLogRow,
  updateDbSnooze,
} from '../db';
import {
  addDemoRememberedHost,
  archiveDemoJobsExcept,
  addDemoSourceLog,
  getDemoSavedSearches,
  getDemoSettings,
  getDemoSourceLogs,
  updateDemoSnooze,
  upsertDemoFetchedJobs,
} from '../demoStore';
import { loadProfileAndJobs, scoreJobFit } from '../aiAnalysis';
import { testOllama } from '../llm';
import { validatePublicUrl } from '../ssrf';
import { fetchFromAdzuna, getAdzunaConfig } from './adzuna';
import { fetchFromAtsBoards } from './atsBoards';
import { fetchFromJobSpy } from './jobspy';
import { fetchFromJooble, getJoobleConfig } from './jooble';
import {
  extractBoardJobsFromHtml,
  fetchFromPlaywrightBoard,
  hasRealBoardJobContent,
} from './playwrightBoards';
import { fetchFromReed, getReedConfig } from './reed';
import type { AdapterContext, AdapterResult, FetchedAdapterJob } from './types';

const ALL_SOURCES: FetchSourceId[] = [
  'adzuna',
  'reed',
  'jooble',
  'ats_boards',
  'gradcracker',
  'brightnetwork',
  'jobspy',
];

const BROWSER_SOURCES = new Set<FetchSourceId>(['gradcracker', 'brightnetwork']);

interface QueuedBrowserTask {
  source: 'gradcracker' | 'brightnetwork';
  search: SavedSearchConfig;
}

interface SourceAccumulator {
  fetched: number;
  added: number;
  duplicates: number;
  status: SourceRunLogEntry['status'];
  notes: string[];
  startedAtMs: number;
}

interface BrowserQueueState {
  runId: string;
  settings: AppSettings;
  tasks: QueuedBrowserTask[];
  accumulated: Partial<Record<'gradcracker' | 'brightnetwork', SourceAccumulator>>;
}

let currentProgress: FetchRunProgress | null = null;
let pendingBrowserQueue: BrowserQueueState | null = null;
let cronTask: ScheduledTask | null = null;
let lastScheduledKey = '';

// Clean up any waiting browser queue entries if a challenge session expires or is cancelled
onChallengeSessionEnded((reason) => {
  if (!pendingBrowserQueue) return;
  const q = pendingBrowserQueue;
  pendingBrowserQueue = null;

  if (currentProgress && currentProgress.runId === q.runId) {
    currentProgress.verification = null;
    currentProgress.running = false;
    currentProgress.finishedAt = new Date().toISOString();

    for (const entry of currentProgress.sources) {
      if (entry.status === 'waiting_for_verification' || entry.status === 'needs_verification') {
        entry.status = 'warning';
        entry.message = `Stopped: ${reason}`;
        void recordSourceLog({
          runId: q.runId,
          source: entry.label,
          status: 'warning',
          fetchedCount: entry.fetched,
          newCount: entry.added,
          duplicateCount: entry.duplicates,
          errorMessage: entry.message,
          durationMs: 0,
          startedAt: currentProgress.startedAt,
          finishedAt: currentProgress.finishedAt,
        });
      }
    }
  }
});

export function canonicalJobUrl(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (
        key.startsWith('utm_') ||
        key === 'fbclid' ||
        key === 'gclid' ||
        key === 'ref' ||
        key === 'referrer'
      ) {
        u.searchParams.delete(key);
      }
    }
    const qs = u.searchParams.toString();
    const cleanPath = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname.toLowerCase()}${cleanPath}${qs ? `?${qs}` : ''}`;
  } catch {
    return s.toLowerCase();
  }
}

function normalizeLocationForDedupe(raw: string): string {
  let clean = String(raw || '')
    .toLowerCase()
    .replace(/\b(bangalore)\b/g, 'bengaluru')
    .replace(/\b(gurgaon)\b/g, 'gurugram')
    .replace(/\b(bombay)\b/g, 'mumbai')
    .replace(/\b(madras)\b/g, 'chennai')
    .replace(
      /\b(united kingdom|uk|england|scotland|wales|india|hybrid|remote|onsite|on-site)\b/g,
      ' '
    )
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) clean = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  return clean.split(' ').slice(0, 2).join(' ');
}

function normalizeTitleForDedupe(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDedupeKey(company: string, title: string, location: string): string {
  const c = normalizeCompanyName(company);
  const t = normalizeTitleForDedupe(title);
  const l = normalizeLocationForDedupe(location);
  if (!c || !t) return '';
  return `${c}||${t}||${l}`;
}

export function getSourceAvailabilityList(settings: AppSettings): SourceAvailability[] {
  const adzuna = getAdzunaConfig();
  const reed = getReedConfig();
  const jooble = getJoobleConfig();
  const atsCount = (settings.fetchSettings?.atsBoards || []).filter(
    (b) => b.enabled && b.slug.trim()
  ).length;
  const browserOk = isBrowserEnabled();
  const jobspyEnabled = Boolean(settings.fetchSettings?.jobspy?.enabled);

  return [
    {
      id: 'adzuna',
      ...FETCH_SOURCE_META.adzuna,
      configured: adzuna.configured,
      enabled: adzuna.configured,
      reason: adzuna.configured ? undefined : 'Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env',
    },
    {
      id: 'reed',
      ...FETCH_SOURCE_META.reed,
      configured: reed.configured,
      enabled: reed.configured,
      reason: reed.configured ? undefined : 'Set REED_API_KEY in .env',
    },
    {
      id: 'jooble',
      ...FETCH_SOURCE_META.jooble,
      configured: jooble.configured,
      enabled: jooble.configured,
      reason: jooble.configured ? undefined : 'Set JOOBLE_API_KEY in .env',
    },
    {
      id: 'ats_boards',
      ...FETCH_SOURCE_META.ats_boards,
      configured: atsCount > 0,
      enabled: atsCount > 0,
      reason:
        atsCount > 0
          ? `${atsCount} active board slug${atsCount === 1 ? '' : 's'}`
          : 'Add Greenhouse, Lever, or Ashby board slugs in Settings',
    },
    {
      id: 'gradcracker',
      ...FETCH_SOURCE_META.gradcracker,
      configured: browserOk,
      enabled: browserOk,
      reason: browserOk ? undefined : 'Set BROWSER_ENABLED=true in .env',
    },
    {
      id: 'brightnetwork',
      ...FETCH_SOURCE_META.brightnetwork,
      configured: browserOk,
      enabled: browserOk,
      reason: browserOk ? undefined : 'Set BROWSER_ENABLED=true in .env',
    },
    {
      id: 'jobspy',
      ...FETCH_SOURCE_META.jobspy,
      configured: jobspyEnabled,
      enabled: jobspyEnabled,
      reason: jobspyEnabled
        ? `Enabled (${settings.fetchSettings.jobspy.sites.join(', ')})`
        : 'Off by default (enable in Settings)',
    },
  ];
}

function appendRunJobIds(ids: number[]): void {
  if (!currentProgress || ids.length === 0) return;
  const set = new Set<number>(currentProgress.runJobIds || []);
  for (const id of ids) set.add(id);
  currentProgress.runJobIds = Array.from(set);
}

let activeSearchPlan: SearchPlan | null = null;

async function persistFetchedJobs(
  allItems: FetchedAdapterJob[]
): Promise<{ added: number; duplicates: number; jobIds: number[] }> {
  // Apply the work-arrangement and location choices from the search page, then the run size cap.
  let items = allItems;
  if (activeSearchPlan) {
    items = items.filter((j) => jobMatchesPlan(j, activeSearchPlan as SearchPlan));
    const room = Math.max(0, activeSearchPlan.maxJobs - (currentProgress?.totalFetched || 0));
    if (items.length > room) items = items.slice(0, room);
  }
  if (items.length === 0) return { added: 0, duplicates: 0, jobIds: [] };

  if (!isDbConfigured()) {
    return upsertDemoFetchedJobs(items, {
      buildDedupeKey,
      canonicalUrl: canonicalJobUrl,
      parseSalary: parseSalaryText,
    });
  }

  const p = await ensureDb();
  let added = 0;
  let duplicates = 0;
  const jobIds: number[] = [];

  const existingRes = await p.query(
    'SELECT id, url, company, title, location, other_sources, dedupe_key FROM jobs'
  );
  const byUrl = new Map<string, { id: number; url: string; otherSources: AlternateSourceLink[] }>();
  const byKey = new Map<string, { id: number; url: string; otherSources: AlternateSourceLink[] }>();

  for (const row of existingRes.rows) {
    const rec = {
      id: Number(row.id),
      url: String(row.url || ''),
      otherSources: Array.isArray(row.other_sources)
        ? (row.other_sources as AlternateSourceLink[])
        : [],
    };
    const cu = canonicalJobUrl(rec.url);
    if (cu) byUrl.set(cu, rec);
    const dk =
      String(row.dedupe_key || '') ||
      buildDedupeKey(String(row.company || ''), String(row.title || ''), String(row.location || ''));
    if (dk) byKey.set(dk, rec);
  }

  for (const item of items) {
    const normUrl = canonicalJobUrl(item.url);
    const dk = buildDedupeKey(item.company, item.title, item.location);
    const match = (normUrl && byUrl.get(normUrl)) || (dk && byKey.get(dk)) || null;

    if (match) {
      duplicates++;
      jobIds.push(match.id);
      const knownUrls = new Set([
        canonicalJobUrl(match.url),
        ...match.otherSources.map((o) => canonicalJobUrl(o.url)),
      ]);
      if (normUrl && !knownUrls.has(normUrl)) {
        const nextOther = [...match.otherSources, { source: item.sourceName, url: item.url }];
        match.otherSources = nextOther;
        await p.query('UPDATE jobs SET other_sources = $1::jsonb WHERE id = $2', [
          JSON.stringify(nextOther),
          match.id,
        ]);
        byUrl.set(normUrl, match);
      }
      continue;
    }

    const parsedSal = parseSalaryText(item.salaryRaw || item.description, item.country);
    const sMin = item.salaryMin ?? parsedSal.min;
    const sMax = item.salaryMax ?? parsedSal.max;
    const postedAt = item.postedDate || new Date().toISOString();

    const insertRes = await p.query(
      `INSERT INTO jobs (
        market, title, company, location, url, source, other_sources, posted_at, is_new, dedupe_key,
        salary_raw, salary_min, salary_max, salary_currency, salary_period,
        status, description
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8, TRUE, $9,
        $10, $11, $12, $13, $14,
        'Discovered', $15
      ) RETURNING id`,
      [
        item.country,
        item.title.slice(0, 200),
        item.company.slice(0, 200),
        item.location.slice(0, 200),
        item.url.slice(0, 2000),
        item.sourceName,
        JSON.stringify([]),
        postedAt,
        dk,
        item.salaryRaw.slice(0, 200),
        sMin,
        sMax,
        item.salaryCurrency || parsedSal.currency,
        parsedSal.period,
        item.description.slice(0, 90000),
      ]
    );

    const newRec = {
      id: Number(insertRes.rows[0].id),
      url: item.url,
      otherSources: [] as AlternateSourceLink[],
    };
    jobIds.push(newRec.id);
    if (normUrl) byUrl.set(normUrl, newRec);
    if (dk) byKey.set(dk, newRec);
    added++;
  }

  return { added, duplicates, jobIds: Array.from(new Set(jobIds)) };
}

async function recordSourceLog(entry: Omit<SourceRunLogEntry, 'id'>): Promise<void> {
  if (!isDbConfigured()) {
    addDemoSourceLog(entry);
    return;
  }
  const p = await ensureDb();
  await p.query(
    `INSERT INTO source_logs (
      run_id, source, status, fetched_count, new_count, duplicate_count,
      error_message, duration_ms, started_at, finished_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz)`,
    [
      entry.runId,
      entry.source,
      entry.status,
      entry.fetchedCount,
      entry.newCount,
      entry.duplicateCount,
      entry.errorMessage,
      entry.durationMs,
      entry.startedAt,
      entry.finishedAt,
    ]
  );
}

export async function getSourceLogs(limit = 60): Promise<SourceRunLogEntry[]> {
  if (!isDbConfigured()) {
    return getDemoSourceLogs().slice(0, limit);
  }
  const p = await ensureDb();
  const res = await p.query('SELECT * FROM source_logs ORDER BY finished_at DESC, id DESC LIMIT $1', [
    limit,
  ]);
  return res.rows.map(mapSourceLogRow);
}

async function loadWorkspaceSearchConfig(): Promise<{
  settings: AppSettings;
  searches: SavedSearchConfig[];
}> {
  // The search page settings (search plan) are the single source of truth for what to search.
  const withPlan = (settings: AppSettings) => {
    const plan = settings.fetchSettings.searchPlan || DEFAULT_SEARCH_PLAN;
    activeSearchPlan = plan;
    return { settings, searches: searchesFromPlan(plan) };
  };
  if (!isDbConfigured()) {
    return withPlan(getDemoSettings());
  }
  const p = await ensureDb();
  const setRes = await p.query('SELECT * FROM app_settings WHERE id = 1');
  return withPlan(mapSettingsRow(setRes.rows[0]));
}

async function executeSourceAdapter(source: FetchSourceId, ctx: AdapterContext): Promise<AdapterResult> {
  switch (source) {
    case 'adzuna':
      return fetchFromAdzuna(ctx);
    case 'reed':
      return fetchFromReed(ctx);
    case 'jooble':
      return fetchFromJooble(ctx);
    case 'ats_boards':
      return fetchFromAtsBoards(ctx);
    case 'gradcracker':
      return fetchFromPlaywrightBoard('gradcracker', ctx);
    case 'brightnetwork':
      return fetchFromPlaywrightBoard('brightnetwork', ctx);
    case 'jobspy':
      return fetchFromJobSpy(ctx);
  }
}

export function getFetchProgress(): FetchRunProgress | null {
  return currentProgress ? JSON.parse(JSON.stringify(currentProgress)) : null;
}

function isSourceSnoozedUntil(settings: AppSettings, source: FetchSourceId): string | null {
  const iso = settings.fetchSettings?.snoozedSourcesUntil?.[source];
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= Date.now()) return null;
  return new Date(ts).toISOString();
}

export async function saveSnoozeState(params: {
  source?: FetchSourceId;
  host?: string;
  untilIso: string | null;
}): Promise<AppSettings> {
  if (!isDbConfigured()) {
    return updateDemoSnooze(params);
  }
  return updateDbSnooze(params);
}

function defaultHostForSource(source: FetchSourceId): string | undefined {
  if (source === 'gradcracker') return 'www.gradcracker.com';
  if (source === 'brightnetwork') return 'www.brightnetwork.co.uk';
  return undefined;
}

let finishing = false;

/**
 * The single place a normal run ends. When local AI is switched on it scores this run's jobs first,
 * so the search only counts as finished once every scoring attempt is done. Jobs from earlier runs
 * that the user has not touched are then moved to Saved.
 */
async function finishRun(): Promise<void> {
  const cp = currentProgress;
  if (!cp || finishing) return;
  finishing = true;
  try {
    const ids = Array.from(new Set(cp.runJobIds || []));
    let settings: AppSettings | null = null;
    try {
      settings = (await loadWorkspaceSearchConfig()).settings;
    } catch {
      settings = null;
    }
    const llm = settings?.fetchSettings?.llm;

    if (settings && llm?.enabled && ids.length > 0) {
      cp.aiScoring = { done: 0, total: 0, failed: 0, note: 'Checking the local AI...' };
      try {
        const test = await testOllama(llm);
        if (!test.ok) {
          cp.aiScoring.note = `AI scoring skipped: ${test.message}`;
        } else {
          const { profile, jobs } = await loadProfileAndJobs(ids);
          const req = parseRequirements(settings.fetchSettings.searchPlan?.prioritiseText || '');
          const ranked = jobs
            .filter((j) => checkRequirements(j, req).ok)
            .map((j) => ({ job: j, rule: analyzeJob({ ...j, aiFit: null }, profile, settings as AppSettings).score.total }))
            .filter((x) => x.rule >= 35)
            .sort((a, b) => b.rule - a.rule)
            .slice(0, llm.maxJobsToScore);
          cp.aiScoring.total = ranked.length;
          cp.aiScoring.note = ranked.length ? 'Scoring jobs with the local AI' : 'No jobs worth scoring';
          let consecutive = 0;
          for (const { job } of ranked) {
            try {
              await scoreJobFit(job, profile, llm);
              consecutive = 0;
            } catch {
              cp.aiScoring.failed++;
              consecutive++;
            }
            cp.aiScoring.done++;
            if (consecutive >= 3) {
              cp.aiScoring.note = 'Stopped early: the local AI kept failing';
              break;
            }
          }
          if (consecutive < 3) cp.aiScoring.note = `AI scored ${cp.aiScoring.done - cp.aiScoring.failed} of ${ranked.length} jobs`;
        }
      } catch (err) {
        cp.aiScoring.note = `AI scoring stopped: ${err instanceof Error ? err.message : 'unknown error'}`;
      }
    }

    // Remove category links that older runs mistook for jobs, such as "Software Development (97)".
    try {
      if (isDbConfigured()) {
        const p = await ensureDb();
        await p.query(
          "DELETE FROM jobs WHERE status = 'Discovered' AND source IN ('BrightNetwork', 'Gradcracker') AND title ~ '\\(\\d{1,3}\\)\\s*$'"
        );
      }
    } catch {
      // housekeeping only
    }

    // Earlier Top Matches go to Saved; jobs found again this run stay (or return) in Top Matches.
    if (ids.length > 0) {
      try {
        if (!isDbConfigured()) {
          archiveDemoJobsExcept(ids);
        } else {
          const p = await ensureDb();
          await p.query('UPDATE jobs SET archived = FALSE WHERE id = ANY($1::int[]) AND archived', [ids]);
          await p.query(
            "UPDATE jobs SET archived = TRUE WHERE NOT (id = ANY($1::int[])) AND NOT archived AND status = 'Discovered'",
            [ids]
          );
        }
      } catch {
        // Archiving is housekeeping: never fail a finished run because of it.
      }
    }
  } finally {
    finishing = false;
    cp.verification = null;
    cp.running = false;
    cp.finishedAt = new Date().toISOString();
  }
}

export async function startSearchRun(
  triggeredBy: 'manual' | 'scheduled' = 'manual',
  onlySearchId?: string,
  onlySource?: FetchSourceId
): Promise<FetchRunProgress> {
  if (currentProgress?.running) {
    return getFetchProgress()!;
  }

  // Cancel any stale paused browser queue/session before starting a fresh run
  pendingBrowserQueue = null;
  await closeSharedBrowserContext('Starting new search run');

  const { settings, searches } = await loadWorkspaceSearchConfig();
  const enabledSearches = searches.filter((s) =>
    onlySearchId ? s.id === onlySearchId : s.enabled
  );

  const requestedSources = ALL_SOURCES.filter(
    (src) =>
      (!onlySource || src === onlySource) &&
      enabledSearches.some((s) => s.sources.includes(src))
  );

  const runId = `run-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const startedAt = new Date().toISOString();

  currentProgress = {
    runId,
    running: true,
    triggeredBy,
    startedAt,
    finishedAt: null,
    totalFetched: 0,
    totalNew: 0,
    totalDuplicates: 0,
    runJobIds: [],
    sources: requestedSources.map((src) => ({
      source: src,
      label: FETCH_SOURCE_META[src].label,
      status: 'pending',
      fetched: 0,
      added: 0,
      duplicates: 0,
      message: 'Queued',
    })),
    verification: null,
  };

  if (enabledSearches.length === 0 || requestedSources.length === 0) {
    currentProgress.running = false;
    currentProgress.finishedAt = new Date().toISOString();
    return getFetchProgress()!;
  }

  void runSearchesBackground(runId, enabledSearches, requestedSources, settings);
  return getFetchProgress()!;
}

export async function retrySourceRun(source: FetchSourceId): Promise<{
  progress: FetchRunProgress;
  settings: AppSettings;
}> {
  const settings = await saveSnoozeState({
    source,
    host: defaultHostForSource(source),
    untilIso: null,
  });
  const progress = await startSearchRun('manual', undefined, source);
  return { progress, settings };
}

async function runSearchesBackground(
  runId: string,
  searches: SavedSearchConfig[],
  sourcesToRun: FetchSourceId[],
  settings: AppSettings
): Promise<void> {
  const availabilityMap = new Map(
    getSourceAvailabilityList(settings).map((a) => [a.id, a])
  );

  // 1. Run non-browser sources first (never blocked by Playwright verification checks)
  const nonBrowserSources = sourcesToRun.filter((s) => !BROWSER_SOURCES.has(s));
  for (const src of nonBrowserSources) {
    const progressEntry = currentProgress?.sources.find((s) => s.source === src);
    if (!progressEntry) continue;

    const srcStartMs = Date.now();
    const srcStartIso = new Date(srcStartMs).toISOString();
    const avail = availabilityMap.get(src);

    if (avail && !avail.enabled) {
      progressEntry.status = 'disabled';
      progressEntry.message = avail.reason || 'Disabled';
      await recordSourceLog({
        runId,
        source: FETCH_SOURCE_META[src].label,
        status: 'disabled',
        fetchedCount: 0,
        newCount: 0,
        duplicateCount: 0,
        errorMessage: progressEntry.message,
        durationMs: 0,
        startedAt: srcStartIso,
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    progressEntry.status = 'running';
    progressEntry.message = 'Fetching...';

    let totalSourceFetched = 0;
    let totalSourceAdded = 0;
    let totalSourceDupes = 0;
    let finalStatus: SourceRunLogEntry['status'] = 'ok';
    const notes: string[] = [];

    try {
      const matchingSearches = searches.filter((s) => s.sources.includes(src));
      for (const search of matchingSearches) {
        const res = await executeSourceAdapter(src, { search, settings });
        if (res.jobs.length > 0) {
          const persisted = await persistFetchedJobs(res.jobs);
          appendRunJobIds(persisted.jobIds);
          totalSourceFetched += res.jobs.length;
          totalSourceAdded += persisted.added;
          totalSourceDupes += persisted.duplicates;
        }
        if (res.message) notes.push(res.message);

        if (res.status === 'error') {
          finalStatus = totalSourceFetched > 0 ? 'warning' : 'error';
        } else if (res.status === 'warning' && finalStatus === 'ok') {
          finalStatus = 'warning';
        } else if (res.status === 'disabled' && totalSourceFetched === 0) {
          finalStatus = 'disabled';
        }
      }
    } catch (err) {
      finalStatus = 'error';
      notes.push(err instanceof Error ? err.message : 'Unexpected source error');
    }

    const finishedIso = new Date().toISOString();
    const durationMs = Date.now() - srcStartMs;

    progressEntry.status = finalStatus;
    progressEntry.fetched = totalSourceFetched;
    progressEntry.added = totalSourceAdded;
    progressEntry.duplicates = totalSourceDupes;
    progressEntry.message = notes.filter(Boolean).join(' · ') || 'Completed';

    if (currentProgress) {
      currentProgress.totalFetched += totalSourceFetched;
      currentProgress.totalNew += totalSourceAdded;
      currentProgress.totalDuplicates += totalSourceDupes;
    }

    await recordSourceLog({
      runId,
      source: FETCH_SOURCE_META[src].label,
      status: finalStatus,
      fetchedCount: totalSourceFetched,
      newCount: totalSourceAdded,
      duplicateCount: totalSourceDupes,
      errorMessage:
        finalStatus === 'ok' ? '' : notes.filter(Boolean).join(' | ').slice(0, 1000),
      durationMs,
      startedAt: srcStartIso,
      finishedAt: finishedIso,
    });
  }

  // 2. Build serialized Playwright browser queue (one source and search at a time)
  const browserSources = sourcesToRun.filter((s): s is 'gradcracker' | 'brightnetwork' =>
    BROWSER_SOURCES.has(s)
  );
  const browserTasks: QueuedBrowserTask[] = [];
  const accumulated: BrowserQueueState['accumulated'] = {};

  for (const bSrc of browserSources) {
    const progressEntry = currentProgress?.sources.find((s) => s.source === bSrc);
    if (!progressEntry) continue;
    const avail = availabilityMap.get(bSrc);
    if (avail && !avail.enabled) {
      progressEntry.status = 'disabled';
      progressEntry.message = avail.reason || 'Disabled';
      await recordSourceLog({
        runId,
        source: FETCH_SOURCE_META[bSrc].label,
        status: 'disabled',
        fetchedCount: 0,
        newCount: 0,
        duplicateCount: 0,
        errorMessage: progressEntry.message,
        durationMs: 0,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    const snoozedUntil = isSourceSnoozedUntil(settings, bSrc);
    if (snoozedUntil) {
      progressEntry.status = 'skipped';
      progressEntry.message = 'Skipped (snoozed until midnight)';
      await recordSourceLog({
        runId,
        source: FETCH_SOURCE_META[bSrc].label,
        status: 'skipped',
        fetchedCount: 0,
        newCount: 0,
        duplicateCount: 0,
        errorMessage: progressEntry.message,
        durationMs: 0,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    const matchingSearches = searches.filter((s) => s.sources.includes(bSrc));
    for (const search of matchingSearches) {
      browserTasks.push({ source: bSrc, search });
    }
    if (matchingSearches.length > 0) {
      accumulated[bSrc] = {
        fetched: 0,
        added: 0,
        duplicates: 0,
        status: 'ok',
        notes: [],
        startedAtMs: Date.now(),
      };
    }
  }

  if (browserTasks.length === 0) {
    await finishRun();
    return;
  }

  await runBrowserQueueState({
    runId,
    settings,
    tasks: browserTasks,
    accumulated,
  });
}

async function finalizeBrowserSourceEntry(
  runId: string,
  src: 'gradcracker' | 'brightnetwork',
  acc: SourceAccumulator
): Promise<void> {
  const finishedIso = new Date().toISOString();
  const durationMs = Math.max(0, Date.now() - acc.startedAtMs);
  const progressEntry = currentProgress?.sources.find((s) => s.source === src);
  if (progressEntry) {
    progressEntry.status = acc.status;
    progressEntry.fetched = acc.fetched;
    progressEntry.added = acc.added;
    progressEntry.duplicates = acc.duplicates;
    progressEntry.message = acc.notes.filter(Boolean).join(' · ') || 'Completed';
  }

  await recordSourceLog({
    runId,
    source: FETCH_SOURCE_META[src].label,
    status: acc.status,
    fetchedCount: acc.fetched,
    newCount: acc.added,
    duplicateCount: acc.duplicates,
    errorMessage: acc.status === 'ok' ? '' : acc.notes.filter(Boolean).join(' | ').slice(0, 1000),
    durationMs,
    startedAt: new Date(acc.startedAtMs).toISOString(),
    finishedAt: finishedIso,
  });
}

async function runBrowserQueueState(state: BrowserQueueState): Promise<void> {
  let pausedForVerification = false;

  try {
    while (state.tasks.length > 0) {
      const task = state.tasks.shift()!;
      const src = task.source;
      const acc =
        state.accumulated[src] ||
        (state.accumulated[src] = {
          fetched: 0,
          added: 0,
          duplicates: 0,
          status: 'ok',
          notes: [],
          startedAtMs: Date.now(),
        });

      const progressEntry = currentProgress?.sources.find((s) => s.source === src);
      if (progressEntry) {
        progressEntry.status = 'running';
        progressEntry.message = `Fetching "${task.search.name}" via shared Chromium...`;
      }

      let res: AdapterResult;
      try {
        res = await executeSourceAdapter(src, { search: task.search, settings: state.settings });
      } catch (err) {
        res = {
          source: src,
          status: 'error',
          jobs: [],
          message: err instanceof Error ? err.message : 'Unexpected browser adapter error',
        };
      }

      if (res.jobs.length > 0) {
        const persisted = await persistFetchedJobs(res.jobs);
        appendRunJobIds(persisted.jobIds);
        acc.fetched += res.jobs.length;
        acc.added += persisted.added;
        acc.duplicates += persisted.duplicates;
        if (currentProgress) {
          currentProgress.totalFetched += res.jobs.length;
          currentProgress.totalNew += persisted.added;
          currentProgress.totalDuplicates += persisted.duplicates;
        }
      }

      if (res.message) acc.notes.push(res.message);

      if (res.status === 'needs_verification' && res.verification) {
        pausedForVerification = true;
        acc.status = 'needs_verification';
        if (progressEntry) {
          progressEntry.status = 'needs_verification';
          progressEntry.fetched = acc.fetched;
          progressEntry.added = acc.added;
          progressEntry.duplicates = acc.duplicates;
          progressEntry.message = res.message;
        }
        if (currentProgress) {
          currentProgress.verification = res.verification;
          currentProgress.running = false;
        }

        // Log paused verification state for this source
        await recordSourceLog({
          runId: state.runId,
          source: FETCH_SOURCE_META[src].label,
          status: 'needs_verification',
          fetchedCount: acc.fetched,
          newCount: acc.added,
          duplicateCount: acc.duplicates,
          errorMessage: res.message,
          durationMs: Math.max(0, Date.now() - acc.startedAtMs),
          startedAt: new Date(acc.startedAtMs).toISOString(),
          finishedAt: new Date().toISOString(),
        });

        // Mark other queued browser sources as "waiting for verification" instead of failing
        const waitingSources = Array.from(
          new Set(state.tasks.map((t) => t.source).filter((otherSrc) => otherSrc !== src))
        );
        for (const waitingSrc of waitingSources) {
          const waitEntry = currentProgress?.sources.find((s) => s.source === waitingSrc);
          const waitMsg = `Waiting for verification of ${FETCH_SOURCE_META[src].label}`;
          if (waitEntry) {
            waitEntry.status = 'waiting_for_verification';
            waitEntry.message = waitMsg;
          }
          await recordSourceLog({
            runId: state.runId,
            source: FETCH_SOURCE_META[waitingSrc].label,
            status: 'waiting_for_verification',
            fetchedCount: 0,
            newCount: 0,
            duplicateCount: 0,
            errorMessage: waitMsg,
            durationMs: 0,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          });
        }

        // Save the remaining queue to resume as soon as verification is solved
        pendingBrowserQueue = state;
        return;
      }

      if (res.status === 'error') {
        acc.status = acc.fetched > 0 ? 'warning' : 'error';
      } else if (res.status === 'warning' && acc.status === 'ok') {
        acc.status = 'warning';
      } else if (res.status === 'disabled' && acc.fetched === 0) {
        acc.status = 'disabled';
      }

      // If there are no more queued tasks for `src`, finalize its entry & log now
      const hasMoreForSrc = state.tasks.some((t) => t.source === src);
      if (!hasMoreForSrc) {
        await finalizeBrowserSourceEntry(state.runId, src, acc);
      }
    }

    // All browser tasks finished without pausing
    pendingBrowserQueue = null;
    await finishRun();
  } finally {
    if (!pausedForVerification) {
      await closeSharedBrowserContext('Browser search queue completed');
    }
  }
}

export async function resumeVerifiedPlaywrightSearch(token: string): Promise<
  | { status: 'ok'; source: FetchSourceId; fetched: number; added: number; duplicates: number }
  | { status: 'still_challenged'; error: string }
  | { status: 'invalid'; error: string }
> {
  const info = getActiveSessionInfo(token);
  const page = getActiveSessionPage(token);
  if (!info || !page) {
    return { status: 'invalid', error: 'Verification session expired or was closed.' };
  }

  try {
    // Wait 5 seconds after user presses Done before inspecting/resuming so clearance cookies & redirects settle
    await page.waitForTimeout(5000).catch(
      () => new Promise<void>((resolve) => setTimeout(resolve, 5000))
    );

    const finalUrl = page.url();
    await validatePublicUrl(finalUrl);
    await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    const searchKeywords = info.searchKeywords || 'graduate engineer';
    const preliminaryHost = new URL(finalUrl).hostname.toLowerCase();
    const source: 'gradcracker' | 'brightnetwork' =
      info.source === 'brightnetwork' || preliminaryHost.includes('brightnetwork')
        ? 'brightnetwork'
        : 'gradcracker';

    let liveCheck = await evaluateLivePageChallenge(page, {
      httpStatus: 200,
      source,
      hasExtractedListings: (pageHtml, pageUrl) =>
        hasRealBoardJobContent(pageHtml, pageUrl, source, searchKeywords),
    });

    if (liveCheck.challenged) {
      logBrowserAdapterEvent(
        'Continue Check',
        preliminaryHost,
        'warning',
        `Still challenged [rule=${liveCheck.rule || 'unknown'}] Title: "${liveCheck.pageTitle}"`
      );
      return {
        status: 'still_challenged',
        error: `${liveCheck.reason} [rule=${liveCheck.rule || 'unknown'}]. Complete the check in the Solve viewer tab first.`,
      };
    }

    let activeUrl = page.url();
    await validatePublicUrl(activeUrl);
    let html = await page.content();
    let extracted = extractBoardJobsFromHtml(
      html,
      new URL(activeUrl).origin,
      source,
      searchKeywords
    );

    // If Cloudflare redirected off the search URL after solving, return to the blocked search URL on the same solved context
    if (extracted.length === 0 && info.url && canonicalJobUrl(activeUrl) !== canonicalJobUrl(info.url)) {
      await validatePublicUrl(info.url);
      await page.goto(info.url, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2500);
      liveCheck = await evaluateLivePageChallenge(page, {
        httpStatus: 200,
        source,
        hasExtractedListings: (pageHtml, pageUrl) =>
          hasRealBoardJobContent(pageHtml, pageUrl, source, searchKeywords),
      });
      if (liveCheck.challenged) {
        logBrowserAdapterEvent(
          'Continue Check',
          preliminaryHost,
          'warning',
          `Re-check blocked after navigating back [rule=${liveCheck.rule || 'unknown'}] Title: "${liveCheck.pageTitle}"`
        );
        return {
          status: 'still_challenged',
          error: `${liveCheck.reason} [rule=${liveCheck.rule || 'unknown'}]. Complete the check in the Solve viewer tab first.`,
        };
      }
      activeUrl = page.url();
      await validatePublicUrl(activeUrl);
      html = await page.content();
      extracted = extractBoardJobsFromHtml(
        html,
        new URL(activeUrl).origin,
        source,
        searchKeywords
      );
    }

    const finalHost = new URL(activeUrl).hostname.toLowerCase();
    const persisted = await persistFetchedJobs(extracted);
    appendRunJobIds(persisted.jobIds);

    const queueToResume = pendingBrowserQueue;
    const hasMoreQueued = Boolean(queueToResume && queueToResume.tasks.length > 0);

    // Keep the shared BrowserContext open if queued sources (e.g. BrightNetwork) still need it!
    await closeActiveSession('Board verification solved and listings extracted', hasMoreQueued);
    logBrowserAdapterEvent(
      'Verification Solved',
      finalHost,
      'ok',
      `Extracted ${extracted.length} listing(s) from ${source}`
    );

    // Remember host
    if (!isDbConfigured()) {
      addDemoRememberedHost(finalHost);
    } else {
      const p = await ensureDb();
      const sRes = await p.query('SELECT * FROM app_settings WHERE id = 1');
      const settings = mapSettingsRow(sRes.rows[0]);
      const updatedHosts = Array.from(new Set([...settings.rememberedChallengeHosts, finalHost]));
      await p.query(
        'UPDATE app_settings SET remembered_challenge_hosts = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(updatedHosts)]
      );
    }

    if (currentProgress) {
      currentProgress.verification = null;
      currentProgress.totalFetched += extracted.length;
      currentProgress.totalNew += persisted.added;
      currentProgress.totalDuplicates += persisted.duplicates;
    }

    if (queueToResume) {
      const acc =
        queueToResume.accumulated[source] ||
        (queueToResume.accumulated[source] = {
          fetched: 0,
          added: 0,
          duplicates: 0,
          status: 'ok',
          notes: [],
          startedAtMs: Date.now(),
        });
      acc.fetched += extracted.length;
      acc.added += persisted.added;
      acc.duplicates += persisted.duplicates;
      acc.status = 'ok';
      acc.notes = [`Verified and extracted ${extracted.length} listing(s)`];

      const hasMoreForSameSource = queueToResume.tasks.some((t) => t.source === source);
      if (!hasMoreForSameSource) {
        await finalizeBrowserSourceEntry(queueToResume.runId, source, acc);
      } else {
        const entry = currentProgress?.sources.find((s) => s.source === source);
        if (entry) {
          entry.status = 'running';
          entry.fetched = acc.fetched;
          entry.added = acc.added;
          entry.duplicates = acc.duplicates;
          entry.message = acc.notes[0];
        }
      }
    } else {
      const entry = currentProgress?.sources.find((s) => s.source === source);
      if (entry) {
        entry.status = 'ok';
        entry.fetched += extracted.length;
        entry.added += persisted.added;
        entry.duplicates += persisted.duplicates;
        entry.message = `Verified and extracted ${extracted.length} listing(s)`;
      }
      await recordSourceLog({
        runId: currentProgress?.runId || `verify-${Date.now()}`,
        source: FETCH_SOURCE_META[source].label,
        status: 'ok',
        fetchedCount: extracted.length,
        newCount: persisted.added,
        duplicateCount: persisted.duplicates,
        errorMessage: '',
        durationMs: 0,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    }

    if (queueToResume && queueToResume.tasks.length > 0) {
      pendingBrowserQueue = null;
      if (currentProgress) {
        currentProgress.running = true;
        currentProgress.finishedAt = null;
      }
      void runBrowserQueueState(queueToResume);
    } else {
      pendingBrowserQueue = null;
      await finishRun();
      await closeSharedBrowserContext('Verification completed cleanly');
    }

    return {
      status: 'ok',
      source,
      fetched: extracted.length,
      added: persisted.added,
      duplicates: persisted.duplicates,
    };
  } catch (err) {
    pendingBrowserQueue = null;
    await closeActiveSession('Error reading verified page', false);
    if (currentProgress) {
      currentProgress.verification = null;
      currentProgress.running = false;
      currentProgress.finishedAt = new Date().toISOString();
    }
    return {
      status: 'invalid',
      error: err instanceof Error ? err.message : 'Failed to extract jobs from verified session',
    };
  }
}

export async function skipVerifiedPlaywrightSearch(
  token: string,
  snoozeToday = false
): Promise<{
  status: 'ok' | 'invalid';
  source?: 'gradcracker' | 'brightnetwork';
  snoozedUntil?: string | null;
  settings?: AppSettings;
  error?: string;
}> {
  const info = getActiveSessionInfo(token);
  const verificationMeta =
    currentProgress?.verification && currentProgress.verification.sessionToken === token
      ? currentProgress.verification
      : null;

  if (!info && !verificationMeta) {
    return { status: 'invalid', error: 'No matching verification session to skip.' };
  }

  const rawSource = info?.source || verificationMeta?.source || 'gradcracker';
  const skippedSource: 'gradcracker' | 'brightnetwork' =
    rawSource === 'brightnetwork' ? 'brightnetwork' : 'gradcracker';
  const host = info?.host || verificationMeta?.host || defaultHostForSource(skippedSource) || '';

  // Consume pending queue BEFORE closing the active session so onChallengeSessionEnded doesn't abort other sources
  const queueToResume = pendingBrowserQueue;
  pendingBrowserQueue = null;

  const remainingTasks = queueToResume
    ? queueToResume.tasks.filter((t) => t.source !== skippedSource)
    : [];
  const hasMoreOtherTasks = remainingTasks.length > 0;

  await closeActiveSession(`Skipped ${skippedSource} by user`, hasMoreOtherTasks);

  let snoozedUntil: string | null = null;
  let updatedSettings: AppSettings | undefined;
  if (snoozeToday) {
    snoozedUntil = getMidnightTonightIso();
    updatedSettings = await saveSnoozeState({
      source: skippedSource,
      host: host || defaultHostForSource(skippedSource),
      untilIso: snoozedUntil,
    });
    if (queueToResume) {
      queueToResume.settings = updatedSettings;
    }
  }

  const skipMessage = snoozeToday
    ? 'Skipped by user (snoozed until midnight)'
    : 'Skipped by user';

  if (currentProgress) {
    currentProgress.verification = null;
    const progressEntry = currentProgress.sources.find((s) => s.source === skippedSource);
    const acc = queueToResume?.accumulated[skippedSource];
    if (progressEntry) {
      progressEntry.status = 'skipped';
      progressEntry.fetched = acc?.fetched ?? progressEntry.fetched;
      progressEntry.added = acc?.added ?? progressEntry.added;
      progressEntry.duplicates = acc?.duplicates ?? progressEntry.duplicates;
      progressEntry.message = skipMessage;
    }

    await recordSourceLog({
      runId: currentProgress.runId,
      source: FETCH_SOURCE_META[skippedSource].label,
      status: 'skipped',
      fetchedCount: acc?.fetched ?? progressEntry?.fetched ?? 0,
      newCount: acc?.added ?? progressEntry?.added ?? 0,
      duplicateCount: acc?.duplicates ?? progressEntry?.duplicates ?? 0,
      errorMessage: skipMessage,
      durationMs: acc ? Math.max(0, Date.now() - acc.startedAtMs) : 0,
      startedAt: acc ? new Date(acc.startedAtMs).toISOString() : currentProgress.startedAt,
      finishedAt: new Date().toISOString(),
    });
  }

  logBrowserAdapterEvent(
    'Source Skipped',
    host || skippedSource,
    'info',
    `${FETCH_SOURCE_META[skippedSource].label}: ${skipMessage}`
  );

  if (queueToResume && hasMoreOtherTasks) {
    queueToResume.tasks = remainingTasks;
    if (currentProgress) {
      currentProgress.running = true;
      currentProgress.finishedAt = null;
      const remainingSourceIds = new Set(remainingTasks.map((t) => t.source));
      for (const entry of currentProgress.sources) {
        if (
          remainingSourceIds.has(entry.source as 'gradcracker' | 'brightnetwork') &&
          entry.status === 'waiting_for_verification'
        ) {
          entry.status = 'pending';
          entry.message = 'Queued';
        }
      }
    }
    void runBrowserQueueState(queueToResume);
  } else {
    await finishRun();
    await closeSharedBrowserContext(`Skipped ${skippedSource}`);
  }

  return {
    status: 'ok',
    source: skippedSource,
    snoozedUntil,
    settings: updatedSettings,
  };
}

export function buildCronExpression(intervalHours: number): string {
  const hrs = Math.max(1, Math.min(168, Math.round(intervalHours || 6)));
  if (hrs === 1) return '0 * * * *';
  if (hrs < 24) return `0 */${hrs} * * *`;
  const days = Math.max(1, Math.min(7, Math.round(hrs / 24)));
  return `0 8 */${days} * *`;
}

export function syncFetchCronSchedule(settings: AppSettings): void {
  const enabled = Boolean(settings.fetchSettings?.scheduleEnabled);
  const hours = Math.max(1, Number(settings.fetchSettings?.scheduleIntervalHours) || 6);
  const nextKey = enabled ? `on:${hours}` : 'off';

  if (nextKey === lastScheduledKey) return;
  lastScheduledKey = nextKey;

  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }

  if (!enabled) return;

  const expr = buildCronExpression(hours);
  cronTask = cron.schedule(expr, () => {
    void startSearchRun('scheduled');
  });
}

export async function initializeScheduledFetcher(): Promise<void> {
  try {
    const { settings } = await loadWorkspaceSearchConfig();
    syncFetchCronSchedule(settings);
  } catch {
    // Ignore DB initialization race on startup; first settings/bootstrap load will sync
  }
}
