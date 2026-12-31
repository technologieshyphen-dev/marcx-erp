// Stateless signed session tokens (HMAC-SHA256) and password checks.
import crypto from 'node:crypto';
import { config } from './config.js';

/** Same hash the browser uses (src/lib/access.js → hashPassword). */
export const hashPassword = (password) => crypto.createHash('sha256').update(`marcx::${password}`).digest('hex');

/** How a password is kept now: with its own salt and a slow hash. Older ones are changed over at the next sign-in. */
export function keepPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url');
  return `scrypt$${salt}$${crypto.scryptSync(String(password), salt, 32).toString('base64url')}`;
}
export function passwordOk(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt') return !!stored && safeEqual(hashPassword(String(password)), stored);
  return safeEqual(crypto.scryptSync(String(password), salt, 32).toString('base64url'), hash);
}

const secret = () => {
  if (!config.sessionSecret) throw Object.assign(new Error('SESSION_SECRET is not set on the server.'), { status: 503 });
  return config.sessionSecret;
};

const sign = (payload) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');

/** more: { sid } — the number of the session, so that one phone can be signed out. */
export function issueToken(user, hours = config.sessionHours, more = {}) {
  const payload = Buffer.from(
    JSON.stringify({ uid: user.id, role: user.role, ...more, iat: Date.now(), exp: Date.now() + hours * 3600_000 })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expected = sign(payload);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Signed short data (OAuth codes, client ids, refresh tokens). typ keeps them from being used as sessions. */
export function signData(data, ttlMs) {
  const payload = Buffer.from(JSON.stringify({ ...data, iat: Date.now(), exp: Date.now() + ttlMs })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export const readData = verifyToken;

/** Token of an AI connection such as Claude or Muse (typ access, shorter life). It works for /api/mcp only. */
export function issueAccessToken(user, extra = {}, ttlMs = 3600_000) {
  return signData({ uid: user.id, role: user.role, typ: 'access', ...extra }, ttlMs);
}
