// HTTP API for MARCX ERP. One handler serves every /api/* route (Vercel function and local dev server).
import crypto from 'node:crypto';
import { hashPassword, issueToken, safeEqual, verifyToken } from './auth.js';
import { config } from './config.js';
import { googleCreds, resolveStorageMode } from './credentials.js';
import { postToken, resetAccessToken } from './google.js';
import { readVault, vaultKind, writeVault } from './vault.js';
import { waitUntil } from '@vercel/functions';
import { EXCEL_NAME, buildWorkbook } from './excel.js';
import { codeMail, companyMail, linkMail, mailAvailable, maskEmail, sendMail } from './mail.js';
import { Repo, sanitize } from './repo.js';
import { getStorage, resetStorage } from './storage.js';
import { can, isAdmin, seesDues, seesPast } from '../src/lib/access.js';
import { createEmptyData } from '../src/lib/setup.js';
import { BUILD } from '../src/lib/build.js';
import { DATA_VERSION, migrate } from '../src/lib/migrate.js';
import { makeClient, mcpRoutes } from './mcp.js';
import { canSeeBill, canSeePurchase, canUseDeal, redactFor, visibleDocs } from './policy.js';
import { SHAREABLE_DOCS, changeDocType, docLabel, docParty, renameDocument, replaceDocument } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { removeMany, restoreBin } from '../src/lib/remove.js';
import { AADHAAR_TYPES, canOpenKyc, isKycType } from '../src/lib/kyc.js';
import { TODAY, refreshToday } from '../src/lib/format.js';
import { periodOf } from '../src/lib/periods.js';
import { assertRoom, dailyJob, downloadBackup, listBackups, restoreTest, runBackup, storageStatus, systemAlerts, writeRegisters } from './backup.js';
import { arrange, arrangeStatus } from './arrange.js';
import { resetDemo, startReal } from './start.js';
import { MAX_PHOTO, openFile, placeAgain, saveUpload, startUpload, uploadPiece } from './files.js';
import { rulesOf } from './layout.js';
import { accountPdf, advancePdf, payslipPdf, pdfFor, savePdfs, statementPdf } from './pdf.js';
import { readData, signData } from './auth.js';
import { markAttendance } from '../src/lib/attendance.js';
import { approvalMails, isLive } from '../src/lib/live.js';
import { applyOpening, openingTotals } from '../src/lib/opening.js';
import { hasOldTemps, renameTemps, startBuySeries, startSaleSeries } from '../src/lib/series.js';
import { deletedBy, isDelete } from '../src/lib/approvals.js';
import { mailOn } from '../src/lib/mails.js';
import { deletedSheet, keepCopies, makeDeletedSheet } from './deleted.js';
import { advanceMail, decideByMail, decideOne, decidePage, hasPeople, mailPeople, mailRequests, salaryMail, sendLogged, sendNow, staffMail } from './notify.js';
import * as wa from './whatsapp.js';
import { aiStatus, aiToken, readPhoto } from './ai.js';
import { kickPriceSync, makePriceSheet, sheetStatus, syncPrices, unlinkPriceSheet } from './pricesheet.js';
import { listReports, makeReport, reportIfDue, saveMonthReport } from './reports.js';
import { chosenReports } from '../src/lib/monthreport.js';

const MAX_BODY = 8 * 1024 * 1024;
const httpError = (status, message) => Object.assign(new Error(message), { status });

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const form = String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded');
  const parse = (raw) => (form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw));
  if (req.body !== undefined && req.body !== null && !(req.body instanceof Uint8Array)) {
    return typeof req.body === 'string' ? (req.body ? parse(req.body) : {}) : req.body;
  }
  if (req.body instanceof Uint8Array) return req.body.length ? parse(Buffer.from(req.body).toString('utf8')) : {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw httpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return parse(raw);
  } catch {
    throw httpError(400, 'Body must be JSON');
  }
}

/** Vercel stops an answer above 4.5 MB unless it is sent in pieces. */
function sendBytes(res, buffer) {
  if (buffer.length < 4 * 1024 * 1024) return res.end(buffer);
  for (let at = 0; at < buffer.length; at += 1024 * 1024) res.write(buffer.subarray(at, at + 1024 * 1024));
  return res.end();
}
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Goes on after the answer is sent. */
function later(job, tag = '[later]') {
  const done = Promise.resolve(job).catch((e) => console.error(tag, e.message));
  try {
    waitUntil(done);
  } catch {}
  return done;
}
let lastArrange = 0;
let arranged = false;
let lastExcelKick = 0;

/**
 * After a save (and after the answer has gone back, so saving stays fast): refresh the Excel copy, the
 * month's registers and the PDFs of new invoices and receipts in Google Drive.
 */
function scheduleExcel(r, changed = null, ops = []) {
  // the e-mails to partners, investors and staff go out whatever the way the entry was made
  if (hasPeople(ops)) later(mailPeople(r, ops), '[mail]');
  if (ops?.length) later(wa.onSaved(r, ops), '[whatsapp]');
  if (changed?.some((c) => ['priceList', 'items'].includes(c))) later(kickPriceSync(r, { now: true }), '[prices]');
  if (changed && changed.length && changed.every((c) => ['audit', 'users', 'followups', 'changes', 'mails', 'attendance', 'waLog'].includes(c))) return Promise.resolve();
  const job = (async () => {
    const { state, rev } = await r.loadState();
    // An ID file that an admin removed goes to the Drive bin too (bills and photos stay in their folder).
    for (const o of ops || []) {
      const d = o.collection === 'docs' && o.record;
      if (d?.status === 'removed' && isKycType(d.type) && d.fileId) await r.storage.trash(d.fileId).catch((e) => console.error('[bin]', e.message));
    }
    if (ops?.length) await savePdfs(r, state, ops).catch((e) => console.error('[pdf]', e.message));
    const buffer = await buildWorkbook(state, { company: state.settings?.company, rev });
    await r.storage.putBinary(EXCEL_NAME, buffer, XLSX);
    if (ops?.length) {
      const dates = ops.map((o) => o.record?.periodOverride || (o.record?.date && periodOf(o.record.date, rulesOf(state)))).filter(Boolean);
      for (const p of [...new Set(dates)].sort().slice(-3)) await writeRegisters(r, state, p, changed);
    }
  })().catch((e) => console.error('[excel]', e.message));
  try {
    waitUntil(job);
  } catch {}
  return job;
}

async function repo() {
  const storage = await getStorage();
  if (!storage) throw httpError(503, 'Storage is not configured. Set the Google Drive environment variables.');
  return new Repo(storage, { onChange: scheduleExcel });
}

async function currentUser(req, r, { ai = false } = {}) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = verifyToken(token);
  // the token of an AI connection opens /api/mcp and nothing else, so its entries always wait as drafts
  if (!session || session.typ !== (ai && session.typ ? 'access' : undefined)) throw httpError(401, 'Your session has ended. Please sign in again.');
  const user = (await r.users()).find((u) => u.id === session.uid);
  if (!user || !user.active) throw httpError(401, 'This login is switched off.');
  if (endedBefore(user.since, session) || (session.typ && endedBefore(user.aiSince, session))) throw httpError(401, 'Your session has ended. Please sign in again.');
  return ai ? { ...user, via: session.typ ? session.via : '' } : user;
}
/** Was this token made before the sign-ins of the login were ended (new link, password reset, "Disconnect")? */
export const endedBefore = (since, token) => !!since && (token.iat || 0) < Date.parse(since);
/** They sign in with the password and an e-mailed code, never with a link alone. */
const STRONG = ['owner', 'admin', 'accountant'];
const LINK_TTL = 15 * 60_000;
const LONG_HOURS = 30 * 24;
const siteOf = (req) => config.siteUrl || originOf(req);

const publicUser = ({ pass, invite, ...u }) => u;

function stamp(name, ext) {
  return `MARCX-${name}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`;
}

// ---- one-time e-mail codes (sign-in and first-run setup), kept in the private "auth" document ----
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const CODE_TTL = 10 * 60_000;
const MAX_TRIES = 5;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;

async function createChallenge(r, payload) {
  const auth = (await r.storage.read('auth')) || { challenges: {} };
  const now = Date.now();
  for (const [k, v] of Object.entries(auth.challenges || {})) if (v.exp < now) delete auth.challenges[k];
  const id = crypto.randomBytes(16).toString('hex');
  const code = String(crypto.randomInt(100000, 1000000));
  auth.challenges[id] = { ...payload, hash: sha(id + code), exp: now + CODE_TTL, tries: 0 };
  await r.storage.write('auth', auth);
  return { id, code };
}

async function spendChallenge(r, id, code, purpose) {
  const auth = (await r.storage.read('auth')) || { challenges: {} };
  const ch = auth.challenges?.[id];
  if (!ch || ch.purpose !== purpose || ch.exp < Date.now()) throw httpError(400, 'This code has expired. Start again to get a new code.');
  if (!safeEqual(sha(id + String(code || '').trim()), ch.hash)) {
    ch.tries += 1;
    if (ch.tries >= MAX_TRIES) delete auth.challenges[id];
    await r.storage.write('auth', auth);
    throw httpError(ch.tries >= MAX_TRIES ? 429 : 401, ch.tries >= MAX_TRIES ? 'Too many wrong codes. Start again to get a new code.' : 'Code does not match. Try again.');
  }
  delete auth.challenges[id];
  await r.storage.write('auth', auth);
  return ch;
}

/**
 * Password check shared by the app sign-in and the Claude (OAuth) sign-in: lockout after 5 wrong
 * passwords, e-mailed code for owners / admins / accountant when two-step is on.
 * Returns { user, state, rev } or { twoStep, challenge, sentTo, role }.
 */
async function checkLogin(r, login, password) {
  const { state, rev } = await r.loadState();
  const needle = String(login || '').trim().toLowerCase();
  const user = (state.users || []).find((u) =>
    !u.deleted && [u.username, u.email, u.phone].filter(Boolean).map((v) => String(v).toLowerCase()).includes(needle)
  );
  if (!user) throw httpError(401, 'No user with that username, email or mobile');
  if (!user.active) throw httpError(403, 'This user is switched off. Ask an owner to activate it.');
  if (!user.pass) throw httpError(403, 'This login has no password. Press “Get a sign-in link by e-mail”, or open the first-login link from Hawas.');
  // Too many wrong passwords lock the login for a while (stops password guessing).
  const auth = (await r.storage.read('auth')) || { challenges: {} };
  const fail = auth.fails?.[user.id];
  if (fail?.until > Date.now()) {
    const mins = Math.ceil((fail.until - Date.now()) / 60_000);
    throw httpError(429, `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or ask an owner to reset your password.`);
  }
  if (!safeEqual(hashPassword(String(password || '')), user.pass)) {
    auth.fails = auth.fails || {};
    const count = (fail && fail.until <= Date.now() && fail.count >= LOCK_AFTER ? 0 : fail?.count || 0) + 1;
    auth.fails[user.id] = { count, until: count >= LOCK_AFTER ? Date.now() + LOCK_MS : 0 };
    await r.storage.write('auth', auth);
    const left = LOCK_AFTER - count;
    throw httpError(401, left > 0 ? `Wrong password (${left} tr${left === 1 ? 'y' : 'ies'} left)` : 'Too many wrong passwords. This login is locked for 15 minutes.');
  }
  if (fail) {
    delete auth.fails[user.id];
    await r.storage.write('auth', auth);
  }
  // Without Gmail permission no code can be sent: fall back to password-only instead of locking owners out.
  const twoStep = state.settings?.twoStep && ['owner', 'admin', 'accountant'].includes(user.role) && !config.twoStepDisabled && (await mailAvailable());
  if (twoStep) {
    const to = await codeTo(user, 'login', state.settings);
    if (!to.length) throw httpError(403, 'Two-step sign-in sends a code to your e-mail, but this login has no e-mail. Ask an owner to add it in Users & roles.');
    const { id, code } = await createChallenge(r, { purpose: 'login', uid: user.id });
    await sendNow(r, { to: to.join(', '), ...codeMail(code, { company: state.settings.company }) }, { kind: 'login', title: 'Login code', name: user.name, later });
    return { twoStep: true, challenge: id, sentTo: to.map(maskEmail).join(' and '), role: user.role };
  }
  return { user, state, rev };
}

function session(user, state, rev, hours) {
  return { token: issueToken(user, hours), user: publicUser(user), state: sanitize(state, user), rev };
}

/**
 * Where a code goes. Deleting: only the company mailbox (the connected Google account). The owner's other codes: the company
 * mailbox and his own address. Any other login gets its own login code, else that person could never sign in.
 */
async function codeTo(user, purpose, settings) {
  const box = await companyMail();
  if (purpose === 'remove') return [box || user.email].filter(Boolean);
  if (user.role !== 'owner') return [user.email].filter(Boolean);
  const own = String(settings?.codeMails || user.email || '').split(/[,;\s]+/).filter((x) => EMAIL_RE.test(x));
  const seen = new Set();
  return [box, ...own].filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

/** Sends the 6-digit code the owner must type before records are deleted or the book is reset. */
const CODE_FOR = { remove: 'delete or cancel records', reset: 'reset all demo data', opening: 'change the opening position', live: 'switch “Live” off' };
async function sendCode(r, user, purpose) {
  if (!CODE_FOR[purpose]) throw httpError(400, 'Unknown code');
  if (user.role !== 'owner') throw httpError(403, purpose === 'remove' ? 'Only Hawas can delete. Use “Ask to delete”' : 'Only the super admin can do this');
  if (!(await mailAvailable())) throw httpError(503, 'E-mail codes are off. Turn them on in Settings → Security, then try again.');
  const meta = await r.meta();
  const to = await codeTo(user, purpose, meta?.settings);
  if (!to.length) throw httpError(400, 'Your login has no e-mail address. Add it in Users & roles, then try again.');
  const { id, code } = await createChallenge(r, { purpose, uid: user.id });
  await sendNow(r, { to: to.join(', '), ...codeMail(code, { company: meta?.settings?.company || 'MARCX ERP', purpose: CODE_FOR[purpose] }) }, { kind: 'code', title: `Code to ${CODE_FOR[purpose]}`, name: user.name, later });
  return { challenge: id, sentTo: to.map(maskEmail).join(' and ') };
}
async function checkCode(r, user, body, purpose) {
  const ch = await spendChallenge(r, String(body.challenge || ''), body.code, purpose);
  if (ch.uid !== user.id) throw httpError(403, 'This code was sent to another login');
}
/** The copies of everything a list of requests would delete. */
const copiesFor = (r, state, list, user) => keepCopies(r, state, user, list.map((c) => ({ items: deletedBy(c), reason: c.reason, askedBy: c.byName })));
const logLine = (user, action, ref, detail) => ({ id: `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(), user: user.name, action, ref, detail });
const removalLog = (done) => done.map((d) => `${d.ref}${d.party ? ` (${d.party})` : ''} ₹${Math.round(d.amount).toLocaleString('en-IN')} ${d.how === 'cancel' ? 'cancelled' : 'deleted'}`).join(' · ').slice(0, 1500);

const USERNAME_RE = /^[a-z0-9._-]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanSetup(body) {
  const c = body.company || {};
  const o = body.owner || {};
  const company = {};
  for (const k of ['company', 'address', 'phone', 'email', 'gstin', 'state', 'pan', 'bank', 'upi']) {
    if (c[k] !== undefined) company[k] = String(c[k]).trim();
  }
  if (c.opening !== undefined) company.opening = Math.max(0, Number(c.opening) || 0);
  if (!company.company) throw httpError(400, 'Company name is required');
  const owner = {
    name: String(o.name || '').trim(),
    username: String(o.username || '').trim().toLowerCase(),
    email: String(o.email || '').trim(),
    phone: String(o.phone || '').replace(/[^\d+]/g, '').slice(0, 16),
  };
  if (!owner.name) throw httpError(400, 'Owner name is required');
  if (!USERNAME_RE.test(owner.username)) throw httpError(400, 'Username: 3–20 letters/numbers, no spaces');
  if (!EMAIL_RE.test(owner.email)) throw httpError(400, 'Enter a valid e-mail — sign-in codes are sent there');
  const pw = String(o.password || '');
  if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw httpError(400, 'Password: at least 8 characters with letters and numbers');
  owner.pass = hashPassword(pw);
  return { company, owner };
}

const originOf = (req) => `${String(req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http')).split(',')[0]}://${String(req.headers['x-forwarded-host'] || req.headers.host).split(',')[0]}`;

/**
 * One PDF, if this login may see that document. Everybody but the admins and the CA opens only papers of what he entered today:
 * they carry the price and the name. `link`: opened with a link that was checked when it was made, so the day no longer counts.
 */
async function makePdf(state, user, kind, id, from, to, { link = false } = {}) {
  // Purchase papers: whoever may see that purchase (staff: their own), so the buyer can send the voucher himself.
  const paid = kind === 'payment' ? (state.pay || []).find((p) => p.id === id) : null;
  const ofPurchase = ['purchase', 'checklist', 'cover'].includes(kind) ? id : kind === 'preturn' ? (state.purchaseReturns || []).find((x) => x.id === id)?.pb : (state.purchases || []).some((p) => p.id === paid?.doc) ? paid.doc : '';
  const today = (collection, doc) => link || canSeeBill(state, user, collection, doc);
  const onlyAdmins = 'Only Hawas and Rifan can open this paper. You can open the papers of what you entered today';
  if (ofPurchase) {
    if (!canSeePurchase(state, user, ofPurchase)) throw httpError(403, 'Your role cannot open this document');
    if (kind !== 'checklist' && !today('purchases', ofPurchase)) throw httpError(403, onlyAdmins);
  } else if (!['payslip', 'advance'].includes(kind) && (user.role === 'investor' || user.role === 'staff')) throw httpError(403, 'Your role cannot open this document');
  else if (!seesPast(user) && !['payslip', 'advance', 'account', 'statement'].includes(kind)) {
    const ofSale = ['sale', 'challan'].includes(kind) ? id : kind === 'note' ? (state.notes || []).find((n) => n.id === id)?.invoice : kind === 'payment' ? paid?.doc : '';
    const ok = kind === 'receipt' ? today('receipts', id) : kind === 'proforma' ? redactFor(state, user).proformas.some((x) => x.id === id) || link : kind === 'approval' ? (state.units || []).some((u) => u.id === id && u.sentOn === TODAY) || link : !!ofSale && today('sales', ofSale);
    if (!ok) throw httpError(403, onlyAdmins);
  }
  if (kind === 'advance') {
    const x = (state.advances || []).find((a) => a.id === id);
    if (!x) throw httpError(404, 'Advance not found');
    if (!can(user, 'payroll', 'full') && !(can(user, 'payroll', 'own') && user.staffId === x.staff)) throw httpError(403, 'You can open only your own slips');
    return { name: `Advance slip ${createEngine(state).staffName(x.staff)} ${x.date}`, buffer: await advancePdf(state, x) };
  }
  if (kind === 'payslip') {
    const [period, staff] = String(id).split('|');
    const st = (state.staff || []).find((x) => x.id === staff);
    if (!st || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw httpError(404, 'Payslip not found');
    if (!can(user, 'payroll', 'full') && !(can(user, 'payroll', 'own') && user.staffId === staff)) throw httpError(403, 'You can open only your own payslip');
    if (createEngine(state).payrollLine(st, period).inactive) throw httpError(404, `${st.name} has no salary in this period`);
    return { name: `Payslip ${st.name} ${period}`, buffer: await payslipPdf(state, staff, period) };
  }
  if (kind === 'account') {
    if (!can(user, 'banking')) throw httpError(403, 'Your role cannot open account statements');
    if (id !== 'all' && !(state.accounts || []).some((a) => a.id === id)) throw httpError(404, 'Account not found');
    return { name: `Account ${id === 'all' ? 'all' : createEngine(state).accountName(id)}`, buffer: await accountPdf(state, id, from, to) };
  }
  if (kind === 'statement') {
    if (!seesDues(user) || !can(user, 'contacts')) throw httpError(403, 'Your role cannot make statements');
    const k = (state.contacts || []).find((x) => x.id === id);
    if (!k) throw httpError(404, 'Party not found');
    return { name: `Statement ${k.name}`, buffer: await statementPdf(state, id, from, to) };
  }
  if (user.role === 'billing') {
    const sale = kind === 'sale' || kind === 'challan' ? id : kind === 'note' ? (state.notes || []).find((n) => n.id === id)?.invoice : '';
    if (sale && (state.sales || []).find((x) => x.id === sale)?.tax === 'bos') throw httpError(403, 'Your login opens GST bills only');
    if (kind === 'proforma' && (state.proformas || []).find((x) => x.id === id)?.tax === 'bos') throw httpError(403, 'Your login opens GST bills only');
    if (kind === 'payment' || kind === 'approval') throw httpError(403, 'Your role cannot open this document');
    if (kind === 'receipt' && (state.pay || []).some((x) => x.rcpt === id && (state.sales || []).find((q) => q.id === x.doc)?.tax === 'bos')) throw httpError(403, 'Your login opens GST bills only');
  }
  const out = await pdfFor(state, kind, id);
  if (!out) throw httpError(404, 'Document not found');
  return out;
}

/**
 * Bills that carry the sheet's MRC numbers: new sales go on with that series, new purchases with MX-444 …
 * Temporary serials are called TMP-26-0001 (they were MX-26-0001). Done once, it changes no bill, date or amount.
 */
const needsSeries = (state) => !state.settings?.purchaseNo || hasOldTemps(state) || (!state.settings?.saleNo?.prefix && !!startSaleSeries(structuredClone({ settings: state.settings, n: state.n || {}, sales: state.sales || [], purchases: state.purchases || [] })));
function beginSeries(s) {
  const next = startSaleSeries(s);
  if (next) s.audit.unshift(logLine({ name: 'System' }, 'Bill numbers go on from the sheet', next, 'The next sale bill gets this number. It can be changed in Settings before that bill is made.'));
  const buy = startBuySeries(s);
  if (buy) s.audit.unshift(logLine({ name: 'System' }, 'Purchase numbers go on from the sheet', buy, 'The next purchase bill gets this number. Hawas can change it in Settings.'));
  const temps = renameTemps(s);
  if (temps) s.audit.unshift(logLine({ name: 'System' }, 'Temporary serial numbers renamed', 'TMP-26-…', `${temps} item(s): MX-26-0001 is called TMP-26-0001 now, the digits stay. MX- is only for purchase bills.`));
}

const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send';

function redirectUri(req) {
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http')).split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host).split(',')[0].trim();
  return `${proto}://${host}/api/google/callback`;
}

/**
 * Who may connect Google: before the company exists, whoever has the one-time SETUP_KEY;
 * afterwards only a signed-in owner.
 */
async function requireGoogleAdmin(req, body) {
  const storage = await getStorage().catch(() => null);
  const companyExists = storage ? !!(await storage.read('meta').catch(() => null)) : false;
  if (companyExists) {
    const user = await currentUser(req, new Repo(storage));
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can change the Google connection');
    return;
  }
  if (!config.setupKey) throw httpError(503, 'SETUP_KEY is not set on the server.');
  if (!safeEqual(String(body.setupKey || '').trim(), config.setupKey)) throw httpError(403, 'Setup key is not correct');
}

/** Route table: [method, pattern, handler]. Patterns use :params. */
const routes = [
  ['GET', '/health', async () => {
    const mode = await resolveStorageMode();
    const creds = await googleCreds().catch(() => null);
    const out = {
      ok: true,
      storage: mode,
      credentials: creds?.kind || null,
      googleSource: creds?.source || null,
      googleAccount: creds?.email || null,
      canConnect: !!vaultKind(),
      configured: (mode === 'drive' || mode === 'file') && !!config.sessionSecret,
      sessionSecret: !!config.sessionSecret,
      time: new Date().toISOString(),
    };
    out.mail = creds?.kind === 'oauth' && (!creds.scope || creds.scope.includes('gmail.send'));
    out.twoStep = !config.twoStepDisabled;
    if (out.configured) {
      try {
        const storage = await getStorage();
        const info = await storage.info();
        out.folder = { name: info.folderName, link: info.folderLink };
        const meta = await storage.read('meta');
        out.needsSetup = !meta;
        if (meta && (meta.version || 0) < DATA_VERSION) {
          // One-time upgrade of the stored book (a backup copy is saved first).
          await new Repo(storage).loadState();
          out.upgraded = true;
        }
        out.dataVersion = meta ? Math.max(meta.version || 0, out.upgraded ? DATA_VERSION : 0) : null;
        if (!out.needsSetup) {
          const last = (await storage.read('system').catch(() => null))?.backups?.find((b) => b.kind !== 'start');
          out.backup = last ? { at: last.at, ok: last.ok, by: last.by === 'System' ? 'nightly' : 'person' } : null;
          const xl = await storage.binaryInfo(EXCEL_NAME).catch(() => null);
          out.excel = xl || { creating: true };
          // First run after an update: create the Excel copy if it is missing (at most every 10 minutes).
          if (!xl && Date.now() - lastExcelKick > 600_000) {
            lastExcelKick = Date.now();
            scheduleExcel(new Repo(storage));
          }
          // Older files and bills are put into the month folders in the background, a part at each visit until all is done.
          if (!arranged && Date.now() - lastArrange > 90_000) {
            lastArrange = Date.now();
            const job = arrange(new Repo(storage), { budgetMs: 40_000 })
              .then((x) => (arranged = !x.busy && !x.left))
              .catch((e) => console.error('[arrange]', e.message));
            try {
              waitUntil(job);
            } catch {}
          }
        }
      } catch (e) {
        out.configured = false;
        out.error = e.message;
      }
    }
    return out;
  }],

  // ---- Connect Google Drive from inside the app (no terminal, no environment variables) ----
  ['POST', '/google/connect', async ({ req, body }) => {
    await requireGoogleAdmin(req, body);
    const current = (await readVault())?.active;
    // Reconnecting with the same OAuth client: the fields may be left empty.
    const clientId = String(body.clientId || current?.clientId || '').trim();
    const clientSecret = String(body.clientSecret || current?.clientSecret || '').trim();
    if (!/\.apps\.googleusercontent\.com$/.test(clientId)) throw httpError(400, 'The Client ID should end with .apps.googleusercontent.com');
    if (clientSecret.length < 10) throw httpError(400, 'Paste the Client secret from the same OAuth client');
    const vault = (await readVault()) || {};
    const state = crypto.randomBytes(18).toString('base64url');
    vault.pending = { clientId, clientSecret, state, exp: Date.now() + 15 * 60_000, redirectUri: redirectUri(req) };
    await writeVault(vault);
    const authUrl =
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri(req),
        response_type: 'code',
        scope: GOOGLE_SCOPES,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
      });
    return { authUrl, redirectUri: redirectUri(req) };
  }],

  ['GET', '/google/callback', async ({ req }) => {
    const q = new URL(req.url, 'http://local').searchParams;
    const fail = (message) => ({ redirect: `/?google=error&message=${encodeURIComponent(message)}` });
    if (q.get('error')) return fail(q.get('error') === 'access_denied' ? 'Google access was not allowed.' : `Google said: ${q.get('error')}`);
    const vault = (await readVault()) || {};
    const p = vault.pending;
    if (!p || p.state !== q.get('state') || p.exp < Date.now()) return fail('This Google sign-in link expired. Start Connect Google Drive again.');
    let tokens;
    try {
      tokens = await postToken({ grant_type: 'authorization_code', code: q.get('code') || '', client_id: p.clientId, client_secret: p.clientSecret, redirect_uri: p.redirectUri });
    } catch (e) {
      return fail(e.message);
    }
    const scope = String(tokens.scope || '');
    if (!tokens.refresh_token) return fail('Google did not give long-term access. Remove the app at myaccount.google.com/permissions and connect again.');
    if (!scope.includes('drive.file')) return fail('Please tick “See, edit, create and delete only the specific Google Drive files you use with this app” and connect again.');
    let email = '';
    try {
      email = JSON.parse(Buffer.from(String(tokens.id_token || '').split('.')[1] || '', 'base64url').toString('utf8')).email || '';
    } catch {}
    await writeVault({
      ...(vault.wa ? { wa: vault.wa } : {}), // the WhatsApp connection lives in the same vault
      previous: vault.active ? { email: vault.active.email, connectedAt: vault.active.connectedAt } : undefined,
      active: { clientId: p.clientId, clientSecret: p.clientSecret, refreshToken: tokens.refresh_token, email, scope, connectedAt: new Date().toISOString() },
    });
    resetAccessToken();
    resetStorage();
    return { redirect: `/?google=connected${scope.includes('gmail.send') ? '' : '&mail=off'}` };
  }],

  ['POST', '/setup', async ({ body }) => {
    const r = await repo();
    if (await r.meta()) throw httpError(409, 'This company is already set up. Sign in instead.');
    let company;
    let owner;
    if (body.challenge) {
      ({ company, owner } = await spendChallenge(r, body.challenge, body.code, 'setup'));
    } else {
      ({ company, owner } = cleanSetup(body));
      const wantTwoStep = !body.skipTwoStep && !config.twoStepDisabled && (await mailAvailable());
      if (wantTwoStep) {
        // Prove the e-mail works before turning on e-mailed sign-in codes, so nobody gets locked out.
        const { id, code } = await createChallenge(r, { purpose: 'setup', company, owner });
        await sendMail({ to: owner.email, ...codeMail(code, { company: company.company, purpose: 'finish setting up' }) });
        return { verify: true, challenge: id, sentTo: maskEmail(owner.email) };
      }
      company.twoStep = false;
    }
    const data = createEmptyData(company, owner);
    const meta = await r.writeState(data, owner.name);
    const user = data.users[0];
    return session(user, data, meta.rev);
  }],

  ['POST', '/auth/login', async ({ body }) => {
    const r = await repo();
    const out = await checkLogin(r, body.login, body.password);
    if (out.twoStep) return out;
    return session(out.user, out.state, out.rev);
  }],

  // Owner account recovery with the site's SETUP_KEY (only the site admin can read it in Vercel).
  ['POST', '/auth/recover', async ({ body }) => {
    if (!config.setupKey) throw httpError(503, 'SETUP_KEY is not set on the server.');
    if (!safeEqual(String(body.setupKey || '').trim(), config.setupKey)) {
      await new Promise((r) => setTimeout(r, 800));
      throw httpError(403, 'Setup key is not correct');
    }
    const pw = String(body.password || '');
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw httpError(400, 'Password: at least 8 characters with letters and numbers');
    const r = await repo();
    const users = await r.users();
    const needle = String(body.login || '').trim().toLowerCase();
    const owners = users.filter((u) => u.role === 'owner');
    const target = needle
      ? owners.find((u) => [u.username, u.email, u.phone].filter(Boolean).map((v) => String(v).toLowerCase()).includes(needle))
      : owners.find((u) => u.active) || owners[0];
    if (!target) throw httpError(404, needle ? 'No owner login with that username, email or mobile' : 'No owner login found');
    const actor = { ...target, role: 'owner' };
    const updated = { ...target, pass: hashPassword(pw), active: true };
    await r.applyOps(actor, [
      { op: 'update', collection: 'users', id: target.id, record: updated },
      { op: 'create', collection: 'audit', id: `L${Date.now().toString(36)}`, index: 0, record: { id: `L${Date.now().toString(36)}`, at: new Date().toISOString(), user: target.name, action: 'Password reset with setup key', ref: target.username, detail: '' } },
    ]);
    const auth = (await r.storage.read('auth')) || { challenges: {} };
    if (auth.fails?.[target.id]) {
      delete auth.fails[target.id];
      await r.storage.write('auth', auth);
    }
    return { username: target.username, name: target.name, email: target.email || '' };
  }],

  ['POST', '/auth/verify', async ({ body }) => {
    const r = await repo();
    const ch = await spendChallenge(r, body.challenge, body.code, 'login');
    const { state, rev } = await r.loadState();
    const user = (state.users || []).find((u) => u.id === ch.uid);
    if (!user || !user.active) throw httpError(403, 'This user is switched off.');
    return session(user, state, rev);
  }],

  // Names shown as "tap to fill" cards on the sign-in page, like the original demo (never passwords).
  ['GET', '/auth/people', async () => {
    const r = await repo();
    const meta = await r.meta();
    if (!meta || meta.settings?.loginList !== true) return { people: [] };
    const order = { owner: 0, admin: 1, accountant: 2, ops: 3, billing: 4, staff: 5, investor: 6 };
    const people = (await r.users())
      .filter((u) => u.active && !u.deleted)
      .sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9))
      .slice(0, 12)
      .map((u) => ({ name: u.name, username: u.username, role: u.role }));
    return { people };
  }],

  // ---- first login: the person chooses the password himself. The link works once, for 7 days, and nobody else learns the password ----
  ['POST', '/users/:id/invite', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only an admin can make a first-login link');
    const target = (await r.users()).find((u) => u.id === params.id && !u.deleted);
    if (!target) throw httpError(404, 'Login not found');
    if (user.role !== 'owner' && ['owner', 'admin'].includes(target.role)) throw httpError(403, 'Only the super admin can do this for an owner / admin login');
    // by e-mail: the address is saved with the login, the link goes there and is not shown here
    const mail = body?.email === undefined ? '' : String(body.email).trim();
    if (body?.email !== undefined) {
      if (!EMAIL_RE.test(mail)) throw httpError(400, `${target.name}: the e-mail address looks wrong`);
      if (!(await mailAvailable())) throw httpError(503, 'E-mail is off. Turn it on in Settings → Security, then try again.');
      if (!mailOn((await r.meta())?.settings, 'link')) throw httpError(409, 'Login links by e-mail are switched off. Turn them on in Settings → E-mails');
    }
    const key = crypto.randomBytes(18).toString('base64url');
    const now = Date.now();
    const until = new Date(now + 7 * 864e5).toISOString();
    await r.mutate(user.name, (s) => {
      const other = mail && s.users.find((u) => u.id !== target.id && !u.deleted && String(u.email || '').toLowerCase() === mail.toLowerCase());
      if (other) throw httpError(409, `${mail} belongs to the login of ${other.name} already`);
      const u = s.users.find((x) => x.id === target.id);
      if (mail) u.email = mail;
      u.invite = { hash: sha(key), until, by: user.name, ...(mail ? { mail } : {}) };
      if (u.firstLogin) u.firstLogin = mail ? 'sent' : 'waiting';
      else u.since = new Date(now).toISOString(); // a new link for somebody who had one (lost phone): the old sign-ins end
      s.audit.unshift(logLine(user, mail ? 'Sent a first-login link by e-mail' : 'Made a first-login link', target.username, `${mail ? `To ${maskEmail(mail)}. ` : ''}Works once, for 7 days`));
    });
    const url = `${siteOf(req)}/#welcome=${target.id}.${key}`;
    if (!mail) return { url, until, username: target.username };
    try {
      await sendNow(r, { to: mail, ...linkMail({ name: target.name, url, company: (await r.meta())?.settings?.company || 'MARCX ERP', first: true }) }, { kind: 'link', title: 'First-login link', name: target.name, later });
    } catch (e) {
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === target.id);
        if (u.firstLogin) u.firstLogin = 'waiting';
      });
      throw e;
    }
    return { sentTo: mail, until, username: target.username };
  }],
  ['POST', '/auth/invite', async ({ body }) => {
    const r = await repo();
    const [id, key] = String(body.token || '').split('.');
    const target = (await r.users()).find((u) => u.id === id && !u.deleted);
    const ok = target?.active && target.invite && target.invite.until > new Date().toISOString() && safeEqual(sha(String(key || '')), target.invite.hash);
    if (!ok) throw httpError(410, 'This link was used already or has expired. Ask Hawas for a new one.');
    // a link that came by e-mail proves the address, so staff may go in without a password and use e-mail links from now on
    const direct = !STRONG.includes(target.role) && !!target.invite.mail && target.invite.mail === target.email;
    if (body.password === undefined && !body.enter) return { name: target.name, username: target.username, email: target.email || '', direct };
    if (body.enter && !direct) throw httpError(400, 'Choose a password');
    const pw = String(body.password || '');
    if (!body.enter && (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw))) throw httpError(400, 'Password: at least 8 characters with letters and numbers');
    await r.mutate(target.name, (s) => {
      const u = s.users.find((x) => x.id === id);
      if (!u.invite || u.invite.hash !== target.invite.hash) throw httpError(410, 'This link was used already. Ask Hawas for a new one.');
      delete u.invite;
      delete u.firstLogin;
      if (!body.enter) Object.assign(u, { pass: hashPassword(pw), passwordSet: new Date().toISOString() });
      s.audit.unshift(logLine(target, body.enter ? 'Opened the first-login link' : 'Chose their own password', target.username, body.enter ? 'Signs in with e-mail links' : 'With the first-login link'));
    });
    const auth = (await r.storage.read('auth')) || { challenges: {} };
    if (auth.fails?.[id]) {
      delete auth.fails[id];
      await r.storage.write('auth', auth);
    }
    if (STRONG.includes(target.role)) return { username: target.username };
    const { state, rev } = await r.loadState();
    return session(state.users.find((u) => u.id === id), state, rev, body.stay ? LONG_HOURS : undefined);
  }],

  // ---- "Get a sign-in link by e-mail", for staff, office and billing logins and investors ----
  // The answer is the same whether the login exists or not.
  ['POST', '/auth/link', async ({ req, body }) => {
    const r = await repo();
    const needle = String(body.login || '').trim().toLowerCase();
    if (!needle) throw httpError(400, 'Type your e-mail, user name or mobile first');
    if (!(await mailAvailable()) || !mailOn((await r.meta())?.settings, 'link')) throw httpError(503, 'E-mail is off. Sign in with the password, or ask Hawas.');
    const site = siteOf(req);
    later(
      (async () => {
        const user = (await r.users()).find((u) => !u.deleted && u.active && [u.username, u.email, u.phone].filter(Boolean).some((v) => String(v).toLowerCase() === needle));
        if (!user?.email || STRONG.includes(user.role)) return;
        const auth = (await r.storage.read('auth')) || { challenges: {} };
        const now = Date.now();
        auth.links = Object.fromEntries(Object.entries(auth.links || {}).filter(([, x]) => now - x.at < 3600_000));
        const mine = Object.values(auth.links).filter((x) => x.uid === user.id);
        if (mine.length >= 5 || mine.some((x) => now - x.at < 60_000)) return; // the last one still works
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
  ['POST', '/auth/link/use', async ({ body }) => {
    const r = await repo();
    const auth = (await r.storage.read('auth')) || { challenges: {} };
    const link = auth.links?.[sha(String(body.key || ''))];
    const gone = httpError(410, 'This link was used already or is older than 15 minutes. Ask for a new one.');
    if (!link || link.exp < Date.now()) throw gone;
    const { state, rev } = await r.loadState();
    const user = (state.users || []).find((u) => u.id === link.uid && u.active && !u.deleted);
    if (!user || STRONG.includes(user.role)) throw gone;
    if (!body.go) return { name: user.name, username: user.username };
    link.exp = 0;
    await r.storage.write('auth', auth);
    if (user.firstLogin || user.invite) {
      await r.mutate(user.name, (s) => {
        const u = s.users.find((x) => x.id === user.id);
        delete u.firstLogin;
        delete u.invite;
      });
      const now = await r.loadState();
      return session(now.state.users.find((u) => u.id === user.id), now.state, now.rev, body.stay ? LONG_HOURS : undefined);
    }
    return session(user, state, rev, body.stay ? LONG_HOURS : undefined);
  }],

  // ---- AI assistants (Claude, Muse): the client ID some of them ask for, and "Disconnect" ----
  ['POST', '/ai-apps/client', async ({ req }) => {
    await currentUser(req, await repo());
    return { clientId: makeClient('Muse', ['https://agent.meta.ai/api/hatch/oauth/callback', 'https://muse.ai/api/hatch/oauth/callback']).client_id };
  }],
  ['POST', '/ai-apps/stop', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    await r.mutate(user.name, (s) => {
      s.users.find((u) => u.id === user.id).aiSince = new Date().toISOString();
      s.audit.unshift(logLine(user, 'Disconnected the AI assistants', user.username, 'They have to sign in again'));
    });
    return { ok: true };
  }],

  ['GET', '/auth/me', async ({ req }) => {
    const user = await currentUser(req, await repo());
    return { user: publicUser(user) };
  }],

  ['GET', '/data', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    let got = await r.loadState();
    if (needsSeries(got.state)) {
      await r.mutate('System', beginSeries).catch((e) => console.error('[series]', e.message));
      got = await r.loadState();
    }
    return { state: sanitize(got.state, user), rev: got.rev, updatedAt: got.updatedAt, updatedBy: got.updatedBy };
  }],

  ['GET', '/revision', async ({ req }) => {
    const r = await repo();
    await currentUser(req, r);
    const meta = await r.meta();
    if (meta?.settings?.priceSheet) later(kickPriceSync(r), '[prices]'); // prices changed in the Google Sheet arrive while the app is open
    return { rev: meta?.rev || 0, app: DATA_VERSION, build: BUILD, updatedAt: meta?.updatedAt || null, updatedBy: meta?.updatedBy || null };
  }],

  ['POST', '/sync', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    // A page that was open since before an update works with the old rules (and old numbers): it must be loaded again first.
    if (Number.isInteger(body.baseRev) && (Number(body.v) || 0) < DATA_VERSION) throw httpError(409, 'MARCX has a new version. Reload this page, then enter your last change again.');
    const now = await r.meta();
    const before = now?.rev || 0;
    if (Number.isInteger(body.baseRev) && body.baseRev < (now?.bookRev || 0)) throw httpError(409, 'A new book was started. It is loaded now — please enter your last change again.');
    const result = await r.applyOps(user, body.ops || [], body.meta || {}, String(body.batch || '').slice(0, 40));
    // Somebody asks to change or delete a saved entry: the company mail gets it with Approve / Reject links.
    const asked = (body.ops || []).filter((o) => o.op === 'create' && o.collection === 'changes').map((o) => o.record);
    if (asked.length && result.changed) later(mailRequests(r, originOf(req), asked), '[mail]');
    // conflict hint: someone else saved since this browser last loaded
    return { ...result, behind: Number.isInteger(body.baseRev) && body.baseRev < before };
  }],

  // ---- REST record API: create / read / update / delete ----
  ['GET', '/records/:collection', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const rows = sanitize(state, user)[params.collection];
    if (!rows) throw httpError(404, `No collection "${params.collection}"`);
    return { collection: params.collection, count: rows.length, records: rows };
  }],
  ['GET', '/records/:collection/:id', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const record = (sanitize(state, user)[params.collection] || []).find((x) => x.id === params.id);
    if (!record) throw httpError(404, 'Record not found');
    return { record };
  }],
  ['POST', '/records/:collection', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const record = body.record || body;
    if (!record.id) record.id = `${params.collection.slice(0, 2).toUpperCase()}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const existing = ((await r.storage.read(params.collection)) || []).some((x) => x.id === record.id);
    if (existing) throw httpError(409, `A record with id "${record.id}" already exists`);
    const { rev } = await r.applyOps(user, [{ op: 'create', collection: params.collection, id: record.id, record }]);
    return { status: 201, body: { record, rev } };
  }],
  ['PUT', '/records/:collection/:id', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const record = { ...(body.record || body), id: params.id };
    const rows = (await r.storage.read(params.collection)) || [];
    if (!rows.some((x) => x.id === params.id)) throw httpError(404, 'Record not found');
    const { rev } = await r.applyOps(user, [{ op: 'update', collection: params.collection, id: params.id, record }]);
    return { record, rev };
  }],
  ['PATCH', '/records/:collection/:id', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const rows = (await r.storage.read(params.collection)) || [];
    const current = rows.find((x) => x.id === params.id);
    if (!current) throw httpError(404, 'Record not found');
    const record = { ...current, ...(body.record || body), id: params.id };
    const { rev } = await r.applyOps(user, [{ op: 'update', collection: params.collection, id: params.id, record }]);
    // only what this login may read comes back, not the whole stored record
    const { state } = await r.loadState();
    return { record: (sanitize(state, user)[params.collection] || []).find((x) => x.id === params.id) || { id: params.id }, rev };
  }],
  ['DELETE', '/records/:collection/:id', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const rows = (await r.storage.read(params.collection)) || [];
    if (!rows.some((x) => x.id === params.id)) throw httpError(404, 'Record not found');
    const { rev } = await r.applyOps(user, [{ op: 'delete', collection: params.collection, id: params.id }]);
    return { deleted: params.id, rev };
  }],

  // ---- owner tools ----
  ['GET', '/admin/export', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can export everything');
    const { state, rev } = await r.loadState();
    const backup = { format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), rev, data: state };
    const saved = await r.storage.saveFile('backup', stamp('backup', 'json'), JSON.stringify(backup, null, 1), 'application/json');
    return { backup, saved };
  }],
  ['POST', '/admin/import', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can restore a backup');
    let data = body?.format === 'MARCX_ERP_BACKUP' ? body.data : body?.data || body;
    if (!data || !(data.version >= 5 && data.version <= DATA_VERSION) || !Array.isArray(data.users) || !data.users.some((u) => u.role === 'owner' && u.active && u.pass)) {
      throw httpError(400, 'Not a compatible MARCX data snapshot (it needs an active owner with a password).');
    }
    data = migrate(structuredClone(data));
    const { state: current } = await r.loadState();
    await r.storage.saveFile('backup', stamp('before-restore', 'json'), JSON.stringify({ format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), data: current }, null, 1), 'application/json');
    const meta = await r.writeState(data, user.name);
    return { rev: meta.rev };
  }],
  ['GET', '/excel', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!['owner', 'admin', 'accountant'].includes(user.role)) throw httpError(403, 'Only owners and the accountant can download all data');
    const { state, rev } = await r.loadState();
    const buffer = await buildWorkbook(redactFor(state, user), { company: state.settings?.company, rev });
    return { file: { name: `MARCX-ERP-${new Date().toISOString().slice(0, 10)}.xlsx`, mime: XLSX, buffer } };
  }],

  // ---- files: seller bills, KYC photos, payment screenshots, expense bills (server/files.js) ----
  ['POST', '/files', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    await assertRoom(r);
    return saveUpload(r, user, body);
  }],
  ['POST', '/files/start', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    await assertRoom(r);
    return startUpload(r, user, body);
  }],
  ['POST', '/files/piece', async ({ req, body }) => {
    const r = await repo();
    return uploadPiece(r, await currentUser(req, r), body);
  }],
  // The Money Master sheet, read by its link. Only Google Sheets, only for an admin, and nothing of it is kept here.
  ['POST', '/moneysheet', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only Hawas or Rifan can read the sheet');
    const id = (String(body.link || '').trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,80})(?:[/?#]|$)/) || [])[1];
    if (!id) throw httpError(400, 'This is not a Google Sheets link. Open the sheet, press Share, then Copy link');
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { signal: AbortSignal.timeout(40000) }).catch(() => null);
    if (!res) throw httpError(502, 'Google did not answer. Try again, or upload the file');
    if (!res.ok || !/spreadsheetml|octet-stream/.test(res.headers.get('content-type') || '')) throw httpError(res.status === 404 ? 404 : 403, 'The sheet cannot be opened by its link. Allow “Anyone with the link” to view it, or download it (File › Download › .xlsx) and upload the file');
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > 4 * 1024 * 1024) throw httpError(413, 'The sheet is larger than 4 MB. Download it and upload the file');
    return { file: { name: 'money-master.xlsx', mime: XLSX, buffer } };
  }],
  ['GET', '/files/:id', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const download = new URL(req.url, 'http://local').searchParams.get('download') === '1';
    const f = await openFile(r, user, params.id, { download });
    return download ? { file: { name: f.name, mime: f.mime, buffer: f.buffer } } : { inline: { buffer: f.buffer, mime: f.mime } };
  }],

  // A second reader for payment screenshots: Google Drive's own text reader, in the company's Google account.
  ['POST', '/ocr', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!['owner', 'admin', 'accountant', 'ops', 'billing'].includes(user.role)) throw httpError(403, 'Not allowed');
    const buf = Buffer.from(String(body.data || ''), 'base64');
    if (!buf.length || buf.length > MAX_PHOTO) throw httpError(400, 'Send one photo');
    const text = await r.storage.readPicture(buf, 'image/jpeg').catch((e) => (console.error('[ocr]', e.message), ''));
    return { text: String(text).slice(0, 8000) };
  }],

  // "Read with AI": fills a form from a photo. It saves nothing (server/ai.js).
  ['POST', '/ai/read', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role === 'investor') throw httpError(403, 'Not allowed');
    const buffer = Buffer.from(String(body.data || ''), 'base64');
    if (!buffer.length || buffer.length > MAX_PHOTO) throw httpError(400, 'Send one photo');
    const { state } = await r.loadState();
    return readPhoto(r, state, { kind: String(body.kind || ''), buffer, mime: ['image/png', 'image/webp'].includes(body.mime) ? body.mime : 'image/jpeg', masked: body.masked === true, aadhaar: !!body.aadhaar }, aiToken(req));
  }],
  ['GET', '/ai/status', async ({ req }) => {
    const r = await repo();
    if (!isAdmin(await currentUser(req, r))) throw httpError(403, 'Not allowed');
    return aiStatus(aiToken(req));
  }],

  // ---- automatic WhatsApp messages (server/whatsapp.js). Only the owner connects and changes them ----
  ['GET', '/whatsapp', async ({ req }) => {
    const r = await repo();
    if ((await currentUser(req, r)).role !== 'owner') throw httpError(403, 'Only Hawas can see the WhatsApp settings');
    await wa.refresh(r).catch((e) => console.error('[whatsapp]', e.message));
    return wa.status(r, originOf(req));
  }],
  ['POST', '/whatsapp', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can change the WhatsApp settings');
    if (body.do === 'connect') return wa.connect(r, user, body, originOf(req));
    if (body.do === 'disconnect') await wa.disconnect(r, user);
    else if (body.do === 'save') await wa.saveText(r, user, body);
    else if (body.do === 'submit') await wa.submitText(r, user, String(body.key || ''));
    else if (body.do === 'test') await wa.sendTest(r, user, body.phone);
    else if (body.do !== 'refresh') throw httpError(400, 'Unknown');
    if (body.do === 'refresh') await wa.refresh(r);
    return wa.status(r, originOf(req));
  }],
  ['GET', '/whatsapp/hook/:secret', async ({ req, params }) => ({ html: String(await wa.hookCheck(params.secret, new URL(req.url, 'http://local').searchParams)).replace(/[^\w.-]/g, '') })],
  ['POST', '/whatsapp/hook/:secret', async ({ params, body }) => {
    await wa.hookNews(await repo(), params.secret, body);
    return { ok: true };
  }],
  // Every morning at 10 in India: reminders to dealers whose payment is late.
  ['GET', '/cron/morning', async ({ req }) => {
    if (!process.env.CRON_SECRET || !safeEqual(String(req.headers.authorization || ''), `Bearer ${process.env.CRON_SECRET}`)) throw httpError(401, 'Not allowed');
    const r = await repo();
    if (!(await r.meta())?.settings?.whatsapp?.connected) return { skipped: 'WhatsApp is not connected' };
    return { reminders: await wa.sendReminders(r) };
  }],

  // ---- PDFs: invoice, challan, receipt, note, statement ----
  ['GET', '/pdf/:kind/:id', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const q = new URL(req.url, 'http://local').searchParams;
    const out = await makePdf(state, user, params.kind, params.id, q.get('from') || '', q.get('to') || '');
    return { file: { name: `${out.name.replace(/[^\w .-]+/g, '-')}.pdf`, mime: 'application/pdf', buffer: out.buffer } };
  }],
  // A link the buyer / dealer can open without signing in (one document, expires).
  ['POST', '/pdf/share', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    await makePdf(state, user, body.kind, body.id, body.from || '', body.to || '');
    const days = Math.min(Math.max(+body.days || 30, 1), 90);
    const token = signData({ typ: 'pdf', k: body.kind, i: body.id, f: body.from || '', t: body.to || '', by: user.id }, days * 864e5);
    return { url: `${originOf(req)}/api/p/${token}`, expires: new Date(Date.now() + days * 864e5).toISOString() };
  }],
  ['GET', '/p/:token', async ({ params }) => {
    const t = readData(params.token);
    if (!t || t.typ !== 'pdf') return { html: '<!doctype html><meta name="viewport" content="width=device-width"><p style="font:16px system-ui;padding:24px">This link has expired. Ask the shop to send a new one.</p>', status: 410 };
    const r = await repo();
    const { state } = await r.loadState();
    const by = (state.users || []).find((u) => u.id === t.by);
    if (!by?.active) throw httpError(410, 'This link has expired');
    const out = await makePdf(state, by, t.k, t.i, t.f, t.t, { link: true });
    return { inline: { buffer: out.buffer, mime: 'application/pdf' } };
  }],

  // Once, by the super admin: trial entries go to the archive, the real book starts empty (server/start.js).
  ['POST', '/start', async ({ req, body }) => {
    const r = await repo();
    return startReal(r, await currentUser(req, r), body);
  }],

  // ---- delete and cancel, recycle bin, approvals of deletions, reset (src/lib/remove.js) ----
  ['POST', '/codes', async ({ req, body }) => {
    const r = await repo();
    return sendCode(r, await currentUser(req, r), String(body.purpose || ''));
  }],
  ['POST', '/remove', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can delete. Use “Ask to delete”');
    const args = { items: (Array.isArray(body.items) ? body.items : []).map((x) => ({ collection: String(x.collection), id: String(x.id) })), reason: body.reason };
    // Checked first on a copy, so a code is never used up for something that cannot be done.
    const { state } = await r.loadState();
    try {
      removeMany(structuredClone(state), args, user);
    } catch (e) {
      throw httpError(400, e.message);
    }
    await checkCode(r, user, body, 'remove');
    // First the copy in the Google Sheet. Without it nothing is deleted.
    const copies = await keepCopies(r, (await r.loadState()).state, user, [args]);
    const done = await r.mutate(user.name, (s) => {
      const out = removeMany(s, args, user);
      s.audit.unshift(logLine(user, out.some((d) => d.how === 'delete') ? 'Deleted records' : 'Cancelled records', `${out.length} record${out.length === 1 ? '' : 's'}`, `${String(args.reason).trim()} · ${removalLog(out)} · e-mail code checked · copy ${copies.ids[0] || ''}`));
      return out;
    }).catch(async (e) => {
      await copies.undo(e.message);
      throw e;
    });
    return { done, sheet: copies.link };
  }],
  ['GET', '/deleted-sheet', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can open this');
    return deletedSheet(r);
  }],
  ['POST', '/deleted-sheet', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can do this');
    return makeDeletedSheet(r, (await r.loadState()).state);
  }],
  // Where the e-mails come from and where the owner's codes go (Settings → E-mails).
  ['GET', '/mail-info', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can open this');
    const settings = (await r.meta())?.settings;
    return { on: await mailAvailable(), from: await companyMail(), codes: await codeTo(user, 'login', settings), deletes: await codeTo(user, 'remove', settings) };
  }],
  // A slip again, or for the first time because the e-mail address was added later.
  ['POST', '/mail/slip', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'payroll', 'full')) throw httpError(403, 'Your role cannot send slips');
    if (!(await mailAvailable())) throw httpError(503, 'E-mail is off. Turn it on in Settings, then try again.');
    const { state } = await r.loadState();
    const adv = body.advance ? (state.advances || []).find((x) => x.id === String(body.advance)) : null;
    const kind = body.advance ? 'advance' : 'salary';
    if (!mailOn(state.settings, kind)) throw httpError(409, 'This e-mail is switched off in Settings → E-mails');
    if (kind === 'advance' ? !adv : !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.period || '')) throw httpError(400, 'Which slip?');
    const staff = adv ? adv.staff : String(body.staff || '');
    if (!staffMail(state, staff)) throw httpError(400, 'This staff member has no e-mail address. Add it in Payroll → Staff');
    const m = adv ? await advanceMail(state, adv) : await salaryMail(state, { staff, period: body.period });
    if (!m) throw httpError(404, 'There is no slip for this month');
    if (!(await sendLogged(r, [m]))) throw httpError(502, 'The e-mail could not be sent. The reason is in Settings → E-mails');
    return { sentTo: maskEmail(m.to) };
  }],
  ['POST', '/bin/:id/restore', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only Hawas or Rifan can restore');
    return r.mutate(user.name, (s) => {
      let out;
      try {
        out = restoreBin(s, params.id);
      } catch (e) {
        throw httpError(409, e.message);
      }
      s.audit.unshift(logLine(user, 'Restored from the recycle bin', out.ref, `${out.records} record(s)`));
      return out;
    });
  }],
  // One or many requests at once. Each is decided by itself: one that is no longer possible does not stop the others.
  ['POST', '/changes/decide', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only Hawas or Rifan can approve');
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 100);
    if (!ids.length) throw httpError(400, 'Choose a request');
    const mail = (await mailAvailable()) && mailOn((await r.meta())?.settings, 'approval');
    const made = [];
    // Requests to delete: Hawas alone, and the copies are written first.
    let copies = null;
    let noCopy = '';
    if (body.approve && user.role === 'owner') {
      const { state } = await r.loadState();
      const list = ids.map((id) => (state.changes || []).find((x) => x.id === id)).filter((c) => {
        if (c?.status !== 'pending' || !isDelete(c.action) || c.by === user.id) return false;
        try {
          return !!decideOne(structuredClone(state), { id: c.id, approve: true, comment: '' }, user);
        } catch {
          return false; // the answer below says why
        }
      });
      if (list.length) copies = await copiesFor(r, state, list, user).catch((e) => ((noCopy = e.message), null));
    }
    const answer = await r.mutate(user.name, (s) => {
      made.length = 0; // the save may run again when two people save at once
      const results = [];
      for (const id of ids) {
        const c = (s.changes || []).find((x) => x.id === id);
        try {
          if (body.approve && isDelete(c?.action)) {
            if (user.role !== 'owner') throw new Error('Only Hawas can approve a delete');
            if (c.by === user.id) throw new Error('Your own delete request needs the e-mail code: delete the records from their list');
            if (noCopy) throw new Error(noCopy);
          }
          // In "Live" nobody approves his own change here: that is what the e-mail is for.
          if (body.approve && isLive(s.settings) && mail && c?.by === user.id && c.action !== 'confirmDraft') throw new Error(`Your own request is approved in the e-mail sent to ${approvalMails(s).map(maskEmail).join(', ')}`);
          made.push(...decideOne(s, { id, approve: !!body.approve, comment: String(body.comment || '') }, user).made);
          results.push({ id, ok: true });
        } catch (e) {
          results.push({ id, ok: false, error: e.message });
        }
      }
      return { results };
    }).catch(async (e) => {
      await copies?.undo(e.message);
      throw e;
    });
    if (made.length) later(wa.onSaved(r, made), '[whatsapp]');
    return answer;
  }],
  // Settings → Reset all demo data: owner, e-mailed code and the word RESET. A backup is made and opened again first.
  ['POST', '/reset', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the super admin can do this');
    if (String(body.confirm || '').trim() !== 'RESET') throw httpError(400, 'Type RESET to confirm');
    if (isLive((await r.meta())?.settings)) throw httpError(409, '“Live” is on: this is the real book, it cannot be reset. Delete or cancel single records instead');
    await checkCode(r, user, body, 'reset');
    return resetDemo(r, user, { confirm: 'RESET', keep: (Array.isArray(body.keep) ? body.keep : []).filter((k) => ['contacts', 'staff'].includes(k)) });
  }],
  // The links in the approval e-mail. Opening the page changes nothing; the button on it does.
  ['GET', '/decide/:token', async ({ req, params }) => decidePage(await repo(), params.token, new URL(req.url, 'http://local').searchParams.get('a') || '')],
  ['POST', '/decide/:token', async ({ params, body }) => {
    const r = await repo();
    return decideByMail(r, params.token, body || {}, (made) => made?.length && later(wa.onSaved(r, made), '[whatsapp]'), (state, list, user) => copiesFor(r, state, list, user));
  }],
  // Check in / check out: the time is the server's.
  ['POST', '/attendance', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!user.staffId) throw httpError(400, 'Your login is not linked to a staff member. Ask Hawas (Users & roles)');
    if (!['in', 'out'].includes(body.action)) throw httpError(400, 'Check in or check out?');
    return r.mutate(user.name, (s) => {
      try {
        return { record: markAttendance(s, { staff: user.staffId, action: body.action }) };
      } catch (e) {
        throw httpError(409, e.message);
      }
    });
  }],
  // The opening position after it was marked "Final": owner, with the code from the e-mail, and every change in the log.
  ['POST', '/opening', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the super admin can change the final opening position');
    const args = { date: String(body.date || ''), rows: Array.isArray(body.rows) ? body.rows : [], approved: true };
    const { state } = await r.loadState();
    try {
      applyOpening(structuredClone(state), args, user);
    } catch (e) {
      throw httpError(400, e.message);
    }
    if (String(body.reason || '').trim().length < 4) throw httpError(400, 'Write a reason (at least 4 letters)');
    await checkCode(r, user, body, 'opening');
    return r.mutate(user.name, (s) => {
      const before = createEngine(s).totalProfit().opening;
      applyOpening(s, args, user);
      const after = createEngine(s).totalProfit().opening;
      s.audit.unshift(logLine(user, 'Changed the final opening position', args.date, `${String(body.reason).trim()} · left after all this: ₹${Math.round(before).toLocaleString('en-IN')} → ₹${Math.round(after).toLocaleString('en-IN')} · ${args.rows.length} rows · invested ₹${Math.round(openingTotals(args.rows).invested).toLocaleString('en-IN')} · e-mail code checked`));
      return { before, after };
    });
  }],
  // "Live" on: full backup first, then the rules start and the opening position is final. Off: owner with the e-mailed code.
  ['POST', '/live', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the super admin can switch “Live” on or off');
    if (!body.on) {
      await checkCode(r, user, body, 'live');
      return r.mutate(user.name, (s) => {
        s.settings.live = { on: false, at: new Date().toISOString(), by: user.name };
        s.audit.unshift(logLine(user, 'Switched “Live” off', '', String(body.reason || '').trim()));
        return { on: false };
      });
    }
    const { state } = await r.loadState();
    if (isLive(state.settings)) throw httpError(409, '“Live” is on already');
    const t = createEngine(state).totalProfit();
    if (Math.abs(t.difference) > 1) throw httpError(409, `The two ways of counting the total profit differ by ₹${t.difference}. Find the wrong entry first (Profit → Total profit till today)`);
    const backup = await runBackup(r, 'golive', { by: user.name });
    if (!backup.ok) throw httpError(502, `The backup before the start failed, so nothing was switched on: ${backup.error}`);
    return r.mutate(user.name, (s) => {
      const at = new Date().toISOString();
      s.settings.live = { on: true, at, by: user.name, backup: backup.files.map((f) => f.name).join(', ') };
      s.settings.openingFinal ||= { at, by: user.name };
      delete s.settings.importUntil;
      s.audit.unshift(logLine(user, 'Switched “Live” on', '', `Backup in Google Drive first: ${backup.files.map((f) => f.name).join(', ')} · total profit ₹${Math.round(t.profit).toLocaleString('en-IN')}`));
      return { on: true, backup };
    });
  }],
  // ---- the daily price list as a Google Sheet (server/pricesheet.js) ----
  ['GET', '/prices/sheet', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can use the price sheet');
    return sheetStatus(r);
  }],
  ['POST', '/prices/sheet', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only Hawas can use the price sheet');
    if (body.do === 'create') return makePriceSheet(r, user);
    if (body.do === 'unlink') return unlinkPriceSheet(r, user);
    return syncPrices(r, { choose: body.choose || {}, force: true, by: user.name });
  }],
  // ---- monthly reports ----
  ['GET', '/reports', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'reports')) throw httpError(403, 'Your role cannot open the reports');
    return listReports(r);
  }],
  ['POST', '/reports', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only Hawas or Rifan can save the monthly report');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || ''))) throw httpError(400, 'Choose the month');
    const entry = await saveMonthReport(r, body.period, { by: user.name, url: `${originOf(req)}/reports?f=saved` });
    if (!entry.ok) throw httpError(502, `Report not saved – try again. ${entry.error}`);
    await r.log(user, 'Saved the monthly report', entry.period, entry.files.map((f) => f.name).join(', '));
    return { entry };
  }],
  ['POST', '/reports/file', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user) && user.role !== 'accountant') throw httpError(403, 'Your role cannot download the month report');
    const D = /^\d{4}-\d{2}-\d{2}$/;
    const when = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || '')) ? body.period : D.test(body.from || '') && D.test(body.to || '') && body.from <= body.to ? { from: body.from, to: body.to } : null;
    if (!when) throw httpError(400, 'Choose the month or the days');
    const { state } = await r.loadState();
    // the staff profit is for Hawas, and for the partners only when he allows it
    const hidden = user.role === 'owner' || (user.role === 'admin' && state.settings.staffProfitPartners) ? [] : ['staff'];
    if (user.role !== 'owner') hidden.push('capital'); // partners and investors
    const wanted = (Array.isArray(body.only) && body.only.length ? body.only.map(String) : chosenReports(state.settings)).filter((id) => !hidden.includes(id));
    if (!wanted.length) throw httpError(403, 'Only Hawas can open this report');
    const rep = await makeReport(user.role === 'owner' ? state : redactFor(state, user), when, wanted);
    const pdf = body.kind === 'pdf';
    return { file: { name: `MARCX ${rep.name.replace(/[^\w .-]+/g, '-')}.${pdf ? 'pdf' : 'xlsx'}`, mime: pdf ? 'application/pdf' : XLSX, buffer: await (pdf ? rep.pdf() : rep.xlsx()) } };
  }],
  // Another answer to "What is this?" for a saved file.
  ['POST', '/documents/:id/type', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const d = (state.docs || []).find((x) => x.id === params.id && x.status !== 'removed');
    if (!d || !visibleDocs(state, user).some((x) => x.id === d.id) || !canUseDeal(state, user, { ...d, contact: docParty(state, d) })) throw httpError(404, 'File not found or not yours to change');
    if (isKycType(d.type) && !canOpenKyc(user)) throw httpError(403, 'Only the owner, an admin or the CA can change ID files');
    if (isKycType(body.type) && user.role === 'billing') throw httpError(403, 'Your role cannot add seller ID');
    if (AADHAAR_TYPES.includes(body.type) && !d.masked && !body.file?.masked) throw httpError(400, 'Cover the first 8 digits and the QR code first');
    const old = d.fileId;
    const saved = await r.mutate(user.name, (s) => {
      changeDocType(s, { id: d.id, type: body.type, typeName: body.typeName, file: body.file?.id ? body.file : null }, user);
      const now = s.docs.find((x) => x.id === d.id);
      const h = now.typeHistory.at(-1);
      s.audit.unshift(logLine(user, 'Changed the type of a file', now.pb || now.sale || now.rcpt || '', `${h.from} → ${h.to}`));
      return now;
    });
    const { state: after } = await r.loadState();
    if (saved.fileId === old) await placeAgain(r, after, saved).catch((e) => console.error('[move]', e.message));
    else await r.storage.trash(old).catch((e) => console.error('[bin]', e.message)); // the uncovered photo must not stay
    return { ok: true };
  }],

  // A file gets another name, or a better photo in its place (delete: POST /remove with the e-mailed code).
  ['POST', '/documents/:id/edit', async ({ req, params, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const d = (state.docs || []).find((x) => x.id === params.id && x.status !== 'removed');
    if (!d || !visibleDocs(state, user).some((x) => x.id === d.id) || !canUseDeal(state, user, { ...d, contact: docParty(state, d) })) throw httpError(404, 'File not found or not yours to change');
    if (isKycType(d.type) && !canOpenKyc(user)) throw httpError(403, 'Only the owner, an admin or the CA can change ID files');
    let drop = '';
    try {
      await r.mutate(user.name, (s) => {
        const deal = d.pb || d.sale || d.rcpt || '';
        if (body.title !== undefined) {
          const n = renameDocument(s, { id: d.id, title: body.title });
          s.audit.unshift(logLine(user, 'Renamed a file', deal, `${n.was} → ${n.now}`));
        }
        if (body.file?.id) {
          drop = replaceDocument(s, { id: d.id, file: body.file }, user).drop;
          s.audit.unshift(logLine(user, 'Replaced a file', deal, docLabel(d)));
        }
      });
    } catch (e) {
      throw e.status ? e : httpError(400, e.message);
    }
    if (drop) await r.storage.trash(drop).catch((e) => console.error('[bin]', e.message)); // the uncovered photo must not stay
    return { ok: true };
  }],

  // ---- storage meter and backups ----
  ['GET', '/system', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!['owner', 'admin', 'accountant'].includes(user.role)) return { alerts: [] };
    // The night job missed or failed: the month's report is made now, while the app is open.
    if (isAdmin(user)) later(reportIfDue(r, { url: `${originOf(req)}/reports?f=saved` }), '[report]');
    return systemAlerts(r);
  }],
  ['GET', '/storage', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!['owner', 'admin', 'accountant'].includes(user.role)) throw httpError(403, 'Not allowed');
    return { ...(await storageStatus(r, { fresh: true })), arrange: await arrangeStatus(r) };
  }],
  // Puts older files into the month folders now; the page calls it again until nothing is left.
  ['POST', '/storage/arrange', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner or admin can do this');
    const out = await arrange(r, { budgetMs: 35_000 });
    if (out.moved || out.made) await r.log(user, 'Arranged older files in Drive', '', `${out.moved} moved · ${out.made} made · ${out.left} left`);
    return out;
  }],
  ['GET', '/backups', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner or admin can see the backups');
    return listBackups(r);
  }],
  ['POST', '/backups', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const kind = body.kind === 'monthly' ? 'monthly' : 'daily';
    // Closing a month makes its backup too, and the CA may close a month.
    if (!can(user, 'settings', 'full') && !(kind === 'monthly' && user.role === 'accountant')) throw httpError(403, 'Only an owner or admin can make a backup');
    if (kind === 'monthly' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || ''))) throw httpError(400, 'Choose the month');
    const entry = await runBackup(r, kind, { period: body.period, by: user.name });
    if (!entry.ok) throw httpError(502, `Backup failed: ${entry.error}`);
    if (kind === 'monthly') {
      const { state } = await r.loadState();
      await writeRegisters(r, state, body.period).catch((e) => console.error('[registers]', e.message));
    }
    await r.log(user, 'Made a backup', entry.period, `${kind} · ${entry.files.map((f) => f.name).join(', ')}`);
    return { entry };
  }],
  ['GET', '/backups/:id/file', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner or admin can download a backup');
    const name = new URL(req.url, 'http://local').searchParams.get('name') || '';
    const f = await downloadBackup(r, params.id, name);
    await r.log(user, 'Downloaded a backup', f.name);
    return { file: f };
  }],
  ['POST', '/backups/:id/test', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner or admin can test a backup');
    const result = await restoreTest(r, params.id, user.name);
    await r.log(user, 'Tested a backup', result.backup, result.ok ? 'OK' : 'Problem found');
    return result;
  }],
  // Called by Vercel every night (vercel.json → crons). Doing it twice changes nothing.
  ['GET', '/cron/daily', async ({ req }) => {
    if (!process.env.CRON_SECRET || !safeEqual(String(req.headers.authorization || ''), `Bearer ${process.env.CRON_SECRET}`)) throw httpError(401, 'Not allowed');
    const r = await repo();
    if (!(await r.meta())) return { skipped: 'not set up' };
    const done = await dailyJob(r, { url: `${originOf(req)}/reports?f=saved` });
    return done;
  }],

  // View-only, expiring link for a dealer: bill / warranty / product photos only — never the seller's ID.
  ['POST', '/documents/share', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const mine = visibleDocs(state, user);
    const ids = (body.docs || []).map(String);
    const docs = ids.map((id) => mine.find((d) => d.id === id)).filter(Boolean);
    if (!docs.length || docs.length !== ids.length) throw httpError(403, 'Some files are not yours to share');
    if (docs.some((d) => !SHAREABLE_DOCS.includes(d.type))) throw httpError(403, "Seller ID and other private files are never shared");
    const days = Math.min(Math.max(+body.days || 7, 1), 30);
    const token = signData({ typ: 'share', d: docs.map((d) => d.id), by: user.id }, days * 864e5);
    return { url: `${originOf(req)}/api/share/${token}`, expires: new Date(Date.now() + days * 864e5).toISOString() };
  }],
  ['GET', '/share/:token', async ({ params }) => {
    const t = readData(params.token);
    const page = (body) => ({ html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Documents</title><style>body{margin:0;background:#f3f5fb;font:15px system-ui,sans-serif;color:#141a33}main{max-width:760px;margin:auto;padding:20px}h1{font-size:19px}figure{background:#fff;border-radius:16px;padding:12px;margin:0 0 14px;box-shadow:0 8px 30px -18px #1e3a8a66}img{width:100%;border-radius:10px;-webkit-user-drag:none}figcaption{font-size:13px;color:#596180;margin-top:8px}a{color:#1e3a8a;font-weight:700}</style></head><body><main>${body}</main></body></html>` });
    if (!t || t.typ !== 'share') return { ...page('<h1>This link has expired</h1><p>Ask the shop to send a new one.</p>'), status: 410 };
    const r = await repo();
    const { state } = await r.loadState();
    const docs = t.d.map((id) => (state.docs || []).find((d) => d.id === id && d.status !== 'removed')).filter((d) => d && SHAREABLE_DOCS.includes(d.type));
    const unitName = (d) => {
      const u = (state.units || []).find((x) => x.id === d.unit) || (state.units || []).find((x) => (state.purchases || []).find((p) => p.id === d.pb)?.lines?.[0] === x.id);
      return u ? `${u.brand} ${u.model} · ${u.serial}` : '';
    };
    const label = { bill: 'Original purchase bill', warranty: 'Warranty card', photo: 'Product photo', box: 'Box / serial sticker' };
    const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const figs = docs
      .map((d) => {
        const src = `/api/share/${params.token}/f/${encodeURIComponent(d.id)}`;
        const cap = `${label[d.type]}${unitName(d) ? ` · ${esc(unitName(d))}` : ''}${d.original?.shop ? ` · ${esc(d.original.shop)}` : ''}${d.original?.billNo ? ` · bill ${esc(d.original.billNo)}` : ''}${d.original?.billDate ? ` · ${esc(d.original.billDate)}` : ''}${d.original?.warrantyTill ? ` · warranty till ${esc(d.original.warrantyTill)}` : ''}`;
        return d.mime === 'application/pdf' ? `<figure><a href="${src}" target="_blank">Open PDF</a><figcaption>${cap}</figcaption></figure>` : `<figure><img src="${src}" alt=""><figcaption>${cap}</figcaption></figure>`;
      })
      .join('');
    return page(`<h1>${esc(state.settings?.brand || state.settings?.company || 'Documents')}</h1><p>View-only documents. This link expires on ${new Date(t.exp).toLocaleDateString('en-IN')}.</p>${figs || '<p>No files.</p>'}`);
  }],
  ['GET', '/share/:token/f/:doc', async ({ params }) => {
    const t = readData(params.token);
    if (!t || t.typ !== 'share' || !t.d.includes(params.doc)) throw httpError(410, 'Link expired');
    const r = await repo();
    const { state } = await r.loadState();
    const d = (state.docs || []).find((x) => x.id === params.doc && x.status !== 'removed');
    if (!d || !SHAREABLE_DOCS.includes(d.type)) throw httpError(404, 'Not found');
    const f = await r.storage.readById(d.fileId);
    if (!f) throw httpError(404, 'File missing');
    return { inline: { buffer: f.buffer, mime: f.mimeType || d.mime } };
  }],
  ['POST', '/exports', async ({ req, body }) => {
    const r = await repo();
    await currentUser(req, r);
    const name = String(body.name || 'export.csv').replace(/[\\/]/g, '_').slice(0, 120);
    const content = String(body.content || '');
    if (content.length > MAX_BODY) throw httpError(413, 'Export is too large');
    const saved = await r.storage.saveFile('export', name, content, body.mime || 'text/csv');
    return { saved };
  }],
];

routes.push(
  ...mcpRoutes({
    repo,
    checkLogin,
    spendChallenge,
    currentUserFromToken: async (req) => currentUser(req, await repo(), { ai: true }),
    endedBefore,
    httpError,
  })
);

const compiled = routes.map(([method, pattern, fn]) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}/?$`);
  return { method, re, keys, fn };
});

/** Resolves the API sub-path from either /api/<path> or a rewrite's ?__path=<path>. */
function apiPath(req) {
  const url = new URL(req.url, 'http://local');
  const rewritten = url.searchParams.get('__path');
  if (rewritten !== null) return `/${rewritten.replace(/^\/+/, '')}`;
  return url.pathname.replace(/^\/api/, '') || '/';
}

export async function handle(req, res) {
  try {
    refreshToday();
    const path = apiPath(req);
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method === 'OPTIONS') return send(res, 204, {});
    let matchedPath = false;
    for (const route of compiled) {
      const m = path.match(route.re);
      if (!m) continue;
      matchedPath = true;
      if (route.method !== method) continue;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await readBody(req) : {};
      const out = await route.fn({ req, params, body });
      if (out && out.file) {
        res.statusCode = 200;
        res.setHeader('Content-Type', out.file.mime);
        res.setHeader('Content-Disposition', `attachment; filename="${out.file.name}"`);
        res.setHeader('Cache-Control', 'no-store');
        return sendBytes(res, out.file.buffer);
      }
      if (out && out.inline) {
        res.statusCode = 200;
        res.setHeader('Content-Type', out.inline.mime);
        res.setHeader('Cache-Control', 'private, max-age=3600');
        return sendBytes(res, out.inline.buffer);
      }
      if (out && out.redirect) {
        res.statusCode = 302;
        res.setHeader('Location', out.redirect);
        res.setHeader('Cache-Control', 'no-store');
        return res.end();
      }
      if (out && out.html) {
        res.statusCode = out.status || 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Frame-Options', 'DENY');
        return res.end(out.html);
      }
      if (out && out.headers) for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
      if (out && out.status === 202 && out.body === null) {
        res.statusCode = 202;
        return res.end();
      }
      if (out && out.status && 'body' in out) return send(res, out.status, out.body);
      return send(res, 200, out);
    }
    throw httpError(matchedPath ? 405 : 404, matchedPath ? 'Method not allowed' : `No API route ${path}`);
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500 && e.code !== 'busy') console.error('[api]', e);
    send(res, status, { error: e.message || 'Server error', ...(e.code ? { code: e.code } : {}) });
  }
}
