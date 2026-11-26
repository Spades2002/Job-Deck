import { checkRequirements, hasRequirements, parseRequirements } from '../shared/requirements';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  EyeOff,
  ExternalLink,
  FileText,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AiJobAnalysis } from '../shared/types';
import { buildJobInsights } from '../shared/jobInsights';
import {
  analyzeJob,
  cleanJobDescription,
  estimateMissingTermGains,
  formatDateDDMMYYYY,
  formatSalaryDisplay,
  rankProfileBullets,
  renderCoverLetterPlaceholders,
  sponsorshipNeededFor,
} from '../shared/analysis';
import type {
  AppSettings,
  JobAnalysis,
  JobRecord,
  ProfileData,
  SkillItem,
  SponsorMatchResult,
} from '../shared/types';

const LAST_VISIT_STORAGE_KEY = 'jobdeck-top-matches-last-visit';

interface TopMatchesPageProps {
  jobs: JobRecord[];
  profile: ProfileData;
  settings: AppSettings;
  sponsorMatches: Record<string, SponsorMatchResult>;
  onJobUpdated: (job: JobRecord, newMatches?: Record<string, SponsorMatchResult>) => void;
  onProfileSaved: (profile: ProfileData) => void;
  onSelectJob: (jobId: number) => void;
  onGoToSettings: () => void;
  onGoToSearch: () => void;
  /** Saved view: shows jobs that earlier runs moved out of Top Matches. */
  archivedView?: boolean;
}

interface AnalyzedEntry {
  job: JobRecord;
  analysis: JobAnalysis;
  isNewSinceVisit: boolean;
}

export function TopMatchesPage({
  jobs,
  profile,
  settings,
  sponsorMatches,
  onJobUpdated,
  onProfileSaved,
  onSelectJob,
  onGoToSettings,
  onGoToSearch,
  archivedView = false,
}: TopMatchesPageProps) {
  const threshold = Number.isFinite(settings.topMatchThreshold) ? settings.topMatchThreshold : 75;

  const [previousVisitIso, setPreviousVisitIso] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_VISIT_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  // Record current visit timestamp on unmount so "New" badges remain visible during the visit
  useEffect(() => {
    return () => {
      try {
        localStorage.setItem(LAST_VISIT_STORAGE_KEY, new Date().toISOString());
      } catch {
        // ignore storage restrictions
      }
    };
  }, []);

  const [aiAnalyses, setAiAnalyses] = useState<Record<number, AiJobAnalysis>>({});
  const [aiBusyIds, setAiBusyIds] = useState<number[]>([]);
  const [aiErrors, setAiErrors] = useState<Record<number, string>>({});
  const aiEnabled = Boolean(settings.fetchSettings?.llm?.enabled);
  const [batchRunning, setBatchRunning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getAiAnalyses()
      .then((r) => {
        if (!cancelled) setAiAnalyses(r.analyses || {});
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const runAi = async (jobId: number): Promise<void> => {
    setAiBusyIds((ids) => (ids.includes(jobId) ? ids : [...ids, jobId]));
    setAiErrors((e) => {
      const { [jobId]: _drop, ...rest } = e;
      return rest;
    });
    try {
      const res = await api.analyseJobWithAi(jobId);
      setAiAnalyses((a) => ({ ...a, [jobId]: res.analysis }));
    } catch (err) {
      setAiErrors((e) => ({ ...e, [jobId]: err instanceof Error ? err.message : 'AI analysis failed' }));
    } finally {
      setAiBusyIds((ids) => ids.filter((x) => x !== jobId));
    }
  };

  const [showAllJobs, setShowAllJobs] = useState(false);
  const [onlySearchCountries, setOnlySearchCountries] = useState(true);
  const searchCountries = settings.fetchSettings?.searchPlan?.countries ?? [];
  const countryLabel = searchCountries.length > 0 ? searchCountries.join(' and ') : 'all countries';
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [coverOpenForId, setCoverOpenForId] = useState<number | null>(null);
  const [coverDrafts, setCoverDrafts] = useState<Record<number, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeJobs = useMemo(() => jobs.filter((j) => j.status !== 'Dismissed' && Boolean(j.archived) === archivedView), [jobs, archivedView]);

  const analyzed = useMemo<AnalyzedEntry[]>(() => {
    const prevMs = previousVisitIso ? Date.parse(previousVisitIso) : NaN;
    return activeJobs
      .map((job) => {
        const analysis = analyzeJob(job, profile, settings);
        const createdMs = Date.parse(job.createdAt);
        const createdSinceLastVisit =
          Number.isFinite(prevMs) && Number.isFinite(createdMs) && createdMs > prevMs;
        return {
          job,
          analysis,
          isNewSinceVisit: Boolean(job.isNew || createdSinceLastVisit),
        };
      })
      .sort((a, b) => {
        if (b.analysis.score.total !== a.analysis.score.total) {
          return b.analysis.score.total - a.analysis.score.total;
        }
        return b.job.id - a.job.id;
      });
  }, [activeJobs, profile, settings, previousVisitIso]);

  const priorityReq = useMemo(
    () => parseRequirements(settings.fetchSettings?.searchPlan?.prioritiseText || ''),
    [settings.fetchSettings?.searchPlan?.prioritiseText]
  );

  const aboveThreshold = useMemo(
    () =>
      analyzed.filter((item) => {
        if (item.analysis.score.total < threshold) return false;
        if (onlySearchCountries && searchCountries.length > 0 && !searchCountries.includes(item.job.market)) return false;
        if (!hasRequirements(priorityReq)) return true;
        const licensed = item.job.market === 'UK' ? sponsorMatches[item.job.company]?.status === 'Licensed sponsor' : undefined;
        return checkRequirements(item.job, priorityReq, licensed).ok;
      }),
    [analyzed, threshold, priorityReq, sponsorMatches, onlySearchCountries, searchCountries]
  );

  const visibleEntries = showAllJobs ? analyzed : aboveThreshold;
  const newTopCount = aboveThreshold.filter((x) => x.isNewSinceVisit).length;

  const handleMarkAllSeen = async () => {
    const nowIso = new Date().toISOString();
    try {
      localStorage.setItem(LAST_VISIT_STORAGE_KEY, nowIso);
    } catch {
      // ignore
    }
    setPreviousVisitIso(nowIso);
    const toMark = aboveThreshold.filter((x) => x.job.isNew).map((x) => x.job.id);
    for (const id of toMark) {
      try {
        const res = await api.markJobViewed(id);
        onJobUpdated(res.job);
      } catch {
        // non-blocking
      }
    }
  };

  const handleToggleExpand = (entry: AnalyzedEntry) => {
    const nextId = expandedId === entry.job.id ? null : entry.job.id;
    setExpandedId(nextId);
    if (nextId !== null && entry.job.isNew) {
      onJobUpdated({ ...entry.job, isNew: false });
      api.markJobViewed(entry.job.id).catch(() => {});
    }
  };

  const handleSaveToTracker = async (job: JobRecord) => {
    setError('');
    setNotice('');
    setBusyKey(`save-${job.id}`);
    try {
      const res = await api.updateJob(job.id, { status: 'Saved', isNew: false });
      onJobUpdated(res.job, res.sponsorMatches);
      setNotice(`Saved "${job.title}" to your Tracker.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save job to tracker');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismiss = async (job: JobRecord) => {
    setError('');
    setNotice('');
    setBusyKey(`dismiss-${job.id}`);
    try {
      const res = await api.updateJob(job.id, { status: 'Dismissed', isNew: false });
      onJobUpdated(res.job, res.sponsorMatches);
      if (expandedId === job.id) setExpandedId(null);
      setNotice(`Dismissed "${job.title}". It will not reappear on future search runs.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dismiss job');
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenuinelyHaveSkill = async (
    entry: AnalyzedEntry,
    term: string,
    category: SkillItem['category']
  ) => {
    setError('');
    setNotice('');
    const cleanName = term.trim();
    if (!cleanName) return;

    const alreadyInSkills = profile.skills.some(
      (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    const alreadyInKeywords = profile.keywords.some(
      (k) => k.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (alreadyInSkills || alreadyInKeywords) return;

    setBusyKey(`skill-${entry.job.id}-${cleanName}`);
    try {
      const newSkill: SkillItem = {
        id: `sk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        category,
      };
      const nextProfile: ProfileData = {
        ...profile,
        skills: [...profile.skills, newSkill],
      };
      const res = await api.saveProfile(nextProfile);
      onProfileSaved(res.profile);
      const rescored = analyzeJob(entry.job, res.profile, settings);
      setNotice(
        `Added "${cleanName}" to your Profile skills (uploaded CV unchanged). Score updated: ${entry.analysis.score.total} -> ${rescored.score.total}/100.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile skill');
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenCoverLetter = (entry: AnalyzedEntry) => {
    const id = entry.job.id;
    if (coverOpenForId === id) {
      setCoverOpenForId(null);
      return;
    }
    if (!coverDrafts[id]) {
      const bullets = rankProfileBullets(entry.job, profile, settings);
      const rendered =
        entry.job.coverLetterDraft ||
        renderCoverLetterPlaceholders(
          profile.coverLetterTemplate,
          entry.job,
          profile,
          entry.analysis,
          bullets
        );
      setCoverDrafts((prev) => ({ ...prev, [id]: rendered }));
    }
    setCoverOpenForId(id);
  };

  const handleSaveCoverDraft = async (job: JobRecord) => {
    const text = coverDrafts[job.id] ?? '';
    setError('');
    setBusyKey(`cover-${job.id}`);
    try {
      const res = await api.updateJob(job.id, { coverLetterDraft: text });
      onJobUpdated(res.job, res.sponsorMatches);
      setNotice(`Saved cover letter draft for "${job.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save cover letter draft');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyCoverLetter = async (jobId: number) => {
    const text = coverDrafts[jobId] ?? '';
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Cover letter copied to clipboard.');
    } catch {
      setError('Clipboard access was denied by the browser.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary & Controls Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              {archivedView ? 'Saved' : 'Top Matches'} ({threshold}+)
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {aboveThreshold.length} of {analyzed.length} active role
              {analyzed.length === 1 ? '' : 's'}
              {newTopCount > 0 ? ` · ${newTopCount} new since last visit` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {archivedView
              ? 'Top Matches from earlier runs move here after each new search. Jobs you track stay where they are.'
              : 'Ranked highest score first against your stored profile & CV keywords. Lower-scoring jobs stay stored and hidden unless toggled below.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {newTopCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllSeen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Mark all seen</span>
            </button>
          )}
          {aiEnabled && aboveThreshold.length > 0 && (
            <button
              type="button"
              disabled={batchRunning}
              onClick={async () => {
                setBatchRunning(true);
                for (const item of aboveThreshold) {
                  if (!aiAnalyses[item.job.id]) await runAi(item.job.id);
                }
                setBatchRunning(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {batchRunning
                  ? 'Analysing top matches'
                  : `AI-analyse top matches (${aboveThreshold.filter((x) => !aiAnalyses[x.job.id]).length} left)`}
              </span>
            </button>
          )}
          {searchCountries.length > 0 && (
            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <input
                type="checkbox"
                checked={onlySearchCountries}
                onChange={(e) => setOnlySearchCountries(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Only {countryLabel} (my search)</span>
            </label>
          )}
          <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={showAllJobs}
              onChange={(e) => setShowAllJobs(e.target.checked)}
              className="rounded border-slate-300 text-blue-700"
            />
            <span>Show all jobs ({analyzed.length})</span>
          </label>
          <button
            type="button"
            onClick={onGoToSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Threshold: {threshold}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-3 py-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {visibleEntries.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {analyzed.length === 0
              ? 'No active jobs stored yet'
              : `No jobs scored ${threshold}+ yet`}
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            {analyzed.length === 0
              ? 'Run a search on the Job Search page or upload your CV on Profile & CV first.'
              : `${analyzed.length} lower-scoring job${analyzed.length === 1 ? ' is' : 's are'} stored below ${threshold}. Toggle "Show all jobs" to inspect them or adjust the threshold in Settings.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {analyzed.length > 0 && !showAllJobs && (
              <button
                type="button"
                onClick={() => setShowAllJobs(true)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Show all jobs ({analyzed.length})
              </button>
            )}
            <button
              type="button"
              onClick={onGoToSearch}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              Go to Job Search
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleEntries.map((entry) => {
            const { job, analysis, isNewSinceVisit } = entry;
            const isExpanded = expandedId === job.id;
            const salaryDisp = formatSalaryDisplay(job, settings.exchangeRateGbpToInr);
            const sponsorMatch =
              job.market === 'UK'
                ? sponsorMatches[job.company] || { status: 'Not found', candidates: [] }
                : null;
            const cleanedText = isExpanded ? cleanJobDescription(job.description) : '';
            const matchedAts = isExpanded
              ? analysis.atsTerms.filter((t) => t.matchStatus !== 'Missing')
              : [];
            const missingGains = isExpanded
              ? estimateMissingTermGains(job, profile, settings, analysis)
              : [];
            const ruleInsights = isExpanded ? buildJobInsights(job, analysis, profile) : null;
            const ai = aiAnalyses[job.id];
            const aiBusy = aiBusyIds.includes(job.id);
            const insights =
              ai && ruleInsights
                ? {
                    summary: ai.summary || ruleInsights.summary,
                    highlights: ai.highlights.length > 0 ? ai.highlights : ruleInsights.highlights,
                    offers: ai.offers,
                    wants: ai.wants,
                    missingOrUnclear: ai.missingOrUnclear,
                  }
                : ruleInsights;
            const hasUrl = Boolean(job.url && /^https?:\/\//i.test(job.url));
            const inTracker = job.status !== 'Discovered';

            return (
              <div
                key={job.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                {/* Card Header (Always Visible) */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleToggleExpand(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleExpand(entry);
                    }
                  }}
                  className="p-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        {job.title}
                      </h3>
                      {isNewSinceVisit && (
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-semibold rounded bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                          New
                        </span>
                      )}
                      {inTracker && (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          · In Tracker ({job.status})
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {job.company}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{job.market}</span>
                      {job.location && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{job.location}</span>
                        </>
                      )}
                      {salaryDisp.primary !== 'Not stated' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {salaryDisp.primary}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{job.source}</span>
                      {job.postedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Posted {formatDateDDMMYYYY(job.postedAt.slice(0, 10))}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span>
                        <strong className="text-emerald-700 dark:text-emerald-400">Matched:</strong>{' '}
                        {analysis.score.matchedTerms.slice(0, 6).join(', ') || 'None yet'}
                        {analysis.score.matchedTerms.length > 6
                          ? ` (+${analysis.score.matchedTerms.length - 6})`
                          : ''}
                      </span>
                      {analysis.score.missingTerms.length > 0 && (
                        <span>
                          <strong className="text-amber-700 dark:text-amber-400">Missing:</strong>{' '}
                          {analysis.score.missingTerms.slice(0, 4).join(', ')}
                          {analysis.score.missingTerms.length > 4
                            ? ` (+${analysis.score.missingTerms.length - 4})`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    <div className="text-right">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Match Score</div>
                      <div
                        className={`text-2xl font-mono tabular-nums font-semibold ${
                          analysis.score.total >= threshold
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {analysis.score.total}
                        <span className="text-xs font-normal text-slate-400">/100</span>
                      </div>
                    </div>
                    <div className="text-slate-400">
                      {isExpanded ? (
                        <ChevronUp className="w-5 h-5" />
                      ) : (
                        <ChevronDown className="w-5 h-5" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="border-t border-slate-200 dark:border-slate-800 p-5 space-y-6 bg-slate-50/40 dark:bg-slate-950/30">
                    {/* Overview (offers / wants / missing), JobOps style */}
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                          {inTracker ? job.status : 'Discovered'}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          {job.source}
                        </span>
                        {job.postedAt && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Posted {formatDateDDMMYYYY(job.postedAt.slice(0, 10))}
                          </span>
                        )}
                        {job.market === 'UK' && sponsorshipNeededFor(profile.nationality, 'UK') && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Sponsor {sponsorMatch?.status === 'Licensed sponsor' ? 'licensed' : 'not found'}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          {salaryDisp.primary !== 'Not stated' ? salaryDisp.primary : 'Salary not stated'}
                        </span>
                      </div>

                      {isExpanded && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="px-2 py-0.5 rounded-full border border-slate-300 dark:border-slate-700">
                            {ai ? `AI analysis (${ai.model})` : 'Rule-based summary'}
                          </span>
                          {ai && ai.fit !== null && (
                            <span title={ai.fitReason}>AI fit opinion: {ai.fit}/100</span>
                          )}
                          {aiEnabled && (
                            <button
                              type="button"
                              disabled={aiBusy}
                              onClick={() => void runAi(job.id)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              {aiBusy ? 'Analysing, this can take a minute' : ai ? 'Re-run AI analysis' : 'Analyse with AI'}
                            </button>
                          )}
                          {aiErrors[job.id] && <span className="text-red-600 dark:text-red-400">{aiErrors[job.id]}</span>}
                        </div>
                      )}

                      {insights && insights.summary && (
                        <p className="text-base sm:text-lg font-semibold leading-snug text-slate-900 dark:text-slate-100">
                          {insights.summary}
                        </p>
                      )}

                      {insights && insights.highlights.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Highlights
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {insights.highlights.map((h) => (
                              <span
                                key={`${job.id}-hl-${h}`}
                                className="px-3 py-1.5 text-xs sm:text-sm rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                              >
                                {h}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {insights && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-1">
                          {(
                            [
                              { title: 'Company offers', items: insights.offers },
                              { title: 'They want', items: insights.wants },
                              { title: 'Missing or unclear', items: insights.missingOrUnclear },
                            ] as const
                          ).map((col) => (
                            <div key={`${job.id}-${col.title}`} className="space-y-2">
                              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                {col.title}
                              </div>
                              {col.items.length === 0 ? (
                                <p className="text-xs text-slate-400 dark:text-slate-500">Nothing found in the advert.</p>
                              ) : (
                                <ul className="space-y-1.5">
                                  {col.items.map((item) => (
                                    <li
                                      key={`${job.id}-${col.title}-${item}`}
                                      className="flex gap-2 text-sm text-slate-700 dark:text-slate-300 leading-snug"
                                    >
                                      <span className="text-slate-400 mt-0.5">•</span>
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {hasUrl && (
                          <a
                            href={job.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open original job posting</span>
                          </a>
                        )}

                        <button
                          type="button"
                          disabled={inTracker || busyKey === `save-${job.id}`}
                          onClick={() => handleSaveToTracker(job)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
                        >
                          {inTracker ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>In Tracker ({job.status})</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="w-3.5 h-3.5" />
                              <span>Save to Tracker</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenCoverLetter(entry)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>
                            {coverOpenForId === job.id ? 'Hide cover letter' : 'Generate cover letter'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={busyKey === `dismiss-${job.id}`}
                          onClick={() => handleDismiss(job)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Dismiss</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectJob(job.id)}
                        className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        Open full analysis view
                      </button>
                    </div>

                    {/* Inline Cover Letter Generator (Deterministic Template) */}
                    {coverOpenForId === job.id && (
                      <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Deterministic Cover Letter Draft
                          </h4>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopyCoverLetter(job.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `cover-${job.id}`}
                              onClick={() => handleSaveCoverDraft(job)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>Save Draft</span>
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={12}
                          value={coverDrafts[job.id] ?? ''}
                          onChange={(e) =>
                            setCoverDrafts((prev) => ({ ...prev, [job.id]: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-sans leading-relaxed"
                        />
                      </div>
                    )}

                    {/* Cleaned Job Advert */}
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Job Description
                      </h4>
                      <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {cleanedText || 'No job description text available.'}
                      </div>
                    </div>
                    {/* Two-column Match Explanation & Score Improvement */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      {/* Why I match */}
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-sm font-semibold flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>Why I match ({analysis.score.total}/100)</span>
                          </h4>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            Field {analysis.score.relevanceScore}/{analysis.score.relevanceMax} · Skills{' '}
                            {analysis.score.skillsScore}/{analysis.score.skillsMax} · TF-IDF{' '}
                            {analysis.score.tfidfScore}/{analysis.score.tfidfMax} · Level{' '}
                            {analysis.score.levelScore}/{analysis.score.levelMax} · Loc{' '}
                            {analysis.score.locationScore}/{analysis.score.locationMax}
                          </span>
                        </div>

                        {analysis.score.relevanceReason && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {analysis.score.relevanceReason}.
                            {analysis.score.sponsorshipNote ? ` ${analysis.score.sponsorshipNote}` : ''}
                          </p>
                        )}

                        {matchedAts.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No explicit skill or keyword overlaps extracted yet. Upload your CV on Profile &amp; CV.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                            {matchedAts.map((item) => (
                              <div
                                key={`${job.id}-match-${item.normalized}`}
                                className="rounded-lg border border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-2.5 text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {item.term}
                                  </span>
                                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                    {item.matchStatus === 'Found as a variant'
                                      ? `Variant: ${item.matchedCvWording}`
                                      : 'Exact CV/profile match'}
                                  </span>
                                </div>
                                {item.sourceSentence && (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                    &ldquo;{item.sourceSentence}&rdquo;
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* How to match higher */}
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            How to match higher
                          </h4>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Ordered by score gain (updates Profile only)
                          </span>
                        </div>

                        {missingGains.length === 0 ? (
                          <p className="text-xs text-emerald-700 dark:text-emerald-400">
                            All extracted skills &amp; keywords from this advert are already in your profile.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                            {missingGains.map((item) => {
                              const skillBusy = busyKey === `skill-${job.id}-${item.term}`;
                              return (
                                <div
                                  key={`${job.id}-gap-${item.normalized}`}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                                        {item.term}
                                      </span>
                                      {item.required && (
                                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">
                                          Required
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-mono tabular-nums text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                                      +{item.delta.toFixed(1)} pts (est. {item.estimatedScore}/100)
                                    </span>
                                  </div>

                                  {item.sourceSentence && (
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                      &ldquo;{item.sourceSentence}&rdquo;
                                    </p>
                                  )}

                                  <label className="inline-flex items-center gap-2 pt-0.5 cursor-pointer text-[11px] font-medium text-slate-700 dark:text-slate-300">
                                    <input
                                      type="checkbox"
                                      checked={false}
                                      disabled={skillBusy}
                                      onChange={() =>
                                        handleGenuinelyHaveSkill(entry, item.term, item.category)
                                      }
                                      className="rounded border-slate-300 text-blue-700"
                                    />
                                    <span>
                                      {skillBusy
                                        ? 'Adding to Profile...'
                                        : 'I genuinely have this (add to Profile)'}
                                    </span>
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
