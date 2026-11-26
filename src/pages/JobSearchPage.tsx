import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Play,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { SearchWizard } from '../components/SearchWizard';
import { analyzeJob, formatDateDDMMYYYY, formatSalaryDisplay } from '../shared/analysis';
import { FETCH_SOURCE_META } from '../shared/defaults';
import type {
  AppSettings,
  FetchRunProgress,
  FetchSourceId,
  JobRecord,
  ProfileData,
  SavedSearchConfig,
  SearchCountryScope,
  SourceAvailability,
  SourceRunLogEntry,
} from '../shared/types';

interface JobSearchPageProps {
  settings: AppSettings;
  profile: ProfileData;
  jobs: JobRecord[];
  savedSearches: SavedSearchConfig[];
  sourceAvailability: SourceAvailability[];
  sourceLogs: SourceRunLogEntry[];
  initialProgress: FetchRunProgress | null;
  onSearchesChanged: (searches: SavedSearchConfig[]) => void;
  onWorkspaceRefresh: () => Promise<void> | void;
  onGoToSettings: () => void;
  onOpenTopMatches: () => void;
  onSelectJob: (jobId: number) => void;
}

const ALL_SOURCE_IDS: FetchSourceId[] = [
  'adzuna',
  'reed',
  'jooble',
  'ats_boards',
  'gradcracker',
  'brightnetwork',
  'jobspy',
];

function emptyDraftSearch(): SavedSearchConfig {
  return {
    id: '',
    name: '',
    enabled: true,
    keywords: 'graduate engineer, robotics engineer, control engineer',
    country: 'UK',
    locationText: 'London, United Kingdom',
    radiusKm: 50,
    maxAgeDays: 14,
    sources: ['adzuna', 'reed', 'jooble', 'ats_boards', 'gradcracker'],
  };
}

function statusToneClass(status: string): string {
  switch (status) {
    case 'ok':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'running':
      return 'text-blue-700 dark:text-blue-400';
    case 'warning':
    case 'needs_verification':
    case 'waiting_for_verification':
      return 'text-amber-700 dark:text-amber-400';
    case 'skipped':
      return 'text-slate-600 dark:text-slate-300';
    case 'error':
      return 'text-red-700 dark:text-red-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}

export function JobSearchPage({
  settings,
  profile,
  jobs,
  savedSearches,
  sourceAvailability,
  sourceLogs: initialLogs,
  initialProgress,
  onSearchesChanged,
  onWorkspaceRefresh,
  onGoToSettings,
  onOpenTopMatches,
  onSelectJob,
}: JobSearchPageProps) {
  const [progress, setProgress] = useState<FetchRunProgress | null>(initialProgress);
  const [logs, setLogs] = useState<SourceRunLogEntry[]>(initialLogs);
  const [startingRun, setStartingRun] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [verifyingContinue, setVerifyingContinue] = useState(false);
  const [skippingVerification, setSkippingVerification] = useState(false);
  const [snoozeToday, setSnoozeToday] = useState(false);
  const [retryingSource, setRetryingSource] = useState<FetchSourceId | null>(null);
  const [showAllRunJobs, setShowAllRunJobs] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Saved search form state
  const [editingSearch, setEditingSearch] = useState<SavedSearchConfig | null>(null);
  const [savingSearch, setSavingSearch] = useState(false);

  const wasRunningRef = useRef<boolean>(Boolean(initialProgress?.running));
  const threshold = Number.isFinite(settings.topMatchThreshold) ? settings.topMatchThreshold : 75;

  const scoredRunJobs = useMemo(() => {
    const idSet = new Set(progress?.runJobIds || []);
    if (idSet.size === 0) return [];
    return jobs
      .filter((j) => idSet.has(j.id) && j.status !== 'Dismissed')
      .map((job) => ({ job, analysis: analyzeJob(job, profile, settings) }))
      .sort((a, b) => b.analysis.score.total - a.analysis.score.total);
  }, [progress?.runJobIds, jobs, profile, settings]);

  const topRunJobs = useMemo(
    () => scoredRunJobs.filter((item) => item.analysis.score.total >= threshold),
    [scoredRunJobs, threshold]
  );

  const visibleRunJobs = showAllRunJobs ? scoredRunJobs : topRunJobs;

  useEffect(() => {
    setLogs(initialLogs);
  }, [initialLogs]);

  useEffect(() => {
    if (initialProgress) {
      setProgress(initialProgress);
    }
  }, [initialProgress]);

  useEffect(() => {
    setSnoozeToday(false);
  }, [progress?.verification?.sessionToken]);

  // Poll status while a search run is active
  useEffect(() => {
    if (!progress?.running) return;
    wasRunningRef.current = true;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.getFetchStatus();
        setProgress(res.progress);
        setLogs(res.logs);
        if (!res.progress?.running && wasRunningRef.current) {
          wasRunningRef.current = false;
          await onWorkspaceRefresh();
        }
      } catch {
        // ignore transient poll error
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [progress?.running, onWorkspaceRefresh]);

  const handleRefreshStatus = async () => {
    setError('');
    try {
      const res = await api.getFetchStatus();
      setProgress(res.progress);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh status');
    }
  };

  const handleRunSearch = async (searchId?: string) => {
    setError('');
    setNotice('');
    setStartingRun(true);
    try {
      const res = await api.runJobSearch(searchId);
      setProgress(res.progress);
      wasRunningRef.current = Boolean(res.progress?.running);
      if (!res.progress?.running) {
        await onWorkspaceRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start job search');
    } finally {
      setStartingRun(false);
    }
  };

  const handleContinueVerification = async () => {
    if (!progress?.verification) return;
    setError('');
    setNotice('');
    setVerifyingContinue(true);
    try {
      const res = await api.continueFetchVerification(progress.verification.sessionToken);
      setProgress(res.progress);
      if (res.status === 'ok') {
        setNotice(
          `Verified ${res.source || 'source'}: fetched ${res.fetched ?? 0}, added ${res.added ?? 0} new.`
        );
        await onWorkspaceRefresh();
      } else if (res.status === 'still_challenged') {
        setError(res.error || 'Challenge is still visible in the browser tab.');
      } else {
        setError(res.error || 'Verification session expired.');
        await onWorkspaceRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resume verification');
    } finally {
      setVerifyingContinue(false);
    }
  };

  const handleSkipVerification = async () => {
    if (!progress?.verification) return;
    setError('');
    setNotice('');
    setSkippingVerification(true);
    try {
      const res = await api.skipFetchVerification(progress.verification.sessionToken, snoozeToday);
      setProgress(res.progress);
      wasRunningRef.current = Boolean(res.progress?.running);
      const label = res.source ? FETCH_SOURCE_META[res.source]?.label || res.source : 'site';
      setNotice(
        snoozeToday
          ? `Skipped ${label} and snoozed verification prompts until midnight.`
          : `Skipped ${label} for this run.`
      );
      setSnoozeToday(false);
      await onWorkspaceRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to skip site');
    } finally {
      setSkippingVerification(false);
    }
  };

  const handleRetrySource = async (source: FetchSourceId) => {
    setError('');
    setNotice('');
    setRetryingSource(source);
    try {
      const res = await api.retryFetchSource(source);
      setProgress(res.progress);
      wasRunningRef.current = Boolean(res.progress?.running);
      await onWorkspaceRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retry source');
    } finally {
      setRetryingSource(null);
    }
  };

  const handleToggleSearchEnabled = async (item: SavedSearchConfig) => {
    setError('');
    try {
      const res = await api.saveSearch({ ...item, enabled: !item.enabled });
      onSearchesChanged(savedSearches.map((s) => (s.id === res.search.id ? res.search : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update saved search');
    }
  };

  const handleSaveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSearch) return;
    if (!editingSearch.name.trim() || !editingSearch.keywords.trim()) {
      setError('Search name and keywords are required.');
      return;
    }
    setError('');
    setSavingSearch(true);
    try {
      const res = await api.saveSearch(editingSearch);
      const exists = savedSearches.some((s) => s.id === res.search.id);
      onSearchesChanged(
        exists
          ? savedSearches.map((s) => (s.id === res.search.id ? res.search : s))
          : [...savedSearches, res.search]
      );
      setEditingSearch(null);
      setNotice(`Saved search "${res.search.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save search');
    } finally {
      setSavingSearch(false);
    }
  };

  const handleDeleteSearch = async (id: string) => {
    setError('');
    try {
      await api.deleteSearch(id);
      onSearchesChanged(savedSearches.filter((s) => s.id !== id));
      if (editingSearch?.id === id) setEditingSearch(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete saved search');
    }
  };

  const enabledSourcesCount = sourceAvailability.filter((s) => s.enabled).length;

  return (
    <div className="space-y-6">
      {/* Top Action & Schedule Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Job Search
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {enabledSourcesCount}/{sourceAvailability.length} sources active ·{' '}
              {(settings.fetchSettings?.searchPlan?.terms.length ?? 0)} search terms
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {settings.fetchSettings.scheduleEnabled
                ? `Auto-search every ${settings.fetchSettings.scheduleIntervalHours} hours`
                : 'Auto-search schedule disabled'}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium"
            >
              <SettingsIcon className="w-3 h-3" />
              <span>Configure ATS Boards, Schedule & JobSpy</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefreshStatus}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={startingRun || Boolean(progress?.running)}
            onClick={() => handleRunSearch()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            <span>{progress?.running ? 'Searching...' : 'Search now'}</span>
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

      {/* Human Verification Card */}
      {progress?.verification && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-5 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                This site wants a human check
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {progress.verification.reason} ({progress.verification.host})
                {progress.verification.rule ? ` · Rule: ${progress.verification.rule}` : ''}
                {progress.verification.pageTitle
                  ? ` · Title: "${progress.verification.pageTitle}"`
                  : ''}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Open the live Chromium viewer, solve the verification or login check yourself, then click &ldquo;I&apos;ve solved it, continue&rdquo; to extract the listings.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={progress.verification.viewerPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Solve</span>
            </a>
            <button
              type="button"
              disabled={verifyingContinue || skippingVerification}
              onClick={handleContinueVerification}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {verifyingContinue ? 'Checking & extracting...' : "I've solved it, continue"}
              </span>
            </button>
            <button
              type="button"
              disabled={verifyingContinue || skippingVerification}
              onClick={handleSkipVerification}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-200"
            >
              <span>{skippingVerification ? 'Skipping...' : 'Skip this site'}</span>
            </button>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={snoozeToday}
                onChange={(e) => setSnoozeToday(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Don&apos;t ask again today</span>
            </label>
          </div>
        </div>
      )}

      {/* Live / Latest Fetch Progress */}
      {progress && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold">
                {progress.running ? 'Search Run in Progress' : 'Latest Search Run'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Trigger: {progress.triggeredBy} · Started{' '}
                {new Date(progress.startedAt).toLocaleTimeString()}
                {progress.finishedAt
                  ? ` · Finished ${new Date(progress.finishedAt).toLocaleTimeString()}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-5 text-xs font-mono tabular-nums">
              <span>
                Fetched: <strong>{progress.totalFetched}</strong>
              </span>
              <span className="text-emerald-700 dark:text-emerald-400">
                New: <strong>{progress.totalNew}</strong>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Duplicates: <strong>{progress.totalDuplicates}</strong>
              </span>
            </div>
          </div>

          {progress.aiScoring && (
            <p className="text-xs text-indigo-700 dark:text-indigo-300">
              {progress.running ? 'AI scoring: ' : 'AI scoring finished: '}
              {progress.aiScoring.total > 0
                ? `${progress.aiScoring.done} of ${progress.aiScoring.total} jobs`
                : ''}
              {progress.aiScoring.failed > 0 ? ` (${progress.aiScoring.failed} failed)` : ''}
              {progress.aiScoring.note ? ` · ${progress.aiScoring.note}` : ''}
            </p>
          )}

          {progress.sources.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Source</th>
                    <th className="py-2 pr-3 font-medium">State</th>
                    <th className="py-2 pr-3 font-medium text-right">Fetched</th>
                    <th className="py-2 pr-3 font-medium text-right">New</th>
                    <th className="py-2 pr-3 font-medium text-right">Dupes</th>
                    <th className="py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {progress.sources.map((src) => (
                    <tr key={src.source}>
                      <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {src.label}
                      </td>
                      <td className={`py-2 pr-3 font-medium ${statusToneClass(src.status)}`}>
                        {formatStatusLabel(src.status)}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{src.fetched}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {src.added}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-500">
                        {src.duplicates}
                      </td>
                      <td className="py-2 text-slate-600 dark:text-slate-400">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{src.message || '—'}</span>
                          {src.status === 'skipped' && !progress.running && (
                            <button
                              type="button"
                              disabled={retryingSource === src.source || startingRun}
                              onClick={() => void handleRetrySource(src.source)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>{retryingSource === src.source ? 'Retrying...' : 'Retry'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Run Top-Matches Summary & Filtered Run Results */}
          {!progress.running && scoredRunJobs.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span>
                    <strong>
                      {topRunJobs.length} {topRunJobs.length === 1 ? 'job' : 'jobs'}
                    </strong>{' '}
                    scored {threshold}+ in this run
                    {scoredRunJobs.length > topRunJobs.length
                      ? ` (${scoredRunJobs.length - topRunJobs.length} below ${threshold} hidden by default)`
                      : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={showAllRunJobs}
                      onChange={(e) => setShowAllRunJobs(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>Show all jobs ({scoredRunJobs.length})</span>
                  </label>
                  <button
                    type="button"
                    onClick={onOpenTopMatches}
                    className="px-3 py-1.5 font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                  >
                    Open Top Matches
                  </button>
                </div>
              </div>

              {visibleRunJobs.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {visibleRunJobs.map(({ job, analysis }) => {
                    const salaryDisp = formatSalaryDisplay(job, settings.exchangeRateGbpToInr);
                    return (
                      <div
                        key={job.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onSelectJob(job.id)}
                              className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400"
                            >
                              {job.title}
                            </button>
                            {job.url && /^https?:\/\//i.test(job.url) && (
                              <a
                                href={job.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                              >
                                <span>Original</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {job.company}
                            {job.location ? ` · ${job.location}` : ''}
                            {salaryDisp.primary !== 'Not stated' ? ` · ${salaryDisp.primary}` : ''}
                            {` · ${job.source}`}
                            {job.postedAt
                              ? ` · Posted ${formatDateDDMMYYYY(job.postedAt.slice(0, 10))}`
                              : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`text-sm font-mono tabular-nums font-semibold ${
                              analysis.score.total >= threshold
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {analysis.score.total}/100
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Source Availability Status */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold">Configured Sources</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Missing API keys automatically disable a source without stopping others
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sourceAvailability.map((src) => {
            const snoozeIso = settings.fetchSettings?.snoozedSourcesUntil?.[src.id];
            const isSnoozedToday = Boolean(snoozeIso && Date.parse(snoozeIso) > Date.now());
            return (
              <div
                key={src.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{src.label}</span>
                  <span
                    className={
                      isSnoozedToday
                        ? 'font-medium text-amber-700 dark:text-amber-400'
                        : src.enabled
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-medium text-slate-500 dark:text-slate-400'
                    }
                  >
                    {isSnoozedToday ? 'Snoozed today' : src.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  Markets: {src.markets} · Type: {src.kind.toUpperCase()}
                </div>
                {isSnoozedToday ? (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-amber-700 dark:text-amber-400">
                      Snoozed until midnight
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(progress?.running) || retryingSource === src.id}
                      onClick={() => void handleRetrySource(src.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{retryingSource === src.id ? 'Retrying...' : 'Retry'}</span>
                    </button>
                  </div>
                ) : (
                  src.reason && (
                    <div className="text-amber-700 dark:text-amber-400 pt-0.5">{src.reason}</div>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>

      <SearchWizard
        settings={settings}
        sourceAvailability={sourceAvailability}
        running={startingRun || Boolean(progress?.running)}
        onSettingsSaved={() => void onWorkspaceRefresh()}
        onSearchNow={() => void handleRunSearch()}
      />

      {/* Source Run Logs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          aria-expanded={showLogs}
          className="flex w-full items-center justify-between text-left"
        >
          <h3 className="font-display text-sm font-semibold">
            {showLogs ? 'Hide source run log' : 'View source run log'}
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Last {logs.length} runs
          </span>
        </button>

        {!showLogs ? null : logs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
            No source runs logged yet. Click &ldquo;Search now&rdquo; to execute your saved searches.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Source</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium text-right">Fetched</th>
                  <th className="py-2 pr-3 font-medium text-right">New</th>
                  <th className="py-2 pr-3 font-medium text-right">Dupes</th>
                  <th className="py-2 pr-3 font-medium text-right">Duration</th>
                  <th className="py-2 pr-3 font-medium">Finished</th>
                  <th className="py-2 font-medium">Notes / Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      {entry.source}
                    </td>
                    <td className={`py-2 pr-3 font-medium ${statusToneClass(entry.status)}`}>
                      {formatStatusLabel(entry.status)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {entry.fetchedCount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {entry.newCount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-500">
                      {entry.duplicateCount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-500">
                      {(entry.durationMs / 1000).toFixed(1)}s
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(entry.finishedAt).toLocaleString()}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-400">
                      {entry.errorMessage || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
