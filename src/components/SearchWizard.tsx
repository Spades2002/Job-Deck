import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, MapPin, Play, Save, X } from 'lucide-react';
import { api } from '../lib/api';
import { citiesByRegion, countryForPoint, nearestCity } from '../shared/cities';
import { DEFAULT_SEARCH_PLAN } from '../shared/defaults';
import type {
  AppSettings,
  FetchSourceId,
  LocationScope,
  MatchStrictness,
  SearchDepth,
  SearchPlan,
  SourceAvailability,
  WorkArrangement,
} from '../shared/types';

interface SearchWizardProps {
  settings: AppSettings;
  sourceAvailability: SourceAvailability[];
  running: boolean;
  onSettingsSaved: (settings: AppSettings) => void;
  onSearchNow: () => void;
}

const DEPTHS: Array<{ id: SearchDepth; label: string; hint: string }> = [
  { id: 'fast', label: 'Fast', hint: '1 page per term and source' },
  { id: 'balanced', label: 'Balanced', hint: '2 pages per term and source' },
  { id: 'detailed', label: 'Detailed', hint: '3 pages per term and source' },
  { id: 'custom', label: 'Custom', hint: 'You choose 1 to 5 pages' },
];

const ARRANGEMENTS: Array<{ id: WorkArrangement; label: string }> = [
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'onsite', label: 'On-site' },
];

const SCOPES: Array<{ id: LocationScope; label: string }> = [
  { id: 'selected', label: 'Only selected locations' },
  { id: 'selected_remote', label: 'Selected locations and remote roles' },
  { id: 'remote_worldwide', label: 'Remote roles in the UK and India' },
];

function normalisePlan(raw: SearchPlan | undefined): SearchPlan {
  return { ...DEFAULT_SEARCH_PLAN, ...(raw || {}), cities: { ...DEFAULT_SEARCH_PLAN.cities, ...(raw?.cities || {}) } };
}

function sectionCls() {
  return 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3';
}

function PlanMap({
  center,
  radiusMiles,
  onPick,
}: {
  center: SearchPlan['center'];
  radiusMiles: number;
  onPick: (lat: number, lng: number) => void;
}) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, { scrollWheelZoom: false }).setView([52.5, -1.5], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => pickRef.current(e.latlng.lat, e.latlng.lng));
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 100);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!center) return;
    L.circleMarker([center.lat, center.lng], { radius: 7, color: '#2563eb', fillColor: '#2563eb', fillOpacity: 1 }).addTo(layer);
    const circle = L.circle([center.lat, center.lng], {
      radius: radiusMiles * 1609.34,
      color: '#2563eb',
      weight: 1.5,
      fillOpacity: 0.12,
    }).addTo(layer);
    map.fitBounds(circle.getBounds(), { maxZoom: 9, padding: [20, 20] });
  }, [center, radiusMiles]);

  return <div ref={el} className="h-72 w-full rounded-lg border border-slate-200 dark:border-slate-800 z-0" />;
}

export function SearchWizard({ settings, sourceAvailability, running, onSettingsSaved, onSearchNow }: SearchWizardProps) {
  const [plan, setPlan] = useState<SearchPlan>(() => normalisePlan(settings.fetchSettings?.searchPlan));
  const [minScore, setMinScore] = useState<number>(settings.topMatchThreshold ?? 75);
  const [termDraft, setTermDraft] = useState('');
  const [cityDraft, setCityDraft] = useState<{ UK: string; India: string }>({ UK: '', India: '' });
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [dirty, setDirty] = useState(false);

  const update = (patch: Partial<SearchPlan>) => {
    setPlan((p) => ({ ...p, ...patch }));
    setDirty(true);
    setNote('');
  };

  const availability = useMemo(() => {
    const m = new Map<FetchSourceId, SourceAvailability>();
    sourceAvailability.forEach((s) => m.set(s.id, s));
    return m;
  }, [sourceAvailability]);

  const sourceList = sourceAvailability.length > 0 ? sourceAvailability.map((s) => s.id) : (DEFAULT_SEARCH_PLAN.sources as FetchSourceId[]);
  const readyCount = sourceList.filter((id) => availability.get(id)?.configured !== false).length;

  const addTerm = (value: string) => {
    const parts = value
      .split(/[,\n]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const next = [...plan.terms];
    for (const p of parts) if (!next.some((t) => t.toLowerCase() === p.toLowerCase())) next.push(p);
    update({ terms: next });
    setTermDraft('');
  };

  const addCity = (country: 'UK' | 'India') => {
    const name = cityDraft[country].trim();
    if (!name) return;
    if (!plan.cities[country].some((c) => c.toLowerCase() === name.toLowerCase())) {
      update({ cities: { ...plan.cities, [country]: [...plan.cities[country], name] } });
    }
    setCityDraft((d) => ({ ...d, [country]: '' }));
  };

  const pickPoint = (lat: number, lng: number) => {
    const country = countryForPoint(lat, lng);
    if (!country) {
      setNote('That point is outside the UK and India. Pick a place inside either country.');
      return;
    }
    if (!plan.countries.includes(country)) {
      setNote(`${country === 'UK' ? 'The United Kingdom' : 'India'} is not ticked under Country. Tick it first.`);
      return;
    }
    const { city } = nearestCity(lat, lng);
    update({ center: { lat, lng, label: city.name, country: city.country } });
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setNote('Your browser does not support location lookup.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => pickPoint(pos.coords.latitude, pos.coords.longitude),
      () => setNote('Could not read your location. Click the map instead.'),
    );
  };

  const toggle = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  const save = async (): Promise<boolean> => {
    if (plan.terms.length === 0) {
      setNote('Add at least one search term.');
      return false;
    }
    if (plan.sources.length === 0) {
      setNote('Choose at least one source.');
      return false;
    }
    setSaving(true);
    try {
      const next: AppSettings = {
        ...settings,
        topMatchThreshold: minScore,
        fetchSettings: { ...settings.fetchSettings, searchPlan: plan },
      };
      await api.saveSettings(next);
      onSettingsSaved(next);
      setDirty(false);
      setNote('Search settings saved.');
      return true;
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not save search settings.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveAndRun = async () => {
    if (await save()) onSearchNow();
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
  const chipCls =
    'inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900 px-2.5 py-1 text-xs';

  return (
    <div className="space-y-4">
      <div className={sectionCls()}>
        <h3 className="font-display text-sm font-semibold">Search terms</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Job titles or keywords to look for. Press Enter or comma to add one.
        </p>
        <div className="flex flex-wrap gap-2">
          {plan.terms.map((t) => (
            <span key={t} className={chipCls}>
              {t}
              <button type="button" aria-label={`Remove ${t}`} onClick={() => update({ terms: plan.terms.filter((x) => x !== t) })}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <input
          className={inputCls}
          value={termDraft}
          placeholder="e.g. Graduate Software Engineer"
          onChange={(e) => {
            if (e.target.value.includes(',')) addTerm(e.target.value);
            else setTermDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTerm(termDraft);
            }
          }}
          onBlur={() => addTerm(termDraft)}
        />
      </div>

      <div className={sectionCls()}>
        <h3 className="font-display text-sm font-semibold">Search depth</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {DEPTHS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => update({ depth: d.id })}
              className={`rounded-lg border p-3 text-left text-xs transition ${
                plan.depth === d.id
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
              }`}
            >
              <div className="font-semibold text-sm">{d.label}</div>
              <div className="text-slate-500 dark:text-slate-400">{d.hint}</div>
            </button>
          ))}
        </div>
        {plan.depth === 'custom' && (
          <label className="flex items-center gap-2 text-xs">
            Pages per term and source
            <input
              type="number"
              min={1}
              max={5}
              value={plan.customPages}
              onChange={(e) => update({ customPages: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })}
              className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
            />
          </label>
        )}
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Adzuna&apos;s trial key allows only 25 calls, so keep Fast depth while it is active.
        </p>
      </div>

      <div className={sectionCls()}>
        <div className="space-y-2">
          <h3 className="font-display text-sm font-semibold">Country</h3>
          <div className="flex flex-wrap gap-4 text-sm">
            {(['UK', 'India'] as const).map((c) => (
              <label key={c} className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={plan.countries.includes(c)}
                  onChange={() => {
                    const next = toggle(plan.countries, c);
                    update({ countries: next.length > 0 ? next : plan.countries });
                  }}
                />
                {c === 'UK' ? 'United Kingdom' : 'India'}
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Only the countries ticked here are searched.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold">Search area</h3>
          <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-xs">
            {(['map', 'cities'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => update({ areaMode: m })}
                className={`px-3 py-1.5 ${plan.areaMode === m ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-950'}`}
              >
                {m === 'map' ? 'Map radius' : 'Manual cities'}
              </button>
            ))}
          </div>
        </div>

        {plan.areaMode === 'map' ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click the map to pick a centre. The job sites only accept place names, so JobDeck searches the nearest
              known city and then keeps results inside your radius.
            </p>
            <PlanMap center={plan.center} radiusMiles={plan.radiusMiles} onPick={pickPoint} />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={useMyLocation}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5"
              >
                <Crosshair className="h-3.5 w-3.5" /> Use my location
              </button>
              {plan.center && (
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <MapPin className="h-3.5 w-3.5" /> Centre: {plan.center.label}, {plan.center.country}
                </span>
              )}
            </div>
            <label className="block text-xs">
              Radius: <span className="font-mono tabular-nums">{plan.radiusMiles}</span> miles
              <input
                type="range"
                min={5}
                max={200}
                step={5}
                value={plan.radiusMiles}
                onChange={(e) => update({ radiusMiles: Number(e.target.value) })}
                className="w-full"
              />
            </label>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {(['UK', 'India'] as const).filter((c) => plan.countries.includes(c)).map((country) => (
              <div key={country} className="space-y-2">
                <div className="text-xs font-medium">{country} cities</div>
                <div className="flex flex-wrap gap-2">
                  {plan.cities[country].map((c) => (
                    <span key={c} className={chipCls}>
                      {c}
                      <button
                        type="button"
                        aria-label={`Remove ${c}`}
                        onClick={() => update({ cities: { ...plan.cities, [country]: plan.cities[country].filter((x) => x !== c) } })}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <select
                  className={inputCls}
                  value=""
                  onChange={(e) => {
                    const name = e.target.value;
                    if (name && !plan.cities[country].includes(name)) {
                      update({ cities: { ...plan.cities, [country]: [...plan.cities[country], name] } });
                    }
                  }}
                >
                  <option value="">{country === 'UK' ? 'Choose a city by county or region' : 'Choose a city by state'}</option>
                  {citiesByRegion(country).map((g) => (
                    <optgroup key={g.region} label={g.region}>
                      {g.cities.map((c) => (
                        <option key={c.name} value={c.name} disabled={plan.cities[country].includes(c.name)}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <input
                  className={inputCls}
                  value={cityDraft[country]}
                  placeholder="Or type another place and press Enter"
                  onChange={(e) => setCityDraft((d) => ({ ...d, [country]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCity(country);
                    }
                  }}
                  onBlur={() => addCity(country)}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={sectionCls()}>
        <h3 className="font-display text-sm font-semibold">Work arrangement</h3>
        <div className="flex flex-wrap gap-4 text-sm">
          {ARRANGEMENTS.map((a) => (
            <label key={a.id} className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={plan.arrangements.includes(a.id)}
                onChange={() => update({ arrangements: toggle(plan.arrangements, a.id) })}
              />
              {a.label}
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Leave all three ticked to see everything. Adverts that do not say are treated as on-site.
        </p>
      </div>

      <div className={sectionCls()}>
        <h3 className="font-display text-sm font-semibold">What should JobDeck prioritise?</h3>
        <textarea
          className={`${inputCls} min-h-[84px]`}
          value={plan.prioritiseText}
          placeholder="e.g. UK: visa sponsorship, robotics. India: requires 0 work experience"
          onChange={(e) => update({ prioritiseText: e.target.value })}
        />
        <p className="text-xs text-slate-500 dark:text-slate-400">
          No AI is used. These words are treated as rules: <strong>visa sponsorship</strong> keeps only UK jobs that
          offer it; <strong>0 work experience</strong>, <strong>fresher</strong>, <strong>graduate</strong> or{' '}
          <strong>up to 2 years</strong> drop senior titles and adverts asking for more experience. Any other words
          you add only raise the score of jobs that contain them.
        </p>
      </div>

      <div className={sectionCls()}>
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold">Sources</h3>
          <span className="text-xs text-slate-500">
            {plan.sources.length} selected, {readyCount} of {sourceList.length} ready
          </span>
        </div>
        <div className="grid md:grid-cols-2 gap-2">
          {sourceList.map((id) => {
            const a = availability.get(id);
            const ready = a ? a.configured : true;
            return (
              <label
                key={id}
                className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                  ready ? 'border-slate-200 dark:border-slate-800' : 'border-amber-300 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20'
                }`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={plan.sources.includes(id)}
                  onChange={() => update({ sources: toggle(plan.sources, id) })}
                />
                <span>
                  <span className="font-medium text-sm">{a?.label || id}</span>
                  <span className="block text-slate-500 dark:text-slate-400">
                    {a?.markets}
                    {!ready && a?.reason ? `: ${a.reason}` : ''}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <details className={sectionCls()}>
        <summary className="cursor-pointer font-display text-sm font-semibold">Advanced settings</summary>
        <div className="mt-3 grid md:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs font-medium">Location scope</span>
            <select
              className={inputCls}
              value={plan.locationScope}
              onChange={(e) => update({ locationScope: e.target.value as LocationScope })}
            >
              {SCOPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Match strictness</span>
            <select
              className={inputCls}
              value={plan.strictness}
              onChange={(e) => update({ strictness: e.target.value as MatchStrictness })}
            >
              <option value="exact">Exact: drop jobs that name a different city</option>
              <option value="likely">Include likely matches</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Minimum suitability score</span>
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              value={minScore}
              onChange={(e) => {
                setMinScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)));
                setDirty(true);
              }}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Maximum jobs per run</span>
            <input
              type="number"
              min={20}
              max={2000}
              className={inputCls}
              value={plan.maxJobs}
              onChange={(e) => update({ maxJobs: Math.max(20, Math.min(2000, Number(e.target.value) || 300)) })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium">Ignore jobs older than (days)</span>
            <input
              type="number"
              min={1}
              max={90}
              className={inputCls}
              value={plan.maxAgeDays}
              onChange={(e) => update({ maxAgeDays: Math.max(1, Math.min(90, Number(e.target.value) || 30)) })}
            />
          </label>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={saveAndRun}
          disabled={saving || running}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          <Play className="h-4 w-4" /> {running ? 'Search running' : 'Save and search now'}
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
        >
          <Save className="h-4 w-4" /> Save only
        </button>
        {note && <span className="text-xs text-slate-600 dark:text-slate-300">{note}</span>}
      </div>
    </div>
  );
}
