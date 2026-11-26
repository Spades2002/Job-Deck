import * as cheerio from 'cheerio';
import dns from 'dns/promises';
import net from 'net';

export function isPrivateOrReservedIp(ip: string): boolean {
  let cleanIp = ip.trim().toLowerCase();
  if (cleanIp.startsWith('::ffff:')) {
    cleanIp = cleanIp.slice(7);
  }

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::1' || cleanIp === '::') return true;
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true; // ULA fc00::/7
    if (
      cleanIp.startsWith('fe8') ||
      cleanIp.startsWith('fe9') ||
      cleanIp.startsWith('fea') ||
      cleanIp.startsWith('feb')
    ) {
      return true; // fe80::/10 link-local
    }
    return false;
  }

  return true;
}

export async function validatePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private or local hostnames are blocked');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or loopback IP addresses are blocked');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Resolved IP address is private or reserved');
    }
  }
  return parsed;
}

export interface FetchedJobPage {
  title: string;
  company: string;
  location: string;
  salaryRaw: string;
  closingDate: string;
  description: string;
}

const INTERSTITIAL_TITLE_PATTERNS: RegExp[] = [
  /^just a moment(?:\.\.\.|…)?$/i,
  /^attention required[!|\s\-–]*.*$/i,
  /^verify you are human.*$/i,
  /^checking your browser.*$/i,
  /^human verification.*$/i,
  /^one more step.*$/i,
  /^ddos-guard.*$/i,
  /^security check.*$/i,
  /^access denied.*$/i,
];

export function isInterstitialTitle(title: string): boolean {
  const clean = String(title || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  return INTERSTITIAL_TITLE_PATTERNS.some((re) => re.test(clean));
}

export function hasJsonLdJobPosting(html: string): boolean {
  if (!html || !html.includes('application/ld+json')) return false;
  try {
    const $ = cheerio.load(html);
    let found = false;
    $('script[type="application/ld+json"]').each((_, el) => {
      if (found) return;
      try {
        const parsed = JSON.parse($(el).text());
        const stack: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (stack.length > 0) {
          const item = stack.shift();
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const t = rec['@type'];
          if (
            t === 'JobPosting' ||
            (Array.isArray(t) && t.some((x) => String(x).includes('JobPosting'))) ||
            (typeof t === 'string' && t.includes('JobPosting'))
          ) {
            found = true;
            return;
          }
          if (Array.isArray(rec['@graph'])) stack.push(...rec['@graph']);
          if (Array.isArray(rec.itemListElement)) stack.push(...rec.itemListElement);
          if (rec.item && typeof rec.item === 'object') stack.push(rec.item);
        }
      } catch {
        // ignore invalid JSON-LD block
      }
    });
    return found;
  } catch {
    return false;
  }
}

const JOB_LINK_HREF_RE =
  /(?:\/hub\/\d+|\/graduate-jobs\/[^/?#\s]+|\/vacanc(?:y|ies)\/[^/?#\s]+|\/opportunit(?:y|ies)\/[^/?#\s]+|\/jobs?\/[^/?#\s]+|\/positions?\/[^/?#\s]+|[?&](?:gh_jid|jobid|vacancy_id)=)/i;
const AUTH_NAV_HREF_RE = /\/(login|signin|sign-in|register|signup|auth|captcha|challenge)\b/i;

export function hasJobLinkInHtml(html: string): boolean {
  if (!html || !html.includes('<a')) return false;
  try {
    const $ = cheerio.load(html);
    let found = false;
    $('a[href]').each((_, el) => {
      if (found) return;
      const href = ($(el).attr('href') || '').trim();
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
      if (AUTH_NAV_HREF_RE.test(href)) return;
      if (!JOB_LINK_HREF_RE.test(href)) return;
      const txt = $(el).text().replace(/\s+/g, ' ').trim();
      if (txt.length >= 8) {
        found = true;
      }
    });
    return found;
  } catch {
    return false;
  }
}

export function inspectPlainHtmlChallenge(
  httpStatus: number,
  html: string,
  extractedText: string
): { challenged: boolean; reason: string | null; rule: string | null; pageTitle: string } {
  const $ = cheerio.load(html || '');
  const pageTitle = $('title').first().text().replace(/\s+/g, ' ').trim();
  const hasJobPosting = hasJsonLdJobPosting(html || '');
  const hasJobLinks = hasJobLinkInHtml(html || '');
  const trimmedText = extractedText.trim();

  // Never flag a page containing structured JobPosting data, at least one job link, or substantial real content
  if (hasJobPosting || hasJobLinks) {
    return { challenged: false, reason: null, rule: null, pageTitle };
  }
  if (trimmedText.length >= 350 && !isInterstitialTitle(pageTitle) && ![403, 429, 503].includes(httpStatus)) {
    return { challenged: false, reason: null, rule: null, pageTitle };
  }

  if (isInterstitialTitle(pageTitle)) {
    const reason =
      httpStatus >= 400
        ? `HTTP ${httpStatus}: Interstitial title "${pageTitle}"`
        : `Interstitial verification title "${pageTitle}"`;
    return { challenged: true, reason, rule: 'interstitial_title', pageTitle };
  }

  // Strip scripts, styles, and noscript before checking visible text phrases
  $('script, style, noscript, svg').remove();
  const visibleText = $('body').text().replace(/\s+/g, ' ').trim();
  const combinedVisible = `${visibleText.slice(0, 4000)}\n${trimmedText.slice(0, 4000)}`.toLowerCase();

  // Check explicit challenge DOM markers (not embedded script URLs inside valid pages)
  const hasChallengeDom =
    $('#challenge-running, #challenge-form, #cf-challenge-running, #cf-please-wait, #px-captcha').length > 0;
  if (hasChallengeDom && trimmedText.length < 500) {
    return {
      challenged: true,
      reason: 'Verification challenge element present in page DOM',
      rule: 'challenge_dom_element',
      pageTitle,
    };
  }

  if (visibleText.length < 1200) {
    const phraseMarkers: Array<{ test: RegExp; reason: string }> = [
      {
        test: /just a moment|checking your browser|enable javascript and cookies to continue/i,
        reason: 'Cloudflare browser verification challenge detected',
      },
      {
        test: /verify you are human|are you a robot|human verification|attention required/i,
        reason: 'Human verification check detected',
      },
    ];
    for (const m of phraseMarkers) {
      if (m.test.test(combinedVisible)) {
        return {
          challenged: true,
          reason: httpStatus >= 400 ? `HTTP ${httpStatus}: ${m.reason}` : m.reason,
          rule: 'short_body_challenge_phrase',
          pageTitle,
        };
      }
    }
  }

  if ([403, 429, 503].includes(httpStatus)) {
    return {
      challenged: true,
      reason: `Site returned HTTP ${httpStatus} (likely anti-bot or rate-limit challenge)`,
      rule: 'http_status_block',
      pageTitle,
    };
  }

  if (trimmedText.length < 120) {
    return {
      challenged: true,
      reason: 'Page returned almost no readable text (requires browser rendering or verification)',
      rule: 'short_body_plain_fetch',
      pageTitle,
    };
  }

  return { challenged: false, reason: null, rule: null, pageTitle };
}

export function detectChallengeReason(
  httpStatus: number,
  html: string,
  extractedText: string
): string | null {
  return inspectPlainHtmlChallenge(httpStatus, html, extractedText).reason;
}

export function extractJobFromHtml(html: string): { data: FetchedJobPage; textLength: number } {
  const $ = cheerio.load(html);

  let ldTitle = '';
  let ldCompany = '';
  let ldLocation = '';
  let ldSalary = '';
  let ldClosing = '';
  let ldDescription = '';

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const raw = $(el).text();
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : parsed['@graph'] ? parsed['@graph'] : [parsed];
      for (const item of items) {
        if (item && (item['@type'] === 'JobPosting' || String(item['@type']).includes('JobPosting'))) {
          ldTitle = String(item.title || ldTitle);
          if (item.hiringOrganization?.name) ldCompany = String(item.hiringOrganization.name);
          if (item.validThrough) ldClosing = String(item.validThrough);
          if (item.jobLocation) {
            const loc = Array.isArray(item.jobLocation) ? item.jobLocation[0] : item.jobLocation;
            const addr = loc?.address;
            if (addr) {
              ldLocation = [addr.addressLocality, addr.addressRegion, addr.addressCountry]
                .filter(Boolean)
                .join(', ');
            }
          }
          if (item.baseSalary?.value) {
            const v = item.baseSalary.value;
            const curr = item.baseSalary.currency || '';
            if (v.minValue || v.maxValue || v.value) {
              ldSalary = `${curr} ${v.minValue || v.value || ''}${v.maxValue ? ` - ${v.maxValue}` : ''}`.trim();
            }
          }
          if (item.description) {
            const desc$ = cheerio.load(String(item.description));
            ldDescription = desc$.text().replace(/\s+/g, ' ').trim();
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  });

  const ogTitle = $('meta[property="og:title"]').attr('content') || '';
  const h1 = $('h1').first().text().trim();
  const docTitle = $('title').text().trim();
  const ogSite = $('meta[property="og:site_name"]').attr('content') || '';

  $('script, style, noscript, nav, footer, header, svg').remove();
  const mainContainer = $('main, article, [role="main"]').first();
  const rawBodyText = (mainContainer.length ? mainContainer : $('body')).text();
  const cleanedText = rawBodyText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .join('\n');

  const description = ldDescription.length > 200 ? ldDescription : cleanedText.slice(0, 20000);

  return {
    data: {
      title: (ldTitle || h1 || ogTitle || docTitle).slice(0, 140),
      company: ldCompany || ogSite,
      location: ldLocation,
      salaryRaw: ldSalary,
      closingDate: ldClosing,
      description,
    },
    textLength: description.length,
  };
}

export type PlainFetchResult =
  | { status: 'ok'; host: string; data: FetchedJobPage }
  | { status: 'needs_browser'; host: string; reason: string }
  | { status: 'blocked'; reason: string };

export async function safePlainFetchJobUrl(rawUrl: string): Promise<PlainFetchResult> {
  let currentUrl: URL;
  try {
    currentUrl = await validatePublicUrl(rawUrl);
  } catch (err) {
    return { status: 'blocked', reason: err instanceof Error ? err.message : 'Blocked URL' };
  }

  let response: globalThis.Response | null = null;
  try {
    for (let hop = 0; hop < 5; hop++) {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; JobDeck/1.0)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await validatePublicUrl(nextUrl.toString());
        continue;
      }
      break;
    }
  } catch (err) {
    return {
      status: 'needs_browser',
      host: currentUrl.hostname.toLowerCase(),
      reason: err instanceof Error ? `Plain fetch failed (${err.message})` : 'Plain fetch failed',
    };
  }

  const host = currentUrl.hostname.toLowerCase();
  if (!response) {
    return { status: 'needs_browser', host, reason: 'No response received from site' };
  }

  let html = '';
  try {
    html = await response.text();
  } catch {
    return { status: 'needs_browser', host, reason: `HTTP ${response.status} unreadable response` };
  }

  if (html.length > 2_500_000) {
    html = html.slice(0, 2_500_000);
  }

  const { data } = extractJobFromHtml(html);
  const challengeReason = detectChallengeReason(response.status, html, data.description);
  if (challengeReason) {
    return { status: 'needs_browser', host, reason: challengeReason };
  }

  if (!response.ok) {
    return {
      status: 'needs_browser',
      host,
      reason: `Site returned HTTP ${response.status}`,
    };
  }

  return { status: 'ok', host, data };
}
