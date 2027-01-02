// HTTP API for MARCX ERP. One handler serves every /api/* route (Vercel function and local dev server).
import crypto from 'node:crypto';
import { issueToken, keepPassword, safeEqual } from './auth.js';
import { EMAIL_RE, IDLE_MS, checkCode, checkLogin, codeTo, createChallenge, currentUser, endedBefore, keepAlive, loginRoutes, sendCode, spendChallenge } from './logins.js';
import { config } from './config.js';
import { googleCreds, resolveStorageMode } from './credentials.js';
import { postToken, resetAccessToken } from './google.js';
import { readVault, vaultKind, writeVault } from './vault.js';
import { waitUntil } from '@vercel/functions';
import { EXCEL_NAME, buildWorkbook } from './excel.js';
import { codeMail, companyMail, mailAvailable, maskEmail, sendMail } from './mail.js';
import { Repo, sanitize } from './repo.js';
import { getStorage, resetStorage } from './storage.js';
import { can, canAdd, isAdmin, isPartner, ownWorkOnly, seesDues, seesPast } from '../src/lib/access.js';
import { pfState } from '../src/lib/holds.js';
import { markSent } from '../src/lib/proforma.js';
import { createEmptyData } from '../src/lib/setup.js';
import { BUILD } from '../src/lib/build.js';
import { DATA_VERSION, migrate } from '../src/lib/migrate.js';
import { makeClient, mcpRoutes } from './mcp.js';
import { canSeeBill, canSeePurchase, canUseDeal, publicUser, redactFor, visibleDocs } from './policy.js';
import { SHAREABLE_DOCS, changeDocType, docLabel, docParty, renameDocument, replaceDocument } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { removeMany, restoreBin } from '../src/lib/remove.js';
import { AADHAAR_TYPES, canOpenKyc, isKycType } from '../src/lib/kyc.js';
import { TODAY, addDays, fmtDate, refreshToday } from '../src/lib/format.js';
import { shortenSkus } from '../src/lib/sku.js';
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
import { startNumbers } from '../src/lib/names.js';
import { hasOldTemps, renameTemps, startBuySeries, startSaleSeries } from '../src/lib/series.js';
import { REQUESTS, deletedBy, isDelete } from '../src/lib/approvals.js';
import { changedFields } from '../src/lib/changes.js';
import { mailOn } from '../src/lib/mails.js';
import { deletedSheet, keepCopies, makeDeletedSheet } from './deleted.js';
import { advanceMail, decideByMail, decideOne, decidePage, hasPeople, mailAgain, mailPeople, mailRequests, proformaMail, salaryMail, sendLogged, staffMail } from './notify.js';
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

const siteOf = (req) => config.siteUrl || originOf(req);

function stamp(name, ext) {
  return `MARCX-${name}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`;
}

/** What a browser gets when somebody signed in. */
const session = (user, state, rev, token) => ({ token, user: publicUser(user), state: sanitize(state, user), rev });

/** The copies of everything a list of requests would delete. */
const copiesFor = (r, state, list, user) => keepCopies(r, state, user, list.map((c) => ({ items: deletedBy(c), reason: c.reason, askedBy: c.byName })));
const logLine = (user, action, ref, detail) => ({ id: `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(), user: user.name, action, ref, detail });
const removalLog = (done) => done.map((d) => `${d.ref}${d.party ? ` (${d.party})` : ''} ₹${Math.round(d.amount).toLocaleString('en-IN')} ${d.how === 'cancel' ? 'cancelled' : 'deleted'}`).join(' · ').slice(0, 1500);

const USERNAME_RE = /^[a-z0-9._-]{3,20}$/;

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
  owner.pass = keepPassword(pw);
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
  const onlyAdmins = ownWorkOnly(user) ? 'You can open the papers of your own work' : 'Only the owner and the admins can open this paper. You can open the papers of what you entered today';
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
    if (!['all', 'Cash', 'Bank', 'UPI'].includes(id)) throw httpError(404, 'Not found');
    return { name: `Money ${id === 'all' ? 'cash and bank' : id}`, buffer: await accountPdf(state, id, from, to) };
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
 * Once: one series MX for purchases and sales, short numbers for the rest (lib/names.js).
 * Bills that carry the sheet's MRC numbers: new sales go on with that series, new purchases with MX-444 …
 * Temporary serials are called TMP-26-0001 (they were MX-26-0001). Done once, it changes no bill, date or amount.
 */
const needsSeries = (state) => !state.settings?.purchaseNo || !state.settings.numbers || state.settings.staffSales !== 'never' || !state.settings.shortSkus || hasOldTemps(state) || (!state.settings?.saleNo?.prefix && !!startSaleSeries(structuredClone({ settings: state.settings, n: state.n || {}, sales: state.sales || [], purchases: state.purchases || [] })));
function beginSeries(s) {
  // Staff buy, they never sell. Logins of before may still carry the old tick for it.
  if (s.settings.staffSales !== 'never') {
    s.settings.staffSales = 'never';
    const off = (s.users || []).filter((u) => u.role === 'staff' && Array.isArray(u.adds) && u.adds.includes('sales'));
    for (const u of off) u.adds = u.adds.filter((a) => a !== 'sales');
    if (off.length) s.audit.unshift(logLine({ name: 'System' }, 'Sales switched off for staff', off.map((u) => u.username).join(', '), 'Sales are made by the owner and Admin only.'));
  }
  const next = startSaleSeries(s);
  if (next) s.audit.unshift(logLine({ name: 'System' }, 'Bill numbers go on from the sheet', next, 'The next sale bill gets this number. It can be changed in Settings before that bill is made.'));
  const buy = startBuySeries(s);
  if (buy) s.audit.unshift(logLine({ name: 'System' }, 'Purchase numbers go on from the sheet', buy, 'The next purchase bill gets this number. The owner can change it in Settings.'));
  const temps = renameTemps(s);
  const one = startNumbers(s);
  if (one) s.audit.unshift(logLine({ name: 'System' }, 'One series for all bills', one, 'Purchases and sales take the next MX number. Every item keeps the number of its purchase. Receipts are R-, payments to sellers P-, returns RET-, discounts D-, partner and investor money INV-. Old numbers stay in the book and are still found.'));
  if (!s.settings.shortSkus) {
    const done = shortenSkus(s);
    s.settings.shortSkus = { since: TODAY, till: addDays(TODAY, 90) };
    if (done.length) s.audit.unshift(logLine({ name: 'System' }, 'Short SKUs', `${done.length} items`, `${done.map((x) => `${x.old} → ${x.sku}`).join(' · ')}. Bills, stock and prices stay with the item. The old codes are accepted until ${fmtDate(s.settings.shortSkus.till)}.`));
  }
  if (temps) s.audit.unshift(logLine({ name: 'System' }, 'Temporary serial numbers renamed', 'TMP-26-…', `${temps} item(s): MX-26-0001 is called TMP-26-0001 now, the digits stay. MX- is only for purchase bills.`));
}

const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send';

/** The name of a file for the browser: letters of every language in filename*, plain ones for old programs. */
const fileHeader = (how, name) => `${how}; filename="${String(name).normalize('NFKD').replace(/[^\w .()-]+/g, '-')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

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
  ['GET', '/health', async ({ req }) => {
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
    // Which Google account and folder it is, and the backups, are for the owner, the admins and the CA. Before the set-up nobody is signed in yet.
    if (out.needsSetup === false) {
      const who = await currentUser(req, new Repo(await getStorage())).catch(() => null);
      if (!seesPast(who)) for (const k of ['googleAccount', 'googleSource', 'credentials', 'folder', 'backup', 'excel', 'sessionSecret', 'canConnect']) delete out[k];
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
    return session(user, data, meta.rev, issueToken(user, IDLE_MS / 3600_000, { sid: crypto.randomBytes(9).toString('base64url') }));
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
    return { user: publicUser(await currentUser(req, await repo())) };
  }],

  ['GET', '/data', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    let got = await r.loadState();
    if (needsSeries(got.state)) {
      // A full copy goes to Google Drive first. Without it nothing is renamed; the next time somebody opens the app it is tried again.
      const entered = got.state.purchases?.length || got.state.sales?.length;
      const copy = entered ? await runBackup(r, 'before', { why: 'new numbers and short SKUs' }) : { ok: true };
      if (copy.ok) {
        await r.mutate('System', beginSeries).catch((e) => console.error('[series]', e.message));
        got = await r.loadState();
      }
    }
    return { state: sanitize(got.state, user), rev: got.rev, updatedAt: got.updatedAt, ...(ownWorkOnly(user) ? {} : { updatedBy: got.updatedBy }) };
  }],

  ['GET', '/revision', async ({ req }) => {
    const r = await repo();
    const who = await currentUser(req, r, { full: true });
    const meta = await r.meta();
    if (meta?.settings?.priceSheet) later(kickPriceSync(r), '[prices]'); // prices changed in the Google Sheet arrive while the app is open
    return { ...keepAlive(r, req, who, later), rev: meta?.rev || 0, app: DATA_VERSION, build: BUILD, updatedAt: meta?.updatedAt || null, ...(ownWorkOnly(who.user) ? {} : { updatedBy: meta?.updatedBy || null }) };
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
    return { ...result, behind: !!result.behind || (Number.isInteger(body.baseRev) && body.baseRev < before) };
  }],
  // Purchase form of a login that sees only its own work: is this number in our list, is an ID on file, is a serial number entered already?
  // Only yes or no comes back, never a name, a bill or who entered it.
  ['POST', '/known', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!canAdd(user, 'purchases')) throw httpError(403, 'Not allowed');
    const { state } = await r.loadState();
    const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
    const k = phone.length === 10 && (state.contacts || []).find((x) => !x.deleted && String(x.phone || '').replace(/\D/g, '').slice(-10) === phone);
    const typed = (Array.isArray(body.serials) ? body.serials : []).map((x) => String(x).trim().toUpperCase()).filter(Boolean).slice(0, 60);
    const have = new Set((state.units || []).filter((u) => !['returned', 'sent_back'].includes(u.status)).map((u) => String(u.serial || '').toUpperCase()));
    return { known: !!k, id: !!k && ((state.docs || []).some((d) => d.contact === k.id && d.status !== 'removed' && isKycType(d.type)) || false), taken: typed.filter((x) => have.has(x)) };
  }],
  // A staff member corrects his own purchase bill, with a reason. After “Live” it is a request like everybody else's.
  ['POST', '/own/change', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    const action = String(body.action || '');
    if (!ownWorkOnly(user) || !['editPurchase', 'addSerial'].includes(action)) throw httpError(403, 'Not allowed');
    const args = structuredClone(body.args || {});
    if (String(args.reason || '').trim().length < 4) throw httpError(400, 'Write the reason for the change (at least 4 letters)');
    delete args.staff; // “Bought by” stays
    return r.mutate(user.name, (s) => {
      if (isLive(s.settings)) throw httpError(409, 'A saved bill is changed only after an approval. Send it as a request');
      const pb = action === 'editPurchase' ? String(args.id || '') : (s.units || []).find((u) => u.id === args.unit)?.pb;
      if (!pb || !canSeeBill(s, user, 'purchases', pb)) throw httpError(403, 'This is not one of your own purchases');
      const was = structuredClone(s);
      try {
        REQUESTS[action].run(s, { ...args, approvedBy: user.name });
      } catch (e) {
        throw e.status ? e : httpError(400, e.message);
      }
      const line = logLine(user, action === 'editPurchase' ? 'Corrected an own purchase bill' : 'Added a serial number', pb, String(args.reason).trim());
      s.audit.unshift({ ...line, ...changedFields(was, s) });
      return { ok: true };
    });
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
    if (!isAdmin(user)) throw httpError(403, 'Only the owner or an admin can read the sheet');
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
    if (user.role === 'investor' || (isPartner(user) && !['expenses', 'receipts', 'payments'].some((a) => canAdd(user, a)))) throw httpError(403, 'Not allowed');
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
    if ((await currentUser(req, r)).role !== 'owner') throw httpError(403, 'Only the owner can see the WhatsApp settings');
    await wa.refresh(r).catch((e) => console.error('[whatsapp]', e.message));
    return wa.status(r, originOf(req));
  }],
  ['POST', '/whatsapp', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can change the WhatsApp settings');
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
    return { file: { name: `${out.name}.pdf`, mime: 'application/pdf', buffer: out.buffer } };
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
    return { inline: { name: `${out.name}.pdf`, buffer: out.buffer, mime: 'application/pdf' } };
  }],

  // Once, by the super admin: trial entries go to the archive, the real book starts empty (server/start.js).
  ['POST', '/start', async ({ req, body }) => {
    const r = await repo();
    return startReal(r, await currentUser(req, r), body);
  }],

  // ---- delete and cancel, recycle bin, approvals of deletions, reset (src/lib/remove.js) ----
  ['POST', '/codes', async ({ req, body }) => {
    const r = await repo();
    return sendCode(r, await currentUser(req, r), String(body.purpose || ''), later);
  }],
  ['POST', '/remove', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can delete. Use “Ask to delete”');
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
    const quiet = new Set((Array.isArray(body.quiet) ? body.quiet : []).map(String)); // "Do not send this time"
    const done = await r.mutate(user.name, (s) => {
      for (const x of [...(s.capital || []), ...(s.expenses || [])]) if (quiet.has(x.id) && x.who) x.noMail = true;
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
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can open this');
    return deletedSheet(r);
  }],
  ['POST', '/deleted-sheet', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can do this');
    return makeDeletedSheet(r, (await r.loadState()).state);
  }],
  // Where the e-mails come from and where the owner's codes go (Settings → E-mails).
  ['GET', '/mail-info', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can open this');
    const settings = (await r.meta())?.settings;
    return { on: await mailAvailable(), from: await companyMail(), codes: await codeTo(user, 'login', settings), deletes: await codeTo(user, 'remove', settings) };
  }],
  // The mail about an entry of a partner or investor once more: it failed, or it was left out.
  ['POST', '/mail/again', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can do this');
    const done = await mailAgain(r, String(body.id || ''));
    if (!done.ok) throw httpError(502, `The e-mail could not be sent: ${done.error}`);
    return { sentTo: maskEmail(done.to) };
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
  // The proforma as a PDF to the customer. Whoever may open it may send it.
  ['POST', '/mail/proforma', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!canAdd(user, 'sales')) throw httpError(403, 'Your role cannot send this');
    const to = String(body.to || '').trim();
    if (!EMAIL_RE.test(to)) throw httpError(400, 'Enter a valid e-mail address');
    if (!(await mailAvailable())) throw httpError(503, 'E-mail is off. Turn it on in Settings, then try again.');
    const { state } = await r.loadState();
    if (!mailOn(state.settings, 'proforma')) throw httpError(409, 'This e-mail is switched off in Settings → E-mails');
    const id = String(body.id || '');
    const pdf = await makePdf(state, user, 'proforma', id, '', '');
    const pf = (state.proformas || []).find((x) => x.id === id);
    const m = proformaMail(state, pf, to, pdf.buffer);
    if (!(await sendLogged(r, [m]))) throw httpError(502, 'The e-mail could not be sent. The reason is in Settings → E-mails');
    await r.mutate(user.name, (s) => {
      const p = s.proformas.find((x) => x.id === id);
      if (p && !['converted', 'cancelled'].includes(pfState(p))) markSent(s, { id, how: 'E-mail' });
      s.audit.unshift(logLine(user, 'Sent proforma', id, `E-mail to ${maskEmail(to)}`));
    });
    return { sentTo: maskEmail(to) };
  }],
  ['POST', '/bin/:id/restore', async ({ req, params }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only the owner or an admin can restore');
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
    if (!isAdmin(user)) throw httpError(403, 'Only the owner or an admin can approve');
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 100);
    if (!ids.length) throw httpError(400, 'Choose a request');
    const mail = (await mailAvailable()) && mailOn((await r.meta())?.settings, 'approval');
    const made = [];
    // Requests to delete: the owner alone, and the copies are written first.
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
            if (user.role !== 'owner') throw new Error('Only the owner can approve a delete');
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
    if (!user.staffId) throw httpError(400, 'Your login is not linked to a staff member. Ask the owner (Users & roles)');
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
    await checkCode(r, user, body, 'live', { soft: true });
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
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can use the price sheet');
    return sheetStatus(r);
  }],
  ['POST', '/prices/sheet', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (user.role !== 'owner') throw httpError(403, 'Only the owner can use the price sheet');
    if (body.do === 'create') return makePriceSheet(r, user);
    if (body.do === 'unlink') return unlinkPriceSheet(r, user);
    return syncPrices(r, { choose: body.choose || {}, force: true, by: user.name });
  }],
  // ---- monthly reports ----
  ['GET', '/reports', async ({ req }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    // the saved files hold the salaries too
    if (!can(user, 'reports') || isPartner(user)) throw httpError(403, 'Your role cannot open the saved reports');
    return listReports(r);
  }],
  ['POST', '/reports', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user)) throw httpError(403, 'Only the owner or an admin can save the monthly report');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || ''))) throw httpError(400, 'Choose the month');
    const entry = await saveMonthReport(r, body.period, { by: user.name, url: `${originOf(req)}/reports?f=saved` });
    if (!entry.ok) throw httpError(502, `Report not saved – try again. ${entry.error}`);
    await r.log(user, 'Saved the monthly report', entry.period, entry.files.map((f) => f.name).join(', '));
    return { entry };
  }],
  ['POST', '/reports/file', async ({ req, body }) => {
    const r = await repo();
    const user = await currentUser(req, r);
    if (!isAdmin(user) && !isPartner(user) && user.role !== 'accountant') throw httpError(403, 'Your role cannot download the month report');
    const D = /^\d{4}-\d{2}-\d{2}$/;
    const when = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || '')) ? body.period : D.test(body.from || '') && D.test(body.to || '') && body.from <= body.to ? { from: body.from, to: body.to } : null;
    if (!when) throw httpError(400, 'Choose the month or the days');
    const { state } = await r.loadState();
    // the staff profit is for the owner, and for the partners only when he allows it
    const hidden = user.role === 'owner' || (user.role === 'admin' && state.settings.staffProfitPartners) ? [] : ['staff'];
    if (user.role !== 'owner' && !isPartner(user)) hidden.push('capital'); // partners and investors
    if (isPartner(user)) hidden.push('payroll');
    const wanted = (Array.isArray(body.only) && body.only.length ? body.only.map(String) : chosenReports(state.settings)).filter((id) => !hidden.includes(id));
    if (!wanted.length) throw httpError(403, 'Only the owner can open this report');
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
    if (isPartner(user)) throw httpError(403, 'Your login is view only');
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
    if (isPartner(user)) throw httpError(403, 'Your login is view only');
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
    const kind = ['monthly', 'before'].includes(body.kind) ? body.kind : 'daily';
    // Closing a month makes its backup too, and the CA may close a month.
    if (!can(user, 'settings', 'full') && !(kind !== 'daily' && user.role === 'accountant')) throw httpError(403, 'Only an owner or admin can make a backup');
    if (kind === 'monthly' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.period || ''))) throw httpError(400, 'Choose the month');
    const why = kind === 'before' ? String(body.why || 'a big change').slice(0, 60) : '';
    const entry = await runBackup(r, kind, { period: body.period, by: user.name, why });
    if (!entry.ok) throw httpError(502, kind === 'before' ? `The backup before it failed, so nothing was changed. ${entry.error}` : `Backup failed: ${entry.error}`);
    if (kind === 'monthly') {
      const { state } = await r.loadState();
      await writeRegisters(r, state, body.period).catch((e) => console.error('[registers]', e.message));
    }
    await r.log(user, 'Made a backup', entry.period, `${why ? `before “${why}”` : kind} · ${entry.files.map((f) => f.name).join(', ')}`);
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
    if (isPartner(user)) throw httpError(403, 'Your login is view only');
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
  ...loginRoutes({ repo, session, siteOf, later }),
  ...mcpRoutes({
    repo,
    checkLogin: async (r, login, password) => checkLogin(r, login, password, later),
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
        res.setHeader('Content-Disposition', fileHeader('attachment', out.file.name));
        res.setHeader('Cache-Control', 'no-store');
        return sendBytes(res, out.file.buffer);
      }
      if (out && out.inline) {
        res.statusCode = 200;
        res.setHeader('Content-Type', out.inline.mime);
        if (out.inline.name) res.setHeader('Content-Disposition', fileHeader('inline', out.inline.name));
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
