import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api, CV_DOWNLOAD_URL } from '../lib/api';
import {
  analyzeJob,
  formatClosingDateDualZone,
  formatSalaryDisplay,
  marketCopy,
  parseSalaryText,
  rankProfileBullets,
  renderCoverLetterPlaceholders,
} from '../shared/analysis';
import type {
  AppSettings,
  AtsTermAnalysis,
  CheckedMissingTerm,
  JobRecord,
  JobStatus,
  Market,
  ProfileData,
  SkillCategory,
  SponsorMatchResult,
} from '../shared/types';

interface JobDetailPageProps {
  job: JobRecord;
  profile: ProfileData;
  settings: AppSettings;
  sponsorMatch: SponsorMatchResult;
  onBack: () => void;
  onJobUpdated: (job: JobRecord, newMatches?: Record<string, SponsorMatchResult>) => void;
  onJobDeleted: (jobId: number) => void;
}

type DetailTab = 'overview' | 'ats' | 'visa' | 'tailor';

const MISSING_GROUPS: SkillCategory[] = [
  'Tools & technical skills',
  'Qualifications',
  'Verbs & soft skills',
  'Other',
];

export function JobDetailPage({
  job,
  profile,
  settings,
  sponsorMatch,
  onBack,
  onJobUpdated,
  onJobDeleted,
}: JobDetailPageProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copiedMsg, setCopiedMsg] = useState('');

  // Edit form state
  const [editTitle, setEditTitle] = useState(job.title);
  const [editCompany, setEditCompany] = useState(job.company);
  const [editLocation, setEditLocation] = useState(job.location);
  const [editSalaryRaw, setEditSalaryRaw] = useState(job.salaryRaw);
  const [editClosingDate, setEditClosingDate] = useState(job.closingDate);
  const [editDeadline, setEditDeadline] = useState(job.deadline);
  const [editFollowUp, setEditFollowUp] = useState(job.followUpDate);
  const [editNotes, setEditNotes] = useState(job.notes);
  const [editDescription, setEditDescription] = useState(job.description);

  // Quick fields
  const [socCode, setSocCode] = useState(job.socCode);
  const [socGoingRate, setSocGoingRate] = useState(
    job.socGoingRateGbp != null ? String(job.socGoingRateGbp) : ''
  );

  const analysis = useMemo(() => analyzeJob(job, profile, settings), [job, profile, settings]);
  const rankedBullets = useMemo(
    () => rankProfileBullets(job, profile, settings),
    [job, profile, settings]
  );

  const [coverDraft, setCoverDraft] = useState(
    () =>
      job.coverLetterDraft ||
      renderCoverLetterPlaceholders(
        profile.coverLetterTemplate,
        job,
        profile,
        analysis,
        rankedBullets
      )
  );

  const copy = marketCopy(job.market);
  const salaryDisp = formatSalaryDisplay(job, settings.exchangeRateGbpToInr);
  const closingDisp = formatClosingDateDualZone(job.closingDate, job.market);

  const checkedMap = useMemo(() => {
    const m = new Map<string, CheckedMissingTerm>();
    for (const item of job.checkedMissingTerms || []) {
      if (item.checked) m.set(item.term.toLowerCase(), item);
    }
    return m;
  }, [job.checkedMissingTerms]);

  const missingTerms = useMemo(
    () => analysis.atsTerms.filter((t) => t.matchStatus === 'Missing'),
    [analysis.atsTerms]
  );

  const termsToAdd = useMemo(
    () => missingTerms.filter((t) => checkedMap.has(t.normalized.toLowerCase())),
    [missingTerms, checkedMap]
  );

  const persistPatch = async (patch: Partial<JobRecord>) => {
    setError('');
    setSaving(true);
    try {
      const res = await api.updateJob(job.id, patch);
      onJobUpdated(res.job, res.sponsorMatches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSalary = parseSalaryText(editSalaryRaw || editDescription, job.market);
    await persistPatch({
      title: editTitle.trim() || job.title,
      company: editCompany.trim() || job.company,
      location: editLocation.trim(),
      salaryRaw: editSalaryRaw.trim(),
      salaryMin: parsedSalary.min,
      salaryMax: parsedSalary.max,
      salaryCurrency: parsedSalary.currency,
      salaryPeriod: parsedSalary.period,
      closingDate: editClosingDate.trim(),
      deadline: editDeadline.trim(),
      followUpDate: editFollowUp.trim(),
      notes: editNotes,
      description: editDescription.trim() || job.description,
    });
    setEditing(false);
  };

  const handleToggleMissingTerm = async (termItem: AtsTermAnalysis) => {
    const key = termItem.normalized.toLowerCase();
    const nextList = [...(job.checkedMissingTerms || [])].filter(
      (x) => x.term.toLowerCase() !== key
    );
    if (!checkedMap.has(key)) {
      nextList.push({
        term: termItem.normalized,
        category: termItem.category,
        targetSection: termItem.suggestedSection,
        checked: true,
      });
    }
    await persistPatch({ checkedMissingTerms: nextList });
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(label);
      setTimeout(() => setCopiedMsg(''), 2000);
    } catch {
      setError('Clipboard access denied by browser.');
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await api.deleteJob(job.id);
      onJobDeleted(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete job');
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top action strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Dashboard</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Market switcher */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {(['UK', 'India'] as Market[]).map((m) => (
              <button
                key={m}
                type="button"
                disabled={saving}
                onClick={() => persistPatch({ market: m })}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  job.market === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m} Market
              </button>
            ))}
          </div>

          <select
            value={job.status}
            disabled={saving}
            onChange={(e) => persistPatch({ status: e.target.value as JobStatus })}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {(
              ['Discovered', 'Saved', 'Applied', 'Interview', 'Offer', 'Rejected', 'Dismissed'] as const
            ).map((s) => (
              <option key={s} value={s}>
                Status: {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setEditing(!editing)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editing ? 'Close Editor' : 'Edit Job'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Header card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="font-display text-2xl font-semibold tracking-tight">{job.title}</h2>
              {job.url && /^https?:\/\//i.test(job.url) && (
                <a
                  href={job.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <span>Original Listing</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {job.otherSources &&
                job.otherSources.map((alt) =>
                  /^https?:\/\//i.test(alt.url) ? (
                    <a
                      key={`${alt.source}-${alt.url}`}
                      href={alt.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:underline"
                    >
                      <span>{alt.source}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : null
                )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-900 dark:text-slate-100">{job.company}</span>
              <span aria-hidden="true">·</span>
              <span>{copy.orgLabel} ({job.market})</span>
              {job.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{job.location}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Source: {job.source}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 pt-1">
              <span>
                Salary: <strong className="text-slate-900 dark:text-slate-100">{salaryDisp.primary}</strong>
                {salaryDisp.converted ? ` (${salaryDisp.converted})` : ''}
              </span>
              {job.closingDate && (
                <span>
                  Closes: <strong className="text-slate-900 dark:text-slate-100">{closingDisp.primary}</strong>
                  {closingDisp.secondary ? ` · ${closingDisp.secondary}` : ''}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-6 shrink-0">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Required ATS</div>
              <div className="text-xl font-mono tabular-nums font-semibold">
                {analysis.requiredCoveragePct}%
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {analysis.requiredFoundCount}/{analysis.requiredTotalCount} terms
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Match Score</div>
              <div className="text-3xl font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                {analysis.score.total}
                <span className="text-sm font-normal text-slate-400">/100</span>
              </div>
            </div>
          </div>
        </div>

        {/* Inline Editor */}
        {editing && (
          <form
            onSubmit={handleSaveEdit}
            className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {copy.orgLabel}
                </label>
                <input
                  type="text"
                  value={editCompany}
                  onChange={(e) => setEditCompany(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Location
                </label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Salary text
                </label>
                <input
                  type="text"
                  value={editSalaryRaw}
                  onChange={(e) => setEditSalaryRaw(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Closing Date
                </label>
                <input
                  type="date"
                  value={editClosingDate}
                  onChange={(e) => setEditClosingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tracker Deadline / Follow-up
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={editDeadline}
                    onChange={(e) => setEditDeadline(e.target.value)}
                    className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                  <input
                    type="date"
                    value={editFollowUp}
                    onChange={(e) => setEditFollowUp(e.target.value)}
                    className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Job Description
              </label>
              <textarea
                rows={7}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Job Details</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
        {(
          [
            { id: 'overview', label: 'Score & Eligibility' },
            { id: 'ats', label: 'ATS Gap Report' },
            { id: 'visa', label: 'Sponsorship & Salary' },
            { id: 'tailor', label: 'Cover Letter & CV' },
          ] as Array<{ id: DetailTab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW & ELIGIBILITY */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Score Breakdown */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">Deterministic Score Breakdown</h3>
              <span className="font-mono tabular-nums text-lg font-semibold text-blue-700 dark:text-blue-400">
                {analysis.score.total} / 100
              </span>
            </div>

            <div className="space-y-3 text-sm">
              {[
                {
                  label: 'Skills Match (required terms 2x)',
                  val: analysis.score.skillsScore,
                  max: analysis.score.skillsMax,
                  note: `${analysis.score.matchedTerms.length} matched / ${analysis.score.missingTerms.length} missing`,
                },
                {
                  label: 'TF-IDF Cosine Similarity',
                  val: analysis.score.tfidfScore,
                  max: analysis.score.tfidfMax,
                  note: 'Alias-expanded & stemmed full-text similarity',
                },
                {
                  label: 'Level Fit',
                  val: analysis.score.levelScore,
                  max: analysis.score.levelMax,
                  note: analysis.score.levelReason,
                },
                {
                  label: 'Location Fit',
                  val: analysis.score.locationScore,
                  max: analysis.score.locationMax,
                  note: analysis.score.locationReason,
                },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{row.label}</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.val} / {row.max}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                      style={{ width: `${row.max ? Math.min(100, (row.val / row.max) * 100) : 0}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.note}</div>
                </div>
              ))}

              {/* Manual Bonus control */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    Manual Bonus (0–5)
                  </span>
                  <span className="font-mono tabular-nums">
                    {analysis.score.bonusScore} / {analysis.score.bonusMax}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={0.5}
                    value={job.manualBonus}
                    onChange={(e) => persistPatch({ manualBonus: parseFloat(e.target.value) })}
                    className="flex-1"
                  />
                  <span className="text-xs font-mono tabular-nums w-8 text-right">
                    {job.manualBonus}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400 mb-1.5">
                  Matched Terms ({analysis.score.matchedTerms.length})
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {analysis.score.matchedTerms.slice(0, 20).join(', ') || 'None yet'}
                </p>
              </div>
              <div>
                <div className="font-semibold text-amber-700 dark:text-amber-400 mb-1.5">
                  Missing Terms ({analysis.score.missingTerms.length})
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {analysis.score.missingTerms.slice(0, 20).join(', ') || 'None'}
                </p>
              </div>
            </div>
          </div>

          {/* Eligibility Rules Check */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold">Eligibility Check</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fixed rules applied to the job text against your Profile. Flags never hide jobs.
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {analysis.eligibilityRules.map((rule) => (
                <div key={rule.rule} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      {rule.rule}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        rule.status === 'Meets'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : rule.status === 'Does not meet'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {rule.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{rule.detail}</p>
                  {rule.triggeringSentence && (
                    <p className="text-xs italic text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded px-2.5 py-1.5 border border-slate-200 dark:border-slate-800">
                      &ldquo;{rule.triggeringSentence}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ATS GAP REPORT */}
      {tab === 'ats' && (
        <div className="space-y-6">
          {/* Summary + Copy actions */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Required-Term Coverage
              </div>
              <div className="text-2xl font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {analysis.requiredCoveragePct}%{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({analysis.requiredFoundCount} of {analysis.requiredTotalCount} required terms found)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {copiedMsg && (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  Copied {copiedMsg}
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  handleCopyText(
                    'Missing Terms',
                    missingTerms.map((t) => `${t.term} (${t.category}, count ${t.count})`).join('\n')
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Missing Terms</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCopyText(
                    'Terms to Add',
                    termsToAdd
                      .map((t) => `${t.term} -> ${t.suggestedSection}`)
                      .join('\n') || 'No terms checked yet'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Terms to Add ({termsToAdd.length})</span>
              </button>
            </div>
          </div>

          {/* Missing terms grouped by category + Terms to Add panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              {MISSING_GROUPS.map((group) => {
                const items = missingTerms.filter((t) => t.category === group);
                if (items.length === 0) return null;
                return (
                  <div
                    key={group}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold">{group}</h3>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {items.length} missing
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {items.map((item) => {
                        const isChecked = checkedMap.has(item.normalized.toLowerCase());
                        return (
                          <div key={item.normalized} className="py-2.5 space-y-1">
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2 text-sm font-medium">
                                  <span>{item.term}</span>
                                  <span className="text-xs font-mono tabular-nums text-slate-500">
                                    · count {item.count}
                                    {item.required ? ' · Required' : ''}
                                    {item.inTitleOrReq ? ' · Priority' : ''}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  Source: &ldquo;{item.sourceSentence}&rdquo;
                                </p>
                              </div>

                              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => handleToggleMissingTerm(item)}
                                  className="rounded border-slate-300 text-blue-700"
                                />
                                <span>I genuinely have this</span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Full Ranked ATS Terms Table (Found exactly / Found as variant / Missing) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold">
                  All Ranked Job Terms ({analysis.atsTerms.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Term</th>
                        <th className="py-2 pr-3 font-medium">Priority</th>
                        <th className="py-2 pr-3 font-medium text-right">Count</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 font-medium">Matched {copy.cvLabel} Wording</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {analysis.atsTerms.map((t) => (
                        <tr key={t.normalized}>
                          <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                            {t.term}
                          </td>
                          <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                            {t.required ? 'Required' : t.inTitleOrReq ? 'Title/Req' : 'Standard'}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">{t.count}</td>
                          <td
                            className={`py-2 pr-3 font-medium ${
                              t.matchStatus === 'Found exactly'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : t.matchStatus === 'Found as a variant'
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {t.matchStatus}
                          </td>
                          <td className="py-2 text-slate-600 dark:text-slate-400">
                            {t.matchStatus === 'Found as a variant'
                              ? `Job: "${t.term}" · ${copy.cvLabel}: "${t.matchedCvWording}"`
                              : t.matchStatus === 'Found exactly'
                              ? t.matchedCvWording
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Right column: Terms to Add + CV Structure Check */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold">
                  Terms to Add ({termsToAdd.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Checked terms appear here with a suggested CV section. Your CV is never edited automatically.
                </p>
                {termsToAdd.length === 0 ? (
                  <div className="text-xs text-slate-400 py-4">
                    Tick &ldquo;I genuinely have this&rdquo; on any missing term to queue it here.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {termsToAdd.map((item) => (
                      <li key={item.normalized} className="py-2 flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {item.term}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          Add to: {item.suggestedSection}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold">CV Structure Check</h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {analysis.cvStructureIssues.map((iss) => (
                    <div key={iss.check} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{iss.check}</span>
                        <span
                          className={
                            iss.status === 'Pass'
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-amber-700 dark:text-amber-400 font-semibold'
                          }
                        >
                          {iss.status}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400">{iss.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: UK VISA & SPONSORSHIP */}
      {tab === 'visa' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-300">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              <strong>Not legal advice. Check gov.uk.</strong> Always confirm current Skilled Worker rules, sponsor licence details, and SOC going rates directly on gov.uk.
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Wording Scan & Sponsor Register */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <div className="space-y-2">
                <h3 className="font-display text-base font-semibold">Job Wording Scan</h3>
                <div className="flex items-center justify-between text-sm">
                  <span>Classification:</span>
                  <span
                    className={`font-semibold ${
                      analysis.wordingScan.status === 'Sponsors'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : analysis.wordingScan.status === 'Does not sponsor'
                        ? 'text-red-700 dark:text-red-400'
                        : analysis.wordingScan.status === 'Right to work required'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {analysis.wordingScan.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {analysis.wordingScan.note}
                </p>
                {analysis.wordingScan.triggeringSentence && (
                  <p className="text-xs italic text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                    &ldquo;{analysis.wordingScan.triggeringSentence}&rdquo;
                  </p>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold">
                    Home Office Sponsor Register Match
                  </h3>
                  <span
                    className={`text-xs font-semibold ${
                      sponsorMatch.status === 'Licensed sponsor'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : sponsorMatch.status === 'Unsure'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {sponsorMatch.status}
                  </span>
                </div>

                {sponsorMatch.candidates.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {sponsorMatch.status === 'Register not uploaded'
                      ? 'Upload your Home Office sponsors CSV in the Sponsor Register tab to match companies.'
                      : `No close match found for "${job.company}" in the uploaded register.`}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {sponsorMatch.candidates.map((cand, idx) => (
                      <div key={`${cand.organisationName}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {cand.organisationName}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {[cand.townCity, cand.county, cand.typeRating, cand.route]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {Math.round(cand.score * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Salary Threshold & SOC Code + New Entrant Limit */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold">
                    Skilled Worker Salary Check
                  </h3>
                  <span
                    className={`text-sm font-semibold ${
                      analysis.salaryCheck.status === 'Meets'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : analysis.salaryCheck.status === 'Below'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {analysis.salaryCheck.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {analysis.salaryCheck.reason}
                </p>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 space-y-1 pt-1">
                  <div>
                    Applicable threshold: £
                    {analysis.salaryCheck.applicableThresholdGbp.toLocaleString('en-GB')} (
                    {analysis.salaryCheck.thresholdLabel})
                  </div>
                  {analysis.salaryCheck.socGoingRateGbp && (
                    <div>
                      Manual SOC going rate: £
                      {analysis.salaryCheck.socGoingRateGbp.toLocaleString('en-GB')}
                    </div>
                  )}
                </div>
              </div>

              {/* Manual SOC Code & Going Rate inputs */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Occupation going rate depends on the 4-digit SOC 2020 code on gov.uk. Enter it manually for this role:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      SOC Code (e.g. 2134)
                    </label>
                    <input
                      type="text"
                      value={socCode}
                      onChange={(e) => setSocCode(e.target.value)}
                      placeholder="2134"
                      className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      SOC Going Rate (£/yr)
                    </label>
                    <input
                      type="number"
                      value={socGoingRate}
                      onChange={(e) => setSocGoingRate(e.target.value)}
                      placeholder="e.g. 49400"
                      className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    persistPatch({
                      socCode: socCode.trim(),
                      socGoingRateGbp: socGoingRate.trim() ? Number(socGoingRate) : null,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                >
                  Save SOC & Recheck Salary
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: COVER LETTER & ORIGINAL CV (NO AI) */}
      {tab === 'tailor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Original Uploaded CV + Ranked Achievement Lines */}
          <div className="lg:col-span-6 space-y-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold">Application CV File</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Your uploaded CV is served verbatim for every application without reformatting or rewriting.
                  </p>
                </div>
                {profile.cvFile && (
                  <a
                    href={CV_DOWNLOAD_URL}
                    download={profile.cvFile.filename}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Original CV</span>
                  </a>
                )}
              </div>

              {profile.cvFile ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {profile.cvFile.filename}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {Math.max(1, Math.round(profile.cvFile.sizeBytes / 1024))} KB
                  </span>
                </div>
              ) : (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  No CV uploaded yet. Upload a PDF or DOCX in the Profile tab.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Top Achievement Lines from Uploaded CV
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Deterministically ranked by keyword overlap with this role. The #1 line populates{' '}
                  <code className="font-mono">{'{{topBullet}}'}</code>.
                </p>
              </div>

              {rankedBullets.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  Upload a PDF or DOCX CV in your Profile to extract achievement lines.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rankedBullets.slice(0, 12).map((b, index) => (
                    <div key={b.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium">
                          {index === 0 ? (
                            <span className="text-blue-700 dark:text-blue-400">
                              #1 · Used by {'{{topBullet}}'}
                            </span>
                          ) : (
                            `#${index + 1}`
                          )}
                        </span>
                        <span className="font-mono tabular-nums">
                          Relevance: {b.relevanceScore}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200">{b.text}</p>
                      {b.matchedKeywords.length > 0 && (
                        <p className="text-[11px] text-blue-700 dark:text-blue-400">
                          Matches: {b.matchedKeywords.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Cover Letter Template */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Cover Letter Template
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Filled from your template placeholders without inventing experience.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCoverDraft(
                      renderCoverLetterPlaceholders(
                        profile.coverLetterTemplate,
                        job,
                        profile,
                        analysis,
                        rankedBullets
                      )
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Reset from Template
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyText('Cover Letter', coverDraft)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              </div>
            </div>

            <textarea
              rows={16}
              value={coverDraft}
              onChange={(e) => setCoverDraft(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Placeholders:{' '}
                {'{{company}}, {{role}}, {{location}}, {{earliestStart}}, {{matchedSkills}}, {{topBullet}}, {{fullName}}'}
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => persistPatch({ coverLetterDraft: coverDraft })}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Draft</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
