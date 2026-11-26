import { checkRequirements, classifyLevel, hasRequirements, isSeniorTitle, parseRequirements, requiredYears } from '../shared/requirements';
import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Calendar, ExternalLink, Play, Plus, Radar, Search } from 'lucide-react';
import {
  analyzeJob,
  formatClosingDateDualZone,
  formatDateDDMMYYYY,
  formatSalaryDisplay,
} from '../shared/analysis';
import type {
  AppSettings,
  JobAnalysis,
  JobRecord,
  JobStatus,
  Market,
  ProfileData,
  SponsorMatchResult,
} from '../shared/types';

interface DashboardPageProps {
  jobs: JobRecord[];
  profile: ProfileData;
  settings: AppSettings;
  sponsorMatches: Record<string, SponsorMatchResult>;
  fetchRunning?: boolean;
  onSelectJob: (jobId: number) => void;
  onOpenAddJob: () => void;
  onOpenJobSearch: () => void;
  onQuickSearchNow: () => void;
  onNavigateVisa: () => void;
}

type PipelineStatus = 'Saved' | 'Applied' | 'Interview' | 'Offer' | 'Rejected';
const STATUSES: PipelineStatus[] = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'];

const ENTRY_LEVEL_RE =
  /\b(grad(?:uate)?|early careers?|intern(?:ship)?|placement|junior|entry[\s-]level|fresher|trainee|graduate engineer trainee|get|apprentice|0[\s\-–to]+2\s+years?)\b/i;

const SENIOR_LEAD_RE =
  /\b(senior|sr\.?|lead|principal|staff|head of|director|vp|vice president|chief|architect|manager)\b/i;

export function DashboardPage({
  jobs,
  profile,
  settings,
  sponsorMatches,
  fetchRunning = false,
  onSelectJob,
  onOpenAddJob,
  onOpenJobSearch,
  onQuickSearchNow,
  onNavigateVisa,
}: DashboardPageProps) {
  const [search, setSearch] = useState('');
  const [marketFilter, setMarketFilter] = useState<'All' | Market>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | JobStatus>('All');
  const [sponsorFilter, setSponsorFilter] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [minScoreFilter, setMinScoreFilter] = useState<number>(0);
  const [postedWithinDays, setPostedWithinDays] = useState<number>(0);
  const [onlyEntryLevel, setOnlyEntryLevel] = useState(false);
  const [excludeSeniorLead, setExcludeSeniorLead] = useState(false);
  const [meetsPriorities, setMeetsPriorities] = useState(true);
  const priorityReq = useMemo(() => parseRequirements(settings.fetchSettings?.searchPlan?.prioritiseText || ''), [settings.fetchSettings?.searchPlan?.prioritiseText]);
  const [onlyNew, setOnlyNew] = useState(false);
  const [sortBy, setSortBy] = useState<'score' | 'posted' | 'closing' | 'salary' | 'updated'>('score');

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status !== 'Dismissed'),
    [jobs]
  );

  const availableSources = useMemo(() => {
    const set = new Set<string>();
    for (const j of activeJobs) {
      if (j.source) set.add(j.source);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeJobs]);

  const newJobsCount = useMemo(() => activeJobs.filter((j) => j.isNew).length, [activeJobs]);
  const discoveredCount = useMemo(
    () => activeJobs.filter((j) => j.status === 'Discovered').length,
    [activeJobs]
  );

  const analyzedJobs = useMemo(() => {
    return activeJobs.map((job) => {
      const analysis: JobAnalysis = analyzeJob(job, profile, settings);
      const sponsorMatch: SponsorMatchResult =
        job.market === 'UK'
          ? sponsorMatches[job.company] || { status: 'Register not uploaded', candidates: [] }
          : { status: 'Not found', candidates: [] };
      return { job, analysis, sponsorMatch };
    });
  }, [activeJobs, profile, settings, sponsorMatches]);

  const statusCounts = useMemo(() => {
    const counts: Record<PipelineStatus, number> = {
      Saved: 0,
      Applied: 0,
      Interview: 0,
      Offer: 0,
      Rejected: 0,
    };
    for (const j of activeJobs) {
      if (j.status in counts) {
        counts[j.status as PipelineStatus] += 1;
      }
    }
    return counts;
  }, [activeJobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return analyzedJobs
      .filter(({ job, analysis, sponsorMatch }) => {
        if (marketFilter !== 'All' && job.market !== marketFilter) return false;
        if (statusFilter !== 'All' && job.status !== statusFilter) return false;
        if (sourceFilter !== 'All' && job.source !== sourceFilter) return false;
        if (minScoreFilter > 0 && analysis.score.total < minScoreFilter) return false;
        if (onlyNew && !job.isNew) return false;

        if (postedWithinDays > 0) {
          const refDate = job.postedAt || job.createdAt;
          const ms = refDate ? Date.parse(refDate) : NaN;
          if (!Number.isFinite(ms) || nowMs - ms > postedWithinDays * 24 * 60 * 60 * 1000) {
            return false;
          }
        }

        if (onlyEntryLevel) {
          // Title and years asked for decide this, so a senior role never counts as entry level.
          const level = classifyLevel(job);
          if (level === 'senior' || level === 'mid') return false;
          if (level === 'unknown' && requiredYears(job.description) > 1) return false;
          if (level === 'unknown' && !ENTRY_LEVEL_RE.test(`${job.title}\n${job.description}`)) return false;
        }

        if (excludeSeniorLead) {
          if (isSeniorTitle(job.title) || requiredYears(job.description) >= 5) return false;
        }

        if (meetsPriorities && hasRequirements(priorityReq)) {
          const licensed = job.market === 'UK' ? sponsorMatch.status === 'Licensed sponsor' : undefined;
          if (!checkRequirements(job, priorityReq, licensed).ok) return false;
        }

        if (sponsorFilter !== 'All') {
          if (sponsorFilter === 'Licensed sponsor') {
            if (sponsorMatch.status !== 'Licensed sponsor') return false;
          } else if (analysis.wordingScan.status !== sponsorFilter) {
            return false;
          }
        }

        if (q) {
          const hay = `${job.title} ${job.company} ${job.location} ${job.source}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'score') return b.analysis.score.total - a.analysis.score.total;
        if (sortBy === 'posted') {
          const pa = a.job.postedAt || a.job.createdAt;
          const pb = b.job.postedAt || b.job.createdAt;
          return pb.localeCompare(pa);
        }
        if (sortBy === 'closing') {
          const da = a.job.closingDate || '9999-12-31';
          const db = b.job.closingDate || '9999-12-31';
          return da.localeCompare(db);
        }
        if (sortBy === 'salary') {
          const sa = a.analysis.salaryCheck.annualSalaryGbp ?? (a.job.salaryMax || 0);
          const sb = b.analysis.salaryCheck.annualSalaryGbp ?? (b.job.salaryMax || 0);
          return sb - sa;
        }
        return b.job.updatedAt.localeCompare(a.job.updatedAt);
      });
  }, [
    analyzedJobs,
    search,
    marketFilter,
    statusFilter,
    sponsorFilter,
    sourceFilter,
    minScoreFilter,
    postedWithinDays,
    onlyEntryLevel,
    excludeSeniorLead,
    meetsPriorities,
    priorityReq,
    onlyNew,
    sortBy,
  ]);

  const upcomingDeadlines = useMemo(() => {
    const nowIso = new Date().toISOString().slice(0, 10);
    return activeJobs
      .filter((j) => j.status !== 'Rejected' && (j.closingDate || j.deadline || j.followUpDate))
      .map((j) => {
        const target = j.deadline || j.closingDate || j.followUpDate;
        const kind = j.deadline ? 'Deadline' : j.closingDate ? 'Closes' : 'Follow-up';
        return { job: j, date: target, kind };
      })
      .filter((item) => item.date >= nowIso)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
  }, [activeJobs]);

  return (
    <div className="space-y-6">
      {/* Top summary row: Pipeline Overview */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
              Pipeline Overview
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {activeJobs.length} active role{activeJobs.length === 1 ? '' : 's'}
              {newJobsCount > 0 ? ` · ${newJobsCount} new` : ''}
            </span>
            {discoveredCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setStatusFilter(statusFilter === 'Discovered' ? 'All' : 'Discovered')
                }
                className={`text-xs font-mono tabular-nums px-2 py-0.5 rounded border transition-colors ${
                  statusFilter === 'Discovered'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Discovered: {discoveredCount}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onNavigateVisa}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              UK Sponsor Register
            </button>
            <button
              type="button"
              onClick={onOpenJobSearch}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Radar className="w-3.5 h-3.5" />
              <span>Saved Searches</span>
            </button>
            <button
              type="button"
              disabled={fetchRunning}
              onClick={onQuickSearchNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3 h-3" />
              <span>{fetchRunning ? 'Searching...' : 'Search now'}</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(statusFilter === st ? 'All' : st)}
              className={`text-left p-3 rounded-lg border transition-colors ${
                statusFilter === st
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{st}</div>
              <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {statusCounts[st]}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Upcoming deadlines strip if any */}
      {upcomingDeadlines.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Calendar className="w-4 h-4 text-slate-500" />
            <h2 className="font-display text-sm font-semibold">Upcoming Deadlines & Follow-ups</h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingDeadlines.map(({ job, date, kind }) => {
              const dual = formatClosingDateDualZone(date, job.market);
              return (
                <div
                  key={`${job.id}-${kind}`}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => onSelectJob(job.id)}
                    className="text-left font-medium text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400"
                  >
                    {job.title} — <span className="text-slate-500 dark:text-slate-400">{job.company}</span>
                  </button>
                  <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {kind}: {dual.primary} {dual.secondary ? `(${dual.secondary})` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters & Sorting */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role, company, location, or source..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          {/* Market segmented filter */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['All', 'UK', 'India'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarketFilter(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  marketFilter === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <select
            value={sponsorFilter}
            onChange={(e) => setSponsorFilter(e.target.value)}
            aria-label="Filter by sponsorship result"
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="All">All Sponsorship States</option>
            <option value="Licensed sponsor">Licensed Sponsor (Register)</option>
            <option value="Sponsors">Wording: Sponsors</option>
            <option value="Right to work required">Wording: Right to Work Required</option>
            <option value="Does not sponsor">Wording: Does Not Sponsor</option>
            <option value="Not mentioned">Wording: Not Mentioned</option>
          </select>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort jobs"
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="score">Sort: Match Score</option>
              <option value="posted">Sort: Posted Date</option>
              <option value="closing">Sort: Closing Date</option>
              <option value="salary">Sort: Salary</option>
              <option value="updated">Sort: Recently Updated</option>
            </select>
          </div>
        </div>

        {/* Discovery & Entry-Level Filters Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="All">All Sources</option>
              {availableSources.map((src) => (
                <option key={src} value={src}>
                  Source: {src}
                </option>
              ))}
            </select>

            <select
              value={minScoreFilter}
              onChange={(e) => setMinScoreFilter(Number(e.target.value) || 0)}
              aria-label="Minimum match score"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value={0}>Any Score</option>
              <option value={40}>Score 40+</option>
              <option value={50}>Score 50+</option>
              <option value={60}>Score 60+</option>
              <option value={70}>Score 70+</option>
              <option value={80}>Score 80+</option>
            </select>

            <select
              value={postedWithinDays}
              onChange={(e) => setPostedWithinDays(Number(e.target.value) || 0)}
              aria-label="Posted within days"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value={0}>Posted Anytime</option>
              <option value={1}>Last 24 hours</option>
              <option value={3}>Last 3 days</option>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={onlyEntryLevel}
                onChange={(e) => setOnlyEntryLevel(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Graduate / Entry-level</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={excludeSeniorLead}
                onChange={(e) => setExcludeSeniorLead(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Exclude Senior / Lead</span>
            </label>
            {hasRequirements(priorityReq) && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={meetsPriorities}
                  onChange={(e) => setMeetsPriorities(e.target.checked)}
                />
                <span>Meets my priorities</span>
              </label>
            )}

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={onlyNew}
                onChange={(e) => setOnlyNew(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>New only ({newJobsCount})</span>
            </label>
          </div>
        </div>
      </div>

      {/* Jobs List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <h3 className="font-display text-lg font-semibold">
            {activeJobs.length === 0 ? 'No jobs added yet' : 'No matching jobs'}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {activeJobs.length === 0
              ? 'Run a search to find jobs automatically, or paste a job description / URL manually.'
              : 'Adjust your market, score, source, age, or entry-level filters to see more jobs.'}
          </p>
          {activeJobs.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onQuickSearchNow}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                <Play className="w-4 h-4" />
                <span>Search now</span>
              </button>
              <button
                type="button"
                onClick={onOpenAddJob}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" />
                <span>Add Job Manually</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map(({ job, analysis, sponsorMatch }) => {
            const salaryDisp = formatSalaryDisplay(job, settings.exchangeRateGbpToInr);
            const closingDisp = formatClosingDateDualZone(job.closingDate, job.market);
            const hasEligIssue = analysis.eligibilityRules.some((r) => r.status === 'Does not meet');
            const matchedPreview = analysis.score.matchedTerms.slice(0, 6).join(', ');
            const missingPreview = analysis.score.missingTerms.slice(0, 5).join(', ');

            return (
              <div
                key={job.id}
                onClick={() => onSelectJob(job.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectJob(job.id);
                  }
                }}
                className="p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {job.title}
                    </h3>
                    {job.isNew && (
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        · New
                      </span>
                    )}
                    {job.url && /^https?:\/\//i.test(job.url) && (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        <span>Open original posting</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {/* Unboxed metadata line */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{job.company}</span>
                    <span aria-hidden="true">·</span>
                    <span>{job.market}</span>
                    {job.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{job.location}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{job.source}</span>
                    {job.otherSources && job.otherSources.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Also on: {job.otherSources.map((s) => s.source).join(', ')}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Status: {job.status}</span>
                    {job.postedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Posted {formatDateDDMMYYYY(job.postedAt.slice(0, 10))}
                        </span>
                      </>
                    )}
                    {job.closingDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Closes {formatDateDDMMYYYY(job.closingDate)}
                          {closingDisp.daysLeft !== null && closingDisp.daysLeft >= 0
                            ? ` (${closingDisp.daysLeft}d)`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Deterministic UK Visa, Salary & Eligibility summary line */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-0.5">
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {salaryDisp.primary}
                      {salaryDisp.converted ? ` (${salaryDisp.converted})` : ''}
                    </span>

                    {job.market === 'UK' && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
                        <span
                          className={
                            sponsorMatch.status === 'Licensed sponsor'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : sponsorMatch.status === 'Unsure'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          Register: {sponsorMatch.status}
                        </span>

                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
                        <span
                          className={
                            analysis.wordingScan.status === 'Sponsors'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : analysis.wordingScan.status === 'Does not sponsor'
                              ? 'text-red-700 dark:text-red-400 font-medium'
                              : analysis.wordingScan.status === 'Right to work required'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          Wording: {analysis.wordingScan.status}
                        </span>

                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
                        <span
                          className={
                            analysis.salaryCheck.status === 'Meets'
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : analysis.salaryCheck.status === 'Below'
                              ? 'text-red-700 dark:text-red-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          Threshold: {analysis.salaryCheck.status}
                        </span>
                      </>
                    )}

                    {hasEligIssue && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
                        <span className="text-red-700 dark:text-red-400 font-medium">
                          Eligibility flag (see detail)
                        </span>
                      </>
                    )}
                  </div>

                  {/* Matched & Missing keywords summary */}
                  {(matchedPreview || missingPreview) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {matchedPreview && (
                        <span>
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            Matched:
                          </span>{' '}
                          {matchedPreview}
                          {analysis.score.matchedTerms.length > 6
                            ? ` (+${analysis.score.matchedTerms.length - 6})`
                            : ''}
                        </span>
                      )}
                      {missingPreview && (
                        <span>
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            Missing:
                          </span>{' '}
                          {missingPreview}
                          {analysis.score.missingTerms.length > 5
                            ? ` (+${analysis.score.missingTerms.length - 5})`
                            : ''}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Right numeric metrics */}
                <div className="flex items-center gap-6 shrink-0 lg:text-right">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Req. ATS</div>
                    <div className="text-sm font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {analysis.requiredCoveragePct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Match Score</div>
                    <div className="text-2xl font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                      {analysis.score.total}
                      <span className="text-xs font-normal text-slate-400">/100</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
