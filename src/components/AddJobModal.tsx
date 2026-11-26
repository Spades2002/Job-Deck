import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Globe,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { extractJobMetadata, parseSalaryText } from '../shared/analysis';
import { JOB_SOURCES } from '../shared/defaults';
import type { AppSettings, JobRecord, JobStatus, Market } from '../shared/types';

interface AddJobModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onCreated: (job: JobRecord) => void;
  onRememberedHostsUpdated?: (hosts: string[]) => void;
}

const BOOKMARKLET_CODE =
  "javascript:(()=>{const t=document.title||'';const u=location.href;const b=(document.querySelector('main,article,[role=\"main\"]')||document.body).innerText||'';const payload='JOBDECK_CLIP\\nURL: '+u+'\\nTITLE: '+t+'\\n---\\n'+b.slice(0,20000);navigator.clipboard.writeText(payload).then(()=>alert('JobDeck: copied page text to clipboard!')).catch(()=>prompt('Copy JobDeck text:',payload));})();";

export function AddJobModal({
  open,
  settings,
  onClose,
  onCreated,
  onRememberedHostsUpdated,
}: AddJobModalProps) {
  const [url, setUrl] = useState('');
  const [source, setSource] = useState('Gradcracker');
  const [market, setMarket] = useState<Market>('UK');
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [salaryRaw, setSalaryRaw] = useState('');
  const [closingDate, setClosingDate] = useState('');
  const [status, setStatus] = useState<JobStatus>('Saved');

  const [fetching, setFetching] = useState(false);
  const [fetchNote, setFetchNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false);

  const [verification, setVerification] = useState<{
    sessionToken: string;
    viewerPath: string;
    reason: string;
    host: string;
  } | null>(null);
  const [continuingVerification, setContinuingVerification] = useState(false);
  const [skippingVerification, setSkippingVerification] = useState(false);
  const [snoozeToday, setSnoozeToday] = useState(false);
  const [snoozedHostNotice, setSnoozedHostNotice] = useState<string | null>(null);

  if (!open) return null;

  const applyPatternMatch = (
    descText: string,
    pre?: Partial<{
      title: string;
      company: string;
      location: string;
      salaryRaw: string;
      closingDate: string;
    }>
  ) => {
    const suggested = extractJobMetadata(descText, url, source, settings, pre);
    setMarket(suggested.market);
    if (suggested.title) setTitle(suggested.title);
    if (suggested.company) setCompany(suggested.company);
    if (suggested.location) setLocation(suggested.location);
    if (suggested.salaryRaw) setSalaryRaw(suggested.salaryRaw);
    if (suggested.closingDate) setClosingDate(suggested.closingDate);
  };

  const handleDescriptionChange = (rawText: string) => {
    // Support pasting output copied via the JobDeck bookmarklet
    if (rawText.startsWith('JOBDECK_CLIP\n')) {
      const urlMatch = rawText.match(/^URL:\s*(.+)$/m);
      const titleMatch = rawText.match(/^TITLE:\s*(.+)$/m);
      const sepIdx = rawText.indexOf('\n---\n');
      const bodyText = sepIdx >= 0 ? rawText.slice(sepIdx + 5).trim() : rawText;
      if (urlMatch && !url.trim()) setUrl(urlMatch[1].trim());
      setDescription(bodyText);
      applyPatternMatch(bodyText, {
        title: titleMatch ? titleMatch[1].trim() : undefined,
      });
      setFetchNote('Imported bookmarklet clipboard text and extracted suggested fields.');
      return;
    }
    setDescription(rawText);
  };

  const handleFetchUrl = async (unsnooze = false) => {
    setError('');
    setFetchNote('');
    setVerification(null);
    setSnoozedHostNotice(null);
    setSnoozeToday(false);
    if (!url.trim()) {
      setError('Enter a job URL first.');
      return;
    }
    setFetching(true);
    try {
      const res = await api.fetchJobUrl(url.trim(), unsnooze);
      if (res.ok && res.data) {
        setDescription(res.data.description);
        applyPatternMatch(res.data.description, res.data);
        setFetchNote('Fetched page text and suggested fields below. Review and adjust before saving.');
      } else if (res.status === 'needs_verification' && res.sessionToken && res.viewerPath) {
        setVerification({
          sessionToken: res.sessionToken,
          viewerPath: res.viewerPath,
          reason: res.reason || 'Site requires human verification.',
          host: res.host || '',
        });
      } else {
        if (res.snoozedHost) {
          setSnoozedHostNotice(res.snoozedHost);
        }
        setFetchNote(
          res.error ||
            'Could not fetch this URL automatically. Use the bookmarklet or paste the job description below.'
        );
      }
    } catch (err) {
      setFetchNote(
        err instanceof Error
          ? err.message
          : 'Fetch failed. Use the bookmarklet or paste the job description manually.'
      );
    } finally {
      setFetching(false);
    }
  };

  const handleContinueAfterSolve = async () => {
    if (!verification) return;
    setError('');
    setContinuingVerification(true);
    try {
      const res = await api.continueVerificationSession(verification.sessionToken);
      if (res.status === 'ok' && res.data) {
        setVerification(null);
        setDescription(res.data.description);
        applyPatternMatch(res.data.description, res.data);
        setFetchNote(
          `Verified ${res.host || 'site'} and extracted job description. Review suggested fields before saving.`
        );
        if (res.rememberedChallengeHosts && onRememberedHostsUpdated) {
          onRememberedHostsUpdated(res.rememberedChallengeHosts);
        }
      } else if (res.status === 'still_challenged') {
        setError(res.error || 'Page still shows a verification check.');
      } else {
        setVerification(null);
        setFetchNote(
          res.error || 'Verification session ended. Paste the description or use the bookmarklet.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read verified browser tab');
    } finally {
      setContinuingVerification(false);
    }
  };

  const handleCancelVerification = async () => {
    if (!verification) return;
    const tok = verification.sessionToken;
    const host = verification.host;
    const shouldSnooze = snoozeToday;
    setSkippingVerification(true);
    try {
      await api.cancelVerificationSession(tok, { snoozeToday: shouldSnooze, host });
      setVerification(null);
      setSnoozeToday(false);
      if (shouldSnooze && host) {
        setSnoozedHostNotice(host);
        setFetchNote(
          `Skipped ${host} and snoozed verification prompts until midnight. Paste the description or use the bookmarklet.`
        );
      } else {
        setFetchNote('Skipped verification for this site. Paste the description or use the bookmarklet.');
      }
    } catch {
      setVerification(null);
    } finally {
      setSkippingVerification(false);
    }
  };

  const handleCopyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(BOOKMARKLET_CODE);
      setBookmarkletCopied(true);
      setTimeout(() => setBookmarkletCopied(false), 2500);
    } catch {
      setError('Clipboard access denied by browser.');
    }
  };

  const handleSuggestFields = () => {
    if (!description.trim()) {
      setError('Paste a job description first.');
      return;
    }
    setError('');
    applyPatternMatch(description);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!description.trim()) {
      setError('Job description is required.');
      return;
    }
    if (!title.trim() || !company.trim()) {
      setError('Title and company are required.');
      return;
    }
    const parsedSalary = parseSalaryText(salaryRaw || description, market);
    setSaving(true);
    try {
      const res = await api.createJob({
        market,
        title: title.trim(),
        company: company.trim(),
        location: location.trim(),
        url: url.trim(),
        source,
        salaryRaw: salaryRaw.trim() || parsedSalary.raw,
        salaryMin: parsedSalary.min,
        salaryMax: parsedSalary.max,
        salaryCurrency: parsedSalary.currency,
        salaryPeriod: parsedSalary.period,
        socCode: '',
        socGoingRateGbp: null,
        closingDate: closingDate.trim(),
        deadline: closingDate.trim(),
        followUpDate: '',
        status,
        notes: '',
        manualBonus: 0,
        description: description.trim(),
        checkedMissingTerms: [],
        selectedBulletIds: [],
        coverLetterDraft: '',
      });
      onCreated(res.job);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save job');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-lg font-semibold">Add Job</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* URL & Source */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Job URL (optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.gradcracker.com/..."
                  className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => void handleFetchUrl(false)}
                  disabled={fetching}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{fetching ? 'Fetching...' : 'Fetch URL'}</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Source
              </label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {JOB_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Market
              </label>
              <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['UK', 'India'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMarket(m)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      market === m
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Human Verification Card */}
          {verification && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    This site wants a human check
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    {verification.reason}
                    {verification.host ? ` (${verification.host})` : ''}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Open the live browser viewer in a new tab, complete the check yourself, then return here and click &ldquo;I&apos;ve solved it, continue&rdquo;. Sessions expire after 10 minutes of inactivity.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={verification.viewerPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Solve</span>
                </a>
                <button
                  type="button"
                  disabled={continuingVerification || skippingVerification}
                  onClick={handleContinueAfterSolve}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {continuingVerification ? 'Reading page...' : "I've solved it, continue"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={continuingVerification || skippingVerification}
                  onClick={handleCancelVerification}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50"
                >
                  {skippingVerification ? 'Skipping...' : 'Skip this site'}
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

          {fetchNote && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
              <span>{fetchNote}</span>
              {snoozedHostNotice && (
                <button
                  type="button"
                  disabled={fetching}
                  onClick={() => void handleFetchUrl(true)}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-amber-100/60 dark:hover:bg-slate-800"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Description Paste + Bookmarklet Fallback */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Job Description (or paste bookmarklet clip)
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyBookmarklet}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  title="Copy bookmarklet code to save in your browser bookmarks bar for manual fallback"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" />
                  <span>{bookmarkletCopied ? 'Bookmarklet Copied!' : 'Copy Bookmarklet'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSuggestFields}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Pattern-Extract Fields</span>
                </button>
              </div>
            </div>
            <textarea
              rows={7}
              value={description}
              onChange={(e) => handleDescriptionChange(e.target.value)}
              placeholder="Paste the full job description (or output copied with the JobDeck bookmarklet)..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-sans"
            />
          </div>

          {/* Suggested / Editable Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Role Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Graduate Software Engineer"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {market === 'India' ? 'Organization *' : 'Organisation *'}
              </label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="e.g. Monzo Bank"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Location
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={market === 'UK' ? 'e.g. London' : 'e.g. Bengaluru'}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Salary ({market === 'UK' ? '£ / GBP' : '₹ / LPA / CTC'})
              </label>
              <input
                type="text"
                value={salaryRaw}
                onChange={(e) => setSalaryRaw(e.target.value)}
                placeholder={market === 'UK' ? 'e.g. £34,000 to £38,000' : 'e.g. 12 LPA'}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Closing Date (YYYY-MM-DD)
              </label>
              <input
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Tracker Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as JobStatus)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {(['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'] as const).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
            >
              {saving ? 'Saving...' : 'Save Job'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
