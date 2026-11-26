import React, { useState } from 'react';
import { Search, ShieldAlert, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateDDMMYYYY, parseSponsorCsv } from '../shared/analysis';
import type { AppSettings } from '../shared/types';

interface VisaPageProps {
  settings: AppSettings;
  sponsorMeta: {
    totalCount: number;
    filename: string;
    uploadedAt: string | null;
  };
  onSponsorsChanged: () => void;
  onGoToSettings: () => void;
}

export function VisaPage({
  settings,
  sponsorMeta,
  onSponsorsChanged,
  onGoToSettings,
}: VisaPageProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{
      organisationName: string;
      townCity: string;
      county: string;
      typeRating: string;
      route: string;
    }>
  >([]);

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploading(true);
    setUploadProgress('Reading CSV in browser...');

    try {
      const text = await file.text();
      const rows = parseSponsorCsv(text);
      if (rows.length === 0) {
        throw new Error(
          'No sponsor rows parsed. Ensure the CSV is the official Home Office Register of Licensed Sponsors.'
        );
      }

      const CHUNK_SIZE = 5000;
      const totalChunks = Math.ceil(rows.length / CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        const slice = rows.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        setUploadProgress(
          `Uploading batch ${i + 1} of ${totalChunks} (${Math.min((i + 1) * CHUNK_SIZE, rows.length).toLocaleString()} / ${rows.length.toLocaleString()} rows)...`
        );
        await api.uploadSponsorsChunk({
          mode: i === 0 ? 'replace' : 'append',
          filename: file.name,
          rows: slice,
        });
      }

      setUploadProgress(`Uploaded ${rows.length.toLocaleString()} licensed sponsor records.`);
      onSponsorsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload sponsor CSV');
      setUploadProgress('');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleClearSponsors = async () => {
    setError('');
    try {
      await api.clearSponsors();
      setSearchResults([]);
      setUploadProgress('');
      onSponsorsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear register');
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setError('');
    try {
      const res = await api.searchSponsors(searchQuery.trim());
      setSearchResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sponsor search failed');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex items-center gap-2.5 text-sm text-amber-900 dark:text-amber-300">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span>
          <strong>Not legal advice. Check gov.uk.</strong> Confirm sponsor licences, salary thresholds, and SOC going rates directly on gov.uk.
        </span>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Home Office Register Upload & Search */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold">
              Home Office Register of Licensed Sponsors (CSV Upload)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Download the official CSV directly from gov.uk and upload it here. JobDeck never downloads the register automatically.
            </p>
            <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-1">
              Loaded records: <strong>{sponsorMeta.totalCount.toLocaleString()}</strong>
              {sponsorMeta.filename ? ` · File: ${sponsorMeta.filename}` : ''}
              {sponsorMeta.uploadedAt
                ? ` · Uploaded ${formatDateDDMMYYYY(sponsorMeta.uploadedAt)}`
                : ''}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload Home Office CSV'}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={uploading}
                onChange={handleCsvFile}
                className="hidden"
              />
            </label>
            {sponsorMeta.totalCount > 0 && (
              <button
                type="button"
                onClick={handleClearSponsors}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {uploadProgress && (
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300">
            {uploadProgress}
          </div>
        )}

        <form onSubmit={handleSearch} className="flex gap-2 pt-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search uploaded register by company name..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            disabled={searching || sponsorMeta.totalCount === 0}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {searching ? 'Searching...' : 'Search Register'}
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 font-medium">Organisation Name</th>
                  <th className="py-2 px-3 font-medium">Town/City</th>
                  <th className="py-2 px-3 font-medium">County</th>
                  <th className="py-2 px-3 font-medium">Type & Rating</th>
                  <th className="py-2 px-3 font-medium">Route</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((r, i) => (
                  <tr key={`${r.organisationName}-${i}`}>
                    <td className="py-2 px-3 font-medium">{r.organisationName}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.townCity}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.county}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.typeRating}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.route}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active UK Salary Thresholds Reference */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Active UK Skilled Worker Salary Thresholds</h2>
          <button
            type="button"
            onClick={onGoToSettings}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            Edit Thresholds
          </button>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {settings.salaryThresholds.map((t) => (
            <div
              key={t.id}
              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{t.label}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  Effective from {formatDateDDMMYYYY(t.effectiveFrom)}
                  {t.sourceNote ? ` · ${t.sourceNote}` : ''}
                </div>
              </div>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                £{t.amountGbp.toLocaleString('en-GB')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
