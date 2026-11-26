import * as cheerio from 'cheerio';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  sanitizeHttpUrl,
  splitLocationsForCountry,
  splitSearchKeywords,
  toIsoDateString,
} from './types';
import { politeDelayForHost } from './robots';
import { pagesForDepth } from '../../shared/searchPlan';
import { DEFAULT_SEARCH_PLAN } from '../../shared/defaults';

export function getReedConfig(): { configured: boolean; apiKey: string } {
  const apiKey = (process.env.REED_API_KEY || '').trim();
  return { configured: Boolean(apiKey), apiKey };
}

function stripHtml(raw: string): string {
  if (!raw) return '';
  if (!raw.includes('<')) return raw.trim();
  return cheerio.load(raw).text().replace(/\s+/g, ' ').trim();
}

export async function fetchFromReed(ctx: AdapterContext): Promise<AdapterResult> {
  const cfg = getReedConfig();
  if (!cfg.configured) {
    return {
      source: 'reed',
      status: 'disabled',
      jobs: [],
      message: 'Missing REED_API_KEY in .env',
    };
  }

  if (ctx.search.country === 'India') {
    return {
      source: 'reed',
      status: 'ok',
      jobs: [],
      message: 'Reed covers UK roles only (skipped for India-only search)',
    };
  }

  const authHeader = `Basic ${Buffer.from(`${cfg.apiKey}:`).toString('base64')}`;
  const keywords = splitSearchKeywords(ctx.search.keywords);
  if (keywords.length === 0) {
    return { source: 'reed', status: 'warning', jobs: [], message: 'No keywords configured' };
  }

  const locations = splitLocationsForCountry(ctx.search.locationText, 'UK');
  const primaryLoc = locations[0] || 'United Kingdom';
  const radiusMiles = Math.max(5, Math.round((ctx.search.radiusKm || 50) * 0.621371));

  const collected: FetchedAdapterJob[] = [];
  const seenIds = new Set<string>();
  const errors: string[] = [];

  const pages = pagesForDepth(ctx.settings.fetchSettings?.searchPlan ?? DEFAULT_SEARCH_PLAN);

  for (const kw of keywords.slice(0, 5)) {
   for (let page = 0; page < pages; page++) {
    await politeDelayForHost('www.reed.co.uk', 900);
    const params = new URLSearchParams({
      keywords: kw,
      resultsToTake: '20',
      resultsToSkip: String(page * 20),
      distanceFromLocation: String(radiusMiles),
    });
    if (primaryLoc.toLowerCase() !== 'united kingdom') {
      params.set('locationName', primaryLoc);
    }
    if (ctx.search.maxAgeDays > 0) {
      params.set('postedWithin', String(Math.round(ctx.search.maxAgeDays)));
    }

    try {
      const res = await fetch(`https://www.reed.co.uk/api/1.0/search?${params.toString()}`, {
        method: 'GET',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
        },
      });

      if (res.status === 429) {
        errors.push('Reed API rate limited (HTTP 429)');
        break;
      }
      if (!res.ok) {
        errors.push(`Reed returned HTTP ${res.status}`);
        continue;
      }

      const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
      const rows = Array.isArray(data.results) ? data.results : [];
      if (rows.length === 0) break;

      for (const row of rows) {
        const jobId = String(row.jobId || '');
        if (!jobId || seenIds.has(jobId)) continue;
        seenIds.add(jobId);

        const url = sanitizeHttpUrl(row.jobUrl || `https://www.reed.co.uk/jobs/${jobId}`);
        const title = String(row.jobTitle || '').trim();
        const company = String(row.employerName || '').trim() || 'Unknown Employer';
        const location = String(row.locationName || primaryLoc).trim();
        let description = stripHtml(String(row.jobDescription || ''));

        // Fetch full job description from Reed detail endpoint for top results
        if (description.length < 400 && collected.length < 15) {
          try {
            await politeDelayForHost('www.reed.co.uk', 500);
            const detailRes = await fetch(`https://www.reed.co.uk/api/1.0/jobs/${encodeURIComponent(jobId)}`, {
              method: 'GET',
              signal: AbortSignal.timeout(10000),
              headers: { Authorization: authHeader, Accept: 'application/json' },
            });
            if (detailRes.ok) {
              const detailJson = (await detailRes.json()) as Record<string, unknown>;
              const fullDesc = stripHtml(String(detailJson.jobDescription || ''));
              if (fullDesc.length > description.length) {
                description = fullDesc;
              }
            }
          } catch {
            // Keep summary snippet if detail call fails
          }
        }

        const sMin = typeof row.minimumSalary === 'number' ? row.minimumSalary : null;
        const sMax = typeof row.maximumSalary === 'number' ? row.maximumSalary : null;
        let salaryRaw = '';
        if (sMin != null && sMax != null && sMin !== sMax) {
          salaryRaw = `£${Math.round(sMin).toLocaleString('en-GB')} - £${Math.round(sMax).toLocaleString('en-GB')}`;
        } else if (sMin != null || sMax != null) {
          salaryRaw = `£${Math.round((sMin ?? sMax)!).toLocaleString('en-GB')}`;
        }

        if (!title || !url) continue;

        collected.push({
          id: `reed-${jobId}`,
          title,
          company,
          location,
          country: 'UK',
          url,
          description: description || `${title} at ${company} (${location})`,
          salaryRaw,
          salaryMin: sMin,
          salaryMax: sMax,
          salaryCurrency: 'GBP',
          postedDate: toIsoDateString(row.date),
          sourceName: 'Reed',
        });
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Reed request failed');
      break;
    }
   }
  }

  return {
    source: 'reed',
    status: errors.length > 0 && collected.length === 0 ? 'error' : errors.length > 0 ? 'warning' : 'ok',
    jobs: collected,
    message:
      errors.length > 0
        ? `${collected.length} fetched (${errors[0]})`
        : `${collected.length} UK jobs fetched from Reed`,
  };
}
