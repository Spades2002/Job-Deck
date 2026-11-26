import express, { type Express, type Request, type Response } from 'express';
import fs from 'fs';
import type { IncomingMessage, Server as HttpServer } from 'http';
import httpProxy from 'http-proxy';
import type { Socket } from 'net';
import path from 'path';
import {
  createSessionToken,
  getAuthState,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from './auth';
import { getActiveSessionInfo, isBrowserEnabled, touchActiveSession } from './browser';

const NOVNC_TARGET = process.env.NOVNC_URL?.trim() || 'http://127.0.0.1:6080';
const NOVNC_WEB_DIR = '/usr/share/novnc';

const proxy = httpProxy.createProxyServer({
  target: NOVNC_TARGET,
  ws: true,
  changeOrigin: true,
});

proxy.on('proxyReqWs', (proxyReq, req) => {
  const upgrade = String(req.headers.upgrade || 'websocket');
  const connection = String(req.headers.connection || 'Upgrade');
  proxyReq.setHeader('Upgrade', upgrade);
  proxyReq.setHeader('Connection', connection);
});

proxy.on('error', (_err, _req, resOrSocket) => {
  if (resOrSocket && 'writeHead' in resOrSocket && !resOrSocket.headersSent) {
    (resOrSocket as Response)
      .status(502)
      .send('Live viewer backend (noVNC / websockify) is unavailable.');
  } else if (resOrSocket && 'destroy' in resOrSocket) {
    (resOrSocket as Socket).destroy();
  }
});

const novncStaticMiddleware = fs.existsSync(NOVNC_WEB_DIR)
  ? express.static(NOVNC_WEB_DIR, {
      redirect: false,
      index: false,
      fallthrough: true,
      maxAge: '1h',
    })
  : null;

async function isCookieAuthenticated(req: {
  headers: Record<string, string | string[] | undefined>;
}): Promise<boolean> {
  const state = await getAuthState();
  if ((!state.dbConfigured && !state.demoMode) || !state.signingKey) {
    return false;
  }
  const cookies = parseCookies(req as Request);
  const token = cookies[SESSION_COOKIE_NAME];
  return Boolean(token && verifySessionToken(token, state.signingKey));
}

function renderViewerHostHtml(token: string, host: string, expiresAt: string): string {
  const safeToken = token.replace(/[^a-f0-9]/gi, '');
  const safeHost = host.replace(/[<>&"']/g, '');
  const wsPath = `challenge-viewer/session/${safeToken}/websockify`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>JobDeck Human Verification — ${safeHost}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0b1120;
      color: #f1f5f9;
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 18px;
      background: #111827;
      border-bottom: 1px solid #1e293b;
      font-size: 13px;
    }
    .title { font-weight: 600; color: #f8fafc; }
    .meta { color: #94a3b8; font-size: 12px; }
    .status { font-weight: 500; }
    .status.ok { color: #34d399; }
    .status.err { color: #f87171; }
    .status.wait { color: #fbbf24; }
    #viewport-wrap {
      position: relative;
      flex: 1;
      background: #020617;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    #vnc-screen {
      width: 100%;
      height: 100%;
    }
    #error-overlay {
      display: none;
      position: absolute;
      inset: 0;
      background: rgba(2, 6, 23, 0.92);
      align-items: center;
      justify-content: center;
      padding: 24px;
      z-index: 20;
    }
    #error-overlay.visible { display: flex; }
    .error-card {
      max-width: 460px;
      width: 100%;
      background: #111827;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 24px;
    }
    .error-card h2 { margin: 0 0 8px 0; font-size: 18px; color: #f8fafc; }
    .error-card p { margin: 0 0 16px 0; font-size: 13px; line-height: 1.5; color: #cbd5e1; }
    .btn-row { display: flex; gap: 10px; flex-wrap: wrap; }
    button {
      cursor: pointer;
      border: none;
      border-radius: 8px;
      padding: 9px 15px;
      font-size: 13px;
      font-weight: 600;
    }
    .btn-primary { background: #1d4ed8; color: #fff; }
    .btn-primary:hover { background: #1e40af; }
    .btn-secondary { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; }
  </style>
</head>
<body data-autoconnect="true" data-resize="scale">
  <header>
    <div>
      <span class="title">JobDeck Human Verification</span>
      <span class="meta"> · Host: ${safeHost} · Expires: ${new Date(expiresAt).toLocaleTimeString()}</span>
    </div>
    <div style="display:flex;align-items:center;gap:14px;">
      <span id="conn-status" class="status wait">Connecting to remote browser...</span>
      <button type="button" class="btn-secondary" onclick="window.close()">Close Tab</button>
    </div>
  </header>

  <div id="viewport-wrap">
    <div id="vnc-screen"></div>
    <div id="error-overlay">
      <div class="error-card">
        <h2>Unable to connect to live viewer</h2>
        <p id="error-msg">The remote browser display did not respond. You can start a new verification session or return to JobDeck and use the bookmarklet/paste fallback.</p>
        <div class="btn-row">
          <button type="button" id="restart-btn" class="btn-primary">Start a new session</button>
          <button type="button" class="btn-secondary" onclick="window.close()">Close</button>
        </div>
      </div>
    </div>
  </div>

  <script type="module">
    const token = ${JSON.stringify(safeToken)};
    const novncPath = ${JSON.stringify(wsPath)};
    const statusEl = document.getElementById('conn-status');
    const overlayEl = document.getElementById('error-overlay');
    const errorMsgEl = document.getElementById('error-msg');
    const restartBtn = document.getElementById('restart-btn');
    const screenEl = document.getElementById('vnc-screen');

    function showError(msg) {
      statusEl.textContent = 'Disconnected';
      statusEl.className = 'status err';
      errorMsgEl.textContent = msg;
      overlayEl.classList.add('visible');
    }

    restartBtn.addEventListener('click', async () => {
      restartBtn.disabled = true;
      restartBtn.textContent = 'Starting new session...';
      try {
        const res = await fetch('/api/browser/session/' + token + '/restart', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'JobDeck' },
        });
        const data = await res.json();
        if (data.status === 'needs_verification' && data.viewerPath) {
          window.location.href = data.viewerPath;
          return;
        }
        if (data.status === 'ok') {
          showError('The site loaded without requiring verification. Return to the JobDeck tab and click "I\\'ve solved it, continue" or re-fetch.');
        } else {
          showError(data.reason || data.error || 'Could not start a new session. Return to JobDeck to retry.');
        }
      } catch {
        showError('Failed to start a new session. Return to JobDeck and retry.');
      } finally {
        restartBtn.disabled = false;
        restartBtn.textContent = 'Start a new session';
      }
    });

    const hb = setInterval(() => {
      fetch('/api/browser/session/' + token + '/ping', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'JobDeck' },
      }).catch(() => {});
    }, 30000);

    try {
      const { default: RFB } = await import('/challenge-viewer/session/' + token + '/core/rfb.js');
      const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      const wsUrl = proto + window.location.host + '/' + novncPath;
      const rfb = new RFB(screenEl, wsUrl, {
        path: novncPath,
        autoconnect: true,
        resize: 'scale',
      });
      rfb.scaleViewport = true;
      rfb.resizeSession = false;

      const connectTimeout = setTimeout(() => {
        if (statusEl.classList.contains('wait')) {
          showError('Timed out connecting to the remote display websocket.');
        }
      }, 9000);

      rfb.addEventListener('connect', () => {
        clearTimeout(connectTimeout);
        statusEl.textContent = 'Connected — complete the check, then return to JobDeck';
        statusEl.className = 'status ok';
      });

      rfb.addEventListener('disconnect', (e) => {
        clearTimeout(connectTimeout);
        clearInterval(hb);
        if (e.detail && e.detail.clean) {
          showError('The verification session was closed.');
        } else {
          showError('Connection to the remote browser viewer dropped or could not be established.');
        }
      });
    } catch {
      clearInterval(hb);
      showError('Could not load noVNC viewer assets. Ensure the Docker app container is running or start a new session.');
    }
  </script>
</body>
</html>`;
}

async function checkNovncHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${NOVNC_TARGET}/vnc.html`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(1500),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

export function mountChallengeViewerRoutes(app: Express): void {
  // Public health endpoint for viewer/websockify diagnostics and startup verification
  app.get('/challenge-viewer/health', async (_req: Request, res: Response) => {
    const websockifyReachable = await checkNovncHealth();
    const novncAssetsOnDisk = fs.existsSync(path.join(NOVNC_WEB_DIR, 'core', 'rfb.js'));
    res.status(200).json({
      ok: true,
      browserEnabled: isBrowserEnabled(),
      novncTarget: NOVNC_TARGET,
      websockifyReachable,
      novncAssetsOnDisk,
      activeSession: Boolean(getActiveSessionInfo()),
    });
  });

  // Handle /challenge-viewer/session/:token and /challenge-viewer/session/:token/* in one middleware
  // so Express strict/non-strict trailing-slash matching can NEVER cause a self-redirect loop.
  app.use('/challenge-viewer/session/:token', async (req: Request, res: Response) => {
    const rawToken = String(req.params.token || '');
    const token = rawToken.replace(/[^a-f0-9]/gi, '');
    if (!token || token !== rawToken) {
      res.status(400).send('Invalid viewer session token.');
      return;
    }

    const original = req.originalUrl || req.url || '';
    const qIdx = original.indexOf('?');
    const rawOriginalPath = qIdx >= 0 ? original.slice(0, qIdx) : original;
    const qs = qIdx >= 0 ? original.slice(qIdx) : '';
    const sessionBaseNoSlash = `/challenge-viewer/session/${token}`;
    const sessionBaseWithSlash = `/challenge-viewer/session/${token}/`;

    const isRootNavigation =
      rawOriginalPath === sessionBaseNoSlash || rawOriginalPath === sessionBaseWithSlash;

    const authed = await isCookieAuthenticated(req);
    if (!authed) {
      if (isRootNavigation && (req.method === 'GET' || req.method === 'HEAD')) {
        // Redirect ONCE to the login page at '/', never to /challenge-viewer/... itself
        res.redirect(302, '/');
        return;
      }
      res.status(401).send('Authentication required.');
      return;
    }

    // Only redirect to add trailing slash when originalUrl genuinely omits it
    if (rawOriginalPath === sessionBaseNoSlash) {
      const target = `${sessionBaseWithSlash}${qs}`;
      if (target !== original) {
        res.redirect(302, target);
        return;
      }
    }

    const info = getActiveSessionInfo(token);
    if (!info) {
      res
        .status(410)
        .send(
          '<!doctype html><html><body style="font-family:sans-serif;padding:32px;background:#0b1120;color:#f1f5f9;"><h2>Verification Session Expired or Closed</h2><p>This single-use viewer link is no longer active. Return to JobDeck and retry to start a new session.</p><p><a href="/" style="color:#60a5fa;">Return to JobDeck</a></p></body></html>'
        );
      return;
    }

    touchActiveSession(token);

    // Root of viewer session: serve 200 OK host page directly
    if (rawOriginalPath === sessionBaseWithSlash || req.path === '/' || req.path === '') {
      res.status(200);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(renderViewerHostHtml(info.token, info.host, info.expiresAt));
      return;
    }

    // Serve noVNC static assets under /challenge-viewer/session/:token/* without directory redirects
    if (novncStaticMiddleware) {
      novncStaticMiddleware(req, res, () => {
        proxy.web(req, res, { target: NOVNC_TARGET });
      });
      return;
    }

    proxy.web(req, res, { target: NOVNC_TARGET });
  });
}

export function attachViewerUpgradeHandler(httpServer: HttpServer): void {
  httpServer.on('upgrade', async (req: IncomingMessage, socket: Socket, head: Buffer) => {
    const urlPath = (req.url || '').split('?')[0];
    const match = urlPath.match(/^\/challenge-viewer\/session\/([a-f0-9]+)\/websockify\/?$/);
    if (!match) {
      return;
    }

    const token = match[1];
    try {
      const authed = await isCookieAuthenticated(req);
      if (!authed) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const info = getActiveSessionInfo(token);
      if (!info) {
        socket.write('HTTP/1.1 410 Gone\r\n\r\n');
        socket.destroy();
        return;
      }

      touchActiveSession(token);
      const upgradeHeader = String(req.headers.upgrade || 'websocket');
      const connectionHeader = String(req.headers.connection || 'Upgrade');
      req.headers.upgrade = upgradeHeader;
      req.headers.connection = connectionHeader;
      req.url = '/websockify';

      proxy.ws(req, socket, head, {
        target: NOVNC_TARGET,
        headers: {
          upgrade: upgradeHeader,
          connection: connectionHeader,
        },
      });
    } catch {
      socket.destroy();
    }
  });
}

/**
 * Startup self-check: guarantees /challenge-viewer never emits a 3xx redirect pointing to itself.
 * Throws and aborts startup loudly if any redirect loop is detected.
 */
export async function runViewerStartupSelfCheck(port: number): Promise<void> {
  const baseUrl = `http://127.0.0.1:${port}`;
  const sampleToken = '0123456789abcdef0123456789abcdef';
  const withSlashPath = `/challenge-viewer/session/${sampleToken}/`;
  const withoutSlashPath = `/challenge-viewer/session/${sampleToken}`;

  const assertNotSelfRedirect = (requestPath: string, res: globalThis.Response) => {
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location') || '';
      const resolvedPath = loc.startsWith('http')
        ? new URL(loc).pathname
        : loc.split('?')[0];
      if (resolvedPath === requestPath) {
        throw new Error(
          `FATAL: Challenge viewer redirect loop detected on ${requestPath} (${res.status} Location: ${loc})`
        );
      }
    }
  };

  // 1. Health endpoint must return 200
  const healthRes = await fetch(`${baseUrl}/challenge-viewer/health`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(4000),
  });
  if (healthRes.status !== 200) {
    throw new Error(`FATAL: /challenge-viewer/health returned ${healthRes.status}`);
  }

  // 2. Unauthenticated requests must redirect once to '/' (login page), never to themselves
  const unauthSlashRes = await fetch(`${baseUrl}${withSlashPath}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(4000),
  });
  assertNotSelfRedirect(withSlashPath, unauthSlashRes);
  if (unauthSlashRes.status >= 300 && unauthSlashRes.status < 400) {
    const loc = unauthSlashRes.headers.get('location') || '';
    const resolvedPath = loc.startsWith('http') ? new URL(loc).pathname : loc.split('?')[0];
    if (resolvedPath !== '/') {
      throw new Error(
        `FATAL: Unauthenticated viewer redirected to unexpected location "${loc}" instead of "/"`
      );
    }
  }

  const unauthNoSlashRes = await fetch(`${baseUrl}${withoutSlashPath}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(4000),
  });
  assertNotSelfRedirect(withoutSlashPath, unauthNoSlashRes);

  // 3. Authenticated request with trailing slash must NEVER redirect (must return 410 for non-existent token, never 3xx)
  const authState = await getAuthState();
  if (authState.signingKey) {
    const sessionCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
      createSessionToken(authState.signingKey)
    )}`;
    const authSlashRes = await fetch(`${baseUrl}${withSlashPath}`, {
      redirect: 'manual',
      headers: { Cookie: sessionCookie },
      signal: AbortSignal.timeout(4000),
    });
    assertNotSelfRedirect(withSlashPath, authSlashRes);
    if (authSlashRes.status >= 300 && authSlashRes.status < 400) {
      throw new Error(
        `FATAL: Authenticated ${withSlashPath} returned unexpected redirect ${authSlashRes.status} -> ${authSlashRes.headers.get('location')}`
      );
    }

    const authNoSlashRes = await fetch(`${baseUrl}${withoutSlashPath}`, {
      redirect: 'manual',
      headers: { Cookie: sessionCookie },
      signal: AbortSignal.timeout(4000),
    });
    assertNotSelfRedirect(withoutSlashPath, authNoSlashRes);
    if (authNoSlashRes.status === 302) {
      const nextLoc = authNoSlashRes.headers.get('location') || '';
      if (nextLoc !== withSlashPath) {
        throw new Error(
          `FATAL: Expected trailing-slash redirect from ${withoutSlashPath} to ${withSlashPath}, got ${nextLoc}`
        );
      }
    }
  }
}
