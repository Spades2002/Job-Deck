import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { ensureDb, isDbConfigured } from './db';
import { getDemoAuthSettings } from './demoStore';

export const SESSION_COOKIE_NAME = 'jobdeck_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function constantTimeStringEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function getAuthState(): Promise<{
  dbConfigured: boolean;
  demoMode: boolean;
  authMode: 'env' | 'claimed' | 'needs_setup';
  signingKey: Buffer | null;
  claimedHash: string | null;
  dbError?: string;
}> {
  const envPass = process.env.APP_PASSWORD?.trim() || '';
  if (!isDbConfigured()) {
    const demoAuth = getDemoAuthSettings();
    const claimedHash = demoAuth.claimedPasswordHash;
    const sessionSalt = demoAuth.sessionSalt;

    if (envPass) {
      return {
        dbConfigured: false,
        demoMode: true,
        authMode: 'env',
        signingKey: crypto.createHash('sha256').update(`jobdeck-demo-env:${envPass}:${sessionSalt}`).digest(),
        claimedHash,
      };
    }

    if (claimedHash) {
      return {
        dbConfigured: false,
        demoMode: true,
        authMode: 'claimed',
        signingKey: crypto.createHash('sha256').update(`jobdeck-demo-claimed:${claimedHash}:${sessionSalt}`).digest(),
        claimedHash,
      };
    }

    return {
      dbConfigured: false,
      demoMode: true,
      authMode: 'needs_setup',
      signingKey: null,
      claimedHash: null,
    };
  }

  try {
    const p = await ensureDb();
    const res = await p.query('SELECT claimed_password_hash, session_salt FROM app_settings WHERE id = 1');
    const row = res.rows[0] || {};
    const claimedHash = row.claimed_password_hash ? String(row.claimed_password_hash) : null;
    const sessionSalt = String(row.session_salt || 'jobdeck-default-salt');

    if (envPass) {
      return {
        dbConfigured: true,
        demoMode: false,
        authMode: 'env',
        signingKey: crypto.createHash('sha256').update(`jobdeck-env:${envPass}:${sessionSalt}`).digest(),
        claimedHash,
      };
    }

    if (claimedHash) {
      return {
        dbConfigured: true,
        demoMode: false,
        authMode: 'claimed',
        signingKey: crypto.createHash('sha256').update(`jobdeck-claimed:${claimedHash}:${sessionSalt}`).digest(),
        claimedHash,
      };
    }

    return {
      dbConfigured: true,
      demoMode: false,
      authMode: 'needs_setup',
      signingKey: null,
      claimedHash: null,
    };
  } catch (err) {
    return {
      dbConfigured: false,
      demoMode: false,
      authMode: envPass ? 'env' : 'needs_setup',
      signingKey: null,
      claimedHash: null,
      dbError: err instanceof Error ? err.message : 'Database connection failed',
    };
  }
}

export function createSessionToken(signingKey: Buffer): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ v: 1, iat: now, exp: now + SESSION_MAX_AGE_SECONDS })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string, signingKey: Buffer): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    return typeof parsed.exp === 'number' && parsed.exp > now;
  } catch {
    return false;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (https) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (https) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function verifyCsrf(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (req.headers['x-requested-with'] === 'JobDeck') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!verifyCsrf(req)) {
    res.status(403).json({ error: 'Invalid request origin' });
    return;
  }

  const state = await getAuthState();
  if (!state.dbConfigured && !state.demoMode) {
    res.status(503).json({ error: state.dbError || 'Database not configured', code: 'DB_NOT_CONFIGURED' });
    return;
  }

  if (!state.signingKey) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }

  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token || !verifySessionToken(token, state.signingKey)) {
    res.status(401).json({ error: 'Session expired or unauthorized', code: 'AUTH_REQUIRED' });
    return;
  }

  next();
}
