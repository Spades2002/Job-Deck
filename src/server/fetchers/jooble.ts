import * as cheerio from 'cheerio';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  isWithinMaxAge,
  sanitizeHttpUrl,
  splitLocationsForCountry,
  splitSearchKeywords,
  targetCountries,
  toIsoDateString,
} from './types';
import { politeDelayForHost } from './robots';
import { pagesForDepth } from '../../shared/searchPlan';
import { DEFAULT_SEARCH_PLAN } from '../../shared/defaults';

export function getJoobleConfig(): { configured: boolean; apiKey: string } {
  const apiKey = (process.env.JOOBLE_API_KEY || '').trim();
  return { configured: Boolean(apiKey), apiKey };
}

function stripHtml(raw: string): string {
  if (!raw) return '';
  if (!raw.includes('<')) return raw.trim();
  return cheerio.load(raw).text().replace(/\s+/g, ' ').trim();
}

function mapJoobleRadius(radiusKm: number): string {
  const allowed = [0, 4, 8, 16, 26, 40, 80];
  let best = 40;
  let diff = Infinity;
  for (const val of allowed) {
    const d = Math.abs(val - radiusKm);
    if (d < diff) {
      diff = d;
      best = val;
    }
  }
  return String(best);
}

export async function fetchFromJooble(ctx: AdapterContext): Promise<AdapterResult> {
  const cfg = getJoobleConfig();
  if (!cfg.configured) {
    return {
      source: 'jooble',
      status: 'disabled',
      jobs: [],
      message: 'Missing JOOBLE_API_KEY in .env',
    };
  }

  const countries = targetCountries(ctx.search.country);
  const keywords = splitSearchKeywords(ctx.search.keywords);
  if (keywords.length === 0) {
    return { source: 'jooble', status: 'warning', jobs: [], message: 'No keywords configured' };
  }

  const collected: FetchedAdapterJob[] = [];
  const errors: string[] = [];
  const pages = pagesForDepth(ctx.settings.fetchSettings?.searchPlan ?? DEFAULT_SEARCH_PLAN);

  for (const market of countries) {
    const domain = market === 'UK' ? 'uk.jooble.org' : 'in.jooble.org';
    const locations = splitLocationsForCountry(ctx.search.locationText, market).slice(0, 2);

    for (const kw of keywords.slice(0, 5)) {
      for (const loc of locations) {
       for (let page = 1; page <= pages; page++) {
        await politeDelayForHost(domain, 900);
        const body = JSON.stringify({
          keywords: kw,
          location: loc,
          radius: mapJoobleRadius(ctx.search.radiusKm || 40),
          page,
          ResultOnPage: 20,
        });

        try {
          let res = await fetch(`https://${domain}/api/${encodeURIComponent(cfg.apiKey)}`, {
            method: 'POST',
            signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body,
          });

          // Some Jooble keys are issued for global jooble.org instead of regional subdomains
          if (res.status === 401 || res.status === 403) {
            res = await fetch(`https://jooble.org/api/${encodeURIComponent(cfg.apiKey)}`, {
              method: 'POST',
              signal: AbortSignal.timeout(15000),
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                keywords: kw,
                location: `${loc}, ${market === 'UK' ? 'United Kingdom' : 'India'}`,
                radius: mapJoobleRadius(ctx.search.radiusKm || 40),
                page,
                ResultOnPage: 20,
              }),
            });
          }

          if (res.status === 429) {
            errors.push(`Jooble (${market}) rate limited (HTTP 429)`);
            break;
          }
          if (!res.ok) {
            errors.push(`Jooble (${market}) returned HTTP ${res.status}`);
            continue;
          }

          const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> };
          const items = Array.isArray(data.jobs) ? data.jobs : [];
          if (items.length === 0) break;
          for (const item of items) {
            const url = sanitizeHttpUrl(item.link);
            const title = stripHtml(String(item.title || ''));
            const company = String(item.company || '').trim() || 'Unknown Employer';
            const location = String(item.location || loc).trim();
            const desc = stripHtml(String(item.snippet || ''));
            const postedDate = toIsoDateString(item.updated);
            if (!title || !url) continue;
            if (!isWithinMaxAge(postedDate, ctx.search.maxAgeDays)) continue;

            collected.push({
              id: `jooble-${market.toLowerCase()}-${String(item.id || url)}`,
              title,
              company,
              location,
              country: market,
              url,
              description: desc || `${title} at ${company} (${location})`,
              salaryRaw: String(item.salary || '').trim(),
              salaryCurrency: market === 'India' ? 'INR' : 'GBP',
              postedDate,
              sourceName: 'Jooble',
            });
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Jooble request failed');
          break;
        }
       }
      }
    }
  }

  return {
    source: 'jooble',
    status: errors.length > 0 && collected.length === 0 ? 'error' : errors.length > 0 ? 'warning' : 'ok',
    jobs: collected,
    message:
      errors.length > 0
        ? `${collected.length} fetched (${errors[0]})`
        : `${collected.length} jobs fetched from Jooble`,
  };
}
