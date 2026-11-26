import * as cheerio from 'cheerio';
import type { AtsBoardConfig, Market } from '../../shared/types';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  isWithinMaxAge,
  sanitizeHttpUrl,
  splitSearchKeywords,
  toIsoDateString,
} from './types';
import { politeDelayForHost } from './robots';

const SAFE_SLUG_RE = /^[a-zA-Z0-9._-]{1,100}$/;

function stripHtml(raw: string): string {
  if (!raw) return '';
  if (!raw.includes('<')) return raw.replace(/\s+/g, ' ').trim();
  return cheerio.load(raw).text().replace(/\s+/g, ' ').trim();
}

function inferMarketFromLocation(locationText: string, fallback: AtsBoardConfig['country']): Market | null {
  const lower = locationText.toLowerCase();
  if (
    /\b(uk|united kingdom|london|manchester|cambridge|oxford|bristol|edinburgh|birmingham|leeds|glasgow|england|scotland|wales)\b/.test(
      lower
    )
  ) {
    return 'UK';
  }
  if (
    /\b(india|bengaluru|bangalore|chennai|hyderabad|pune|mumbai|gurugram|gurgaon|noida|delhi|kolkata)\b/.test(
      lower
    )
  ) {
    return 'India';
  }
  if (fallback === 'UK') return 'UK';
  if (fallback === 'India') return 'India';
  if (/\bremote\b/.test(lower)) return 'UK';
  return null;
}

function matchesSearchKeywords(title: string, desc: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const hay = `${title}\n${desc}`.toLowerCase();
  return keywords.some((phrase) => {
    const tokens = phrase
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    if (tokens.length === 0) return false;
    if (hay.includes(phrase.toLowerCase())) return true;
    // Match if at least 2 significant tokens appear in title/desc (or all if single word)
    const matched = tokens.filter((t) => hay.includes(t)).length;
    return matched >= Math.min(2, tokens.length);
  });
}

async function fetchGreenhouseBoard(
  board: AtsBoardConfig,
  searchKeywords: string[],
  targetScope: 'UK' | 'India' | 'Both',
  maxAgeDays: number
): Promise<FetchedAdapterJob[]> {
  if (!SAFE_SLUG_RE.test(board.slug)) {
    throw new Error(`Invalid Greenhouse slug "${board.slug}"`);
  }
  await politeDelayForHost('boards-api.greenhouse.io', 400);
  const res = await fetch(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.slug)}/jobs?content=true`,
    { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Greenhouse board "${board.slug}" returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> };
  const rows = Array.isArray(data.jobs) ? data.jobs : [];
  const results: FetchedAdapterJob[] = [];

  for (const job of rows) {
    const title = String(job.title || '').trim();
    const locObj = job.location as Record<string, unknown> | undefined;
    const location = String(locObj?.name || '').trim();
    const url = sanitizeHttpUrl(job.absolute_url);
    const description = stripHtml(String(job.content || ''));
    const postedDate = toIsoDateString(job.updated_at || job.first_published);
    if (!title || !url) continue;
    if (!isWithinMaxAge(postedDate, maxAgeDays)) continue;

    const market = inferMarketFromLocation(location, board.country);
    if (!market) continue;
    if (targetScope !== 'Both' && market !== targetScope) continue;
    if (!matchesSearchKeywords(title, description, searchKeywords)) continue;

    results.push({
      id: `greenhouse-${board.slug}-${String(job.id || url)}`,
      title,
      company: board.companyName.trim() || board.slug,
      location,
      country: market,
      url,
      description: description || `${title} at ${board.companyName || board.slug}`,
      salaryRaw: '',
      salaryCurrency: market === 'India' ? 'INR' : 'GBP',
      postedDate,
      sourceName: 'Greenhouse',
    });
  }
  return results;
}

async function fetchLeverBoard(
  board: AtsBoardConfig,
  searchKeywords: string[],
  targetScope: 'UK' | 'India' | 'Both',
  maxAgeDays: number
): Promise<FetchedAdapterJob[]> {
  if (!SAFE_SLUG_RE.test(board.slug)) {
    throw new Error(`Invalid Lever slug "${board.slug}"`);
  }
  await politeDelayForHost('api.lever.co', 400);
  const res = await fetch(
    `https://api.lever.co/v0/postings/${encodeURIComponent(board.slug)}?mode=json`,
    { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Lever board "${board.slug}" returned HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<Record<string, unknown>>;
  if (!Array.isArray(rows)) return [];
  const results: FetchedAdapterJob[] = [];

  for (const job of rows) {
    const title = String(job.text || '').trim();
    const cats = job.categories as Record<string, unknown> | undefined;
    const location = String(cats?.location || '').trim();
    const url = sanitizeHttpUrl(job.hostedUrl || job.applyUrl);
    const description = String(job.descriptionPlain || '').trim() || stripHtml(String(job.description || ''));
    const postedDate =
      typeof job.createdAt === 'number' ? new Date(job.createdAt).toISOString() : '';
    if (!title || !url) continue;
    if (!isWithinMaxAge(postedDate, maxAgeDays)) continue;

    const market = inferMarketFromLocation(location, board.country);
    if (!market) continue;
    if (targetScope !== 'Both' && market !== targetScope) continue;
    if (!matchesSearchKeywords(title, description, searchKeywords)) continue;

    results.push({
      id: `lever-${board.slug}-${String(job.id || url)}`,
      title,
      company: board.companyName.trim() || board.slug,
      location,
      country: market,
      url,
      description: description || `${title} at ${board.companyName || board.slug}`,
      salaryRaw: '',
      salaryCurrency: market === 'India' ? 'INR' : 'GBP',
      postedDate,
      sourceName: 'Lever',
    });
  }
  return results;
}

async function fetchAshbyBoard(
  board: AtsBoardConfig,
  searchKeywords: string[],
  targetScope: 'UK' | 'India' | 'Both',
  maxAgeDays: number
): Promise<FetchedAdapterJob[]> {
  if (!SAFE_SLUG_RE.test(board.slug)) {
    throw new Error(`Invalid Ashby slug "${board.slug}"`);
  }
  await politeDelayForHost('api.ashbyhq.com', 400);
  const res = await fetch(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.slug)}?includeCompensation=true`,
    { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Ashby board "${board.slug}" returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> };
  const rows = Array.isArray(data.jobs) ? data.jobs : [];
  const results: FetchedAdapterJob[] = [];

  for (const job of rows) {
    const title = String(job.title || '').trim();
    const secondary = Array.isArray(job.secondaryLocations)
      ? job.secondaryLocations
          .map((s) => String((s as Record<string, unknown>)?.location || '').trim())
          .filter(Boolean)
      : [];
    const location = [String(job.location || '').trim(), ...secondary].filter(Boolean).join(' / ');
    const url = sanitizeHttpUrl(job.jobUrl || job.applyUrl);
    const description =
      String(job.descriptionPlain || '').trim() || stripHtml(String(job.descriptionHtml || ''));
    const postedDate = toIsoDateString(job.publishedAt);
    if (!title || !url) continue;
    if (!isWithinMaxAge(postedDate, maxAgeDays)) continue;

    const market = inferMarketFromLocation(location, board.country);
    if (!market) continue;
    if (targetScope !== 'Both' && market !== targetScope) continue;
    if (!matchesSearchKeywords(title, description, searchKeywords)) continue;

    const compObj = job.compensation as Record<string, unknown> | undefined;
    const salaryRaw = String(compObj?.compensationTierSummary || '').trim();

    results.push({
      id: `ashby-${board.slug}-${String(job.id || url)}`,
      title,
      company: board.companyName.trim() || board.slug,
      location,
      country: market,
      url,
      description: description || `${title} at ${board.companyName || board.slug}`,
      salaryRaw,
      salaryCurrency: market === 'India' ? 'INR' : 'GBP',
      postedDate,
      sourceName: 'Ashby',
    });
  }
  return results;
}

export async function fetchFromAtsBoards(ctx: AdapterContext): Promise<AdapterResult> {
  const boards = (ctx.settings.fetchSettings?.atsBoards || []).filter((b) => b.enabled && b.slug.trim());
  if (boards.length === 0) {
    return {
      source: 'ats_boards',
      status: 'disabled',
      jobs: [],
      message: 'No company ATS board slugs configured in Settings (Greenhouse / Lever / Ashby)',
    };
  }

  const keywords = splitSearchKeywords(ctx.search.keywords);
  const collected: FetchedAdapterJob[] = [];
  const errors: string[] = [];

  for (const board of boards) {
    if (
      ctx.search.country !== 'Both' &&
      board.country !== 'Both' &&
      board.country !== ctx.search.country
    ) {
      continue;
    }

    try {
      let rows: FetchedAdapterJob[] = [];
      if (board.provider === 'greenhouse') {
        rows = await fetchGreenhouseBoard(board, keywords, ctx.search.country, ctx.search.maxAgeDays);
      } else if (board.provider === 'lever') {
        rows = await fetchLeverBoard(board, keywords, ctx.search.country, ctx.search.maxAgeDays);
      } else if (board.provider === 'ashby') {
        rows = await fetchAshbyBoard(board, keywords, ctx.search.country, ctx.search.maxAgeDays);
      }
      collected.push(...rows);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : `Failed ${board.provider}:${board.slug}`);
    }
  }

  return {
    source: 'ats_boards',
    status: errors.length > 0 && collected.length === 0 ? 'error' : errors.length > 0 ? 'warning' : 'ok',
    jobs: collected,
    message:
      errors.length > 0
        ? `${collected.length} fetched (${errors[0]})`
        : `${collected.length} matching jobs across ${boards.length} ATS board(s)`,
  };
}
