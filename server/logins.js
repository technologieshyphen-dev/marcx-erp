// Logins: password, e-mailed codes, remembered phones, fingerprint (passkey), open sessions, and everything the owner
// changes in Users & roles. The rules live here, not in the browser:
//   · a code works once, for 10 minutes, and not more than 3 times "send again" in 15 minutes
//   · 5 wrong passwords lock the login for 15 minutes, and the company mailbox is told
//   · "Remember this phone": the sign-in lasts 30 days and goes on as long as the phone is used
//   · with a PIN on the phone the app is locked when it is closed or not used for 12 hours; the PIN or the fingerprint opens it,
//     and after 5 wrong PINs only the password. Owner, admin, partner and CA without a PIN are signed out after 30 minutes without use
//   · the e-mailed code is asked on a new phone or computer only
//   · switching a login off, a new password, e-mail or role ends every open session at once
import crypto from 'node:crypto';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { issueToken, keepPassword, passwordOk, readData, safeEqual, signData, verifyToken } from './auth.js';
import { config } from './config.js';
import { codeMail, companyMail, linkMail, mailAvailable, maskEmail, noticeMail } from './mail.js';
import { sendNow } from './notify.js';
import { SECRET } from './policy.js';
import { STRONG_ROLES, isOwner, passwordProblem, pinProblem } from '../src/lib/access.js';
import { makeStaffLogins, restoreRecord, saveUser, toggleUser } from '../src/lib/actions.js';
import { mailOn } from '../src/lib/mails.js';
import { waNumber } from '../src/lib/format.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
export const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
/** They sign in with the password (or fingerprint) and an e-mailed code, never with a link alone. */
export const STRONG = STRONG_ROLES;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MIN = 60_000;
const DAY = 864e5;
const CODE_TTL = 10 * MIN;
const MAX_TRIES = 5;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * MIN;
const SENDS = 4; // the first code and 3 × "send again" …
const SENDS_MS = 15 * MIN; // … in this time
const LINK_TTL = 15 * MIN;
const INVITE_MS = DAY;
export const IDLE_MS = 30 * MIN;
const REMEMBER_DAYS = 30;
/** With a PIN: this long without use, then the PIN is asked again. */
export const LOCK_IDLE_MS = 12 * 60 * MIN;
const PIN_TRIES = 5;
const WRONG = 'Wrong username or password';
const OFF = 'This login is switched off';
const ENDED = 'Your session has ended. Please sign in again.';

const readAuth = async (r) => (await r.storage.read('auth')) || { challenges: {} };
const logLine = (user, action, ref, detail = '') => ({ id: `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(), user: user.name, action, ref, detail });

// ---- codes ---------------------------------------------------------------------------------------------------------
export async function createChallenge(r, payload) {
  const auth = await readAuth(r);
  const now = Date.now();
  auth.challenges ||= {};
  for (const [k, v] of Object.entries(auth.challenges)) if (v.exp < now) delete auth.challenges[k];
  if (payload.uid) {
    const key = `${payload.uid}:${payload.purpose}`;
    auth.sends = Object.fromEntries(Object.entries(auth.sends || {}).map(([k, list]) => [k, list.filter((t) => now - t < SENDS_MS)]).filter(([, list]) => list.length));
    const list = auth.sends[key] || [];
    if (list.length >= SENDS) throw httpError(429, `Too many codes were sent. Wait ${Math.ceil((list[0] + SENDS_MS - now) / MIN)} minutes, then try again. The last code still works.`);
    auth.sends[key] = [...list, now];
  }
  const id = crypto.randomBytes(16).toString('hex');
  const code = String(crypto.randomInt(100000, 1000000));
  auth.challenges[id] = { ...payload, hash: sha(id + code), exp: now + CODE_TTL, tries: 0 };
  await r.storage.write('auth', auth);
  return { id, code };
}

export async function spendChallenge(r, id, code, purpose) {
  const auth = await readAuth(r);
  const ch = auth.challenges?.[id];
  if (!ch || ch.purpose !== purpose || ch.exp < Date.now()) throw httpError(400, 'This code has expired. Start again to get a new code.');
  if (!safeEqual(sha(id + String(code || '').trim()), ch.hash)) {
    ch.tries += 1;
    if (ch.tries >= MAX_TRIES) delete auth.challenges[id];
    await r.storage.write('auth', auth);
    throw httpError(ch.tries >= MAX_TRIES ? 429 : 401, ch.tries >= MAX_TRIES ? 'Too many wrong codes. Start again to get a new code.' : 'Code does not match. Try again.');
  }
  delete auth.challenges[id];
  if (ch.uid && auth.sends) delete auth.sends[`${ch.uid}:${purpose}`]; // that action is done: the next one counts from the start
  await r.storage.write('auth', auth);
  return ch;
}

/**
 * Where a code goes. A sign-in code: to the person, and for the owner to the company mailbox too. Every other code (deleting,
 * logins, security, "Live" …): only to the company mailbox, the connected Google account.
 */
export async function codeTo(user, purpose, settings) {
  const box = await companyMail();
  if (purpose !== 'login') return [box || user.email].filter(Boolean);
  if (user.role !== 'owner') return [user.email].filter(Boolean);
  const own = String(settings?.codeMails || user.email || '').split(/[,;\s]+/).filter((x) => EMAIL_RE.test(x));
  const seen = new Set();
  return [box, ...own].filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

/** What the owner must confirm with a 6-digit code from the company mailbox. */
export const CODE_FOR = { remove: 'delete or cancel records', reset: 'reset all demo data', opening: 'change the opening position', live: 'switch “Live” on or off', users: 'change a login', security: 'change the security settings' };
export async function sendCode(r, user, purpose, later) {
  if (!Object.hasOwn(CODE_FOR, purpose)) throw httpError(400, 'Unknown code');
  if (!isOwner(user)) throw httpError(403, purpose === 'remove' ? 'Only the owner can delete. Use “Ask to delete”' : 'Only the owner can do this');
  if (!(await mailAvailable())) throw httpError(503, 'E-mail codes are off. Turn them on in Settings → Security, then try again.');
  const meta = await r.meta();
  const to = await codeTo(user, purpose, meta?.settings);
  if (!to.length) throw httpError(400, 'Your login has no e-mail address. Add it in Users & roles, then try again.');
  const { id, code } = await createChallenge(r, { purpose, uid: user.id });
  await sendNow(r, { to: to.join(', '), ...codeMail(code, { company: meta?.settings?.company || 'MARCX ERP', purpose: CODE_FOR[purpose] }) }, { kind: 'code', title: `Code to ${CODE_FOR[purpose]}`, name: user.name, later });
  return { challenge: id, sentTo: to.map(maskEmail).join(' and ') };
}
/** `soft`: without e-mail there is no way to send a code, and the owner must still be able to make logins. */
export async function checkCode(r, user, body, purpose, { soft = false } = {}) {
  if (soft && !(await mailAvailable())) return;
  const ch = await spendChallenge(r, String(body.challenge || ''), body.code, purpose);
  if (ch.uid !== user.id) throw httpError(403, 'This code was sent to another login');
}

/** A short note to the company mailbox. It never stops what it tells about. */
async function tell(r, title, lines, later) {
  const box = await companyMail().catch(() => '');
  if (!box || !(await mailAvailable().catch(() => false))) return;
  const company = (await r.meta())?.settings?.company || 'MARCX ERP';
  await sendNow(r, { to: box, ...noticeMail(title, lines, company) }, { kind: 'security', title, later }).catch((e) => console.error('[security mail]', e.message));
}

// ---- phones and sessions -------------------------------------------------------------------------------------------
/** "Chrome on Android" from the browser's own description. */
export function deviceName(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Windows/.test(ua) ? 'Windows computer' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux computer' : 'Unknown device';
  const app = /Edg/.test(ua) ? 'Edge' : /OPR|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  return `${app} on ${os}`;
}
const deviceOf = (req, body) => ({ id: String(body?.device || '').replace(/[^\w-]/g, '').slice(0, 64), name: deviceName(String(req?.headers?.['user-agent'] || '')) });
const known = (user, device) => (device.id ? (user.devices || []).find((d) => d.h === sha(device.id)) : null);
/** This phone was remembered for this login: no e-mailed code for 30 days. */
const trusted = (user, device) => (known(user, device)?.until || 0) > Date.now();
const hoursFor = (user, stay, pin) => (pin ? LOCK_IDLE_MS / 3600_000 : STRONG.includes(user.role) ? IDLE_MS / 3600_000 : stay ? REMEMBER_DAYS * 24 : config.sessionHours);
/** What stays on a phone with a PIN when the app is closed. It opens nothing alone: only together with the PIN or the fingerprint. */
const unlockKey = (user, sid) => signData({ typ: 'unlock', uid: user.id, sid }, REMEMBER_DAYS * DAY);
const aliveSessions = (user) => (user.sessions || []).filter((s) => s.exp > Date.now() && !(user.out || []).includes(s.id) && !(user.since && s.at < Date.parse(user.since)));

/** Was this token made before the sign-ins of the login were ended (switched off, new password, "Sign out everywhere")? */
export const endedBefore = (since, token) => !!since && (token.iat || 0) < Date.parse(since);

export async function currentUser(req, r, { ai = false, full = false } = {}) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = verifyToken(token);
  // the token of an AI connection opens /api/mcp and nothing else, so its entries always wait as drafts
  if (!session || session.typ !== (ai && session.typ ? 'access' : undefined)) throw httpError(401, ENDED);
  const user = (await r.users()).find((u) => u.id === session.uid);
  if (!user || !user.active || user.deleted) throw httpError(401, `${OFF}.`);
  if (endedBefore(user.since, session) || (session.typ && endedBefore(user.aiSince, session)) || (session.sid && (user.out || []).includes(session.sid)) || (!session.typ && !session.sid)) throw httpError(401, ENDED);
  if (full) return { user, session };
  return ai ? { ...user, via: session.typ ? session.via : '' } : user;
}

/** Ends every open session of a login: all tokens made until now stop working. */
const endAll = (u) => Object.assign(u, { since: new Date().toISOString(), sessions: [], out: [] });

export function loginRoutes({ repo, session: answer, siteOf, later }) {
  /** The person is in: the answer goes back at once, the phone and the time are noted after it. */
  async function enter(r, req, user, body, how) {
    const device = deviceOf(req, body);
    const stay = !!body.stay;
    const sid = crypto.randomBytes(9).toString('base64url');
    const at = Date.now();
    const isNew = !known(user, device);
    const pin = stay && !!known(user, device)?.pin;
    const hours = hoursFor(user, stay, pin);
    const { state, rev } = await r.loadState();
    const me = state.users.find((u) => u.id === user.id);
    const note = r
      .mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        const open = STRONG.includes(u.role) && !pin ? 12 : REMEMBER_DAYS * 24; // a strong session lives on while it is used
        u.sessions = [...aliveSessions(u), { id: sid, name: device.name, how, at, exp: at + Math.max(hours, open) * 3600_000, ...(device.id ? { dev: sha(device.id).slice(0, 16) } : {}) }].slice(-20);
        u.out = (u.out || []).slice(-200);
        if (device.id) {
          const h = sha(device.id);
          const was = (u.devices || []).find((d) => d.h === h);
          const until = stay ? at + REMEMBER_DAYS * DAY : how === 'code' ? 0 : was?.until || 0;
          u.devices = [...(u.devices || []).filter((d) => d.h !== h), { h, name: device.name, at, until, ...(was?.pin ? { pin: was.pin } : {}) }].slice(-20);
        }
        u.lastLogin = new Date(at).toISOString();
        delete u.firstLogin;
        s.audit.unshift(logLine(u, 'Signed in', u.username, `${device.name}${how === 'passkey' ? ' · fingerprint / face' : how === 'link' ? ' · e-mail link' : ''}${isNew ? ' · new device' : ''}`));
      })
      .catch((e) => console.error('[sign-in note]', e.message));
    later(note, '[sign-in]');
    if (isNew && ['owner', 'admin', 'partner'].includes(user.role)) later(tell(r, `${user.name} signed in on a new device`, [`${user.name} (${user.username}) signed in on ${device.name}, ${new Date(at + 5.5 * 3600_000).toISOString().replace('T', ' ').slice(0, 16)} India time.`, 'If this was not you: open MARCX ERP → Users & roles → this login → “Sign out everywhere”, and change the password.'], later), '[new device]');
    return { ...answer(me || user, state, rev, issueToken(user, hours, { sid, ...(pin ? { pin: 1 } : {}), ...(stay ? { stay: 1 } : {}) })), ...(pin ? { unlock: unlockKey(user, sid) } : {}) };
  }

  /** The phone that is locked, by the key it kept: the login and its session, when both still count. */
  async function lockedPhone(r, body) {
    const t = readData(String(body.key || ''));
    const gone = Object.assign(httpError(410, 'Sign in with your password once. Then the PIN works again.'), { code: 'full_login' });
    if (!t || t.typ !== 'unlock') throw gone;
    const user = (await r.users()).find((u) => u.id === t.uid && !u.deleted);
    if (!user) throw gone;
    if (!user.active) throw Object.assign(httpError(410, `${OFF}.`), { code: 'full_login' });
    if (endedBefore(user.since, t) || (user.out || []).includes(t.sid)) throw gone;
    return { user, sid: t.sid };
  }
  /** The app is open again: a new token for the same session. The key is renewed with every use, so it ends 30 days after the last one. */
  async function goOn(r, user, sid, how) {
    const { state, rev } = await r.loadState();
    await clearPin(r, sid);
    stretch(r, user, sid, later);
    later(noteSeen(r, sid), '[seen]');
    return { ...answer(state.users.find((u) => u.id === user.id) || user, state, rev, issueToken(user, LOCK_IDLE_MS / 3600_000, { sid, pin: 1, stay: 1 })), unlock: unlockKey(user, sid), how };
  }

  /** After the password or fingerprint: an e-mailed code on a phone that is not remembered, then maybe a password of his own. */
  async function next(r, req, user, body, how) {
    const meta = await r.meta();
    const wantsCode = meta?.settings?.twoStep && STRONG.includes(user.role) && !config.twoStepDisabled && !trusted(user, deviceOf(req, body)) && (await mailAvailable());
    if (wantsCode) return askCode(r, user, meta.settings, how);
    return passwordFirst(r, req, user, body, how);
  }
  async function passwordFirst(r, req, user, body, how) {
    // the owner typed this password for him: he chooses his own before he sees anything
    if (user.mustChange) return { newPassword: signData({ typ: 'newpass', uid: user.id }, 15 * MIN), name: user.name, username: user.username };
    return enter(r, req, user, body, how);
  }

  return [
    ['POST', '/auth/login', async ({ req, body }) => {
      const r = await repo();
      const user = await checkPassword(r, body.login, body.password, later);
      return next(r, req, user, body, 'password');
    }],
    ['POST', '/auth/verify', async ({ req, body }) => {
      const r = await repo();
      const ch = await spendChallenge(r, body.challenge, body.code, 'login');
      const user = (await r.users()).find((u) => u.id === ch.uid);
      if (!user || !user.active) throw httpError(403, `${OFF}.`);
      return passwordFirst(r, req, user, body, 'code');
    }],
    ['POST', '/auth/newpass', async ({ req, body }) => {
      const r = await repo();
      const t = readData(String(body.ticket || ''));
      if (!t || t.typ !== 'newpass') throw httpError(410, 'This took too long. Sign in again.');
      const wrong = passwordProblem(body.password);
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      await r.mutate('System', (s) => {
        const u = s.users.find((x) => x.id === t.uid && x.active);
        if (!u || !u.mustChange || endedBefore(u.since, t)) throw httpError(410, 'Sign in again.');
        if (passwordOk(body.password, u.pass)) throw httpError(400, 'Choose another password than the one you got');
        delete u.mustChange;
        Object.assign(u, { pass: keepPassword(body.password), passwordSet: new Date().toISOString() });
        s.audit.unshift(logLine(u, 'Chose their own password', u.username, 'At the first sign-in'));
      });
      return enter(r, req, (await r.users()).find((u) => u.id === t.uid), body, 'password');
    }],

    // ---- the PIN of this phone ----
    // Chosen while signed in. From now on the app is locked when it is closed; the PIN opens it, and nobody types the password every day.
    ['POST', '/auth/pin', async ({ req, body }) => {
      const r = await repo();
      const { user, session } = await currentUser(req, r, { full: true });
      const device = deviceOf(req, body);
      if (!device.id) throw httpError(400, 'This browser keeps nothing. Turn off private mode, then try again.');
      const h = sha(device.id);
      const at = Date.now();
      if (body.off) {
        await r.mutate(user.name, (s) => {
          const u = s.users.find((x) => x.id === user.id);
          u.devices = (u.devices || []).map(({ pin, ...d }) => (d.h === h ? d : pin ? { ...d, pin } : d));
          s.audit.unshift(logLine(u, 'Turned off the PIN', u.username, device.name));
        });
        return { token: issueToken(user, hoursFor(user, true, false), { sid: session.sid, stay: 1 }) };
      }
      const wrong = pinProblem(body.pin);
      if (wrong) throw httpError(400, wrong);
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        const until = at + REMEMBER_DAYS * DAY;
        u.devices = [...(u.devices || []).filter((d) => d.h !== h), { h, name: device.name, at: known(u, device)?.at || at, until, pin: keepPassword(body.pin) }].slice(-20);
        const here = (u.sessions || []).find((x) => x.id === session.sid) || { id: session.sid, name: device.name, how: 'password', at, dev: h.slice(0, 16) };
        u.sessions = [...(u.sessions || []).filter((x) => x !== here), { ...here, exp: until }].slice(-20);
        s.audit.unshift(logLine(u, 'Chose a PIN', u.username, device.name));
      });
      await clearPin(r, session.sid);
      return { token: issueToken(user, LOCK_IDLE_MS / 3600_000, { sid: session.sid, pin: 1, stay: 1 }), unlock: unlockKey(user, session.sid) };
    }],
    ['POST', '/auth/unlock', async ({ req, body }) => {
      const r = await repo();
      const { user, sid } = await lockedPhone(r, body);
      const pin = known(user, deviceOf(req, body))?.pin;
      const full = (message) => Object.assign(httpError(410, message), { code: 'full_login' });
      if (!pin) throw full('There is no PIN on this phone any more. Sign in with your password.');
      if (!passwordOk(String(body.pin || ''), pin)) {
        const auth = await readAuth(r);
        const n = (auth.pins?.[sid]?.n || 0) + 1;
        const pins = Object.fromEntries(Object.entries(auth.pins || {}).filter(([k, x]) => k !== sid && Date.now() - x.at < DAY));
        await r.storage.write('auth', { ...auth, pins: n >= PIN_TRIES ? pins : { ...pins, [sid]: { n, at: Date.now() } } });
        if (n < PIN_TRIES) throw httpError(401, `Wrong PIN. ${PIN_TRIES - n} ${PIN_TRIES - n === 1 ? 'try' : 'tries'} left`);
        const device = deviceOf(req, body);
        await r.mutate('System', (s) => {
          const u = s.users.find((x) => x.id === user.id);
          u.out = [...(u.out || []), sid].slice(-200);
          u.sessions = (u.sessions || []).filter((x) => x.id !== sid);
          u.devices = (u.devices || []).map(({ pin, ...d }) => (d.h === sha(device.id) ? d : pin ? { ...d, pin } : d));
          s.audit.unshift(logLine(u, '5 wrong PINs', u.username, `${device.name} · the password is needed now`));
        });
        throw full('5 wrong PINs. Sign in with your password now.');
      }
      return goOn(r, user, sid, 'pin');
    }],

    // ---- "Forgot password": a code to the e-mail of the login, then a new password. Staff without an e-mail ask the owner ----
    // The answer is the same whether the login exists or not.
    ['POST', '/auth/forgot', async ({ body }) => {
      const r = await repo();
      const needle = String(body.login || '').trim().toLowerCase();
      if (!needle) throw httpError(400, 'Type your user name, e-mail or mobile first');
      if (!(await mailAvailable())) throw httpError(503, 'E-mail is off. Ask the owner for a new login link.');
      const user = findLogin(await r.users(), needle);
      const settings = (await r.meta())?.settings;
      const to = user?.active ? await codeTo(user, 'login', settings) : [];
      if (!to.length) return { challenge: crypto.randomBytes(16).toString('hex') };
      const { id, code } = await createChallenge(r, { purpose: 'forgot', uid: user.id });
      later(sendNow(r, { to: to.join(', '), ...codeMail(code, { company: settings?.company, purpose: 'choose a new password' }) }, { kind: 'login', title: 'Code for a new password', name: user.name }), '[forgot]');
      return { challenge: id };
    }],
    ['POST', '/auth/reset', async ({ req, body }) => {
      const r = await repo();
      const wrong = passwordProblem(body.password);
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      const ch = await spendChallenge(r, String(body.challenge || ''), body.code, 'forgot');
      await r.mutate('System', (s) => {
        const u = s.users.find((x) => x.id === ch.uid && x.active && !x.deleted);
        if (!u) throw httpError(403, `${OFF}.`);
        endAll(u);
        delete u.mustChange;
        Object.assign(u, { pass: keepPassword(body.password), passwordSet: new Date().toISOString() });
        s.audit.unshift(logLine(u, 'Forgot the password, chose a new one', u.username, 'With the code from the e-mail. All other phones and computers are signed out'));
      });
      await clearFails(r, ch.uid);
      await new Promise((ok) => setTimeout(ok, 5));
      return enter(r, req, (await r.users()).find((u) => u.id === ch.uid), body, 'code');
    }],
    // The sign-in page sends people who cannot get in to the owner's WhatsApp: the number that is on every bill.
    ['GET', '/auth/help', async () => {
      const r = await repo();
      const settings = (await r.meta())?.settings || {};
      const owner = (await r.users()).find((u) => u.role === 'owner' && u.active && u.phone);
      return { phone: waNumber(settings.helpPhone || settings.phone || owner?.phone || '') };
    }],

    // ---- the own login ----
    ['POST', '/auth/logout', async ({ req, body }) => {
      const r = await repo();
      const { user, session } = await currentUser(req, r, { full: true });
      const forget = deviceOf(req, body);
      const job = r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        if (body.everywhere) {
          endAll(u);
          u.devices = (u.devices || []).map((d) => ({ ...d, until: 0 }));
        } else {
          u.out = [...(u.out || []), session.sid].slice(-200);
          u.sessions = aliveSessions(u).filter((x) => x.id !== session.sid);
          // "Sign out" on a phone that somebody else will use: the next sign-in asks for the code again
          if (body.forget && forget.id) u.devices = (u.devices || []).map((d) => (d.h === sha(forget.id) ? { ...d, until: 0 } : d));
        }
        s.audit.unshift(logLine(u, body.everywhere ? 'Signed out everywhere' : 'Signed out', u.username, deviceName(String(req.headers['user-agent'] || ''))));
      });
      if (body.everywhere) await job;
      else later(job, '[sign-out]');
      return { ok: true };
    }],
    ['POST', '/auth/password', async ({ req, body }) => {
      const r = await repo();
      const user = await currentUser(req, r);
      if (user.pass && !passwordOk(body.old || '', user.pass)) throw httpError(403, 'Current password is wrong');
      const wrong = passwordProblem(body.password);
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        endAll(u);
        delete u.mustChange;
        Object.assign(u, { pass: keepPassword(body.password), passwordSet: new Date().toISOString() });
        s.audit.unshift(logLine(u, 'Changed own password', u.username, 'All other phones and computers are signed out'));
      });
      await new Promise((ok) => setTimeout(ok, 5)); // the new token must be younger than the end of the old ones
      return enter(r, req, (await r.users()).find((u) => u.id === user.id), { ...body, stay: !!body.stay }, 'password');
    }],

    // ---- fingerprint / face ----
    ['POST', '/auth/passkey/start', async ({ req }) => {
      const options = await generateAuthenticationOptions({ rpID: rpOf(siteOf(req)), userVerification: 'required', allowCredentials: [] });
      return { options, ticket: signData({ typ: 'pk', c: options.challenge }, 5 * MIN) };
    }],
    ['POST', '/auth/passkey', async ({ req, body }) => {
      const r = await repo();
      const t = readData(String(body.ticket || ''));
      if (!t || t.typ !== 'pk') throw httpError(410, 'This took too long. Try again.');
      const id = String(body.response?.id || '');
      const user = (await r.users()).find((u) => !u.deleted && (u.passkeys || []).some((k) => k.id === id));
      if (!user) throw httpError(401, 'This fingerprint does not belong to a login here. Sign in with the password.');
      const key = user.passkeys.find((k) => k.id === id);
      const site = siteOf(req);
      const ok = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: t.c,
        expectedOrigin: site,
        expectedRPID: rpOf(site),
        requireUserVerification: true,
        credential: { id: key.id, publicKey: Buffer.from(key.key, 'base64url'), counter: key.counter || 0, transports: key.transports },
      }).catch((e) => (console.error('[passkey]', e.message), null));
      if (!ok?.verified) throw httpError(401, 'The fingerprint was not accepted. Sign in with the password.');
      if (!user.active) throw httpError(403, `${OFF}.`);
      // one answer opens one session
      const auth = await readAuth(r);
      const now = Date.now();
      auth.used = Object.fromEntries(Object.entries(auth.used || {}).filter(([, exp]) => exp > now));
      const mark = sha(t.c);
      if (auth.used[mark]) throw httpError(410, 'This took too long. Try again.');
      auth.used[mark] = t.exp;
      await r.storage.write('auth', auth);
      const counter = ok.authenticationInfo.newCounter;
      if (counter !== (key.counter || 0))
        later(
          r.mutate(user.name, (s) => {
            const k = s.users.find((x) => x.id === user.id)?.passkeys?.find((x) => x.id === id);
            if (k) k.counter = counter;
          }),
          '[passkey]'
        );
      if (body.key) {
        // the locked app of this phone: the fingerprint opens it in the place of the PIN
        const phone = await lockedPhone(r, body);
        if (phone.user.id !== user.id) throw httpError(403, 'This fingerprint belongs to another login');
        return goOn(r, user, phone.sid, 'passkey');
      }
      return next(r, req, user, { ...body, stay: body.stay ?? true }, 'passkey');
    }],
    ['POST', '/passkeys/start', async ({ req }) => {
      const r = await repo();
      const user = await currentUser(req, r);
      const options = await generateRegistrationOptions({
        rpName: 'MARCX ERP',
        rpID: rpOf(siteOf(req)),
        userID: new TextEncoder().encode(user.id),
        userName: user.username,
        userDisplayName: user.name,
        attestationType: 'none',
        excludeCredentials: (user.passkeys || []).map((k) => ({ id: k.id, transports: k.transports })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return { options, ticket: signData({ typ: 'pkreg', uid: user.id, c: options.challenge }, 5 * MIN) };
    }],
    ['POST', '/passkeys', async ({ req, body }) => {
      const r = await repo();
      const user = await currentUser(req, r);
      const t = readData(String(body.ticket || ''));
      if (!t || t.typ !== 'pkreg' || t.uid !== user.id) throw httpError(410, 'This took too long. Try again.');
      const site = siteOf(req);
      const ok = await verifyRegistrationResponse({ response: body.response, expectedChallenge: t.c, expectedOrigin: site, expectedRPID: rpOf(site), requireUserVerification: true }).catch((e) => (console.error('[passkey]', e.message), null));
      if (!ok?.verified) throw httpError(400, 'The phone did not confirm it. Try again.');
      const c = ok.registrationInfo.credential;
      const name = deviceOf(req, body).name;
      await r.mutate(user.name, (s) => {
        if (s.users.some((u) => (u.passkeys || []).some((k) => k.id === c.id))) throw httpError(409, 'This fingerprint is saved already');
        const u = s.users.find((x) => x.id === user.id);
        u.passkeys = [...(u.passkeys || []), { id: c.id, key: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports || [], name, at: new Date().toISOString() }].slice(-10);
        s.audit.unshift(logLine(u, 'Turned on fingerprint / face sign-in', u.username, name));
      });
      return { ok: true, name };
    }],
    ['POST', '/passkeys/remove', async ({ req, body }) => {
      const r = await repo();
      const user = await currentUser(req, r);
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        const gone = (u.passkeys || []).filter((k) => k.id.startsWith(String(body.id || '-')));
        if (!gone.length) throw httpError(404, 'Not found');
        u.passkeys = u.passkeys.filter((k) => !gone.includes(k));
        s.audit.unshift(logLine(u, 'Turned off fingerprint / face sign-in', u.username, gone.map((k) => k.name).join(', ')));
      });
      return { ok: true };
    }],

    // ---- Users & roles: the owner alone ----
    // A login is made, changed or switched on: with the code from the company mailbox. Its open sessions end when the e-mail, password or role changed.
    ['POST', '/users/save', async ({ req, body }) => {
      const r = await repo();
      const user = await ownerOnly(req, r);
      const list = Array.isArray(body.staff) ? body.staff.map(String) : null;
      const pass = body.password ? String(body.password) : '';
      const wrong = pass ? passwordProblem(pass) : '';
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      const run = (s) => {
        const was = body.user?.id ? structuredClone(s.users.find((u) => u.id === body.user.id)) : null;
        if (body.restore) {
          restoreRecord(s, { collection: 'users', id: String(body.restore) });
          const u = s.users.find((x) => x.id === String(body.restore));
          endAll(u);
          return { ids: [u.id], text: ['Brought back a deleted login', u.username, ''] };
        }
        if (list) {
          const ids = makeStaffLogins(s, list, user.id);
          return { ids, text: ['Created staff logins', ids.map((id) => s.users.find((u) => u.id === id).username).join(', '), `${ids.length} logins, each person chooses the password`] };
        }
        const clean = Object.fromEntries(Object.entries(body.user || {}).filter(([k]) => !SECRET.includes(k)));
        const id = saveUser(s, clean, pass ? keepPassword(pass) : '', user.id);
        const u = s.users.find((x) => x.id === id);
        if (pass && id !== user.id) u.mustChange = true;
        const ends = was && (pass || was.role !== u.role || (was.email || '') !== (u.email || '') || was.active !== u.active);
        if (ends) endAll(u);
        const words = was ? changed(was, u, s) : [u.role, u.email && 'with e-mail'].filter(Boolean);
        return { ids: [id], ends, self: id === user.id, text: [was ? 'Edited user' : 'Created user', u.username, [...words, pass && 'new password', ends && 'signed out everywhere'].filter(Boolean).join(' · ')] };
      };
      // checked first on a copy, so a code is never used up for something that cannot be saved
      try {
        run(structuredClone((await r.loadState()).state));
      } catch (e) {
        throw e.status ? e : httpError(400, e.message);
      }
      await checkCode(r, user, body, 'users', { soft: true });
      const out = await r.mutate(user.name, (s) => {
        const done = run(s);
        s.audit.unshift(logLine(user, ...done.text));
        return done;
      });
      if (out.self && out.ends) {
        await new Promise((ok) => setTimeout(ok, 5));
        return { ids: out.ids, again: await enter(r, req, (await r.users()).find((u) => u.id === user.id), body, 'password') };
      }
      return { ids: out.ids };
    }],
    // Cutting a login off must be quick: a popup, no code. Switching it on again needs the code (above).
    ['POST', '/users/:id/off', async ({ req, params }) => {
      const r = await repo();
      const user = await ownerOnly(req, r);
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === params.id && !x.deleted);
        if (!u) throw httpError(404, 'Login not found');
        if (!u.active) return;
        try {
          toggleUser(s, u.id, user.id);
        } catch (e) {
          throw httpError(400, e.message);
        }
        endAll(u);
        delete u.invite;
        s.audit.unshift(logLine(user, 'Switched off a login', u.username, 'Every open session ended at once'));
      });
      return { ok: true };
    }],
    ['POST', '/users/:id/on', async ({ req, params, body }) => {
      const r = await repo();
      const user = await ownerOnly(req, r);
      await checkCode(r, user, body, 'users', { soft: true });
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === params.id && !x.deleted);
        if (!u) throw httpError(404, 'Login not found');
        u.active = true;
        s.audit.unshift(logLine(user, 'Switched on a login', u.username, 'E-mail code checked'));
      });
      return { ok: true };
    }],
    // All phones and computers of a login (owner), or one of them: { session }. Everybody may sign out his own.
    ['POST', '/users/:id/signout', async ({ req, params, body }) => {
      const r = await repo();
      const one = String(body?.session || '');
      const user = one ? await currentUser(req, r) : await ownerOnly(req, r);
      if (one && !isOwner(user) && user.id !== params.id) throw httpError(403, 'Only the owner can do this');
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === params.id && !x.deleted);
        if (!u) throw httpError(404, 'Login not found');
        if (one) {
          const was = (u.sessions || []).find((x) => x.id === one);
          if (!was) throw httpError(404, 'This phone is signed out already');
          u.out = [...(u.out || []), one].slice(-200);
          u.sessions = u.sessions.filter((x) => x.id !== one);
          // that phone is not trusted any more: password, and the code for owner, admin and partner
          u.devices = (u.devices || []).map((d) => (was.dev && d.h.startsWith(was.dev) ? { ...d, until: 0 } : d));
          s.audit.unshift(logLine(user, 'Signed out one phone', u.username, was.name));
          return;
        }
        endAll(u);
        u.devices = (u.devices || []).map((d) => ({ ...d, until: 0 }));
        s.audit.unshift(logLine(user, 'Signed a login out everywhere', u.username));
      });
      return { ok: true };
    }],
    ['GET', '/users/:id/sessions', async ({ req, params }) => {
      const r = await repo();
      const { user, session } = await currentUser(req, r, { full: true });
      if (!isOwner(user) && user.id !== params.id) throw httpError(403, 'Only the owner can see this');
      const u = (await r.users()).find((x) => x.id === params.id);
      if (!u) throw httpError(404, 'Login not found');
      const seen = (await r.storage.read('seen').catch(() => null)) || {};
      return { sessions: aliveSessions(u).map((s) => ({ id: s.id, name: s.name, at: new Date(s.at).toISOString(), last: new Date(Math.max(s.at, seen[s.id] || 0)).toISOString(), here: s.id === session.sid })).sort((a, b) => (a.last < b.last ? 1 : -1)) };
    }],

    // ---- first login: the person chooses the password himself. The link works once, for 24 hours ----
    // With an e-mail address the link goes there and is not shown; without it the link comes back, for WhatsApp or a QR code.
    ['POST', '/users/:id/invite', async ({ req, params, body }) => {
      const r = await repo();
      const user = await ownerOnly(req, r);
      const target = (await r.users()).find((u) => u.id === params.id && !u.deleted);
      if (!target) throw httpError(404, 'Login not found');
      if (!target.active) throw httpError(409, OFF);
      const byMail = !!body?.mail;
      const mail = byMail ? String(target.email || '').trim() : '';
      if (byMail) {
        if (!EMAIL_RE.test(mail)) throw httpError(400, `${target.name} has no e-mail address. Add it with “Edit” first, or send the link by WhatsApp`);
        if (!(await mailAvailable())) throw httpError(503, 'E-mail is off. Turn it on in Settings → Security, then try again.');
        if (!mailOn((await r.meta())?.settings, 'link')) throw httpError(409, 'Login links by e-mail are switched off. Turn them on in Settings → E-mails');
      }
      const key = crypto.randomBytes(18).toString('base64url');
      const until = new Date(Date.now() + INVITE_MS).toISOString();
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === target.id);
        u.invite = { hash: sha(key), until, by: user.name, ...(mail ? { mail } : {}) };
        u.linkSent = { how: mail ? 'E-mail' : SENT_BY[body?.how] || 'Link copied', at: new Date().toISOString() };
        if (u.firstLogin) u.firstLogin = 'sent';
        else endAll(u); // a new link for somebody who had one (lost phone): the old sign-ins end
        s.audit.unshift(logLine(user, mail ? 'Sent a login link by e-mail' : body?.how === 'whatsapp' ? 'Made a login link for WhatsApp' : 'Made a login link', target.username, `${mail ? `To ${maskEmail(mail)}. ` : ''}Works once, for 24 hours`));
      });
      const url = `${siteOf(req)}/#welcome=${target.id}.${key}`;
      if (!mail) return { url, until, username: target.username, phone: target.phone || '' };
      await sendNow(r, { to: mail, ...linkMail({ name: target.name, url, company: (await r.meta())?.settings?.company || 'MARCX ERP', first: true }) }, { kind: 'link', title: 'First-login link', name: target.name, later });
      return { sentTo: mail, until, username: target.username };
    }],
    ['POST', '/auth/invite', async ({ req, body }) => {
      const r = await repo();
      const [id, key] = String(body.token || '').split('.');
      const target = (await r.users()).find((u) => u.id === id && !u.deleted);
      const ok = target?.active && target.invite && target.invite.until > new Date().toISOString() && safeEqual(sha(String(key || '')), target.invite.hash);
      if (!ok) throw httpError(410, target && !target.active ? `${OFF}.` : 'This link is old. Ask the owner for a new one');
      if (body.password === undefined) return { name: target.name, username: target.username, email: target.email || '' };
      const wrong = passwordProblem(body.password);
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      await r.mutate(target.name, (s) => {
        const u = s.users.find((x) => x.id === id);
        if (!u.invite || u.invite.hash !== target.invite.hash) throw httpError(410, 'This link is old. Ask the owner for a new one');
        delete u.invite;
        delete u.firstLogin;
        delete u.linkSent;
        delete u.mustChange;
        Object.assign(u, { pass: keepPassword(body.password), passwordSet: new Date().toISOString() });
        s.audit.unshift(logLine(target, 'Chose their own password', target.username, 'With the login link'));
      });
      await clearFails(r, id);
      const user = (await r.users()).find((u) => u.id === id);
      if (STRONG.includes(user.role)) return { username: user.username };
      return enter(r, req, user, body, 'password');
    }],

    // ---- "Get a sign-in link by e-mail", for staff, office and billing logins and investors ----
    // The answer is the same whether the login exists or not.
    ['POST', '/auth/link', async ({ req, body }) => {
      const r = await repo();
      const needle = String(body.login || '').trim().toLowerCase();
      if (!needle) throw httpError(400, 'Type your e-mail, user name or mobile first');
      if (!(await mailAvailable()) || !mailOn((await r.meta())?.settings, 'link')) throw httpError(503, 'E-mail is off. Sign in with the password, or ask the owner.');
      const site = siteOf(req);
      later(
        (async () => {
          const user = findLogin(await r.users(), needle);
          if (!user?.active || !user.email || STRONG.includes(user.role)) return;
          const auth = await readAuth(r);
          const now = Date.now();
          auth.links = Object.fromEntries(Object.entries(auth.links || {}).filter(([, x]) => now - x.at < 3600_000));
          const mine = Object.values(auth.links).filter((x) => x.uid === user.id && now - x.at < SENDS_MS);
          if (mine.length >= SENDS || mine.some((x) => now - x.at < MIN)) return; // the last one still works
          const key = crypto.randomBytes(24).toString('base64url');
          auth.links[sha(key)] = { uid: user.id, at: now, exp: now + LINK_TTL };
          await r.storage.write('auth', auth);
          await sendNow(r, { to: user.email, ...linkMail({ name: user.name, url: `${site}/#enter=${key}`, company: (await r.meta())?.settings?.company || 'MARCX ERP' }) }, { kind: 'link', title: 'Sign-in link', name: user.name });
        })(),
        '[sign-in link]'
      );
      return { ok: true };
    }],
    // Without `go` it only says whose link it is: programs that check e-mails open links too, and must not use it up.
    ['POST', '/auth/link/use', async ({ req, body }) => {
      const r = await repo();
      const auth = await readAuth(r);
      const link = auth.links?.[sha(String(body.key || ''))];
      const gone = httpError(410, 'This link was used already or is older than 15 minutes. Ask for a new one.');
      if (!link || link.exp < Date.now()) throw gone;
      const user = (await r.users()).find((u) => u.id === link.uid && u.active && !u.deleted);
      if (!user || STRONG.includes(user.role) || (user.since && Date.parse(user.since) > link.at)) throw gone;
      if (!body.go) return { name: user.name, username: user.username };
      link.exp = 0;
      await r.storage.write('auth', auth);
      return passwordFirst(r, req, user, body, 'link');
    }],

    // Owner account recovery with the site's SETUP_KEY (only the site admin can read it in Vercel).
    ['POST', '/auth/recover', async ({ body }) => {
      if (!config.setupKey) throw httpError(503, 'SETUP_KEY is not set on the server.');
      if (!safeEqual(String(body.setupKey || '').trim(), config.setupKey)) {
        await new Promise((r) => setTimeout(r, 800));
        throw httpError(403, 'Setup key is not correct');
      }
      const wrong = passwordProblem(body.password);
      if (wrong) throw httpError(400, `Password: ${wrong}`);
      const r = await repo();
      const users = await r.users();
      const needle = String(body.login || '').trim().toLowerCase();
      const owners = users.filter((u) => u.role === 'owner' && !u.deleted);
      const target = needle ? findLogin(owners, needle) : owners.find((u) => u.active) || owners[0];
      if (!target) throw httpError(404, needle ? 'No owner login with that username, email or mobile' : 'No owner login found');
      await r.mutate(target.name, (s) => {
        const u = s.users.find((x) => x.id === target.id);
        endAll(u);
        Object.assign(u, { pass: keepPassword(body.password), active: true });
        s.audit.unshift(logLine(target, 'Password reset with setup key', target.username));
      });
      await clearFails(r, target.id);
      return { username: target.username, name: target.name, email: target.email || '' };
    }],

    // Settings → Security: two-step sign-in, the list of names on the sign-in page, where the codes go.
    ['POST', '/security', async ({ req, body }) => {
      const r = await repo();
      const user = await ownerOnly(req, r);
      const patch = Object.fromEntries(Object.entries(body.patch || {}).filter(([k]) => SECURITY.includes(k)));
      if (!Object.keys(patch).length) throw httpError(400, 'Nothing to change');
      if (patch.codeMails !== undefined && String(patch.codeMails).split(/[,;\s]+/).filter(Boolean).some((x) => !EMAIL_RE.test(x))) throw httpError(400, 'An e-mail address looks wrong');
      if (patch.twoStep) {
        const without = (await r.users()).filter((u) => u.active && !u.deleted && STRONG.includes(u.role) && !u.email);
        if (without.length) throw httpError(400, `${without.map((u) => u.name).join(', ')} has no e-mail address. Add it first, else that person cannot sign in`);
      }
      await checkCode(r, user, body, 'security', { soft: true });
      await r.mutate(user.name, (s) => {
        const was = Object.fromEntries(Object.keys(patch).map((k) => [k, s.settings[k]]));
        Object.assign(s.settings, patch);
        s.audit.unshift(logLine(user, 'Changed the security settings', '', Object.keys(patch).map((k) => `${SECURITY_NAME[k]}: ${word(was[k])} → ${word(patch[k])}`).join(' · ')));
      });
      return { ok: true };
    }],
  ];
}

const word = (v) => (v === true ? 'on' : v === false || v == null || v === '' ? 'off' : String(v));
export const SECURITY = ['twoStep', 'loginList', 'codeMails'];
const SECURITY_NAME = { twoStep: 'Two-step sign-in', loginList: 'Names on the sign-in page', codeMails: 'Login codes go to' };

const SENT_BY = { whatsapp: 'WhatsApp', qr: 'QR code', copy: 'Link copied' };
const rpOf = (site) => new URL(site).hostname;
async function ownerOnly(req, r) {
  const user = await currentUser(req, r);
  if (!isOwner(user)) throw httpError(403, 'Only the owner can change logins');
  return user;
}
const findLogin = (users, needle) => users.find((u) => !u.deleted && [u.username, u.email, u.phone].filter(Boolean).some((v) => String(v).toLowerCase() === needle));
/** old → new in words, for the audit log */
function changed(was, u, s) {
  const staff = (id) => s.staff.find((x) => x.id === id)?.name || 'nobody';
  const names = { name: 'name', username: 'user name', email: 'e-mail', phone: 'mobile', role: 'role', team: 'team', priceShown: 'price shown', active: 'active', staffId: 'staff name', adds: 'may add' };
  const show = (k, v) => (k === 'staffId' ? staff(v) : Array.isArray(v) ? v.join(', ') || 'nothing' : k === 'email' && v ? maskEmail(v) : v === '' || v == null ? 'nothing' : String(v));
  return Object.keys(names).filter((k) => JSON.stringify(was[k] ?? '') !== JSON.stringify(u[k] ?? '')).map((k) => `${names[k]} ${show(k, was[k])} → ${show(k, u[k])}`);
}

async function clearPin(r, sid) {
  const auth = await readAuth(r);
  if (!auth.pins?.[sid]) return;
  delete auth.pins[sid];
  await r.storage.write('auth', auth);
}
/** A session that is used goes on for 30 more days. Written only when half of the time is over. */
function stretch(r, user, sid, later) {
  const now = Date.now();
  const s = (user.sessions || []).find((x) => x.id === sid);
  if (!s || s.exp - now > (REMEMBER_DAYS / 2) * DAY) return;
  later(
    r.mutate('System', (st) => {
      const u = st.users.find((x) => x.id === user.id);
      const until = now + REMEMBER_DAYS * DAY;
      u.sessions = (u.sessions || []).map((x) => (x.id === sid ? { ...x, exp: until } : x));
      if (s.dev) u.devices = (u.devices || []).map((d) => (d.h.startsWith(s.dev) && d.until ? { ...d, until } : d));
    }),
    '[session]'
  );
}
async function noteSeen(r, sid) {
  const now = Date.now();
  touched.set(sid, now);
  const seen = Object.fromEntries(Object.entries((await r.storage.read('seen').catch(() => null)) || {}).filter(([, at]) => now - at < REMEMBER_DAYS * DAY));
  await r.storage.write('seen', { ...seen, [sid]: now });
}

async function clearFails(r, id) {
  const auth = await readAuth(r);
  if (!auth.fails?.[id]) return;
  delete auth.fails[id];
  await r.storage.write('auth', auth);
}

/** The password check, shared by the app and the sign-in page of the AI assistants. One wrong answer looks like every other. */
export async function checkPassword(r, login, password, later = (x) => x) {
  if (!(await r.meta())) throw Object.assign(httpError(409, 'The company is not set up yet.'), { code: 'setup_required' });
  const user = findLogin(await r.users(), String(login || '').trim().toLowerCase());
  if (!user) throw httpError(401, WRONG);
  const auth = await readAuth(r);
  const fail = auth.fails?.[user.id];
  if (fail?.until > Date.now()) {
    const mins = Math.ceil((fail.until - Date.now()) / MIN);
    throw httpError(429, `Too many wrong passwords. This login is locked for ${mins} more minute${mins === 1 ? '' : 's'}.`);
  }
  if (!user.pass || !passwordOk(password || '', user.pass)) {
    auth.fails ||= {};
    const count = (fail && fail.until && fail.until <= Date.now() ? 0 : fail?.count || 0) + 1;
    const locked = count >= LOCK_AFTER;
    auth.fails[user.id] = { count, until: locked ? Date.now() + LOCK_MS : 0 };
    await r.storage.write('auth', auth);
    if (locked) later(tell(r, `The login of ${user.name} is locked`, [`Somebody typed 5 wrong passwords for ${user.name} (${user.username}). The login is locked for 15 minutes.`, 'If it was not that person, change the password in Users & roles.'], later), '[locked]');
    throw httpError(401, locked ? 'Too many wrong passwords. This login is locked for 15 minutes.' : WRONG);
  }
  if (!user.active) throw httpError(403, `${OFF}.`);
  if (fail) {
    delete auth.fails[user.id];
    await r.storage.write('auth', auth);
  }
  if (!user.pass.startsWith('scrypt$'))
    later(
      r.mutate('System', (s) => {
        const u = s.users.find((x) => x.id === user.id);
        if (u.pass === user.pass) u.pass = keepPassword(password);
      }),
      '[password]'
    );
  return user;
}

async function askCode(r, user, settings, how = 'password') {
  const to = await codeTo(user, 'login', settings);
  if (!to.length) throw httpError(403, 'Two-step sign-in sends a code to your e-mail, but this login has no e-mail. Ask the owner to add it in Users & roles.');
  const { id, code } = await createChallenge(r, { purpose: 'login', uid: user.id, how });
  await sendNow(r, { to: to.join(', '), ...codeMail(code, { company: settings?.company }) }, { kind: 'login', title: 'Login code', name: user.name });
  return { twoStep: true, challenge: id, sentTo: to.map(maskEmail).join(' and '), role: user.role };
}

/** For the sign-in page of Claude and Muse: always with the code, no phone is remembered there. */
export async function checkLogin(r, login, password, later) {
  const user = await checkPassword(r, login, password, later);
  if (user.mustChange) throw httpError(403, 'Open MARCX ERP first and choose your own password there');
  const settings = (await r.meta())?.settings;
  if (settings?.twoStep && STRONG.includes(user.role) && !config.twoStepDisabled && (await mailAvailable())) return askCode(r, user, settings);
  return { user };
}

// ---- still there? --------------------------------------------------------------------------------------------------
const touched = new Map();
/**
 * With every look for news (each 25 seconds): when a session was last used, and a new token as long as somebody works with the
 * app. Without a touch no new token comes, and the old one ends: after 12 hours on a phone with a PIN, after 30 minutes for
 * owner, admin, partner and CA without one, after 30 days on the remembered phone of everybody else.
 */
export function keepAlive(r, req, { user, session }, later) {
  const idle = Math.max(0, Number(req.headers['x-idle']) || 0) * 1000;
  if (idle < 5 * MIN && Date.now() - (touched.get(session.sid) || 0) > 10 * MIN) {
    touched.set(session.sid, Date.now());
    later(noteSeen(r, session.sid), '[seen]');
  }
  const left = session.exp - Date.now();
  if (session.pin) {
    // ends 12 hours after the last touch; the key of the phone is renewed with it
    if (idle >= LOCK_IDLE_MS || left > LOCK_IDLE_MS - 60 * MIN || LOCK_IDLE_MS - idle <= left) return {};
    stretch(r, user, session.sid, later);
    return { token: issueToken(user, (LOCK_IDLE_MS - idle) / 3600_000, { sid: session.sid, pin: 1, stay: 1 }), unlock: unlockKey(user, session.sid) };
  }
  if (STRONG.includes(user.role)) {
    if (idle >= IDLE_MS) return {};
    // the new token ends 30 minutes after the last touch, not after this look
    return left < IDLE_MS - 5 * MIN && IDLE_MS - idle > left ? { token: issueToken(user, (IDLE_MS - idle) / 3600_000, { sid: session.sid }) } : {};
  }
  // "Remember this phone": 30 days from the last use
  if (!session.stay && session.exp - session.iat < 2 * DAY) return {};
  if (idle >= 60 * MIN || left > (REMEMBER_DAYS - 1) * DAY) return {};
  stretch(r, user, session.sid, later);
  return { token: issueToken(user, REMEMBER_DAYS * 24, { sid: session.sid, stay: 1 }) };
}
