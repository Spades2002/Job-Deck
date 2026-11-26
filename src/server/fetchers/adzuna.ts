import * as cheerio from 'cheerio';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  sanitizeHttpUrl,
  splitLocationsForCountry,
  splitSearchKeywords,
  targetCountries,
  toIsoDateString,
} from './types';
import { politeDelayForHost } from './robots';
import { pagesForDepth } from '../../shared/searchPlan';
import { DEFAULT_SEARCH_PLAN } from '../../shared/defaults';

export function getAdzunaConfig(): { configured: boolean; appId: string; appKey: string } {
  const appId = (process.env.ADZUNA_APP_ID || '').trim();
  const appKey = (process.env.ADZUNA_APP_KEY || '').trim();
  return {
    configured: Boolean(appId && appKey),
    appId,
    appKey,
  };
}

function stripHtml(raw: string): string {
  if (!raw) return '';
  if (!raw.includes('<')) return raw.trim();
  return cheerio.load(raw).text().replace(/\s+/g, ' ').trim();
}

export async function fetchFromAdzuna(ctx: AdapterContext): Promise<AdapterResult> {
  const cfg = getAdzunaConfig();
  if (!cfg.configured) {
    return {
      source: 'adzuna',
      status: 'disabled',
      jobs: [],
      message: 'Missing ADZUNA_APP_ID and ADZUNA_APP_KEY in .env',
    };
  }

  const countries = targetCountries(ctx.search.country);
  const keywords = splitSearchKeywords(ctx.search.keywords);
  if (keywords.length === 0) {
    return { source: 'adzuna', status: 'warning', jobs: [], message: 'No keywords configured' };
  }

  const collected: FetchedAdapterJob[] = [];
  const errors: string[] = [];
  const pages = pagesForDepth(ctx.settings.fetchSettings?.searchPlan ?? DEFAULT_SEARCH_PLAN);

  for (const market of countries) {
    const code = market === 'UK' ? 'gb' : 'in';
    const locations = splitLocationsForCountry(ctx.search.locationText, market);
    // Avoid excessive API calls: run primary location or first 2 cities when India lists 5 cities
    const queryLocations = market === 'India' && locations.length > 2 ? [locations.slice(0, 2).join(', '), ...locations.slice(2, 3)] : locations.slice(0, 2);

    for (const kw of keywords.slice(0, 5)) {
      for (const loc of queryLocations) {
       for (let page = 1; page <= pages; page++) {
        await politeDelayForHost('api.adzuna.com', 900);
        const params = new URLSearchParams({
          app_id: cfg.appId,
          app_key: cfg.appKey,
          results_per_page: '20',
          what: kw,
          where: loc,
        });
        if (ctx.search.radiusKm > 0) {
          params.set('distance', String(Math.round(ctx.search.radiusKm)));
        }
        if (ctx.search.maxAgeDays > 0) {
          params.set('max_days_old', String(Math.round(ctx.search.maxAgeDays)));
        }

        const endpoint = `https://api.adzuna.com/v1/api/jobs/${code}/search/${page}?${params.toString()}`;
        try {
          const res = await fetch(endpoint, {
            method: 'GET',
            signal: AbortSignal.timeout(15000),
            headers: { Accept: 'application/json' },
          });

          if (res.status === 429) {
            errors.push(`Adzuna (${code}) rate limited (HTTP 429)`);
            break;
          }
          if (!res.ok) {
            errors.push(`Adzuna (${code}) returned HTTP ${res.status}`);
            continue;
          }

          const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
          const items = Array.isArray(data.results) ? data.results : [];
          if (items.length === 0) break;
          for (const item of items) {
            const url = sanitizeHttpUrl(item.redirect_url);
            const title = stripHtml(String(item.title || ''));
            const compObj = item.company as Record<string, unknown> | undefined;
            const company = String(compObj?.display_name || '').trim() || 'Unknown Employer';
            const locObj = item.location as Record<string, unknown> | undefined;
            const location = String(locObj?.display_name || loc).trim();
            const desc = stripHtml(String(item.description || ''));
            if (!title || !url) continue;

            const sMin = typeof item.salary_min === 'number' ? item.salary_min : null;
            const sMax = typeof item.salary_max === 'number' ? item.salary_max : null;
            const currency = market === 'India' ? 'INR' : 'GBP';
            const sym = currency === 'GBP' ? '£' : '₹';
            let salaryRaw = '';
            if (sMin != null && sMax != null && sMin !== sMax) {
              salaryRaw = `${sym}${Math.round(sMin).toLocaleString()} - ${sym}${Math.round(sMax).toLocaleString()}`;
            } else if (sMin != null || sMax != null) {
              salaryRaw = `${sym}${Math.round((sMin ?? sMax)!).toLocaleString()}`;
            }

            collected.push({
              id: `adzuna-${code}-${String(item.id || url)}`,
              title,
              company,
              location,
              country: market,
              url,
              description: desc || `${title} at ${company} (${location})`,
              salaryRaw,
              salaryMin: sMin,
              salaryMax: sMax,
              salaryCurrency: currency,
              postedDate: toIsoDateString(item.created),
              sourceName: 'Adzuna',
            });
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Adzuna request failed');
          break;
        }
       }
      }
    }
  }

  return {
    source: 'adzuna',
    status: errors.length > 0 && collected.length === 0 ? 'error' : errors.length > 0 ? 'warning' : 'ok',
    jobs: collected,
    message:
      errors.length > 0
        ? `${collected.length} fetched (${errors[0]})`
        : `${collected.length} jobs fetched from Adzuna`,
  };
}
