import { checkRequirements, hasRequirements, parseRequirements } from './requirements';
import { CITIES, citiesWithin, countryForPoint, nearestCity } from './cities';
import type { Market, SavedSearchConfig, SearchPlan, WorkArrangement } from './types';

export function pagesForDepth(plan: Pick<SearchPlan, 'depth' | 'customPages'>): number {
  switch (plan.depth) {
    case 'fast':
      return 1;
    case 'balanced':
      return 2;
    case 'detailed':
      return 3;
    default:
      return Math.max(1, Math.min(5, Math.round(plan.customPages) || 1));
  }
}

/** Turns the search page settings into the searches the fetchers run (one per country). */
export function searchesFromPlan(plan: SearchPlan): SavedSearchConfig[] {
  const keywords = plan.terms.map((t) => t.trim()).filter(Boolean).join(', ');
  if (!keywords) return [];
  const radiusKm = Math.max(5, Math.round(plan.radiusMiles * 1.609));

  const make = (country: Market, locations: string[]): SavedSearchConfig => ({
    id: `plan-${country.toLowerCase()}`,
    name: `${country} search`,
    enabled: true,
    keywords,
    country,
    locationText: locations.join(', '),
    radiusKm,
    maxAgeDays: plan.maxAgeDays,
    sources: plan.sources,
  });

  const countries = plan.countries && plan.countries.length > 0 ? plan.countries : (['UK'] as Market[]);
  const out: SavedSearchConfig[] = [];
  if (plan.areaMode === 'map' && plan.center) {
    if (countries.includes(plan.center.country)) out.push(make(plan.center.country, [plan.center.label]));
  } else {
    if (countries.includes('UK') && plan.cities.UK.length > 0) out.push(make('UK', plan.cities.UK));
    if (countries.includes('India') && plan.cities.India.length > 0) out.push(make('India', plan.cities.India));
  }

  // Nothing picked, or remote-only scope: search each chosen country as a whole.
  if (out.length === 0 || plan.locationScope === 'remote_worldwide') {
    out.length = 0;
    for (const c of countries) out.push(make(c, [c === 'UK' ? 'United Kingdom' : 'India']));
  }
  return out;
}

const REMOTE_RE = /\b(remote|work from home|wfh|home[- ]based|fully remote)\b/i;
const HYBRID_RE = /\bhybrid\b/i;
const ONSITE_RE = /\b(on[- ]?site|in[- ]office|office[- ]based|site[- ]based)\b/i;

export function detectArrangement(title: string, location: string, description: string): WorkArrangement {
  const head = `${title} ${location} ${description.slice(0, 3000)}`;
  if (HYBRID_RE.test(head)) return 'hybrid';
  if (REMOTE_RE.test(head)) return 'remote';
  if (ONSITE_RE.test(head)) return 'onsite';
  return 'onsite';
}

export interface FilterableJob {
  title: string;
  location: string;
  description: string;
  country: Market;
}

function selectedLocationNames(plan: SearchPlan): string[] {
  const names: string[] = [];
  const add = (n: string) => {
    const c = CITIES.find((x) => x.name.toLowerCase() === n.toLowerCase() || x.aliases?.some((a) => a.toLowerCase() === n.toLowerCase()));
    names.push(n.toLowerCase());
    if (c) {
      names.push(c.name.toLowerCase());
      for (const a of c.aliases || []) names.push(a.toLowerCase());
    }
  };
  if (plan.areaMode === 'map' && plan.center) {
    add(plan.center.label);
    for (const c of citiesWithin(plan.center.lat, plan.center.lng, plan.radiusMiles)) add(c.name);
  } else {
    for (const c of plan.cities.UK) add(c);
    for (const c of plan.cities.India) add(c);
  }
  return Array.from(new Set(names.filter(Boolean)));
}

/** Post-fetch filter for work arrangement and location strictness. */
const CATEGORY_COUNT_TITLE = /\(\d{1,3}\)\s*$/;

export function jobMatchesPlan(job: FilterableJob, plan: SearchPlan): boolean {
  if (CATEGORY_COUNT_TITLE.test(String(job.title || '').trim())) return false;
  if (plan.countries && plan.countries.length > 0 && !plan.countries.includes(job.country)) return false;
  const req = parseRequirements(plan.prioritiseText);
  if (hasRequirements(req) && !checkRequirements({ title: job.title, description: job.description, country: job.country }, req).ok) return false;
  const arrangement = detectArrangement(job.title, job.location, job.description);
  if (plan.arrangements.length > 0 && !plan.arrangements.includes(arrangement)) return false;
  if (plan.locationScope === 'remote_worldwide' && arrangement !== 'remote') return false;

  if (plan.strictness === 'exact' && plan.locationScope === 'selected' && arrangement !== 'remote') {
    const names = selectedLocationNames(plan);
    const loc = job.location.toLowerCase();
    // Reject only when the advert names a known city that is not one of the chosen places.
    const named = CITIES.find(
      (c) => loc.includes(c.name.toLowerCase()) || (c.aliases || []).some((a) => loc.includes(a.toLowerCase()))
    );
    if (names.length > 0 && named) {
      const allowed = [named.name, ...(named.aliases || [])].some((n) => names.includes(n.toLowerCase()));
      if (!allowed) return false;
    }
  }
  return true;
}

export { citiesWithin, countryForPoint, nearestCity };
