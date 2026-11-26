import type { AppSettings, FetchSourceId, Market, SavedSearchConfig } from '../../shared/types';

export interface FetchedAdapterJob {
  id: string;
  title: string;
  company: string;
  location: string;
  country: Market;
  url: string;
  description: string;
  salaryRaw: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: 'GBP' | 'INR';
  postedDate: string;
  sourceName: string;
}

export interface AdapterResult {
  source: FetchSourceId;
  status: 'ok' | 'warning' | 'error' | 'disabled' | 'needs_verification';
  jobs: FetchedAdapterJob[];
  message: string;
  verification?: {
    source: FetchSourceId;
    searchId: string;
    host: string;
    reason: string;
    sessionToken: string;
    viewerPath: string;
    expiresAt: string;
  };
}

export interface AdapterContext {
  search: SavedSearchConfig;
  settings: AppSettings;
}

export function sanitizeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function splitSearchKeywords(keywords: string): string[] {
  return keywords
    .split(/[,;\n]+/)
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 6);
}

export function splitLocationsForCountry(locationText: string, country: Market): string[] {
  const tokens = locationText
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return [country === 'UK' ? 'United Kingdom' : 'India'];
  }

  const ukTokens = new Set(['uk', 'united kingdom', 'london', 'manchester', 'cambridge', 'oxford', 'bristol', 'edinburgh', 'birmingham', 'leeds', 'glasgow', 'sheffield', 'reading', 'coventry', 'southampton', 'remote']);
  const indiaTokens = new Set(['india', 'bengaluru', 'bangalore', 'chennai', 'hyderabad', 'pune', 'mumbai', 'gurugram', 'gurgaon', 'noida', 'delhi', 'delhi ncr', 'new delhi', 'kolkata', 'ahmedabad', 'remote']);

  if (country === 'UK') {
    const matching = tokens.filter((t) => !indiaTokens.has(t.toLowerCase()) || ukTokens.has(t.toLowerCase()));
    return matching.length > 0 ? matching.slice(0, 3) : ['London'];
  }

  const matching = tokens.filter((t) => !ukTokens.has(t.toLowerCase()) || indiaTokens.has(t.toLowerCase()));
  return matching.length > 0 ? matching.slice(0, 5) : ['Bengaluru', 'Chennai', 'Hyderabad', 'Pune', 'Mumbai'];
}

export function targetCountries(scope: SavedSearchConfig['country']): Market[] {
  if (scope === 'Both') return ['UK', 'India'];
  return [scope];
}

export function isWithinMaxAge(postedDateStr: string, maxAgeDays: number): boolean {
  if (!postedDateStr || maxAgeDays <= 0) return true;
  const parsed = new Date(postedDateStr);
  if (Number.isNaN(parsed.getTime())) return true;
  const ageMs = Date.now() - parsed.getTime();
  return ageMs <= (maxAgeDays + 1) * 24 * 60 * 60 * 1000;
}

export function toIsoDateString(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  // DD/MM/YYYY format (Reed)
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString();
  }
  return '';
}
