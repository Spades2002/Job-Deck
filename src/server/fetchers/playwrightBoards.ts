import * as cheerio from 'cheerio';
import type { Page } from 'playwright';
import {
  borrowSharedBrowserPage,
  evaluateLivePageChallenge,
  isBrowserEnabled,
  logBrowserAdapterEvent,
  registerExternalChallengeSession,
  releaseSharedBrowserPage,
  runInBrowserQueue,
  waitAndConsumeBrowserQuota,
} from '../browser';
import { hasJobLinkInHtml, validatePublicUrl } from '../ssrf';
import { canFetchWithRobots, politeDelayForHost } from './robots';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  sanitizeHttpUrl,
  splitSearchKeywords,
} from './types';

/** Titles such as "Software Development (97)": a category link carrying its result count. */
export const CATEGORY_COUNT_TITLE = /\(\d{1,3}\)\s*$/;

export function extractBoardJobsFromHtml(
  html: string,
  baseOrigin: string,
  source: 'gradcracker' | 'brightnetwork',
  fallbackQuery: string
): FetchedAdapterJob[] {
  const $ = cheerio.load(html);
  const results: FetchedAdapterJob[] = [];
  const seenUrls = new Set<string>();
  const sourceLabel = source === 'gradcracker' ? 'Gradcracker' : 'BrightNetwork';

  // Strategy 1: JSON-LD JobPosting entries if present
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const list = Array.isArray(parsed) ? parsed : parsed['@graph'] || parsed.itemListElement || [parsed];
      for (const rawItem of list) {
        const item = rawItem?.item || rawItem;
        if (!item || (item['@type'] !== 'JobPosting' && !String(item['@type'] || '').includes('JobPosting'))) {
          continue;
        }
        const url = sanitizeHttpUrl(item.url ? new URL(String(item.url), baseOrigin).toString() : '');
        const title = String(item.title || item.name || '').trim();
        const company = String(item.hiringOrganization?.name || '').trim() || sourceLabel;
        const addr = (Array.isArray(item.jobLocation) ? item.jobLocation[0] : item.jobLocation)?.address;
        const location = addr
          ? [addr.addressLocality, addr.addressRegion, addr.addressCountry].filter(Boolean).join(', ')
          : 'United Kingdom';
        const desc = item.description ? cheerio.load(String(item.description)).text().replace(/\s+/g, ' ').trim() : '';
        if (!title || !url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        results.push({
          id: `${source}-${url}`,
          title,
          company,
          location,
          country: 'UK',
          url,
          description: desc || `${title} at ${company} (${location}) — ${fallbackQuery}`,
          salaryRaw: '',
          salaryCurrency: 'GBP',
          postedDate: String(item.datePosted || ''),
          sourceName: sourceLabel,
        });
      }
    } catch {
      // ignore invalid JSON-LD
    }
  });

  // Strategy 2: HTML job cards
  const cardSelectors =
    source === 'gradcracker'
      ? 'article, [class*="job"], [class*="vacancy"], [class*="opportunity"], li'
      : 'article, [class*="job"], [class*="opportunity"], [class*="search-result"], li';

  const linkPattern =
    source === 'gradcracker'
      ? /gradcracker\.com\/.*(hub\/|job|vacancy|opportunity)/i
      : /brightnetwork\.co\.uk\/.*(graduate-jobs|jobs|opportunity|internship)/i;

  $(cardSelectors).each((_, el) => {
    if (results.length >= 25) return;
    const $card = $(el);
    const links = $card.find('a[href]');
    let chosenHref = '';
    let chosenTitle = '';

    // Skip filter sidebars, menus and footers: their links are category pages, not jobs.
    if ($card.closest('nav, aside, header, footer, [class*="filter"], [class*="facet"], [class*="sidebar"], [class*="breadcrumb"], [class*="menu"]').length) return;

    links.each((__, a) => {
      const href = $(a).attr('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      let abs = '';
      try {
        abs = new URL(href, baseOrigin).toString();
      } catch {
        return;
      }
      if (!linkPattern.test(abs)) return;
      const txt = $(a).text().replace(/\s+/g, ' ').trim();
      // "Software Development (97)" is a category with a result count, never a single job.
      if (CATEGORY_COUNT_TITLE.test(txt)) return;
      if (txt.length >= 6 && txt.length <= 150) {
        chosenHref = abs;
        chosenTitle = txt;
        return false;
      }
    });

    const cleanUrl = sanitizeHttpUrl(chosenHref);
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;

    const cardText = $card.text().replace(/\s+/g, ' ').trim();
    if (cardText.length < 25) return;
    // A real BrightNetwork card always shows a deadline, a salary or an apply cue.
    if (source === 'brightnetwork' && !/deadline|closing|£|\bapply\b/i.test(cardText)) return;

    const companyEl = $card.find('[class*="company"], [class*="employer"], [class*="organisation"]').first().text().trim();
    const locEl = $card.find('[class*="location"], [class*="city"]').first().text().trim();
    const salaryMatch = cardText.match(/£\s?\d[\d,]*(?:\s*-\s*£?\s?\d[\d,]*)?(?:\s*(?:k|per annum|pa))?/i);

    seenUrls.add(cleanUrl);
    results.push({
      id: `${source}-${cleanUrl}`,
      title: chosenTitle,
      company: companyEl || sourceLabel,
      location: locEl || 'United Kingdom',
      country: 'UK',
      url: cleanUrl,
      description: cardText.slice(0, 2000),
      salaryRaw: salaryMatch ? salaryMatch[0].trim() : '',
      salaryCurrency: 'GBP',
      postedDate: '',
      sourceName: sourceLabel,
    });
  });

  return results;
}

export function hasRealBoardJobContent(
  html: string,
  pageUrl: string,
  source: 'gradcracker' | 'brightnetwork',
  fallbackQuery: string
): boolean {
  let origin = 'https://www.gradcracker.com';
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    origin = source === 'gradcracker' ? 'https://www.gradcracker.com' : 'https://www.brightnetwork.co.uk';
  }
  if (extractBoardJobsFromHtml(html, origin, source, fallbackQuery).length > 0) {
    return true;
  }
  return hasJobLinkInHtml(html);
}

export async function fetchFromPlaywrightBoard(
  source: 'gradcracker' | 'brightnetwork',
  ctx: AdapterContext
): Promise<AdapterResult> {
  if (!isBrowserEnabled()) {
    return {
      source,
      status: 'disabled',
      jobs: [],
      message: 'Browser fetching disabled (BROWSER_ENABLED=false)',
    };
  }

  if (ctx.search.country === 'India') {
    return {
      source,
      status: 'ok',
      jobs: [],
      message: `${source === 'gradcracker' ? 'Gradcracker' : 'BrightNetwork'} covers UK roles only`,
    };
  }

  const primaryKw = splitSearchKeywords(ctx.search.keywords)[0] || 'graduate engineer';
  const targetUrl =
    source === 'gradcracker'
      ? `https://www.gradcracker.com/search/all-disciplines/jobs?keywords=${encodeURIComponent(primaryKw)}`
      : `https://www.brightnetwork.co.uk/graduate-jobs/?q=${encodeURIComponent(primaryKw)}`;

  const baseOrigin = new URL(targetUrl).origin;
  const host = new URL(targetUrl).hostname.toLowerCase();

  // Check robots.txt before opening page
  const robotsCheck = await canFetchWithRobots(targetUrl);
  if (!robotsCheck.allowed) {
    logBrowserAdapterEvent('Robots Blocked', host, 'warning', robotsCheck.reason || 'Disallowed by robots.txt');
    return {
      source,
      status: 'warning',
      jobs: [],
      message: robotsCheck.reason || 'Blocked by robots.txt',
    };
  }

  return runInBrowserQueue(async () => {
    const delayMs = Math.max(
      5000,
      (ctx.settings.browserPerHostDelaySeconds || 5) * 1000,
      robotsCheck.crawlDelayMs || 0
    );
    await politeDelayForHost(host, delayMs);

    const quota = await waitAndConsumeBrowserQuota(host, ctx.settings);
    if (!quota.allowed) {
      return {
        source,
        status: 'warning',
        jobs: [],
        message: quota.reason,
      };
    }

    let page: Page | null = null;
    try {
      const borrowed = await borrowSharedBrowserPage();
      page = borrowed.page;

      let httpStatus = 200;
      page.on('response', (resp) => {
        if (resp.url() === page?.url()) {
          httpStatus = resp.status();
        }
      });

      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2500);

      const finalUrl = page.url();
      await validatePublicUrl(finalUrl);
      const finalHost = new URL(finalUrl).hostname.toLowerCase();

      const liveCheck = await evaluateLivePageChallenge(page, {
        httpStatus,
        source,
        hasExtractedListings: (pageHtml, pageUrl) =>
          hasRealBoardJobContent(pageHtml, pageUrl, source, primaryKw),
      });

      if (liveCheck.challenged && liveCheck.reason) {
        const reg = await registerExternalChallengeSession({
          url: targetUrl,
          host: finalHost,
          reason: liveCheck.reason,
          rule: liveCheck.rule || undefined,
          pageTitle: liveCheck.pageTitle,
          page,
          source,
          searchId: ctx.search.id,
          searchKeywords: primaryKw,
        });
        // Keep shared context and this page open for the user to solve via noVNC
        page = null;
        const msgWithRule = `${liveCheck.reason} [rule=${liveCheck.rule || 'unknown'}]${
          liveCheck.pageTitle ? ` (Title: "${liveCheck.pageTitle}")` : ''
        }`;
        return {
          source,
          status: 'needs_verification',
          jobs: [],
          message: msgWithRule,
          verification: {
            source,
            searchId: ctx.search.id,
            host: finalHost,
            reason: liveCheck.reason,
            rule: liveCheck.rule || undefined,
            pageTitle: liveCheck.pageTitle,
            sessionToken: reg.sessionToken,
            viewerPath: reg.viewerPath,
            expiresAt: reg.expiresAt,
          },
        };
      }

      const html = await page.content();
      let extractionOrigin = baseOrigin;
      try {
        extractionOrigin = new URL(finalUrl).origin;
      } catch {
        // ignore
      }
      const jobs = extractBoardJobsFromHtml(html, extractionOrigin, source, primaryKw);
      await releaseSharedBrowserPage(page);
      page = null;
      logBrowserAdapterEvent(
        'Board Search',
        finalHost,
        'ok',
        `Extracted ${jobs.length} listing(s) for "${primaryKw}"`
      );

      return {
        source,
        status: 'ok',
        jobs,
        message: `${jobs.length} UK listing(s) extracted via Playwright`,
      };
    } catch (err) {
      await releaseSharedBrowserPage(page);
      page = null;
      const msg = err instanceof Error ? err.message : 'Playwright fetch failed';
      logBrowserAdapterEvent('Board Error', host, 'error', msg);
      return {
        source,
        status: 'error',
        jobs: [],
        message: msg,
      };
    }
  });
}
