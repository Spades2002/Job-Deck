import { validatePublicUrl } from '../ssrf';

interface RobotsRules {
  disallow: string[];
  allow: string[];
  crawlDelayMs: number;
  fetchedAt: number;
}

const robotsCache = new Map<string, RobotsRules>();
const hostLastRequestAt = new Map<string, number>();

const ROBOTS_CACHE_TTL_MS = 60 * 60 * 1000;

function parseRobotsTxt(text: string): RobotsRules {
  const lines = text.split(/\r?\n/);
  let currentAgents: string[] = [];
  const starDisallow: string[] = [];
  const starAllow: string[] = [];
  const specificDisallow: string[] = [];
  const specificAllow: string[] = [];
  let crawlDelayMs = 0;

  for (const rawLine of lines) {
    const clean = rawLine.replace(/#.*$/, '').trim();
    if (!clean) {
      currentAgents = [];
      continue;
    }
    const colon = clean.indexOf(':');
    if (colon === -1) continue;
    const key = clean.slice(0, colon).trim().toLowerCase();
    const val = clean.slice(colon + 1).trim();

    if (key === 'user-agent') {
      currentAgents.push(val.toLowerCase());
      continue;
    }

    const appliesToAll = currentAgents.includes('*');
    const appliesToBot = currentAgents.some((a) => a.includes('jobdeck'));
    if (!appliesToAll && !appliesToBot) continue;

    if (key === 'disallow' && val) {
      (appliesToBot ? specificDisallow : starDisallow).push(val);
    } else if (key === 'allow' && val) {
      (appliesToBot ? specificAllow : starAllow).push(val);
    } else if (key === 'crawl-delay') {
      const sec = parseFloat(val);
      if (Number.isFinite(sec) && sec > 0) {
        crawlDelayMs = Math.max(crawlDelayMs, Math.min(30000, Math.round(sec * 1000)));
      }
    }
  }

  return {
    disallow: specificDisallow.length > 0 ? specificDisallow : starDisallow,
    allow: specificAllow.length > 0 ? specificAllow : starAllow,
    crawlDelayMs,
    fetchedAt: Date.now(),
  };
}

function matchesRule(pathWithQuery: string, pattern: string): boolean {
  if (!pattern) return false;
  if (pattern === '/') return true;
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const anchored = pattern.endsWith('$') ? `^${escaped}` : `^${escaped}`;
  try {
    return new RegExp(anchored).test(pathWithQuery);
  } catch {
    return pathWithQuery.startsWith(pattern);
  }
}

export async function canFetchWithRobots(rawUrl: string): Promise<{
  allowed: boolean;
  crawlDelayMs: number;
  reason?: string;
}> {
  let parsed: URL;
  try {
    parsed = await validatePublicUrl(rawUrl);
  } catch (err) {
    return {
      allowed: false,
      crawlDelayMs: 0,
      reason: err instanceof Error ? err.message : 'Blocked URL',
    };
  }

  const origin = parsed.origin;
  let rules = robotsCache.get(origin);
  if (!rules || Date.now() - rules.fetchedAt > ROBOTS_CACHE_TTL_MS) {
    try {
      const res = await fetch(`${origin}/robots.txt`, {
        method: 'GET',
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JobDeck/1.0)' },
      });
      if (res.ok) {
        const body = await res.text();
        rules = parseRobotsTxt(body.slice(0, 200_000));
      } else {
        rules = { disallow: [], allow: [], crawlDelayMs: 0, fetchedAt: Date.now() };
      }
    } catch {
      rules = { disallow: [], allow: [], crawlDelayMs: 0, fetchedAt: Date.now() };
    }
    robotsCache.set(origin, rules);
  }

  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  let longestDisallow = -1;
  for (const d of rules.disallow) {
    if (matchesRule(pathAndQuery, d) && d.length > longestDisallow) {
      longestDisallow = d.length;
    }
  }
  let longestAllow = -1;
  for (const a of rules.allow) {
    if (matchesRule(pathAndQuery, a) && a.length > longestAllow) {
      longestAllow = a.length;
    }
  }

  if (longestDisallow >= 0 && longestDisallow > longestAllow) {
    return {
      allowed: false,
      crawlDelayMs: rules.crawlDelayMs,
      reason: `Disallowed by ${parsed.hostname}/robots.txt`,
    };
  }

  return { allowed: true, crawlDelayMs: rules.crawlDelayMs };
}

export async function politeDelayForHost(host: string, minDelayMs = 2000): Promise<void> {
  const key = host.toLowerCase();
  const prev = hostLastRequestAt.get(key) || 0;
  const elapsed = Date.now() - prev;
  if (elapsed < minDelayMs) {
    await new Promise((resolve) => setTimeout(resolve, minDelayMs - elapsed));
  }
  hostLastRequestAt.set(key, Date.now());
}
