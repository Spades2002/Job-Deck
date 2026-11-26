import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { BrowserContext, Page } from 'playwright';
import type { AppSettings, BrowserLogEntry, BrowserRuntimeStatus } from '../shared/types';
import {
  extractJobFromHtml,
  type FetchedJobPage,
  hasJobLinkInHtml,
  hasJsonLdJobPosting,
  isInterstitialTitle,
  validatePublicUrl,
} from './ssrf';

const INACTIVITY_MS = 10 * 60 * 1000; // 10 minutes
const CONTEXT_CLOSE_TIMEOUT_MS = 8000;
const MAX_LOGS = 40;
const CHROMIUM_LOCK_FILES = [
  'SingletonLock',
  'SingletonCookie',
  'SingletonSocket',
  'DevToolsActivePort',
];

interface ActiveChallengeSession {
  token: string;
  url: string;
  host: string;
  reason: string;
  rule?: string;
  pageTitle?: string;
  source?: string;
  searchId?: string;
  searchKeywords?: string;
  createdAt: number;
  lastActivityAt: number;
  page: Page;
  timer: NodeJS.Timeout;
}

let sharedContext: BrowserContext | null = null;
let sharedLaunchPromise: Promise<BrowserContext> | null = null;
let browserQueueTail: Promise<void> = Promise.resolve();
let activeSession: ActiveChallengeSession | null = null;
let sessionEndedListener: ((reason: string, info: { source?: string; host: string }) => void) | null =
  null;

const hostLastFetchMs = new Map<string, number>();
const globalFetchTimestamps: number[] = [];
const statusLogs: BrowserLogEntry[] = [];

export function isBrowserEnabled(): boolean {
  const raw = process.env.BROWSER_ENABLED;
  if (raw === undefined || raw.trim() === '') return true;
  return !['false', '0', 'no', 'off'].includes(raw.trim().toLowerCase());
}

export function getBrowserProfileDir(): string {
  return (
    process.env.CHROMIUM_PROFILE_DIR?.trim() ||
    path.resolve(process.cwd(), '.data/chromium-profile')
  );
}

export function onChallengeSessionEnded(
  listener: (reason: string, info: { source?: string; host: string }) => void
): void {
  sessionEndedListener = listener;
}

function addLog(
  event: string,
  host: string,
  outcome: BrowserLogEntry['outcome'],
  note: string
): void {
  statusLogs.unshift({
    id: crypto.randomBytes(6).toString('hex'),
    timestamp: new Date().toISOString(),
    event,
    host,
    outcome,
    note,
  });
  if (statusLogs.length > MAX_LOGS) {
    statusLogs.length = MAX_LOGS;
  }
}

export function logBrowserAdapterEvent(
  event: string,
  host: string,
  outcome: BrowserLogEntry['outcome'],
  note: string
): void {
  addLog(event, host, outcome, note);
}

function pruneHourTimestamps(now: number): void {
  const cutoff = now - 60 * 60 * 1000;
  while (globalFetchTimestamps.length > 0 && globalFetchTimestamps[0] < cutoff) {
    globalFetchTimestamps.shift();
  }
}

function constantTimeTokenMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Inspects /proc on Linux to find live Chromium processes using the JobDeck profile directory.
 */
function findRunningChromiumPidsForProfile(profileDir: string): number[] {
  const pids: number[] = [];
  if (!fs.existsSync('/proc')) return pids;
  const resolvedProfile = path.resolve(profileDir);
  try {
    for (const entry of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      if (!pid || pid === process.pid) continue;
      try {
        const rawCmd = fs.readFileSync(`/proc/${entry}/cmdline`);
        if (!rawCmd || rawCmd.length === 0) continue;
        const cmd = rawCmd.toString('utf8').replace(/\0/g, ' ');
        const isChromium =
          /(?:^|\/)(?:chromium|chromium-browser|chrome|headless_shell)\b/i.test(cmd);
        if (!isChromium) continue;
        if (cmd.includes(resolvedProfile) || cmd.includes(profileDir)) {
          pids.push(pid);
        }
      } catch {
        // process may have exited
      }
    }
  } catch {
    // ignore /proc scan errors
  }
  return pids;
}

/**
 * Removes stale Chromium lock files (SingletonLock, SingletonCookie, SingletonSocket)
 * when no Chromium process is running against the profile directory.
 */
export function cleanupStaleChromiumLocks(contextNote = 'Startup'): string[] {
  const profileDir = getBrowserProfileDir();
  if (!fs.existsSync(profileDir)) {
    fs.mkdirSync(profileDir, { recursive: true });
    return [];
  }
  if (sharedContext) {
    return [];
  }
  const runningPids = findRunningChromiumPidsForProfile(profileDir);
  if (runningPids.length > 0) {
    addLog(
      'Lock Check',
      'chromium',
      'info',
      `${contextNote}: active Chromium process (${runningPids.join(', ')}) owns profile`
    );
    return [];
  }

  const removed: string[] = [];
  for (const name of CHROMIUM_LOCK_FILES) {
    const p = path.join(profileDir, name);
    try {
      // lstatSync detects dangling symlinks like SingletonLock too
      fs.lstatSync(p);
      fs.rmSync(p, { force: true });
      removed.push(name);
    } catch {
      // not present
    }
  }

  if (removed.length > 0) {
    addLog(
      'Cleanup Stale Locks',
      'chromium',
      'info',
      `${contextNote}: removed ${removed.join(', ')}`
    );
  }
  return removed;
}

export function cleanupStaleChromiumLocksOnStartup(): void {
  cleanupStaleChromiumLocks('Startup');
}

function forceKillProfileChromium(profileDir: string): void {
  const pids = findRunningChromiumPidsForProfile(profileDir);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // ignore already exited
    }
  }
}

export function isSharedBrowserContextOpen(): boolean {
  return sharedContext !== null;
}

/**
 * Runs a browser task strictly serialized through a single FIFO queue so two browser
 * sources or fetches can never run in parallel or open the profile concurrently.
 */
export function runInBrowserQueue<T>(task: () => Promise<T>): Promise<T> {
  const next = browserQueueTail.then(task, task);
  browserQueueTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function ensureSharedContext(): Promise<BrowserContext> {
  if (sharedContext) {
    try {
      sharedContext.pages();
      return sharedContext;
    } catch {
      sharedContext = null;
    }
  }

  if (sharedLaunchPromise) {
    return sharedLaunchPromise;
  }

  sharedLaunchPromise = (async () => {
    const { chromium } = await import('playwright');
    const profileDir = getBrowserProfileDir();
    fs.mkdirSync(profileDir, { recursive: true });

    // Clean any stale lock files if no Chromium process is running
    cleanupStaleChromiumLocks('Before launch');

    const envExec = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim();
    const systemExec = fs.existsSync('/usr/bin/chromium')
      ? '/usr/bin/chromium'
      : fs.existsSync('/usr/bin/chromium-browser')
      ? '/usr/bin/chromium-browser'
      : undefined;
    const executablePath = envExec || systemExec;

    const context = await chromium.launchPersistentContext(profileDir, {
      headless: false,
      executablePath,
      viewport: { width: 1320, height: 840 },
      ignoreDefaultArgs: ['--enable-automation'],
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
      ],
    });

    // SSRF protection on all browser requests (including subresources and redirects)
    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (
        reqUrl.startsWith('about:') ||
        reqUrl.startsWith('data:') ||
        reqUrl.startsWith('blob:')
      ) {
        await route.continue();
        return;
      }
      try {
        await validatePublicUrl(reqUrl);
        await route.continue();
      } catch {
        await route.abort('blockedbyclient');
      }
    });

    context.on('close', () => {
      if (sharedContext === context) {
        sharedContext = null;
      }
    });

    sharedContext = context;
    addLog('Browser Launched', 'chromium', 'info', `Shared persistent profile (${profileDir})`);
    return context;
  })();

  try {
    return await sharedLaunchPromise;
  } finally {
    sharedLaunchPromise = null;
  }
}

/**
 * Borrows a new Page from the single shared BrowserContext. Sources must never launch
 * their own browser or close the shared context directly.
 */
export async function borrowSharedBrowserPage(): Promise<{
  context: BrowserContext;
  page: Page;
}> {
  const context = await ensureSharedContext();
  const existing = context.pages();
  // Reuse the first blank keeper tab if it is still on about:blank; otherwise open a fresh tab
  const blankTab = existing.find((p) => {
    try {
      return p.url() === 'about:blank' && activeSession?.page !== p;
    } catch {
      return false;
    }
  });
  const page = blankTab || (await context.newPage());
  return { context, page };
}

/**
 * Releases a borrowed page without closing the shared BrowserContext (creates a blank
 * keeper tab first if this is the last tab so Chromium stays alive for subsequent queued sources).
 */
export async function releaseSharedBrowserPage(page: Page | null | undefined): Promise<void> {
  if (!page) return;
  const ctx = sharedContext;
  try {
    if (ctx && ctx.pages().length <= 1) {
      await ctx.newPage().catch(() => {});
    }
    await Promise.race([
      page.close().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch {
    // ignore
  }
}

/**
 * Closes the single shared BrowserContext cleanly with a hard timeout; force-kills the
 * Chromium process and removes lock files if it hangs so it can never hold the profile indefinitely.
 */
export async function closeSharedBrowserContext(
  reasonLabel = 'Run completed',
  timeoutMs = CONTEXT_CLOSE_TIMEOUT_MS
): Promise<void> {
  if (activeSession) {
    const s = activeSession;
    activeSession = null;
    clearTimeout(s.timer);
    if (sessionEndedListener) {
      sessionEndedListener(reasonLabel, { source: s.source, host: s.host });
    }
  }

  const ctx = sharedContext;
  if (!ctx) {
    cleanupStaleChromiumLocks('Post-close');
    return;
  }

  const profileDir = getBrowserProfileDir();
  let timedOut = false;

  try {
    await Promise.race([
      ctx.close(),
      new Promise<void>((_, reject) => {
        setTimeout(() => {
          timedOut = true;
          reject(new Error(`Timed out closing Chromium context after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
    addLog('Browser Closed', 'chromium', 'info', reasonLabel);
  } catch (err) {
    if (timedOut) {
      forceKillProfileChromium(profileDir);
      addLog(
        'Browser Force Closed',
        'chromium',
        'warning',
        `${reasonLabel} (${err instanceof Error ? err.message : 'timeout'})`
      );
    }
  } finally {
    sharedContext = null;
    cleanupStaleChromiumLocks('After context close');
  }
}

export async function closeActiveSession(
  reasonLabel = 'Session closed',
  keepSharedContext = false
): Promise<void> {
  if (!activeSession) return;
  const s = activeSession;
  activeSession = null;
  clearTimeout(s.timer);

  if (keepSharedContext && sharedContext) {
    await releaseSharedBrowserPage(s.page);
    addLog('Session Released', s.host, 'info', reasonLabel);
    return;
  }

  if (sessionEndedListener) {
    sessionEndedListener(reasonLabel, { source: s.source, host: s.host });
  }
  await closeSharedBrowserContext(reasonLabel);
  addLog('Session Closed', s.host, 'info', reasonLabel);
}

function scheduleInactivityExpiry(session: ActiveChallengeSession): void {
  clearTimeout(session.timer);
  session.lastActivityAt = Date.now();
  session.timer = setTimeout(() => {
    if (activeSession && activeSession.token === session.token) {
      void closeActiveSession('Expired after 10 minutes of inactivity', false);
    }
  }, INACTIVITY_MS);
}

export function touchActiveSession(token: string): boolean {
  if (!activeSession) return false;
  if (!constantTimeTokenMatch(token, activeSession.token)) return false;
  if (Date.now() - activeSession.lastActivityAt > INACTIVITY_MS) {
    void closeActiveSession('Expired after 10 minutes of inactivity', false);
    return false;
  }
  scheduleInactivityExpiry(activeSession);
  return true;
}

export function getActiveSessionInfo(token?: string): {
  valid: boolean;
  token: string;
  host: string;
  url: string;
  reason: string;
  rule?: string;
  pageTitle?: string;
  source?: string;
  searchId?: string;
  searchKeywords?: string;
  expiresAt: string;
} | null {
  if (!activeSession) return null;
  if (Date.now() - activeSession.lastActivityAt > INACTIVITY_MS) {
    void closeActiveSession('Expired after 10 minutes of inactivity', false);
    return null;
  }
  if (token && !constantTimeTokenMatch(token, activeSession.token)) {
    return null;
  }
  return {
    valid: true,
    token: activeSession.token,
    host: activeSession.host,
    url: activeSession.url,
    reason: activeSession.reason,
    rule: activeSession.rule,
    pageTitle: activeSession.pageTitle,
    source: activeSession.source,
    searchId: activeSession.searchId,
    searchKeywords: activeSession.searchKeywords,
    expiresAt: new Date(activeSession.lastActivityAt + INACTIVITY_MS).toISOString(),
  };
}

export function getActiveSessionPage(token: string): Page | null {
  if (!activeSession || !constantTimeTokenMatch(token, activeSession.token)) {
    return null;
  }
  touchActiveSession(token);
  return activeSession.page;
}

export function getBrowserRuntimeStatus(settings: AppSettings): BrowserRuntimeStatus {
  const now = Date.now();
  pruneHourTimestamps(now);
  const info = getActiveSessionInfo();
  return {
    browserEnabled: isBrowserEnabled(),
    fetchesLastHour: globalFetchTimestamps.length,
    maxFetchesPerHour: Math.max(1, settings.browserMaxFetchesPerHour || 20),
    perHostDelaySeconds: Math.max(5, settings.browserPerHostDelaySeconds || 5),
    activeSession: info
      ? {
          token: info.token,
          host: info.host,
          reason: info.reason,
          viewerPath: `/challenge-viewer/session/${info.token}/`,
          expiresAt: info.expiresAt,
        }
      : null,
    logs: [...statusLogs],
  };
}

export async function waitAndConsumeBrowserQuota(
  host: string,
  settings: AppSettings
): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  if (!isBrowserEnabled()) {
    return { allowed: false, reason: 'Browser fetching is disabled (BROWSER_ENABLED=false).' };
  }
  const now = Date.now();
  pruneHourTimestamps(now);
  const maxPerHour = Math.max(1, settings.browserMaxFetchesPerHour || 20);
  if (globalFetchTimestamps.length >= maxPerHour) {
    addLog('Rate Limit', host, 'warning', `Global limit reached (${maxPerHour}/hour)`);
    return {
      allowed: false,
      reason: `Global limit of ${maxPerHour} browser fetches per hour reached.`,
    };
  }
  const minDelayMs = Math.max(5, settings.browserPerHostDelaySeconds || 5) * 1000;
  const lastHostMs = hostLastFetchMs.get(host) || 0;
  const elapsed = now - lastHostMs;
  if (elapsed < minDelayMs) {
    const waitMs = minDelayMs - elapsed;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const stamp = Date.now();
  hostLastFetchMs.set(host, stamp);
  globalFetchTimestamps.push(stamp);
  return { allowed: true };
}

export interface LivePageChallengeCheck {
  challenged: boolean;
  reason: string | null;
  rule: string | null;
  pageTitle: string;
}

interface LiveDomSnapshot {
  title: string;
  bodyText: string;
  visibleChallengeSelector: string | null;
}

const SHORT_BODY_PHRASE_RE =
  /verify you are human|are you a robot|human verification|checking your browser|enable javascript and cookies to continue|attention required|why have i been blocked|access to this page has been denied/i;

const BRIGHTNETWORK_LOGIN_RE =
  /log in to view|sign in to continue|create an account to apply|members only/i;

async function readLiveDomSnapshot(page: Page, fallbackHtml: string): Promise<LiveDomSnapshot> {
  try {
    const evaluated = await page.evaluate(() => {
      if (typeof document === 'undefined') return null;

      const isVisible = (el: Element | null): boolean => {
        if (!el) return false;
        const htmlEl = el as HTMLElement;
        const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (style) {
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            parseFloat(style.opacity || '1') === 0
          ) {
            return false;
          }
        }
        const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (rect) {
          return rect.width > 0 && rect.height > 0;
        }
        return (htmlEl.offsetWidth || 0) > 0 || (htmlEl.offsetHeight || 0) > 0;
      };

      let visibleChallengeSelector: string | null = null;
      const directSelectors = [
        '#challenge-running',
        '#challenge-form',
        '#cf-challenge-running',
        '#cf-please-wait',
        '#px-captcha',
      ];
      for (const sel of directSelectors) {
        const el = document.querySelector(sel);
        if (isVisible(el)) {
          visibleChallengeSelector = sel;
          break;
        }
      }

      if (!visibleChallengeSelector) {
        const turnstileIframes = Array.from(document.querySelectorAll('.cf-turnstile iframe'));
        if (turnstileIframes.some((f) => isVisible(f))) {
          visibleChallengeSelector = '.cf-turnstile iframe';
        }
      }

      if (!visibleChallengeSelector) {
        const captchaIframeRe =
          /challenges\.cloudflare\.com|turnstile|recaptcha|hcaptcha|captcha|datadome|perimeterx|px-captcha/i;
        const iframes = Array.from(document.querySelectorAll('iframe'));
        for (const frame of iframes) {
          const src = frame.getAttribute('src') || '';
          const title = frame.getAttribute('title') || '';
          if (captchaIframeRe.test(`${src} ${title}`) && isVisible(frame)) {
            visibleChallengeSelector = 'visible captcha iframe';
            break;
          }
        }
      }

      return {
        title: (document.title || '').replace(/\s+/g, ' ').trim(),
        bodyText: (document.body?.innerText || '').replace(/\s+/g, ' ').trim(),
        visibleChallengeSelector,
      };
    });

    if (evaluated && typeof evaluated === 'object') {
      return evaluated;
    }
  } catch {
    // Fallback below when DOM evaluation is unavailable
  }

  const titleMatch = fallbackHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const { data } = extractJobFromHtml(fallbackHtml);
  return {
    title,
    bodyText: data.description.replace(/\s+/g, ' ').trim(),
    visibleChallengeSelector: null,
  };
}

/**
 * Evaluates a live Playwright page for an actual blocking challenge.
 * Never flags valid pages that contain JobPosting JSON-LD or extracted job listings,
 * never scans raw `<script>` tags for marker substrings, and waits `networkidle` + 3s
 * with one retry before flagging the `< 120` character visible text rule.
 */
export async function evaluateLivePageChallenge(
  page: Page,
  options?: {
    httpStatus?: number;
    source?: 'gradcracker' | 'brightnetwork';
    hasExtractedListings?: (html: string, pageUrl: string) => boolean;
    allowShortBodyRetry?: boolean;
  }
): Promise<LivePageChallengeCheck> {
  const httpStatus = options?.httpStatus ?? 200;
  const allowRetry = options?.allowShortBodyRetry ?? true;

  const inspectOnce = async (): Promise<LivePageChallengeCheck & { bodyLength: number; hasRealContent: boolean }> => {
    const html = await page.content().catch(() => '');
    const pageUrl = page.url();
    const dom = await readLiveDomSnapshot(page, html);
    const pageTitle = dom.title;
    const bodyText = dom.bodyText;

    // 1. Real content check FIRST: JSON-LD JobPosting, extracted job listings, or at least one job link
    const hasJsonLd = hasJsonLdJobPosting(html);
    const hasJobLinks = hasJobLinkInHtml(html);
    const hasListings = options?.hasExtractedListings
      ? Boolean(options.hasExtractedListings(html, pageUrl))
      : false;

    if (hasJsonLd || hasJobLinks || hasListings) {
      return {
        challenged: false,
        reason: null,
        rule: null,
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: true,
      };
    }

    // For single-job page fetches (no listing extractor callback), substantial readable job content is valid
    if (!options?.hasExtractedListings && bodyText.length >= 350 && !isInterstitialTitle(pageTitle) && !dom.visibleChallengeSelector) {
      return {
        challenged: false,
        reason: null,
        rule: null,
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: true,
      };
    }

    // 2. Known interstitial page titles
    if (isInterstitialTitle(pageTitle)) {
      return {
        challenged: true,
        reason:
          httpStatus >= 400
            ? `HTTP ${httpStatus}: Interstitial verification title "${pageTitle}"`
            : `Interstitial verification title "${pageTitle}"`,
        rule: 'interstitial_title',
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: false,
      };
    }

    // 3. Visible challenge DOM elements (measured via computed visibility & dimensions)
    if (dom.visibleChallengeSelector) {
      return {
        challenged: true,
        reason: `Visible verification widget (${dom.visibleChallengeSelector})`,
        rule: 'visible_challenge_element',
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: false,
      };
    }

    // 4. Short visible body text containing explicit challenge phrasing
    if (bodyText.length < 1200 && SHORT_BODY_PHRASE_RE.test(bodyText)) {
      return {
        challenged: true,
        reason: 'Visible page shows human verification check',
        rule: 'short_body_challenge_phrase',
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: false,
      };
    }

    // 5. BrightNetwork login wall when no listings loaded
    if (options?.source === 'brightnetwork' && bodyText.length < 600 && BRIGHTNETWORK_LOGIN_RE.test(bodyText)) {
      return {
        challenged: true,
        reason: 'BrightNetwork requires signing in inside the persistent browser profile.',
        rule: 'login_wall',
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: false,
      };
    }

    // 6. Explicit HTTP block status without real job content
    if ([403, 429, 503].includes(httpStatus) && bodyText.length < 1200) {
      return {
        challenged: true,
        reason: `Site returned HTTP ${httpStatus} without job listings`,
        rule: 'http_status_block',
        pageTitle,
        bodyLength: bodyText.length,
        hasRealContent: false,
      };
    }

    return {
      challenged: false,
      reason: null,
      rule: null,
      pageTitle,
      bodyLength: bodyText.length,
      hasRealContent: false,
    };
  };

  const logFiredChallenge = (res: LivePageChallengeCheck): LivePageChallengeCheck => {
    if (res.challenged) {
      let hostLabel = 'page';
      try {
        hostLabel = new URL(page.url()).hostname.toLowerCase() || 'page';
      } catch {
        // fallback
      }
      const note = `Rule: ${res.rule || 'unknown'} · Title: "${res.pageTitle || '(empty)'}" · ${res.reason || ''}`;
      addLog('Challenge Detected', hostLabel, 'warning', note);
      console.info(`[JobDeck][browser] Challenge detected on ${hostLabel}: ${note}`);
    }
    return res;
  };

  const first = await inspectOnce();
  if (first.hasRealContent || first.challenged) {
    return logFiredChallenge({
      challenged: first.challenged,
      reason: first.reason,
      rule: first.rule,
      pageTitle: first.pageTitle,
    });
  }

  // Only apply the "< 120 characters of text" rule after networkidle + 3s and one retry
  if (first.bodyLength < 120) {
    if (allowRetry) {
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(3000);
      const retried = await inspectOnce();
      if (retried.hasRealContent || retried.challenged) {
        return logFiredChallenge({
          challenged: retried.challenged,
          reason: retried.reason,
          rule: retried.rule,
          pageTitle: retried.pageTitle,
        });
      }
      if (retried.bodyLength < 120) {
        return logFiredChallenge({
          challenged: true,
          reason: 'Page returned under 120 characters of visible text after waiting for network idle + 3s',
          rule: 'short_body_after_idle_retry',
          pageTitle: retried.pageTitle,
        });
      }
      return {
        challenged: false,
        reason: null,
        rule: null,
        pageTitle: retried.pageTitle,
      };
    }

    return logFiredChallenge({
      challenged: true,
      reason: 'Page returned under 120 characters of visible text',
      rule: 'short_body_after_idle_retry',
      pageTitle: first.pageTitle,
    });
  }

  return {
    challenged: false,
    reason: null,
    rule: null,
    pageTitle: first.pageTitle,
  };
}

export async function registerExternalChallengeSession(params: {
  url: string;
  host: string;
  reason: string;
  rule?: string;
  pageTitle?: string;
  page: Page;
  source?: string;
  searchId?: string;
  searchKeywords?: string;
}): Promise<{
  sessionToken: string;
  viewerPath: string;
  expiresAt: string;
}> {
  if (activeSession) {
    await releaseSharedBrowserPage(activeSession.page);
    clearTimeout(activeSession.timer);
    activeSession = null;
  }

  const token = crypto.randomBytes(32).toString('hex');
  const timer = setTimeout(() => {
    if (activeSession && activeSession.token === token) {
      void closeActiveSession('Expired after 10 minutes of inactivity', false);
    }
  }, INACTIVITY_MS);

  const now = Date.now();
  activeSession = {
    token,
    url: params.url,
    host: params.host,
    reason: params.reason,
    rule: params.rule,
    pageTitle: params.pageTitle,
    source: params.source,
    searchId: params.searchId,
    searchKeywords: params.searchKeywords,
    createdAt: now,
    lastActivityAt: now,
    page: params.page,
    timer,
  };
  await params.page.bringToFront().catch(() => {});
  const detailNote = [
    params.reason,
    params.rule ? `[rule=${params.rule}]` : '',
    params.pageTitle ? `Title: "${params.pageTitle}"` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  addLog('Verification Required', params.host, 'warning', detailNote);
  return {
    sessionToken: token,
    viewerPath: `/challenge-viewer/session/${token}/`,
    expiresAt: new Date(now + INACTIVITY_MS).toISOString(),
  };
}

export type BrowserFetchResult =
  | { status: 'ok'; host: string; data: FetchedJobPage; usedPersistentHost: boolean }
  | {
      status: 'needs_verification';
      host: string;
      reason: string;
      sessionToken: string;
      viewerPath: string;
      expiresAt: string;
    }
  | { status: 'fallback'; host: string; reason: string };

export async function fetchWithPersistentBrowser(
  rawUrl: string,
  settings: AppSettings,
  options?: { forceViewer?: boolean; reasonHint?: string }
): Promise<BrowserFetchResult> {
  if (!isBrowserEnabled()) {
    return {
      status: 'fallback',
      host: '',
      reason:
        'Browser fetching is disabled (BROWSER_ENABLED=false). Use the bookmarklet or paste the job description.',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = await validatePublicUrl(rawUrl);
  } catch (err) {
    return {
      status: 'fallback',
      host: '',
      reason: err instanceof Error ? err.message : 'URL blocked by safety policy',
    };
  }

  const host = parsedUrl.hostname.toLowerCase();

  return runInBrowserQueue(async () => {
    const now = Date.now();
    pruneHourTimestamps(now);

    const maxPerHour = Math.max(1, settings.browserMaxFetchesPerHour || 20);
    if (globalFetchTimestamps.length >= maxPerHour) {
      addLog('Rate Limit', host, 'warning', `Global limit reached (${maxPerHour}/hour)`);
      return {
        status: 'fallback',
        host,
        reason: `Global limit of ${maxPerHour} browser fetches per hour reached. Use the bookmarklet or paste manually.`,
      };
    }

    const minDelayMs = Math.max(5, settings.browserPerHostDelaySeconds || 5) * 1000;
    const lastHostMs = hostLastFetchMs.get(host) || 0;
    const elapsed = now - lastHostMs;
    if (elapsed < minDelayMs) {
      const waitSec = Math.ceil((minDelayMs - elapsed) / 1000);
      addLog('Host Delay', host, 'warning', `Per-host cooldown (${waitSec}s remaining)`);
      return {
        status: 'fallback',
        host,
        reason: `Please wait ${waitSec}s before opening ${host} in the browser again.`,
      };
    }

    // If a search verification session is currently active, close/replace it cleanly before opening new URL
    if (activeSession) {
      await closeActiveSession('Replaced by Add Job browser fetch', false);
    }

    hostLastFetchMs.set(host, now);
    globalFetchTimestamps.push(now);

    let page: Page | null = null;
    try {
      const borrowed = await borrowSharedBrowserPage();
      page = borrowed.page;

      let lastStatus = 200;
      page.on('response', (resp) => {
        if (resp.url() === page?.url()) {
          lastStatus = resp.status();
        }
      });

      await page.goto(parsedUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2500);

      const finalUrl = page.url();
      await validatePublicUrl(finalUrl);
      const finalHost = new URL(finalUrl).hostname.toLowerCase();

      const liveCheck = await evaluateLivePageChallenge(page, { httpStatus: lastStatus });
      const html = await page.content();
      const { data } = extractJobFromHtml(html);

      if (liveCheck.challenged || options?.forceViewer) {
        const reason =
          liveCheck.reason ||
          options?.reasonHint ||
          'Site requires human verification in the browser.';
        const reg = await registerExternalChallengeSession({
          url: finalUrl,
          host: finalHost,
          reason,
          rule: liveCheck.rule || (options?.forceViewer ? 'force_viewer' : undefined),
          pageTitle: liveCheck.pageTitle,
          page,
        });
        page = null; // Held open for viewer

        return {
          status: 'needs_verification',
          host: finalHost,
          reason,
          sessionToken: reg.sessionToken,
          viewerPath: reg.viewerPath,
          expiresAt: reg.expiresAt,
        };
      }

      await releaseSharedBrowserPage(page);
      page = null;
      await closeSharedBrowserContext('Single-URL fetch completed');

      addLog('Browser Fetch', finalHost, 'ok', 'Extracted job description cleanly');
      return {
        status: 'ok',
        host: finalHost,
        data,
        usedPersistentHost: settings.rememberedChallengeHosts.includes(finalHost),
      };
    } catch (err) {
      await releaseSharedBrowserPage(page);
      await closeSharedBrowserContext('Single-URL fetch error');
      const msg = err instanceof Error ? err.message : 'Browser navigation failed';
      addLog('Browser Error', host, 'error', 'Navigation failed (falling back to paste/bookmarklet)');
      return {
        status: 'fallback',
        host,
        reason: `Browser could not load page (${msg}). Use the bookmarklet or paste the job description.`,
      };
    }
  });
}

export async function continueVerificationSession(
  token: string
): Promise<
  | { status: 'ok'; host: string; data: FetchedJobPage }
  | { status: 'still_challenged'; reason: string }
  | { status: 'invalid'; reason: string }
> {
  if (!activeSession || !constantTimeTokenMatch(token, activeSession.token)) {
    return { status: 'invalid', reason: 'Verification session has expired or was already closed.' };
  }

  touchActiveSession(token);
  const session = activeSession;

  try {
    // Wait 5 seconds after user presses Done before inspecting/resuming so clearance cookies & redirects settle
    await session.page.waitForTimeout(5000).catch(
      () => new Promise<void>((resolve) => setTimeout(resolve, 5000))
    );

    const finalUrl = session.page.url();
    await validatePublicUrl(finalUrl);
    const finalHost = new URL(finalUrl).hostname.toLowerCase();

    await session.page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    const liveCheck = await evaluateLivePageChallenge(session.page, { httpStatus: 200 });
    const html = await session.page.content();
    const { data } = extractJobFromHtml(html);

    if (liveCheck.challenged) {
      addLog(
        'Continue Check',
        finalHost,
        'warning',
        `Still challenged [rule=${liveCheck.rule || 'unknown'}] Title: "${liveCheck.pageTitle}"`
      );
      return {
        status: 'still_challenged',
        reason: `${liveCheck.reason}. Finish the check in the viewer tab, or use the bookmarklet/paste box.`,
      };
    }

    await closeActiveSession('Verification completed and text extracted', false);
    addLog('Verification Solved', finalHost, 'ok', 'Extracted job text after human check');
    return { status: 'ok', host: finalHost, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not read browser tab';
    await closeActiveSession('Session closed after read error', false);
    return {
      status: 'invalid',
      reason: `Could not read page (${msg}). Please paste or start a new session.`,
    };
  }
}

export async function restartChallengeSession(
  oldToken: string,
  settings: AppSettings
): Promise<BrowserFetchResult> {
  if (!activeSession || !constantTimeTokenMatch(oldToken, activeSession.token)) {
    return {
      status: 'fallback',
      host: '',
      reason: 'Previous session no longer exists. Trigger a new fetch from Add Job.',
    };
  }
  const targetUrl = activeSession.url;
  const reasonHint = activeSession.reason;
  await closeActiveSession('Restarted by viewer', false);
  return fetchWithPersistentBrowser(targetUrl, settings, {
    forceViewer: true,
    reasonHint,
  });
}

export async function resetBrowserProfile(): Promise<void> {
  await closeActiveSession('Browser profile reset requested', false);
  await closeSharedBrowserContext('Browser profile reset');
  const profileDir = getBrowserProfileDir();
  if (fs.existsSync(profileDir)) {
    for (const entry of fs.readdirSync(profileDir)) {
      fs.rmSync(path.join(profileDir, entry), { recursive: true, force: true });
    }
  }
  fs.mkdirSync(profileDir, { recursive: true });
  hostLastFetchMs.clear();
  addLog('Profile Reset', 'all', 'info', 'Deleted saved browser cookies and profile data');
}
