import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Plus, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { DEFAULT_FETCH_SETTINGS, DEFAULT_LLM_SETTINGS } from '../shared/defaults';
import type {
  AliasPair,
  AppSettings,
  AtsBoardConfig,
  AtsProvider,
  BrowserRuntimeStatus,
  CityEntry,
  JobSpySite,
  SalaryThreshold,
  SearchCountryScope,
  SourceAvailability,
} from '../shared/types';

interface SettingsPageProps {
  settings: AppSettings;
  onSettingsSaved: (settings: AppSettings, sourceAvailability?: SourceAvailability[]) => void;
}

export function SettingsPage({ settings, onSettingsSaved }: SettingsPageProps) {
  const [draft, setDraft] = useState<AppSettings>(() =>
    settings.scoringWeights.relevance === undefined
      ? {
          ...settings,
          // Weights saved before scoring v2 are replaced by the new defaults.
          scoringWeights: { relevance: 30, skills: 28, tfidf: 10, level: 12, location: 15, bonus: 5 },
        }
      : settings
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  const [newAliasFrom, setNewAliasFrom] = useState('');
  const [newAliasTo, setNewAliasTo] = useState('');

  const [browserStatus, setBrowserStatus] = useState<BrowserRuntimeStatus | null>(null);
  const [resettingProfile, setResettingProfile] = useState(false);

  const loadBrowserStatus = useCallback(async () => {
    try {
      const st = await api.getBrowserStatus();
      setBrowserStatus(st);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadBrowserStatus();
  }, [loadBrowserStatus]);

  const handleResetBrowserProfile = async () => {
    setError('');
    setSavedMsg('');
    setResettingProfile(true);
    try {
      await api.resetBrowserProfile();
      await loadBrowserStatus();
      setSavedMsg('Browser cookies and profile data deleted.');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset browser profile');
    } finally {
      setResettingProfile(false);
    }
  };

  const fetchSettings = draft.fetchSettings || DEFAULT_FETCH_SETTINGS;
  const llm = fetchSettings.llm || DEFAULT_LLM_SETTINGS;
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmResult, setLlmResult] = useState<{ ok: boolean; message: string; models?: string[] } | null>(null);
  const updateLlm = (patch: Partial<typeof DEFAULT_LLM_SETTINGS>) => {
    setLlmResult(null);
    setDraft((s) => ({
      ...s,
      fetchSettings: {
        ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
        llm: { ...(s.fetchSettings?.llm || DEFAULT_LLM_SETTINGS), ...patch },
      },
    }));
  };
  const testLlm = async () => {
    setLlmTesting(true);
    setLlmResult(null);
    try {
      setLlmResult(await api.testLlm({ baseUrl: llm.baseUrl, model: llm.model, timeoutSeconds: llm.timeoutSeconds }));
    } catch (err) {
      setLlmResult({ ok: false, message: err instanceof Error ? err.message : 'Test failed' });
    } finally {
      setLlmTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    setSaving(true);
    try {
      const res = await api.saveSettings(draft);
      setDraft(res.settings);
      onSettingsSaved(res.settings, res.sourceAvailability);
      setSavedMsg('Settings saved.');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const addAtsBoard = () => {
    const board: AtsBoardConfig = {
      id: `ats-${Date.now()}`,
      provider: 'greenhouse',
      slug: '',
      companyName: '',
      country: 'UK',
      enabled: true,
    };
    setDraft((s) => ({
      ...s,
      fetchSettings: {
        ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
        atsBoards: [...(s.fetchSettings?.atsBoards || []), board],
      },
    }));
  };

  const addAlias = () => {
    if (!newAliasFrom.trim() || !newAliasTo.trim()) return;
    const item: AliasPair = {
      id: `al-${Date.now()}`,
      from: newAliasFrom.trim().toLowerCase(),
      to: newAliasTo.trim().toLowerCase(),
    };
    setDraft((s) => ({ ...s, aliases: [...s.aliases, item] }));
    setNewAliasFrom('');
    setNewAliasTo('');
  };

  const addCity = (market: 'UK' | 'India') => {
    const entry: CityEntry = { canonical: '', aliases: [] };
    setDraft((s) => ({
      ...s,
      preferredCities: {
        ...s.preferredCities,
        [market]: [...s.preferredCities[market], entry],
      },
    }));
  };

  const addThreshold = () => {
    const item: SalaryThreshold = {
      id: `thr-${Date.now()}`,
      label: 'Custom Threshold',
      amountGbp: 41700,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      sourceNote: 'gov.uk',
    };
    setDraft((s) => ({ ...s, salaryThresholds: [...s.salaryThresholds, item] }));
  };

  const weightTotal =
    (draft.scoringWeights.relevance ?? 30) +
    draft.scoringWeights.skills +
    draft.scoringWeights.tfidf +
    draft.scoringWeights.level +
    draft.scoringWeights.location +
    draft.scoringWeights.bonus;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Settings & Rules</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Configure manual FX rate, city aliases, scoring weights, UK salary thresholds, and browser fetching limits.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {savedMsg && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {savedMsg}
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Manual Exchange Rate */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <h3 className="font-display text-base font-semibold">Manual Exchange Rate (Never Fetched Live)</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Used solely to display approximate GBP / INR salary conversions side-by-side.
        </p>
        <div className="flex items-center gap-3">
          <span className="text-sm font-mono">1 GBP =</span>
          <input
            type="number"
            step="0.1"
            min="1"
            value={draft.exchangeRateGbpToInr}
            onChange={(e) =>
              setDraft({ ...draft, exchangeRateGbpToInr: Number(e.target.value) || 107.5 })
            }
            className="w-28 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
          <span className="text-sm font-mono">INR</span>
        </div>
      </div>

      {/* Scoring Weights */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold">Deterministic Scoring Weights</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Normalized automatically to 100 points. Required skill terms receive 2x weight inside Skills Match.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Sum: {weightTotal}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          {(
            [
              { key: 'relevance', label: 'Role Relevance (%)' },
              { key: 'skills', label: 'Skills Match (%)' },
              { key: 'tfidf', label: 'TF-IDF Cosine (%)' },
              { key: 'level', label: 'Level Fit (%)' },
              { key: 'location', label: 'Location (%)' },
              { key: 'bonus', label: 'Manual Bonus (%)' },
            ] as const
          ).map((w) => (
            <div key={w.key}>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {w.label}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={draft.scoringWeights[w.key] ?? 30}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    scoringWeights: {
                      ...draft.scoringWeights,
                      [w.key]: Number(e.target.value) || 0,
                    },
                  })
                }
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <label
              htmlFor="top-match-threshold-input"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Top Match Threshold (0–100)
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jobs scoring at or above this threshold appear in Top Matches and by default after each search run (default 75).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              id="top-match-threshold-input"
              type="number"
              min={0}
              max={100}
              value={draft.topMatchThreshold ?? 75}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  topMatchThreshold: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className="w-24 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
            <span className="text-xs font-mono text-slate-500">/100</span>
          </div>
        </div>
      </div>

      {/* Preferred Cities & Aliases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(['UK', 'India'] as const).map((mkt) => (
          <div
            key={mkt}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">
                Preferred {mkt} Cities & Aliases
              </h3>
              <button
                type="button"
                onClick={() => addCity(mkt)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add City</span>
              </button>
            </div>
            <div className="space-y-2">
              {draft.preferredCities[mkt].map((city, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs">
                  <input
                    type="text"
                    value={city.canonical}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        preferredCities: {
                          ...s.preferredCities,
                          [mkt]: s.preferredCities[mkt].map((c, i) =>
                            i === idx ? { ...c, canonical: e.target.value } : c
                          ),
                        },
                      }))
                    }
                    placeholder="Canonical name (e.g. Bengaluru)"
                    className="w-36 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
                  />
                  <input
                    type="text"
                    value={city.aliases.join(', ')}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        preferredCities: {
                          ...s.preferredCities,
                          [mkt]: s.preferredCities[mkt].map((c, i) =>
                            i === idx
                              ? {
                                  ...c,
                                  aliases: e.target.value
                                    .split(',')
                                    .map((x) => x.trim())
                                    .filter(Boolean),
                                }
                              : c
                          ),
                        },
                      }))
                    }
                    placeholder="Comma-separated aliases (e.g. Bangalore)"
                    className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((s) => ({
                        ...s,
                        preferredCities: {
                          ...s.preferredCities,
                          [mkt]: s.preferredCities[mkt].filter((_, i) => i !== idx),
                        },
                      }))
                    }
                    className="text-red-600 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Term Aliases */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold">Editable Term Aliases</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Applied symmetrically to both job descriptions and your CV (e.g. CV = resume, BEng = B.E. = B.Tech, MSc = M.Sc).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newAliasFrom}
            onChange={(e) => setNewAliasFrom(e.target.value)}
            placeholder="Term (e.g. beng)"
            className="w-40 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <span className="self-center text-xs font-mono">=</span>
          <input
            type="text"
            value={newAliasTo}
            onChange={(e) => setNewAliasTo(e.target.value)}
            placeholder="Equivalent (e.g. b.tech)"
            className="w-44 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={addAlias}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Alias</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {draft.aliases.map((al) => (
            <div
              key={al.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
            >
              <span className="font-mono">
                {al.from} = {al.to}
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraft((s) => ({ ...s, aliases: s.aliases.filter((x) => x.id !== al.id) }))
                }
                className="text-slate-400 hover:text-red-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* UK Skilled Worker Salary Thresholds */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold">UK Skilled Worker Salary Thresholds</h3>
          <button
            type="button"
            onClick={addThreshold}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
        <div className="space-y-3">
          {draft.salaryThresholds.map((t) => (
            <div
              key={t.id}
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={t.label}
                  onChange={(e) =>
                    setDraft((s) => ({
                      ...s,
                      salaryThresholds: s.salaryThresholds.map((x) =>
                        x.id === t.id ? { ...x, label: e.target.value } : x
                      ),
                    }))
                  }
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
                />
                <input
                  type="number"
                  value={t.amountGbp}
                  onChange={(e) =>
                    setDraft((s) => ({
                      ...s,
                      salaryThresholds: s.salaryThresholds.map((x) =>
                        x.id === t.id ? { ...x, amountGbp: Number(e.target.value) || 0 } : x
                      ),
                    }))
                  }
                  className="w-24 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <input
                  type="date"
                  value={t.effectiveFrom}
                  onChange={(e) =>
                    setDraft((s) => ({
                      ...s,
                      salaryThresholds: s.salaryThresholds.map((x) =>
                        x.id === t.id ? { ...x, effectiveFrom: e.target.value } : x
                      ),
                    }))
                  }
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraft((s) => ({
                      ...s,
                      salaryThresholds: s.salaryThresholds.filter((x) => x.id !== t.id),
                    }))
                  }
                  className="text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={t.sourceNote}
                onChange={(e) =>
                  setDraft((s) => ({
                    ...s,
                    salaryThresholds: s.salaryThresholds.map((x) =>
                      x.id === t.id ? { ...x, sourceNote: e.target.value } : x
                    ),
                  }))
                }
                placeholder="Source note (e.g. gov.uk)"
                className="w-full px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Job Fetching Schedule & Company ATS Boards */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div>
          <h3 className="font-display text-base font-semibold">
            Job Fetching Schedule & Watched Company ATS Boards
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure background search scheduling (node-cron) and public Greenhouse, Lever, or Ashby board slugs for target employers.
          </p>
        </div>

        {/* Cron Schedule */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={fetchSettings.scheduleEnabled}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    scheduleEnabled: e.target.checked,
                  },
                }))
              }
              className="mt-0.5 rounded border-slate-300 text-blue-700"
            />
            <div>
              <div className="font-medium text-slate-800 dark:text-slate-200">
                Enable scheduled background job search
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                Runs enabled Saved Searches automatically on schedule (skips interactive human-check sites until needed).
              </div>
            </div>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Run Every (hours, 1–168)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={fetchSettings.scheduleIntervalHours}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    scheduleIntervalHours: Math.max(1, Math.min(168, Number(e.target.value) || 6)),
                  },
                }))
              }
              className="w-32 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
        </div>

        {/* Watched ATS Boards */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Watched Company ATS Boards (Greenhouse, Lever, Ashby)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Enter the board slug from the URL (e.g. boards.greenhouse.io/<strong>company</strong>, jobs.lever.co/<strong>company</strong>, jobs.ashbyhq.com/<strong>company</strong>).
              </div>
            </div>
            <button
              type="button"
              onClick={addAtsBoard}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Board</span>
            </button>
          </div>

          {fetchSettings.atsBoards.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No company ATS boards added yet. Click &ldquo;Add Board&rdquo; to watch specific companies directly.
            </p>
          ) : (
            <div className="space-y-2">
              {fetchSettings.atsBoards.map((board) => (
                <div
                  key={board.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <label className="sm:col-span-1 flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={board.enabled}
                      onChange={(e) =>
                        setDraft((s) => ({
                          ...s,
                          fetchSettings: {
                            ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                            atsBoards: (s.fetchSettings?.atsBoards || []).map((b) =>
                              b.id === board.id ? { ...b, enabled: e.target.checked } : b
                            ),
                          },
                        }))
                      }
                      aria-label={`Enable board ${board.slug}`}
                    />
                    <span className="sm:hidden">Enabled</span>
                  </label>

                  <select
                    value={board.provider}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        fetchSettings: {
                          ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                          atsBoards: (s.fetchSettings?.atsBoards || []).map((b) =>
                            b.id === board.id ? { ...b, provider: e.target.value as AtsProvider } : b
                          ),
                        },
                      }))
                    }
                    className="sm:col-span-2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="greenhouse">Greenhouse</option>
                    <option value="lever">Lever</option>
                    <option value="ashby">Ashby</option>
                  </select>

                  <input
                    type="text"
                    value={board.slug}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        fetchSettings: {
                          ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                          atsBoards: (s.fetchSettings?.atsBoards || []).map((b) =>
                            b.id === board.id ? { ...b, slug: e.target.value } : b
                          ),
                        },
                      }))
                    }
                    placeholder="Board slug (e.g. monzo)"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />

                  <input
                    type="text"
                    value={board.companyName}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        fetchSettings: {
                          ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                          atsBoards: (s.fetchSettings?.atsBoards || []).map((b) =>
                            b.id === board.id ? { ...b, companyName: e.target.value } : b
                          ),
                        },
                      }))
                    }
                    placeholder="Display company name"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />

                  <select
                    value={board.country}
                    onChange={(e) =>
                      setDraft((s) => ({
                        ...s,
                        fetchSettings: {
                          ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                          atsBoards: (s.fetchSettings?.atsBoards || []).map((b) =>
                            b.id === board.id
                              ? { ...b, country: e.target.value as SearchCountryScope }
                              : b
                          ),
                        },
                      }))
                    }
                    className="sm:col-span-2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="UK">UK</option>
                    <option value="India">India</option>
                    <option value="Both">Both</option>
                  </select>

                  <button
                    type="button"
                    onClick={() =>
                      setDraft((s) => ({
                        ...s,
                        fetchSettings: {
                          ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                          atsBoards: (s.fetchSettings?.atsBoards || []).filter(
                            (b) => b.id !== board.id
                          ),
                        },
                      }))
                    }
                    className="sm:col-span-1 text-red-600 p-1 justify-self-end"
                    aria-label="Delete ATS board"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Local AI (Ollama), off by default */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold">Local AI (Ollama)</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Optional. Runs a free model on your own laptop, with no API key and nothing sent online. JobDeck works
            without it, using the rule-based scoring.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={llm.enabled} onChange={(e) => updateLlm({ enabled: e.target.checked })} />
          Use local AI when it is available
        </label>
        <div className="grid sm:grid-cols-3 gap-3 text-sm">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs font-medium">Ollama address</span>
            <input
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              value={llm.baseUrl}
              onChange={(e) => updateLlm({ baseUrl: e.target.value })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Model name</span>
            <input
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              value={llm.model}
              onChange={(e) => updateLlm({ model: e.target.value })}
              placeholder="llama3.2:3b"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">AI share of the final score (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              value={llm.aiWeightPct}
              onChange={(e) => updateLlm({ aiWeightPct: Number(e.target.value) })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Most jobs to score per run</span>
            <input
              type="number"
              min={5}
              max={300}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              value={llm.maxJobsToScore}
              onChange={(e) => updateLlm({ maxJobsToScore: Number(e.target.value) })}
            />
          </label>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          When local AI is on, every run ends by scoring the best new jobs one at a time (about 5 to 10 seconds each on a laptop), and the run only finishes afterwards.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void testLlm()}
            disabled={llmTesting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${llmTesting ? 'animate-spin' : ''}`} />
            {llmTesting ? 'Testing, the first answer can take a minute' : 'Test connection'}
          </button>
          {llmResult && (
            <span className={`text-xs ${llmResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
              {llmResult.message}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Inside Docker, <span className="font-mono">http://host.docker.internal:11434</span> points at Ollama on your
          laptop. Press the Save button at the top of this page to keep these settings.
        </p>
      </div>

      {/* Optional JobSpy Adapter (Off by default) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold">
              Optional JobSpy Adapter (python-jobspy)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Off by default. Zero runtime impact unless explicitly enabled below.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={fetchSettings.jobspy.enabled}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    jobspy: {
                      ...(s.fetchSettings?.jobspy || DEFAULT_FETCH_SETTINGS.jobspy),
                      enabled: e.target.checked,
                    },
                  },
                }))
              }
              className="rounded border-slate-300 text-blue-700"
            />
            <span>Enable JobSpy</span>
          </label>
        </div>

        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Unofficial scraping. These sites block automated access and their terms forbid it, so this may fail or return partial results.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Sites to Query
            </div>
            <div className="space-y-1.5">
              {(['linkedin', 'indeed', 'glassdoor'] as JobSpySite[]).map((site) => {
                const checked = fetchSettings.jobspy.sites.includes(site);
                return (
                  <label key={site} className="flex items-center gap-2 capitalize cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const prevSites = fetchSettings.jobspy.sites;
                        const nextSites = e.target.checked
                          ? Array.from(new Set([...prevSites, site]))
                          : prevSites.filter((x) => x !== site);
                        setDraft((s) => ({
                          ...s,
                          fetchSettings: {
                            ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                            jobspy: {
                              ...(s.fetchSettings?.jobspy || DEFAULT_FETCH_SETTINGS.jobspy),
                              sites: nextSites,
                            },
                          },
                        }));
                      }}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>{site}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Results Wanted per Site (1–25)
            </label>
            <input
              type="number"
              min={1}
              max={25}
              value={fetchSettings.jobspy.resultsWanted}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    jobspy: {
                      ...(s.fetchSettings?.jobspy || DEFAULT_FETCH_SETTINGS.jobspy),
                      resultsWanted: Math.max(1, Math.min(25, Number(e.target.value) || 8)),
                    },
                  },
                }))
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Max Age (hours)
            </label>
            <input
              type="number"
              min={1}
              max={720}
              value={fetchSettings.jobspy.hoursOld}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    jobspy: {
                      ...(s.fetchSettings?.jobspy || DEFAULT_FETCH_SETTINGS.jobspy),
                      hoursOld: Math.max(1, Math.min(720, Number(e.target.value) || 72)),
                    },
                  },
                }))
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Cooldown Between Runs (sec, min 30)
            </label>
            <input
              type="number"
              min={30}
              max={3600}
              value={fetchSettings.jobspy.delaySecondsBetweenRuns}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  fetchSettings: {
                    ...(s.fetchSettings || DEFAULT_FETCH_SETTINGS),
                    jobspy: {
                      ...(s.fetchSettings?.jobspy || DEFAULT_FETCH_SETTINGS.jobspy),
                      delaySecondsBetweenRuns: Math.max(
                        30,
                        Math.min(3600, Number(e.target.value) || 180)
                      ),
                    },
                  },
                }))
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
        </div>
      </div>

      {/* Remote Browser & Human Verification */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold">
              Remote Browser & Human Verification
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Single-URL browser fetching with persistent cookies. Never runs crawlers or bypasses checks automatically.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadBrowserStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Log</span>
            </button>
            <button
              type="button"
              disabled={resettingProfile}
              onClick={handleResetBrowserProfile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{resettingProfile ? 'Resetting...' : 'Reset browser profile'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Per-Host Delay (seconds, min 5)
            </label>
            <input
              type="number"
              min={5}
              max={300}
              value={draft.browserPerHostDelaySeconds}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  browserPerHostDelaySeconds: Math.max(5, Number(e.target.value) || 5),
                })
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Global Limit (browser fetches / hour)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={draft.browserMaxFetchesPerHour}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  browserMaxFetchesPerHour: Math.max(1, Number(e.target.value) || 20),
                })
              }
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <div className="font-medium text-slate-800 dark:text-slate-200">
              Browser Runtime
            </div>
            <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {browserStatus
                ? `Enabled: ${browserStatus.browserEnabled ? 'Yes' : 'No'} · ${browserStatus.fetchesLastHour}/${browserStatus.maxFetchesPerHour} fetches (1h)`
                : 'Loading status...'}
            </div>
          </div>
        </div>

        {/* Remembered Challenge Hosts */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Hosts Remembered as Needing Verification ({draft.rememberedChallengeHosts.length})
          </div>
          {draft.rememberedChallengeHosts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No hosts recorded yet. Completing a human check automatically adds the host here.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {draft.rememberedChallengeHosts.map((host) => (
                <div
                  key={host}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-mono"
                >
                  <span>{host}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((s) => ({
                        ...s,
                        rememberedChallengeHosts: s.rememberedChallengeHosts.filter(
                          (h) => h !== host
                        ),
                      }))
                    }
                    className="text-slate-400 hover:text-red-600"
                    aria-label={`Remove ${host}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Short Browser Session Status Log */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Recent Browser Session Log (no page contents, cookies, or passwords recorded)
          </div>
          {!browserStatus || browserStatus.logs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No browser session events yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
              {browserStatus.logs.slice(0, 12).map((entry) => (
                <div
                  key={entry.id}
                  className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold ${
                        entry.outcome === 'ok'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : entry.outcome === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : entry.outcome === 'error'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {entry.event}
                    </span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {entry.host}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">· {entry.note}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
