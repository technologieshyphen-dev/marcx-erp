// Automatic WhatsApp messages through the WhatsApp Business Platform (Meta Cloud API) of the owner's own account.
//   · the access token is kept only in the encrypted vault (server/vault.js), never in the book
//   · nothing is sent before the account is connected, the text is approved by WhatsApp and its switch is on
//   · every message is written to the log ("waLog"): to whom, when, sent / delivered / read / failed
import crypto from 'node:crypto';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, daysBetween, fmtDate, indiaDate, inr } from '../src/lib/format.js';
import { shownIn } from '../src/lib/names.js';
import { billName, buyName } from '../src/lib/series.js';
import { WA_EXAMPLE, WA_KEYS, WA_TEMPLATES, waCompile, waFill, waNumber, waOn, waProblem, waState, waText, waValue } from '../src/lib/whatsapp.js';
import { config } from './config.js';
import { invoicePdf, voucherPdf } from './pdf.js';
import { readVault, vaultKind, writeVault } from './vault.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const KEEP = 2000;
const LANG = 'en';
const line = (user, action, ref, detail) => ({ id: `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(), user: user?.name || 'System', action, ref, detail });

async function graph(path, token, { method = 'GET', json, form, headers = {}, raw } = {}) {
  const res = await fetch(`${config.graphApi}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(json ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(json) : form || raw, signal: AbortSignal.timeout(25_000) }).catch(() => {
    throw httpError(502, 'WhatsApp (Meta) did not answer. Try again');
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = body.error || {};
    throw Object.assign(httpError(res.status === 401 || e.code === 190 ? 400 : 502, e.code === 190 ? 'The access token is wrong or has expired. Make a permanent one (System user) and connect again' : `WhatsApp: ${e.error_user_msg || e.error_data?.details || e.message || `error ${res.status}`}`), { meta: e.code });
  }
  return body;
}
const conn = async () => (await readVault())?.wa || null;

// ---- connect ------------------------------------------------------------------------------------------------------------
export async function connect(r, user, body, origin) {
  if (!vaultKind()) throw httpError(503, 'There is no safe place to keep the access token on this server');
  const phoneId = String(body.phoneId || '').trim();
  const wabaId = String(body.wabaId || '').trim();
  const token = String(body.token || '').trim();
  if (!/^\d{6,20}$/.test(phoneId)) throw httpError(400, 'The phone number ID has only digits (WhatsApp Manager → API setup)');
  if (!/^\d{6,20}$/.test(wabaId)) throw httpError(400, 'The WhatsApp Business account ID has only digits');
  if (token.length < 40) throw httpError(400, 'The access token looks too short');
  const me = await graph(`${phoneId}?fields=display_phone_number,verified_name,quality_rating`, token);
  const mine = await graph(`${wabaId}/phone_numbers?fields=id&limit=100`, token);
  if (!(mine.data || []).some((p) => p.id === phoneId)) throw httpError(400, 'This phone number does not belong to that WhatsApp Business account. Check both IDs');
  await graph(`${wabaId}/subscribed_apps`, token, { method: 'POST' }).catch((e) => console.error('[whatsapp] subscribe', e.message));
  const app = await graph('app?fields=id', token).catch(() => null);
  const vault = (await readVault()) || {};
  const hook = vault.wa?.hook || crypto.randomBytes(24).toString('base64url');
  const verify = vault.wa?.verify || crypto.randomBytes(9).toString('base64url');
  await writeVault({ ...vault, wa: { phoneId, wabaId, token, appId: app?.id || '', hook, verify, at: new Date().toISOString() } });
  await r.mutate(user.name, (s) => {
    s.settings.whatsapp = { ...(s.settings.whatsapp || {}), connected: { phone: me.display_phone_number || '', name: me.verified_name || '', at: new Date().toISOString(), by: user.name } };
    s.audit.unshift(line(user, 'Connected WhatsApp Business', me.display_phone_number || '', me.verified_name || ''));
  });
  await refresh(r).catch((e) => console.error('[whatsapp] templates', e.message));
  return status(r, origin);
}
export async function disconnect(r, user) {
  const vault = (await readVault()) || {};
  if (vault.wa) {
    delete vault.wa;
    await writeVault(vault);
  }
  await r.mutate(user.name, (s) => {
    if (s.settings.whatsapp) delete s.settings.whatsapp.connected;
    s.audit.unshift(line(user, 'Disconnected WhatsApp Business', '', 'The button “WhatsApp” on bills works as before'));
  });
}
/** What the settings page shows. The token itself is never sent to a browser. */
export async function status(r, origin) {
  const c = await conn();
  const s = (await r.meta())?.settings || {};
  return { ready: !!vaultKind(), connected: c ? s.whatsapp?.connected || { phone: '', name: '' } : null, texts: s.whatsapp?.texts || {}, ...(c ? { webhook: `${origin}/api/whatsapp/hook/${c.hook}`, verify: c.verify } : {}) };
}

// ---- texts --------------------------------------------------------------------------------------------------------------
/** Saves a text, its switch, or the reminder rule. A changed text has to be approved again. */
export async function saveText(r, user, { key, text, on, reminder, reportTo }) {
  await r.mutate(user.name, (s) => {
    const w = (s.settings.whatsapp ||= {});
    if (reminder) w.reminder = { every: Math.min(60, Math.max(2, +reminder.every || 7)), after: Math.min(120, Math.max(0, +reminder.after || 0)) };
    if (reportTo !== undefined) {
      if (reportTo && !waNumber(reportTo)) throw httpError(400, 'Mobile: 10 digits, or + country code (e.g. +966501234567)');
      w.reportTo = String(reportTo || '').trim();
    }
    if (!key) return;
    if (!WA_TEMPLATES[key]) throw httpError(400, 'Unknown message');
    const was = waState(s.settings, key);
    const next = { ...was };
    if (text !== undefined) {
      const wrong = waProblem(key, text);
      if (wrong) throw httpError(400, wrong);
      if (String(text).trim() !== waText(s.settings, key)) Object.assign(next, { text: String(text).trim(), status: '', reason: '' });
    }
    if (on !== undefined) next.on = !!on;
    (w.texts ||= {})[key] = next;
    if (next.on !== !!was.on) s.audit.unshift(line(user, next.on ? 'Switched a WhatsApp message on' : 'Switched a WhatsApp message off', WA_TEMPLATES[key].label, ''));
  });
}
/** Sends a text to WhatsApp for approval (it usually takes minutes, sometimes a day). */
export async function submitText(r, user, key) {
  const c = await conn();
  if (!c) throw httpError(409, 'Connect the WhatsApp Business account first');
  const spec = WA_TEMPLATES[key];
  if (!spec) throw httpError(400, 'Unknown message');
  const { settings } = await r.meta();
  const text = waText(settings, key);
  const wrong = waProblem(key, text);
  if (wrong) throw httpError(400, wrong);
  const v = (waState(settings, key).v || 0) + 1;
  const { body, vars } = waCompile(text);
  const name = `marcx_${key}_v${v}`;
  const components = [];
  if (spec.pdf) components.push({ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [await exampleHandle(c)] } });
  components.push({ type: 'BODY', text: body, ...(vars.length ? { example: { body_text: [vars.map((x) => waValue(WA_EXAMPLE[x]))] } } : {}) });
  const out = await graph(`${c.wabaId}/message_templates`, c.token, { method: 'POST', json: { name, language: LANG, category: 'UTILITY', components } });
  await r.mutate(user.name, (s) => {
    const w = (s.settings.whatsapp ||= {});
    (w.texts ||= {})[key] = { ...waState(s.settings, key), text, v, name, sentText: text, status: out.status || 'PENDING', reason: '', asked: new Date().toISOString() };
    s.audit.unshift(line(user, 'Sent a WhatsApp text for approval', spec.label, name));
  });
}
/** WhatsApp wants to see an example of the attached PDF once, uploaded through the app the token belongs to. */
async function exampleHandle(c) {
  if (!c.appId) throw httpError(400, 'The access token does not say which Meta app it belongs to. Make it with a System user of your app, then connect again');
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  const up = await graph(`${c.appId}/uploads?file_name=example.pdf&file_length=${pdf.length}&file_type=application/pdf`, c.token, { method: 'POST' });
  const done = await graph(up.id, c.token, { method: 'POST', raw: pdf, headers: { Authorization: `OAuth ${c.token}`, file_offset: '0', 'Content-Type': 'application/pdf' } });
  return done.h;
}
/** Asks WhatsApp which texts are approved. */
export async function refresh(r) {
  const c = await conn();
  if (!c) return;
  const { data = [] } = await graph(`${c.wabaId}/message_templates?fields=name,status,rejected_reason&limit=200`, c.token);
  const by = new Map(data.map((t) => [t.name, t]));
  const { settings } = await r.meta();
  const change = WA_KEYS.filter((k) => {
    const t = waState(settings, k);
    const now = by.get(t.name);
    return t.name && t.sentText === waText(settings, k) && now && now.status !== t.status;
  });
  if (!change.length) return;
  await r.mutate('System (WhatsApp)', (s) => {
    for (const k of change) Object.assign(s.settings.whatsapp.texts[k], { status: by.get(s.settings.whatsapp.texts[k].name).status, reason: by.get(s.settings.whatsapp.texts[k].name).rejected_reason || '' });
  });
}

// ---- sending ------------------------------------------------------------------------------------------------------------
async function writeLog(r, entries) {
  if (!entries.length) return;
  await r.mutate('System (WhatsApp)', (s) => {
    const have = new Set((s.waLog || []).map((x) => x.id));
    s.waLog = [...entries.filter((x) => !have.has(x.id)), ...(s.waLog || [])].slice(0, KEEP);
  });
}
/** list: [{ id, key, phone, name, ref, values, pdf?: { name, make() } }] → number sent */
async function sendAll(r, settings, list) {
  const c = await conn();
  if (!c) return 0;
  const done = [];
  for (const m of list) {
    const to = waNumber(m.phone);
    const t = waState(settings, m.key);
    const { vars } = waCompile(t.sentText || waText(settings, m.key));
    const entry = { id: m.id, at: new Date().toISOString(), key: m.key, to: m.phone || '', name: m.name || '', ref: m.ref || '', text: waFill(t.sentText || waText(settings, m.key), m.values), status: 'sent', error: '', wamid: '' };
    try {
      if (!to) throw new Error('No mobile number');
      const components = [];
      if (m.pdf) {
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('type', 'application/pdf');
        form.append('file', new Blob([await m.pdf.make()], { type: 'application/pdf' }), m.pdf.name);
        const media = await graph(`${c.phoneId}/media`, c.token, { method: 'POST', form });
        components.push({ type: 'header', parameters: [{ type: 'document', document: { id: media.id, filename: m.pdf.name } }] });
      }
      if (vars.length) components.push({ type: 'body', parameters: vars.map((v) => ({ type: 'text', text: waValue(m.values[v]) })) });
      const out = await graph(`${c.phoneId}/messages`, c.token, { method: 'POST', json: { messaging_product: 'whatsapp', to, type: 'template', template: { name: t.name, language: { code: LANG }, components } } });
      entry.wamid = out.messages?.[0]?.id || '';
    } catch (e) {
      Object.assign(entry, { status: 'failed', error: e.message });
      console.error('[whatsapp]', e.message);
    }
    done.push(entry);
  }
  await writeLog(r, done).catch((e) => console.error('[whatsapp log]', e.message));
  return done.filter((x) => x.status === 'sent').length;
}
const pdfName = (no) => `${String(no).replace(/[^\w.-]+/g, '-')}.pdf`;

/** The messages that belong to new entries. Only entries of today: an import of old bills must not wake up old customers. */
export function messagesFor(state, ops) {
  const s = state.settings;
  const c = createEngine(state);
  const company = s.brand || s.company;
  const names = (units) => units.map((id) => c.uname(c.U(id))).join(', ');
  const out = [];
  for (const o of ops || []) {
    if (o.op !== 'create') continue;
    const get = (list) => (state[list] || []).find((x) => x.id === o.id);
    if (o.collection === 'purchases' && waOn(s, 'voucher')) {
      const pb = get('purchases');
      if (!pb || pb.status === 'cancelled' || pb.date !== TODAY || pb.range?.status === 'pending') continue;
      const k = c.C(pb.contact);
      const no = buyName(pb);
      out.push({ id: `WA-voucher-${pb.id}`, key: 'voucher', phone: k.phone, name: k.name, ref: pb.id, values: { name: k.name, company, voucher: no, date: fmtDate(pb.date), items: names(pb.lines), amount: inr(pb.total), paid: inr(c.pbPaid(pb)), balance: inr(c.pbDue(pb)) }, pdf: { name: pdfName(no), make: () => voucherPdf(state, pb) } });
    }
    if (o.collection === 'sales' && waOn(s, 'bill')) {
      const x = get('sales');
      if (!x || x.status === 'cancelled' || x.date !== TODAY) continue;
      const k = c.C(x.contact);
      out.push({ id: `WA-bill-${x.id}`, key: 'bill', phone: k.phone, name: k.name, ref: x.id, values: { name: k.name, company, bill: billName(x), date: fmtDate(x.date), items: names(x.lines.map((l) => l.unit)), amount: inr(c.saleTotal(x)), paid: inr(c.docPaid(x.id)), balance: inr(c.saleDue(x)) }, pdf: { name: pdfName(billName(x)), make: () => invoicePdf(state, x) } });
    }
    if (o.collection === 'receipts' && waOn(s, 'payment')) {
      const x = get('receipts');
      if (!x || x.status === 'cancelled' || x.date !== TODAY) continue;
      // money taken together with a new bill is on that bill's message already
      if (waOn(s, 'bill') && (ops || []).some((q) => q.op === 'create' && q.collection === 'sales' && (state.pay || []).some((p) => p.rcpt === x.id && p.doc === q.id))) continue;
      const k = c.C(x.contact);
      out.push({ id: `WA-payment-${x.id}`, key: 'payment', phone: k.phone, name: k.name, ref: x.id, values: { name: k.name, company, receipt: shownIn(state, x.id), date: fmtDate(x.date), amount: inr(x.amount), balance: inr(c.dealerLines(x.contact).reduce((a, l) => a + l.due, 0)) } });
    }
  }
  const sent = new Set((state.waLog || []).map((x) => x.id));
  return out.filter((m) => !sent.has(m.id));
}
export async function onSaved(r, ops) {
  if (!(ops || []).some((o) => o.op === 'create' && ['purchases', 'sales', 'receipts'].includes(o.collection))) return 0;
  const { settings } = (await r.meta()) || {};
  if (!settings?.whatsapp?.connected || !WA_KEYS.some((k) => waOn(settings, k))) return 0;
  const { state } = await r.loadState();
  const list = messagesFor(state, ops);
  return list.length ? sendAll(r, settings, list) : 0;
}

/** Dealers whose payment is late, at most one reminder in `every` days. */
export function remindersFor(state, day = indiaDate()) {
  const s = state.settings;
  if (!waOn(s, 'reminder')) return [];
  const { every = 7, after = 0 } = s.whatsapp.reminder || {};
  const c = createEngine(state);
  const last = (id) => (state.waLog || []).find((x) => x.key === 'reminder' && x.who === id && x.status !== 'failed');
  return c
    .dealersOwe()
    .map((x) => {
      const limit = (x.k.days == null || x.k.days === '' ? 15 : +x.k.days) + after;
      const late = x.lines.filter((l) => l.days > limit && !l.hold);
      return { x, late, due: late.reduce((a, l) => a + l.due, 0) };
    })
    .filter(({ x, late, due }) => late.length && due >= 1 && waNumber(x.k.phone) && !(last(x.k.id) && daysBetween(indiaDate(new Date(last(x.k.id).at)), day) < every))
    .map(({ x, late, due }) => ({ id: `WA-reminder-${x.k.id}-${day}`, who: x.k.id, key: 'reminder', phone: x.k.phone, name: x.k.name, ref: late.map((l) => l.bill).slice(0, 6).join(', '), values: { name: x.k.name, company: s.brand || s.company, amount: inr(due), bills: late.map((l) => l.bill).slice(0, 6).join(', '), days: String(Math.max(...late.map((l) => l.days))) } }));
}
export async function sendReminders(r) {
  await refresh(r).catch((e) => console.error('[whatsapp]', e.message));
  const { state } = await r.loadState();
  const list = remindersFor(state);
  if (!list.length) return 0;
  const n = await sendAll(r, state.settings, list);
  // whose reminder it was, for the "not again before" rule
  await r.mutate('System (WhatsApp)', (s) => list.forEach((m) => Object.assign((s.waLog || []).find((x) => x.id === m.id) || {}, { who: m.who })));
  return n;
}
export async function sendReportNote(r, state, period, name) {
  const s = state.settings;
  if (!waOn(s, 'report')) return 0;
  const phone = s.whatsapp.reportTo || (state.users || []).find((u) => u.role === 'owner' && u.active && waNumber(u.phone))?.phone || '';
  if (!phone) return 0;
  return sendAll(r, s, [{ id: `WA-report-${period}-${Date.now().toString(36)}`, key: 'report', phone, name: 'Owner', ref: name, values: { company: s.brand || s.company, month: name, profit: inr(createEngine(state).monthPL(period).final) } }]);
}
/** "Send a test": WhatsApp's own ready text, so that it works before any own text is approved. */
export async function sendTest(r, user, phone) {
  const c = await conn();
  if (!c) throw httpError(409, 'Connect the WhatsApp Business account first');
  const to = waNumber(phone);
  if (!to) throw httpError(400, 'Mobile: 10 digits, or + country code (e.g. +966501234567)');
  const out = await graph(`${c.phoneId}/messages`, c.token, { method: 'POST', json: { messaging_product: 'whatsapp', to, type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } } });
  await writeLog(r, [{ id: `WA-test-${Date.now().toString(36)}`, at: new Date().toISOString(), key: 'test', to: phone, name: user.name, ref: 'Test', text: 'Test message', status: 'sent', error: '', wamid: out.messages?.[0]?.id || '' }]);
}

// ---- answers from WhatsApp: delivered, read, failed ----------------------------------------------------------------------
const RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };
export async function hookCheck(secret, query) {
  const c = await conn();
  if (!c || secret !== c.hook || query.get('hub.mode') !== 'subscribe' || query.get('hub.verify_token') !== c.verify) throw httpError(403, 'Not allowed');
  return query.get('hub.challenge') || '';
}
export async function hookNews(r, secret, body) {
  const c = await conn();
  if (!c || secret !== c.hook) throw httpError(403, 'Not allowed');
  const list = (body.entry || []).flatMap((e) => e.changes || []);
  const news = list.flatMap((x) => x.value?.statuses || []).filter((s) => RANK[s.status]);
  if (list.some((x) => x.field === 'message_template_status_update')) await refresh(r).catch((e) => console.error('[whatsapp]', e.message));
  if (!news.length) return;
  const known = (log) => news.some((n) => (log || []).some((x) => x.wamid === n.id));
  // the answer can be faster than our own log entry
  if (!known(await r.storage.read('waLog'))) await new Promise((ok) => setTimeout(ok, 2500));
  if (!known(await r.storage.read('waLog'))) return;
  await r.mutate('System (WhatsApp)', (s) => {
    for (const n of news) {
      const x = (s.waLog || []).find((y) => y.wamid === n.id);
      if (!x || (RANK[x.status] || 0) >= RANK[n.status]) continue;
      Object.assign(x, { status: n.status, statusAt: new Date((+n.timestamp || Date.now() / 1000) * 1000).toISOString(), ...(n.status === 'failed' ? { error: n.errors?.[0]?.error_data?.details || n.errors?.[0]?.title || 'Not delivered' } : {}) });
    }
  });
}
