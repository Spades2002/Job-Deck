import { testOllama } from './llm';
import { analyseJob, getAllAnalyses } from './aiAnalysis';
import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import {
  classifySponsorCandidates,
  extractProfileFromCvText,
  normalizeCompanyName,
} from '../shared/analysis';
import type { AppSettings, JobRecord, ProfileData, SavedSearchConfig, SponsorMatchResult } from '../shared/types';
import {
  clearSessionCookie,
  constantTimeStringEquals,
  createSessionToken,
  getAuthState,
  hashPasswordScrypt,
  parseCookies,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyCsrf,
  verifyPasswordScrypt,
  verifySessionToken,
} from './auth';
import {
  closeActiveSession,
  continueVerificationSession,
  fetchWithPersistentBrowser,
  getActiveSessionInfo,
  getBrowserRuntimeStatus,
  isBrowserEnabled,
  resetBrowserProfile,
  restartChallengeSession,
  touchActiveSession,
} from './browser';
import { parseUploadedCv } from './cvParser';
import {
  ensureDb,
  getMidnightTonightIso,
  isDbConfigured,
  mapJobRow,
  mapProfileRow,
  mapSavedSearchRow,
  mapSettingsRow,
  normalizeFetchSettings,
  PROFILE_PUBLIC_COLUMNS,
} from './db';
import {
  addDemoRememberedHost,
  claimDemoPassword,
  clearDemoSponsors,
  createDemoJob,
  deleteDemoJob,
  deleteDemoSearch,
  getDemoBootstrap,
  getDemoSavedSearches,
  getDemoSettings,
  getDemoUploadedCv,
  markDemoJobViewed,
  matchDemoCompanies,
  saveDemoProfile,
  saveDemoSearch,
  saveDemoSettings,
  saveDemoUploadedCv,
  searchDemoSponsors,
  updateDemoJob,
  uploadDemoSponsorsChunk,
} from './demoStore';
import {
  getFetchProgress,
  getSourceAvailabilityList,
  getSourceLogs,
  resumeVerifiedPlaywrightSearch,
  retrySourceRun,
  saveSnoozeState,
  skipVerifiedPlaywrightSearch,
  startSearchRun,
  syncFetchCronSchedule,
} from './fetchers/orchestrator';
import { safePlainFetchJobUrl, validatePublicUrl } from './ssrf';

async function matchCompaniesAgainstDb(
  companies: string[]
): Promise<Record<string, SponsorMatchResult>> {
  const p = await ensureDb();
  const metaRes = await p.query('SELECT total_count FROM sponsor_meta WHERE id = 1');
  const totalCount = Number(metaRes.rows[0]?.total_count || 0);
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

    const q = await p.query(
      `SELECT organisation_name, normalized_name, town_city, county, type_rating, route
       FROM sponsors
       WHERE normalized_name = $1
          OR normalized_name LIKE $2
          OR normalized_name LIKE $3
       LIMIT 120`,
      [norm, `%${primaryToken}%`, `${prefix}%`]
    );

    const mapped = q.rows.map((r) => ({
      organisationName: String(r.organisation_name),
      normalizedName: String(r.normalized_name),
      townCity: String(r.town_city || ''),
      county: String(r.county || ''),
      typeRating: String(r.type_rating || ''),
      route: String(r.route || ''),
    }));

    results[company] = classifySponsorCandidates(company, mapped, totalCount);
  }

  return results;
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    const dbConfigured = isDbConfigured();
    res.json({ ok: true, dbConfigured, demoMode: !dbConfigured });
  });

  // --------------------------------------------------------------------------
  // AUTH ROUTES
  // --------------------------------------------------------------------------
  app.get('/api/auth/session', async (req, res) => {
    const state = await getAuthState();
    if (!state.dbConfigured && !state.demoMode) {
      res.json({
        authenticated: false,
        dbConfigured: false,
        demoMode: false,
        authMode: state.authMode,
        dbError: state.dbError,
      });
      return;
    }

    if (!state.signingKey) {
      res.json({
        authenticated: false,
        dbConfigured: state.dbConfigured,
        demoMode: state.demoMode,
        authMode: state.authMode,
      });
      return;
    }

    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE_NAME];
    const authenticated = Boolean(token && verifySessionToken(token, state.signingKey));

    res.json({
      authenticated,
      dbConfigured: state.dbConfigured,
      demoMode: state.demoMode,
      authMode: state.authMode,
    });
  });

  app.post('/api/auth/setup', async (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const parsed = z.object({ password: z.string().min(6).max(128) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const state = await getAuthState();
    if (!state.dbConfigured && !state.demoMode) {
      res.status(503).json({ error: state.dbError || 'DATABASE_URL not configured' });
      return;
    }

    if (state.authMode !== 'needs_setup') {
      res.status(409).json({ error: 'Password is already configured. Please sign in.' });
      return;
    }

    const hash = hashPasswordScrypt(parsed.data.password);
    if (state.demoMode) {
      const claimed = claimDemoPassword(hash);
      if (!claimed) {
        res.status(409).json({ error: 'Password was already set. Please sign in.' });
        return;
      }
    } else {
      const p = await ensureDb();
      const updateRes = await p.query(
        `UPDATE app_settings SET claimed_password_hash = $1, updated_at = NOW()
         WHERE id = 1 AND claimed_password_hash IS NULL
         RETURNING id`,
        [hash]
      );

      if (updateRes.rowCount === 0) {
        res.status(409).json({ error: 'Password was already set. Please sign in.' });
        return;
      }
    }

    const refreshed = await getAuthState();
    if (!refreshed.signingKey) {
      res.status(500).json({ error: 'Failed to initialize session key' });
      return;
    }

    const token = createSessionToken(refreshed.signingKey);
    setSessionCookie(req, res, token);
    res.json({ ok: true, authenticated: true });
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const parsed = z.object({ password: z.string().min(1).max(128) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Password is required.' });
      return;
    }

    const state = await getAuthState();
    if (!state.dbConfigured && !state.demoMode) {
      res.status(503).json({ error: state.dbError || 'DATABASE_URL not configured' });
      return;
    }

    if (state.authMode === 'needs_setup') {
      res.status(400).json({ error: 'No password configured yet. Complete initial setup.' });
      return;
    }

    let valid = false;
    if (state.authMode === 'env') {
      const envPass = process.env.APP_PASSWORD?.trim() || '';
      valid = constantTimeStringEquals(parsed.data.password, envPass);
    } else if (state.claimedHash) {
      valid = verifyPasswordScrypt(parsed.data.password, state.claimedHash);
    }

    if (!valid || !state.signingKey) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const token = createSessionToken(state.signingKey);
    setSessionCookie(req, res, token);
    res.json({ ok: true, authenticated: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // PROTECTED ROUTES
  // --------------------------------------------------------------------------
  app.use('/api', requireAuth);

  app.get('/api/bootstrap', async (_req, res) => {
    try {
      if (!isDbConfigured()) {
        const demoBoot = getDemoBootstrap();
        syncFetchCronSchedule(demoBoot.settings);
        res.json({
          ...demoBoot,
          sourceAvailability: getSourceAvailabilityList(demoBoot.settings),
          fetchProgress: getFetchProgress(),
        });
        return;
      }

      const p = await ensureDb();
      const [settingsRes, profileRes, jobsRes, metaRes, searchesRes, logs] = await Promise.all([
        p.query('SELECT * FROM app_settings WHERE id = 1'),
        p.query(`SELECT ${PROFILE_PUBLIC_COLUMNS} FROM profile WHERE id = 1`),
        p.query('SELECT * FROM jobs ORDER BY updated_at DESC, id DESC'),
        p.query('SELECT total_count, filename, uploaded_at FROM sponsor_meta WHERE id = 1'),
        p.query('SELECT * FROM saved_searches ORDER BY created_at ASC, id ASC'),
        getSourceLogs(60),
      ]);

      const settings = mapSettingsRow(settingsRes.rows[0]);
      syncFetchCronSchedule(settings);
      const profile = mapProfileRow(profileRes.rows[0]);
      const jobs = jobsRes.rows.map(mapJobRow);
      const savedSearches = searchesRes.rows.map(mapSavedSearchRow);
      const sponsorMetaRow = metaRes.rows[0] || { total_count: 0, filename: '', uploaded_at: null };
      const sponsorMeta = {
        totalCount: Number(sponsorMetaRow.total_count || 0),
        filename: String(sponsorMetaRow.filename || ''),
        uploadedAt: sponsorMetaRow.uploaded_at
          ? new Date(String(sponsorMetaRow.uploaded_at)).toISOString()
          : null,
      };

      const ukCompanies = jobs.filter((j) => j.market === 'UK').map((j) => j.company);
      const sponsorMatches = await matchCompaniesAgainstDb(ukCompanies);

      res.json({
        demoMode: false,
        settings,
        profile,
        jobs,
        savedSearches,
        sourceLogs: logs,
        sourceAvailability: getSourceAvailabilityList(settings),
        fetchProgress: getFetchProgress(),
        sponsorMeta,
        sponsorMatches,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace' });
    }
  });

  // CV Upload (PDF or DOCX) — stores original bytes unchanged and extracts profile fields
  const cvUploadSchema = z.object({
    filename: z.string().min(1).max(255),
    mimeType: z.string().max(150).optional(),
    dataBase64: z.string().min(1),
  });

  app.post('/api/profile/cv', async (req, res) => {
    const parsedBody = cvUploadSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Please select a valid PDF or DOCX CV file.' });
      return;
    }

    try {
      const parsedCv = await parseUploadedCv(parsedBody.data);
      const extracted = extractProfileFromCvText(parsedCv.extractedText);

      if (!isDbConfigured()) {
        const profile = saveDemoUploadedCv(parsedCv, extracted);
        res.json({ profile });
        return;
      }

      const p = await ensureDb();
      const curRes = await p.query(`SELECT ${PROFILE_PUBLIC_COLUMNS} FROM profile WHERE id = 1`);
      const prev: ProfileData = mapProfileRow(curRes.rows[0]);

      const nextEligibility = {
        ...prev.eligibility,
        degreeClass: extracted.eligibilityUpdates.degreeClass || prev.eligibility.degreeClass,
        percentage: extracted.eligibilityUpdates.percentage || prev.eligibility.percentage,
        cgpa: extracted.eligibilityUpdates.cgpa || prev.eligibility.cgpa,
      };

      const result = await p.query(
        `UPDATE profile SET
          full_name = $1,
          email = $2,
          phone = $3,
          location_uk = $4,
          location_india = $5,
          linkedin_url = $6,
          github_url = $7,
          portfolio_url = $8,
          cv_file_name = $9,
          cv_mime_type = $10,
          cv_file_size = $11,
          cv_file_data = $12,
          cv_uploaded_at = NOW(),
          cv_extracted_text = $13,
          education_level = $14,
          job_titles = $15::jsonb,
          skills = $16::jsonb,
          keywords = $17::jsonb,
          eligibility = $18::jsonb,
          updated_at = NOW()
        WHERE id = 1
        RETURNING ${PROFILE_PUBLIC_COLUMNS}`,
        [
          extracted.fullName || prev.fullName,
          extracted.email || prev.email,
          extracted.phone || prev.phone,
          extracted.locationUk || prev.locationUk,
          extracted.locationIndia || prev.locationIndia,
          extracted.linkedinUrl || prev.linkedinUrl,
          extracted.githubUrl || prev.githubUrl,
          extracted.portfolioUrl || prev.portfolioUrl,
          parsedCv.filename,
          parsedCv.mimeType,
          parsedCv.sizeBytes,
          parsedCv.buffer,
          parsedCv.extractedText,
          extracted.educationLevel || prev.educationLevel,
          JSON.stringify(extracted.jobTitles),
          JSON.stringify(extracted.skills),
          JSON.stringify(extracted.keywords),
          JSON.stringify(nextEligibility),
        ]
      );

      res.json({ profile: mapProfileRow(result.rows[0]) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse uploaded CV' });
    }
  });

  // Download exact original uploaded CV file unchanged
  app.get('/api/profile/cv/download', async (_req, res) => {
    try {
      if (!isDbConfigured()) {
        const file = getDemoUploadedCv();
        if (!file) {
          res.status(404).json({ error: 'No CV file uploaded yet.' });
          return;
        }
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Content-Length', String(file.buffer.length));
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${file.filename.replace(/"/g, '')}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(file.buffer);
        return;
      }

      const p = await ensureDb();
      const rowRes = await p.query(
        'SELECT cv_file_name, cv_mime_type, cv_file_data FROM profile WHERE id = 1'
      );
      const row = rowRes.rows[0];
      const buffer = row?.cv_file_data as Buffer | null | undefined;
      const filename = String(row?.cv_file_name || '');
      if (!buffer || !filename) {
        res.status(404).json({ error: 'No CV file uploaded yet.' });
        return;
      }
      const mimeType = String(row?.cv_mime_type || 'application/octet-stream');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename.replace(/"/g, '')}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to download CV' });
    }
  });

  // Profile update (edits stored profile fields only; never modifies uploaded CV file bytes)
  app.put('/api/profile', async (req, res) => {
    try {
      const body = req.body || {};
      if (!isDbConfigured()) {
        res.json({ profile: saveDemoProfile(body) });
        return;
      }

      const p = await ensureDb();
      const jobTitles = Array.isArray(body.jobTitles)
        ? body.jobTitles.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [];
      const keywords = Array.isArray(body.keywords)
        ? body.keywords.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [];

      const result = await p.query(
        `UPDATE profile SET
          full_name = $1,
          email = $2,
          phone = $3,
          location_uk = $4,
          location_india = $5,
          linkedin_url = $6,
          github_url = $7,
          portfolio_url = $8,
          nationality = $9,
          education_level = $10,
          job_titles = $11::jsonb,
          skills = $12::jsonb,
          keywords = $13::jsonb,
          eligibility = $14::jsonb,
          cover_letter_template = $15,
          updated_at = NOW()
        WHERE id = 1
        RETURNING ${PROFILE_PUBLIC_COLUMNS}`,
        [
          String(body.fullName || ''),
          String(body.email || ''),
          String(body.phone || ''),
          String(body.locationUk || ''),
          String(body.locationIndia || ''),
          String(body.linkedinUrl || ''),
          String(body.githubUrl || ''),
          String(body.portfolioUrl || ''),
          String(body.nationality || ''),
          String(body.educationLevel || ''),
          JSON.stringify(jobTitles),
          JSON.stringify(Array.isArray(body.skills) ? body.skills : []),
          JSON.stringify(keywords),
          JSON.stringify(body.eligibility || {}),
          String(body.coverLetterTemplate || ''),
        ]
      );
      res.json({ profile: mapProfileRow(result.rows[0]) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update profile' });
    }
  });

  // Settings update
  app.put('/api/settings', async (req, res) => {
    try {
      const body = req.body || {};
      if (!isDbConfigured()) {
        const saved = saveDemoSettings(body);
        syncFetchCronSchedule(saved);
        res.json({ settings: saved, sourceAvailability: getSourceAvailabilityList(saved) });
        return;
      }

      const p = await ensureDb();
      const perHostDelay = Math.max(5, Number(body.browserPerHostDelaySeconds) || 5);
      const maxPerHour = Math.max(1, Number(body.browserMaxFetchesPerHour) || 20);
      const rawThresh = body.topMatchThreshold;
      const topMatchThreshold =
        rawThresh !== undefined && rawThresh !== null && Number.isFinite(Number(rawThresh))
          ? Math.max(0, Math.min(100, Math.round(Number(rawThresh))))
          : 75;
      const rememberedHosts = Array.isArray(body.rememberedChallengeHosts)
        ? body.rememberedChallengeHosts.map((h: unknown) => String(h).trim().toLowerCase()).filter(Boolean)
        : [];
      const fetchSettings = normalizeFetchSettings(body.fetchSettings);

      const result = await p.query(
        `UPDATE app_settings SET
          exchange_rate_gbp_to_inr = $1,
          preferred_cities = $2::jsonb,
          aliases = $3::jsonb,
          scoring_weights = $4::jsonb,
          top_match_threshold = $5,
          salary_thresholds = $6::jsonb,
          remembered_challenge_hosts = $7::jsonb,
          browser_per_host_delay_seconds = $8,
          browser_max_fetches_per_hour = $9,
          fetch_settings = $10::jsonb,
          updated_at = NOW()
        WHERE id = 1
        RETURNING *`,
        [
          Number(body.exchangeRateGbpToInr) || 107.5,
          JSON.stringify(body.preferredCities || {}),
          JSON.stringify(body.aliases || []),
          JSON.stringify(body.scoringWeights || {}),
          topMatchThreshold,
          JSON.stringify(body.salaryThresholds || []),
          JSON.stringify(Array.from(new Set(rememberedHosts))),
          perHostDelay,
          maxPerHour,
          JSON.stringify(fetchSettings),
        ]
      );
      const saved = mapSettingsRow(result.rows[0]);
      syncFetchCronSchedule(saved);
      res.json({ settings: saved, sourceAvailability: getSourceAvailabilityList(saved) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update settings' });
    }
  });

  // Saved Searches CRUD & Automated Job Fetcher routes
  const savedSearchSchema = z.object({
    id: z.string().min(1).max(100).optional(),
    name: z.string().min(1).max(160),
    enabled: z.boolean().default(true),
    keywords: z.string().min(1).max(500),
    country: z.enum(['UK', 'India', 'Both']),
    locationText: z.string().max(300).default(''),
    radiusKm: z.number().min(0).max(500).default(50),
    maxAgeDays: z.number().min(1).max(90).default(14),
    sources: z
      .array(
        z.enum([
          'adzuna',
          'reed',
          'jooble',
          'ats_boards',
          'gradcracker',
          'brightnetwork',
          'jobspy',
        ])
      )
      .default([]),
  });

  app.get('/api/searches', async (_req, res) => {
    try {
      if (!isDbConfigured()) {
        res.json({ searches: getDemoSavedSearches() });
        return;
      }
      const p = await ensureDb();
      const rowsRes = await p.query('SELECT * FROM saved_searches ORDER BY created_at ASC, id ASC');
      res.json({ searches: rowsRes.rows.map(mapSavedSearchRow) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load saved searches' });
    }
  });

  app.post('/api/searches', async (req, res) => {
    const parsed = savedSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid saved search configuration' });
      return;
    }
    try {
      const d = parsed.data;
      const id = d.id || `search-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      const record: SavedSearchConfig = {
        id,
        name: d.name.trim(),
        enabled: d.enabled,
        keywords: d.keywords.trim(),
        country: d.country,
        locationText: d.locationText.trim(),
        radiusKm: Math.round(d.radiusKm),
        maxAgeDays: Math.round(d.maxAgeDays),
        sources: d.sources,
      };
      if (!isDbConfigured()) {
        res.status(201).json({ search: saveDemoSearch(record) });
        return;
      }
      const p = await ensureDb();
      const rowRes = await p.query(
        `INSERT INTO saved_searches (id, name, enabled, keywords, country, location_text, radius_km, max_age_days, sources)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           enabled = EXCLUDED.enabled,
           keywords = EXCLUDED.keywords,
           country = EXCLUDED.country,
           location_text = EXCLUDED.location_text,
           radius_km = EXCLUDED.radius_km,
           max_age_days = EXCLUDED.max_age_days,
           sources = EXCLUDED.sources,
           updated_at = NOW()
         RETURNING *`,
        [
          record.id,
          record.name,
          record.enabled,
          record.keywords,
          record.country,
          record.locationText,
          record.radiusKm,
          record.maxAgeDays,
          JSON.stringify(record.sources),
        ]
      );
      res.status(201).json({ search: mapSavedSearchRow(rowRes.rows[0]) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save search' });
    }
  });

  app.put('/api/searches/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    const parsed = savedSearchSchema.safeParse({ ...req.body, id });
    if (!id || !parsed.success) {
      res.status(400).json({ error: 'Invalid search update payload' });
      return;
    }
    try {
      const d = parsed.data;
      const record: SavedSearchConfig = {
        id,
        name: d.name.trim(),
        enabled: d.enabled,
        keywords: d.keywords.trim(),
        country: d.country,
        locationText: d.locationText.trim(),
        radiusKm: Math.round(d.radiusKm),
        maxAgeDays: Math.round(d.maxAgeDays),
        sources: d.sources,
      };
      if (!isDbConfigured()) {
        res.json({ search: saveDemoSearch(record) });
        return;
      }
      const p = await ensureDb();
      const rowRes = await p.query(
        `UPDATE saved_searches SET
           name = $2, enabled = $3, keywords = $4, country = $5,
           location_text = $6, radius_km = $7, max_age_days = $8, sources = $9::jsonb,
           updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          record.id,
          record.name,
          record.enabled,
          record.keywords,
          record.country,
          record.locationText,
          record.radiusKm,
          record.maxAgeDays,
          JSON.stringify(record.sources),
        ]
      );
      if (rowRes.rowCount === 0) {
        res.status(404).json({ error: 'Saved search not found' });
        return;
      }
      res.json({ search: mapSavedSearchRow(rowRes.rows[0]) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update search' });
    }
  });

  app.delete('/api/searches/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Missing search id' });
      return;
    }
    try {
      if (!isDbConfigured()) {
        deleteDemoSearch(id);
        res.json({ ok: true });
        return;
      }
      const p = await ensureDb();
      await p.query('DELETE FROM saved_searches WHERE id = $1', [id]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete search' });
    }
  });

  app.get('/api/fetch/sources', async (_req, res) => {
    try {
      const settings = isDbConfigured()
        ? mapSettingsRow((await (await ensureDb()).query('SELECT * FROM app_settings WHERE id = 1')).rows[0])
        : getDemoSettings();
      const logs = await getSourceLogs(60);
      res.json({
        sources: getSourceAvailabilityList(settings),
        progress: getFetchProgress(),
        logs,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load fetch sources' });
    }
  });

  app.post('/api/llm/test', async (req, res) => {
    try {
      const body = (req.body || {}) as { baseUrl?: string; model?: string; timeoutSeconds?: number };
      const result = await testOllama({
        baseUrl: String(body.baseUrl || ''),
        model: String(body.model || ''),
        timeoutSeconds: Math.max(10, Math.min(600, Number(body.timeoutSeconds) || 120)),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : 'Test failed' });
    }
  });

  app.get('/api/ai/analyses', async (_req, res) => {
    try {
      res.json({ analyses: await getAllAnalyses() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load AI analyses' });
    }
  });

  app.post('/api/jobs/:id/ai-analysis', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job id' });
      return;
    }
    try {
      let job: JobRecord | undefined;
      let profile: ProfileData;
      let settings: AppSettings;
      if (!isDbConfigured()) {
        const boot = getDemoBootstrap();
        job = boot.jobs.find((j) => j.id === id);
        profile = boot.profile;
        settings = boot.settings;
      } else {
        const p = await ensureDb();
        const [jobRes, profileRes, settingsRes] = await Promise.all([
          p.query('SELECT * FROM jobs WHERE id = $1', [id]),
          p.query(`SELECT ${PROFILE_PUBLIC_COLUMNS} FROM profile WHERE id = 1`),
          p.query('SELECT * FROM app_settings WHERE id = 1'),
        ]);
        job = jobRes.rowCount ? mapJobRow(jobRes.rows[0]) : undefined;
        profile = mapProfileRow(profileRes.rows[0]);
        settings = mapSettingsRow(settingsRes.rows[0]);
      }
      if (!job) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      const llm = settings.fetchSettings?.llm;
      if (!llm || !llm.enabled) {
        res.status(400).json({ error: 'Local AI is switched off. Turn it on in Settings first.' });
        return;
      }
      const analysis = await analyseJob(job, profile, llm);
      res.json({ analysis });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AI analysis failed' });
    }
  });

  app.post('/api/fetch/run', async (req, res) => {
    const parsed = z.object({ searchId: z.string().optional() }).safeParse(req.body || {});
    try {
      const progress = await startSearchRun('manual', parsed.success ? parsed.data.searchId : undefined);
      res.json({ progress });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start job search' });
    }
  });

  app.get('/api/fetch/status', async (_req, res) => {
    try {
      const logs = await getSourceLogs(60);
      res.json({ progress: getFetchProgress(), logs });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read fetch status' });
    }
  });

  app.post('/api/fetch/verification/:token/continue', async (req, res) => {
    const token = String(req.params.token || '');
    try {
      const result = await resumeVerifiedPlaywrightSearch(token);
      res.json({ ...result, progress: getFetchProgress() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to resume verification' });
    }
  });

  app.post('/api/fetch/verification/:token/skip', async (req, res) => {
    const token = String(req.params.token || '');
    const snoozeToday = Boolean(req.body?.snoozeToday);
    try {
      const result = await skipVerifiedPlaywrightSearch(token, snoozeToday);
      res.json({ ...result, progress: getFetchProgress() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to skip verification source' });
    }
  });

  app.post('/api/fetch/retry-source', async (req, res) => {
    const parsed = z
      .object({
        source: z.enum([
          'adzuna',
          'reed',
          'jooble',
          'ats_boards',
          'gradcracker',
          'brightnetwork',
          'jobspy',
        ]),
      })
      .safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid source parameter' });
      return;
    }
    try {
      const result = await retrySourceRun(parsed.data.source);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to retry source' });
    }
  });

  // Fetch URL server-side: plain fetch first, then persistent browser if challenged or remembered host
  app.post('/api/jobs/fetch-url', async (req, res) => {
    const parsed = z
      .object({
        url: z.string().url().max(2000),
        unsnooze: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ status: 'fallback', ok: false, fallbackRequired: true, error: 'Please provide a valid http/https URL.' });
      return;
    }

    try {
      let settings = isDbConfigured()
        ? mapSettingsRow((await (await ensureDb()).query('SELECT * FROM app_settings WHERE id = 1')).rows[0])
        : getDemoSettings();

      let targetHost = '';
      try {
        const u = await validatePublicUrl(parsed.data.url);
        targetHost = u.hostname.toLowerCase();
      } catch (err) {
        res.status(200).json({
          status: 'fallback',
          ok: false,
          fallbackRequired: true,
          error: err instanceof Error ? err.message : 'Blocked URL.',
        });
        return;
      }

      if (parsed.data.unsnooze && targetHost) {
        settings = await saveSnoozeState({ host: targetHost, untilIso: null });
      }

      const hostSnoozeIso = settings.fetchSettings?.snoozedHostsUntil?.[targetHost];
      const isHostSnoozed =
        Boolean(hostSnoozeIso) && Date.parse(String(hostSnoozeIso)) > Date.now();
      const isRememberedChallengeHost = settings.rememberedChallengeHosts.includes(targetHost);

      if (!isRememberedChallengeHost) {
        const plain = await safePlainFetchJobUrl(parsed.data.url);
        if (plain.status === 'ok') {
          res.json({ status: 'ok', ok: true, data: plain.data });
          return;
        }
        if (plain.status === 'blocked') {
          res.status(200).json({
            status: 'fallback',
            ok: false,
            fallbackRequired: true,
            error: plain.reason,
          });
          return;
        }
        if (isHostSnoozed) {
          res.status(200).json({
            status: 'fallback',
            ok: false,
            fallbackRequired: true,
            snoozedHost: targetHost,
            error: `Verification prompts for ${targetHost} are snoozed until midnight. Click Retry Host to check anyway, use the bookmarklet, or paste the description.`,
          });
          return;
        }
        if (!isBrowserEnabled()) {
          res.status(200).json({
            status: 'fallback',
            ok: false,
            fallbackRequired: true,
            error: `${plain.reason}. Remote browser is disabled (BROWSER_ENABLED=false) — use the bookmarklet or paste the description.`,
          });
          return;
        }

        const browserRes = await fetchWithPersistentBrowser(parsed.data.url, settings, {
          reasonHint: plain.reason,
        });
        if (browserRes.status === 'ok') {
          res.json({ status: 'ok', ok: true, data: browserRes.data });
          return;
        }
        if (browserRes.status === 'needs_verification') {
          res.json({
            status: 'needs_verification',
            ok: false,
            host: browserRes.host,
            reason: browserRes.reason,
            sessionToken: browserRes.sessionToken,
            viewerPath: browserRes.viewerPath,
            expiresAt: browserRes.expiresAt,
          });
          return;
        }
        res.status(200).json({
          status: 'fallback',
          ok: false,
          fallbackRequired: true,
          error: browserRes.reason,
        });
        return;
      }

      if (isHostSnoozed) {
        res.status(200).json({
          status: 'fallback',
          ok: false,
          fallbackRequired: true,
          snoozedHost: targetHost,
          error: `Verification prompts for ${targetHost} are snoozed until midnight. Click Retry Host to check anyway, use the bookmarklet, or paste the description.`,
        });
        return;
      }

      // Host previously required verification: go straight to persistent browser profile
      if (!isBrowserEnabled()) {
        res.status(200).json({
          status: 'fallback',
          ok: false,
          fallbackRequired: true,
          error: `${targetHost} previously required browser verification, and BROWSER_ENABLED is false. Use the bookmarklet or paste manually.`,
        });
        return;
      }

      const browserRes = await fetchWithPersistentBrowser(parsed.data.url, settings);
      if (browserRes.status === 'ok') {
        res.json({ status: 'ok', ok: true, data: browserRes.data });
        return;
      }
      if (browserRes.status === 'needs_verification') {
        res.json({
          status: 'needs_verification',
          ok: false,
          host: browserRes.host,
          reason: browserRes.reason,
          sessionToken: browserRes.sessionToken,
          viewerPath: browserRes.viewerPath,
          expiresAt: browserRes.expiresAt,
        });
        return;
      }
      res.status(200).json({
        status: 'fallback',
        ok: false,
        fallbackRequired: true,
        error: browserRes.reason,
      });
    } catch (err) {
      res.status(200).json({
        status: 'fallback',
        ok: false,
        fallbackRequired: true,
        error: err instanceof Error ? err.message : 'Failed to fetch URL. Use the bookmarklet or paste manually.',
      });
    }
  });

  // Remote Browser Human Verification & Status Endpoints
  app.get('/api/browser/status', async (_req, res) => {
    try {
      const settings = isDbConfigured()
        ? mapSettingsRow((await (await ensureDb()).query('SELECT * FROM app_settings WHERE id = 1')).rows[0])
        : getDemoSettings();
      res.json(getBrowserRuntimeStatus(settings));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load browser status' });
    }
  });

  app.post('/api/browser/session/:token/continue', async (req, res) => {
    const token = String(req.params.token || '');
    try {
      const result = await continueVerificationSession(token);
      if (result.status === 'ok') {
        let updatedHosts: string[];
        if (!isDbConfigured()) {
          updatedHosts = addDemoRememberedHost(result.host);
        } else {
          const p = await ensureDb();
          const settingsRes = await p.query('SELECT * FROM app_settings WHERE id = 1');
          const settings = mapSettingsRow(settingsRes.rows[0]);
          updatedHosts = Array.from(
            new Set([...settings.rememberedChallengeHosts, result.host])
          );
          await p.query(
            `UPDATE app_settings SET remembered_challenge_hosts = $1::jsonb, updated_at = NOW() WHERE id = 1`,
            [JSON.stringify(updatedHosts)]
          );
        }
        res.json({
          status: 'ok',
          ok: true,
          host: result.host,
          data: result.data,
          rememberedChallengeHosts: updatedHosts,
        });
        return;
      }
      if (result.status === 'still_challenged') {
        res.status(200).json({
          status: 'still_challenged',
          ok: false,
          error: result.reason,
        });
        return;
      }
      res.status(200).json({
        status: 'invalid',
        ok: false,
        fallbackRequired: true,
        error: result.reason,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to continue session' });
    }
  });

  app.post('/api/browser/session/:token/ping', (req, res) => {
    const ok = touchActiveSession(String(req.params.token || ''));
    res.json({ ok });
  });

  app.post('/api/browser/session/:token/cancel', async (req, res) => {
    const token = String(req.params.token || '');
    const snoozeToday = Boolean(req.body?.snoozeToday);
    const info = getActiveSessionInfo(token);
    const host = String(req.body?.host || info?.host || '').trim().toLowerCase();

    await closeActiveSession(snoozeToday ? 'Skipped and snoozed until midnight' : 'Skipped by user');

    let settings;
    if (snoozeToday && host) {
      settings = await saveSnoozeState({ host, untilIso: getMidnightTonightIso() });
    }
    res.json({ ok: true, settings });
  });

  app.post('/api/browser/session/:token/restart', async (req, res) => {
    try {
      const settings = isDbConfigured()
        ? mapSettingsRow((await (await ensureDb()).query('SELECT * FROM app_settings WHERE id = 1')).rows[0])
        : getDemoSettings();
      const result = await restartChallengeSession(String(req.params.token || ''), settings);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restart session' });
    }
  });

  app.post('/api/browser/reset-profile', async (_req, res) => {
    try {
      await resetBrowserProfile();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset browser profile' });
    }
  });

  // Create / update job schemas
  const jobBaseSchema = z.object({
    market: z.enum(['UK', 'India']),
    title: z.string().min(1).max(200),
    company: z.string().min(1).max(200),
    location: z.string().max(200),
    url: z
      .string()
      .max(2000)
      .refine((v) => !v || /^https?:\/\//i.test(v), 'URL must start with http:// or https://'),
    source: z.string().max(100),
    salaryRaw: z.string().max(200),
    salaryMin: z.number().nullable(),
    salaryMax: z.number().nullable(),
    salaryCurrency: z.enum(['GBP', 'INR']),
    salaryPeriod: z.enum(['annual', 'monthly']),
    socCode: z.string().max(32),
    socGoingRateGbp: z.number().nullable(),
    closingDate: z.string().max(64),
    deadline: z.string().max(64),
    followUpDate: z.string().max(64),
    status: z.enum([
      'Discovered',
      'Saved',
      'Applied',
      'Interview',
      'Offer',
      'Rejected',
      'Dismissed',
    ]),
    notes: z.string().max(10000),
    manualBonus: z.number().min(0).max(5),
    description: z.string().min(1).max(100000),
    checkedMissingTerms: z.array(z.any()),
    selectedBulletIds: z.array(z.string()),
    coverLetterDraft: z.string().max(20000),
  });

  const jobPayloadSchema = z.object({
    market: jobBaseSchema.shape.market,
    title: jobBaseSchema.shape.title,
    company: jobBaseSchema.shape.company,
    location: jobBaseSchema.shape.location.default(''),
    url: jobBaseSchema.shape.url.default(''),
    source: jobBaseSchema.shape.source.default('Manual'),
    salaryRaw: jobBaseSchema.shape.salaryRaw.default(''),
    salaryMin: jobBaseSchema.shape.salaryMin.default(null),
    salaryMax: jobBaseSchema.shape.salaryMax.default(null),
    salaryCurrency: jobBaseSchema.shape.salaryCurrency.default('GBP'),
    salaryPeriod: jobBaseSchema.shape.salaryPeriod.default('annual'),
    socCode: jobBaseSchema.shape.socCode.default(''),
    socGoingRateGbp: jobBaseSchema.shape.socGoingRateGbp.default(null),
    closingDate: jobBaseSchema.shape.closingDate.default(''),
    deadline: jobBaseSchema.shape.deadline.default(''),
    followUpDate: jobBaseSchema.shape.followUpDate.default(''),
    status: jobBaseSchema.shape.status.default('Saved'),
    notes: jobBaseSchema.shape.notes.default(''),
    manualBonus: jobBaseSchema.shape.manualBonus.default(0),
    description: jobBaseSchema.shape.description,
    checkedMissingTerms: jobBaseSchema.shape.checkedMissingTerms.default([]),
    selectedBulletIds: jobBaseSchema.shape.selectedBulletIds.default([]),
    coverLetterDraft: jobBaseSchema.shape.coverLetterDraft.default(''),
  });

  const jobUpdateSchema = jobBaseSchema.partial();

  app.post('/api/jobs', async (req, res) => {
    const parsed = jobPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job payload', details: parsed.error.flatten() });
      return;
    }
    try {
      const d = parsed.data;
      if (!isDbConfigured()) {
        const job = createDemoJob(d);
        const sponsorMatches = job.market === 'UK' ? matchDemoCompanies([job.company]) : {};
        res.status(201).json({ job, sponsorMatches });
        return;
      }

      const p = await ensureDb();
      const result = await p.query(
        `INSERT INTO jobs (
          market, title, company, location, url, source,
          salary_raw, salary_min, salary_max, salary_currency, salary_period,
          soc_code, soc_going_rate_gbp, closing_date, deadline, follow_up_date,
          status, notes, manual_bonus, description,
          checked_missing_terms, selected_bullet_ids, cover_letter_draft
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11,
          $12, $13, $14, $15, $16,
          $17, $18, $19, $20,
          $21::jsonb, $22::jsonb, $23
        ) RETURNING *`,
        [
          d.market, d.title, d.company, d.location, d.url, d.source,
          d.salaryRaw, d.salaryMin, d.salaryMax, d.salaryCurrency, d.salaryPeriod,
          d.socCode, d.socGoingRateGbp, d.closingDate, d.deadline, d.followUpDate,
          d.status, d.notes, d.manualBonus, d.description,
          JSON.stringify(d.checkedMissingTerms),
          JSON.stringify(d.selectedBulletIds),
          d.coverLetterDraft,
        ]
      );
      const job = mapJobRow(result.rows[0]);
      const sponsorMatches = job.market === 'UK' ? await matchCompaniesAgainstDb([job.company]) : {};
      res.status(201).json({ job, sponsorMatches });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create job' });
    }
  });

  app.put('/api/jobs/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job id' });
      return;
    }
    const parsed = jobUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job update payload' });
      return;
    }

    try {
      if (!isDbConfigured()) {
        const job = updateDemoJob(id, parsed.data);
        if (!job) {
          res.status(404).json({ error: 'Job not found' });
          return;
        }
        const sponsorMatches = job.market === 'UK' ? matchDemoCompanies([job.company]) : {};
        res.json({ job, sponsorMatches });
        return;
      }

      const p = await ensureDb();
      const existingRes = await p.query('SELECT * FROM jobs WHERE id = $1', [id]);
      if (existingRes.rowCount === 0) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      const existing = mapJobRow(existingRes.rows[0]);
      const d = { ...existing, ...parsed.data };

      const result = await p.query(
        `UPDATE jobs SET
          market = $1, title = $2, company = $3, location = $4, url = $5, source = $6,
          salary_raw = $7, salary_min = $8, salary_max = $9, salary_currency = $10, salary_period = $11,
          soc_code = $12, soc_going_rate_gbp = $13, closing_date = $14, deadline = $15, follow_up_date = $16,
          status = $17, notes = $18, manual_bonus = $19, description = $20,
          checked_missing_terms = $21::jsonb, selected_bullet_ids = $22::jsonb, cover_letter_draft = $23,
          updated_at = NOW()
        WHERE id = $24
        RETURNING *`,
        [
          d.market, d.title, d.company, d.location, d.url, d.source,
          d.salaryRaw, d.salaryMin, d.salaryMax, d.salaryCurrency, d.salaryPeriod,
          d.socCode, d.socGoingRateGbp, d.closingDate, d.deadline, d.followUpDate,
          d.status, d.notes, d.manualBonus, d.description,
          JSON.stringify(d.checkedMissingTerms),
          JSON.stringify(d.selectedBulletIds),
          d.coverLetterDraft,
          id,
        ]
      );
      const job = mapJobRow(result.rows[0]);
      const sponsorMatches = job.market === 'UK' ? await matchCompaniesAgainstDb([job.company]) : {};
      res.json({ job, sponsorMatches });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update job' });
    }
  });

  app.post('/api/jobs/:id/viewed', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job id' });
      return;
    }
    try {
      if (!isDbConfigured()) {
        const job = markDemoJobViewed(id);
        if (!job) {
          res.status(404).json({ error: 'Job not found' });
          return;
        }
        res.json({ job });
        return;
      }

      const p = await ensureDb();
      const result = await p.query(
        'UPDATE jobs SET is_new = FALSE WHERE id = $1 RETURNING *',
        [id]
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      res.json({ job: mapJobRow(result.rows[0]) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to mark job viewed' });
    }
  });

  app.delete('/api/jobs/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job id' });
      return;
    }
    try {
      if (!isDbConfigured()) {
        deleteDemoJob(id);
        res.json({ ok: true });
        return;
      }

      const p = await ensureDb();
      await p.query('DELETE FROM jobs WHERE id = $1', [id]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete job' });
    }
  });

  // Sponsor Register CSV upload (chunked for Vercel 4.5MB limit & 60s timeout)
  const sponsorUploadSchema = z.object({
    mode: z.enum(['replace', 'append']),
    filename: z.string().max(255).default('sponsors.csv'),
    rows: z
      .array(
        z.object({
          organisationName: z.string().max(300),
          normalizedName: z.string().max(300),
          townCity: z.string().max(150).default(''),
          county: z.string().max(150).default(''),
          typeRating: z.string().max(150).default(''),
          route: z.string().max(150).default(''),
        })
      )
      .max(8000),
  });

  app.post('/api/sponsors/upload', async (req, res) => {
    const parsed = sponsorUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sponsor upload batch' });
      return;
    }
    try {
      const { mode, filename, rows } = parsed.data;
      if (!isDbConfigured()) {
        const totalCount = uploadDemoSponsorsChunk(mode, filename, rows);
        res.json({ ok: true, totalCount });
        return;
      }

      const p = await ensureDb();
      if (mode === 'replace') {
        await p.query('TRUNCATE TABLE sponsors RESTART IDENTITY');
      }
      if (rows.length > 0) {
        const orgs = rows.map((r) => r.organisationName);
        const norms = rows.map((r) => r.normalizedName);
        const towns = rows.map((r) => r.townCity);
        const counties = rows.map((r) => r.county);
        const ratings = rows.map((r) => r.typeRating);
        const routes = rows.map((r) => r.route);

        await p.query(
          `INSERT INTO sponsors (organisation_name, normalized_name, town_city, county, type_rating, route)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[])`,
          [orgs, norms, towns, counties, ratings, routes]
        );
      }

      const countRes = await p.query('SELECT COUNT(*)::int AS cnt FROM sponsors');
      const totalCount = Number(countRes.rows[0]?.cnt || 0);
      await p.query(
        `UPDATE sponsor_meta SET total_count = $1, filename = $2, uploaded_at = NOW() WHERE id = 1`,
        [totalCount, filename]
      );

      res.json({ ok: true, totalCount });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save sponsor rows' });
    }
  });

  app.get('/api/sponsors/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ results: [] });
      return;
    }
    try {
      if (!isDbConfigured()) {
        res.json({ results: searchDemoSponsors(q) });
        return;
      }

      const p = await ensureDb();
      const norm = normalizeCompanyName(q);
      const rowsRes = await p.query(
        `SELECT organisation_name, town_city, county, type_rating, route
         FROM sponsors
         WHERE lower(organisation_name) LIKE $1 OR normalized_name LIKE $2
         ORDER BY length(organisation_name) ASC
         LIMIT 50`,
        [`%${q.toLowerCase()}%`, `%${norm || q.toLowerCase()}%`]
      );
      res.json({
        results: rowsRes.rows.map((r) => ({
          organisationName: String(r.organisation_name),
          townCity: String(r.town_city || ''),
          county: String(r.county || ''),
          typeRating: String(r.type_rating || ''),
          route: String(r.route || ''),
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sponsor search failed' });
    }
  });

  app.post('/api/sponsors/match', async (req, res) => {
    const parsed = z.object({ companies: z.array(z.string().max(250)).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid companies list' });
      return;
    }
    try {
      const sponsorMatches = isDbConfigured()
        ? await matchCompaniesAgainstDb(parsed.data.companies)
        : matchDemoCompanies(parsed.data.companies);
      res.json({ sponsorMatches });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sponsor match failed' });
    }
  });

  app.delete('/api/sponsors', async (_req, res) => {
    try {
      if (!isDbConfigured()) {
        clearDemoSponsors();
        res.json({ ok: true });
        return;
      }

      const p = await ensureDb();
      await p.query('TRUNCATE TABLE sponsors RESTART IDENTITY');
      await p.query(`UPDATE sponsor_meta SET total_count = 0, filename = '', uploaded_at = NULL WHERE id = 1`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear sponsor register' });
    }
  });

  return app;
}
