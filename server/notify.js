// E-mails the server sends by itself, and the log of them (collection "mails"). All go out from the connected Google account.
//   · approval requests with Approve / Reject links
//   · to a partner or investor: money put in, taken out, commission, profit, profit share
//   · to a staff member: salary slip and advance slip, with the PDF
// Each kind has a switch (src/lib/mails.js, settings.mails).
import crypto from 'node:crypto';
import { changeLines, decideChange, isDelete } from '../src/lib/approvals.js';
import { ENTRIES } from '../src/lib/live.js';
import { CAPITAL_KINDS } from '../src/lib/capital.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays, fmtDate, fmtDateTime, inr } from '../src/lib/format.js';
import { approvalMails } from '../src/lib/live.js';
import { PAID_TO_INVESTOR, capitalMail, investorMail, mailOn } from '../src/lib/mails.js';
import { shownIn } from '../src/lib/names.js';
import { periodName } from '../src/lib/periods.js';
import { pfAdvance, pfTotal } from '../src/lib/proforma.js';
import { planRemoval } from '../src/lib/remove.js';
import { readData, signData } from './auth.js';
import { companyMail, mailAvailable, maskEmail, sendMail } from './mail.js';
import { advancePdf, payslipPdf } from './pdf.js';

export const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KEEP = 1000;

const shell = (body, company) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#12233d;max-width:560px">${body}<p style="color:#536680;font-size:13px;margin-top:22px">${esc(company)}<br>Sent by MARCX ERP</p></div>`;
const tableHtml = (rows) => `<table style="border-collapse:collapse;width:100%;margin:12px 0">${rows.map(([k, v, strong]) => `<tr><td style="padding:8px 10px;border-bottom:1px solid #dbe2ee;color:#536680">${esc(k)}</td><td style="padding:8px 10px;border-bottom:1px solid #dbe2ee;text-align:right;${strong ? 'font-weight:700' : ''}">${esc(v)}</td></tr>`).join('')}</table>`;

/** Writes e-mails into the log. The code or the link in them is never written down. */
async function writeLog(r, done) {
  if (!done.length) return;
  await r
    .mutate('System (mail)', (s) => {
      const have = new Set((s.mails || []).map((x) => x.id));
      s.mails = [...done.filter((x) => !have.has(x.id)), ...(s.mails || [])].slice(0, KEEP);
    })
    .catch((e) => console.error('[mail log]', e.message));
}
const newId = () => `ML${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
/**
 * One e-mail that somebody waits for (code, login link): it is sent now and an error is thrown; the log is written afterwards.
 * title: what the log shows, because the subject of a code mail is the code.
 */
export async function sendNow(r, m, { kind, title, name = '', later = (job) => job }) {
  const entry = { id: newId(), at: new Date().toISOString(), to: m.to, name, kind, subject: title || m.subject, ref: '', who: '', ok: true };
  try {
    await sendMail(m);
  } catch (e) {
    Object.assign(entry, { ok: false, error: e.message });
    throw e;
  } finally {
    later(writeLog(r, [entry]));
  }
}

const NO_MAIL = 'E-mail is off. Connect the Google account in Settings → Security';
/** m.skip: it does not go out, the log says why. */
async function sendEach(list) {
  const done = [];
  for (const m of list) {
    const entry = { id: m.id || newId(), at: new Date().toISOString(), to: m.to, name: m.name || '', kind: m.kind, subject: m.subject, ref: m.ref || '', who: m.who || '', ...(m.as ? { as: m.as, amount: m.amount, date: m.date } : {}), ok: true };
    try {
      if (m.skip) Object.assign(entry, { ok: false, skipped: true, error: m.skip });
      else await sendMail(m);
    } catch (e) {
      entry.ok = false;
      entry.error = e.message;
      console.error('[mail]', e.message);
    }
    done.push(entry);
  }
  return done;
}
/** Sends and notes each mail in the log. → how many arrived at Gmail */
export async function sendLogged(r, list) {
  const done = await sendEach(list);
  await writeLog(r, done);
  return done.filter((x) => x.ok).length;
}

// ---- partners and investors: every money in or out, in simple English and Malayalam -----------------------------------
/** What an entry means: [the sentence in English, in Malayalam]. a: amount, d: date, h: Cash / Bank / UPI */
const SAY = {
  introduced: [(a, d, h) => `You invested ${a} on ${d}${h}.`, (a, d, h) => `${d}-ന് നിങ്ങൾ ${a} നിക്ഷേപിച്ചു${h}.`, 'You invested'],
  withdrawn: [(a, d, h) => `You took out ${a} on ${d}${h}.`, (a, d, h) => `${d}-ന് നിങ്ങൾ ${a} തിരികെ എടുത്തു${h}.`, 'You took out'],
  drawings: [(a, d, h) => `You took out ${a} on ${d}${h}.`, (a, d, h) => `${d}-ന് നിങ്ങൾ ${a} എടുത്തു${h}.`, 'You took out'],
  profit_credit: [(a, d) => `Your profit share ${a} was written to your account on ${d}.`, (a, d) => `${d}-ന് നിങ്ങളുടെ ലാഭവിഹിതം ${a} അക്കൗണ്ടിൽ ചേർത്തു.`, 'Your profit share'],
  loss_debit: [(a, d) => `Your share of the loss, ${a}, was written to your account on ${d}.`, (a, d) => `${d}-ന് നഷ്ടത്തിന്റെ നിങ്ങളുടെ പങ്ക് ${a} അക്കൗണ്ടിൽ എഴുതി.`, 'Your share of the loss'],
  profit_paid: [(a, d, h) => `Your profit ${a} was paid to you on ${d}${h}.`, (a, d, h) => `${d}-ന് നിങ്ങളുടെ ലാഭം ${a} തന്നു${h}.`, 'Your profit was paid'],
  commission: [(a, d, h) => `Your commission ${a} was paid to you on ${d}${h}.`, (a, d, h) => `${d}-ന് നിങ്ങളുടെ കമ്മീഷൻ ${a} തന്നു${h}.`, 'Your commission was paid'],
  moved_in: [(a, d) => `${a} was moved to your account on ${d}.`, (a, d) => `${d}-ന് ${a} നിങ്ങളുടെ അക്കൗണ്ടിലേക്ക് മാറ്റി.`, 'Moved to your account'],
  moved_out: [(a, d) => `${a} was moved from your account on ${d}.`, (a, d) => `${d}-ന് ${a} നിങ്ങളുടെ അക്കൗണ്ടിൽ നിന്ന് മാറ്റി.`, 'Moved from your account'],
};
const howPaid = (c, x) => [...new Set([x.mode, c.acctOf(x)].filter((v) => v && v !== '—'))].join(' · ') || '—';
/**
 * The mail about one entry. as: 'new' | 'edit' (amount or date corrected) | 'gone' (taken out again).
 * { skip: why } when nothing goes out but the log should say so; null when the person has no address or the kind is off.
 */
function personMail(state, x, { say, kind, as = 'new', cash = true }) {
  const at = investorMail(state, x.who, kind);
  if (!at.to) return null;
  const c = createEngine(state);
  const p = c.person(x.who);
  const owner = c.ownerOf(p);
  const ids = c.withParts(owner || p.id);
  const company = state.settings.company;
  const [en, ml, head] = SAY[say];
  const amount = inr(x.amount);
  const day = fmtDate(x.date);
  const how = cash && howPaid(c, x) !== '—' ? ` (${howPaid(c, x)})` : '';
  const total = inr(c.putIn(ids));
  const no = shownIn(state, x.id);
  const told = {
    new: [`${head}: ${amount} on ${day}`, en(amount, day, how), ml(amount, day, how)],
    edit: [`Correction: the entry of ${day} is now ${amount}`, `Correction: the entry of ${day} is now ${amount}. ${en(amount, day, how)}`, `തിരുത്ത്: ${day}-ലെ എൻട്രി ഇപ്പോൾ ${amount} ആണ്.`],
    gone: [`Correction: the entry of ${day} (${amount}) was cancelled`, `Correction: the entry of ${day} (${amount}) was cancelled. It does not count any more.`, `തിരുത്ത്: ${day}-ലെ എൻട്രി (${amount}) റദ്ദാക്കി. അത് ഇനി കണക്കിൽ ഇല്ല.`],
  }[as];
  const now = [`Your total in MARCX is now ${total}.`, `MARCX-ൽ നിങ്ങളുടെ ആകെ തുക ഇപ്പോൾ ${total}.`];
  const small = [owner && `Account: ${p.name}`, /^(CAP|INV)/.test(no) && `Entry number: ${no}`, x.remark && `Remark: ${shownIn(state, x.remark)}`, x.remarks && `Remark: ${shownIn(state, x.remarks)}`, x.span?.from && `For ${fmtDate(x.span.from)} to ${fmtDate(x.span.to)}`].filter(Boolean);
  const text = [`Dear ${p.name},`, told[1], now[0], `${told[2]}\n${now[1]}`, small.join('\n'), 'If something is not right, please reply or call us today.', company].filter(Boolean).join('\n\n');
  const html = shell(`<p>Dear ${esc(p.name)},</p><p style="font-size:17px;margin-bottom:4px">${esc(told[1])}</p><p style="font-size:17px;margin-top:0"><b>${esc(now[0])}</b></p><p style="font-size:16px;line-height:1.7">${esc(told[2])}<br>${esc(now[1])}</p>${small.length ? `<p style="color:#536680;font-size:13px">${small.map(esc).join('<br>')}</p>` : ''}<p>If something is not right, please reply or call us today.</p>`, company);
  return { id: `ML-${x.id}${as === 'gone' ? '-C' : as === 'edit' ? `-E${x.edits || 1}` : ''}`, to: at.to, name: p.name, who: owner || p.id, kind: as === 'gone' ? 'account' : kind, ref: x.id, subject: told[0], text, html, amount: x.amount, date: x.date, as, ...(x.noMail ? { skip: 'Not sent (owner choice)' } : {}) };
}
export function proofMail(state, x, { as = 'new' } = {}) {
  const p = (state.investors || []).find((y) => y.id === x.who);
  if (!SAY[x.kind] || !p) return null;
  return personMail(state, x, { say: x.kind, kind: capitalMail(x.kind, p.kind === 'partner' || !!p.of), as, cash: !!CAPITAL_KINDS[x.kind]?.cash });
}
/** Profit or commission paid to a partner or investor. It is an expense of the business; the money he put in stays as it is. */
export function paidMail(state, x, { as = 'new' } = {}) {
  const kind = PAID_TO_INVESTOR[x.cat];
  return kind ? personMail(state, x, { say: kind === 'profit' ? 'profit_paid' : 'commission', kind, as }) : null;
}
/** "Send again" in the log of an investor: the same mail, with the total of today. */
export async function mailAgain(r, id) {
  const { state } = await r.loadState();
  const was = (state.mails || []).find((m) => m.id === id);
  if (!was?.ref) throw Object.assign(new Error('This e-mail cannot be sent again'), { status: 404 });
  const x = (state.capital || []).find((y) => y.id === was.ref) || (state.expenses || []).find((y) => y.id === was.ref) || (state.bin || []).flatMap((b) => b.rows || []).find((y) => y.collection === 'expenses' && y.record?.id === was.ref)?.record;
  if (!x) throw Object.assign(new Error('The entry is not in the book any more'), { status: 404 });
  const as = was.as || (/-C$/.test(id) ? 'gone' : /-E\d+$/.test(id) ? 'edit' : 'new');
  const m = CAPITAL_KINDS[x.kind] ? proofMail(state, x, { as }) : paidMail(state, x, { as });
  if (!m) throw Object.assign(new Error(investorMail(state, x.who, was.kind).why || 'This e-mail cannot be sent'), { status: 409 });
  if (!(await mailAvailable())) throw Object.assign(new Error(NO_MAIL), { status: 503 });
  const [done] = await sendEach([{ ...m, id, skip: '' }]);
  await r.mutate('System (mail)', (s) => {
    const at = (s.mails || []).findIndex((y) => y.id === id);
    if (at >= 0) s.mails[at] = { ...done, again: (s.mails[at].again || 0) + 1 };
  });
  return done;
}

/** The proforma to the customer, with the PDF. */
export function proformaMail(state, p, to, buffer) {
  const c = createEngine(state);
  const k = c.C(p.contact);
  const company = state.settings.company;
  const adv = pfAdvance(state, p).all;
  const no = shownIn(state, p.id);
  const rows = [
    ['Proforma', no],
    ['Date', fmtDate(p.date)],
    ...(p.validUntil ? [['Valid until', fmtDate(p.validUntil)]] : []),
    ['Total', inr(pfTotal(p)), true],
    ...(adv > 0 ? [['Advance received', inr(adv)], ['Balance', inr(Math.max(0, pfTotal(p) - adv))]] : []),
  ];
  const intro = 'Here is our proforma invoice. The items are kept for you until the date below. It is a price offer and not a tax invoice.';
  const text = `Dear ${k.name},\n\n${intro}\n\n${rows.map(([a, b]) => `${a}: ${b}`).join('\n')}\n\nReply to this e-mail or call us to confirm.\n\n${company}`;
  const html = shell(`<p>Dear ${esc(k.name)},</p><p>${esc(intro)}</p>${tableHtml(rows)}<p>Reply to this e-mail or call us to confirm.</p>`, company);
  return { to, name: k.name, kind: 'proforma', ref: p.id, subject: `Proforma invoice ${no} · ${inr(pfTotal(p))}`, text, html, files: [{ name: `${no} ${k.name}.pdf`, mime: 'application/pdf', content: buffer }] };
}

// ---- salary and advance slips for the staff ---------------------------------------------------------------------------
/** The address of a staff member: on the staff card, else of the own login. */
export const staffMail = (state, id) => String((state.staff || []).find((s) => s.id === id)?.email || (state.users || []).find((u) => u.staffId === id && !u.deleted && u.active)?.email || '').trim();
const letter = (name, intro, rows, company) => ({
  text: `Dear ${name},\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nIf something is not right, please tell the office.\n\n${company}`,
  html: shell(`<p>Dear ${esc(name)},</p><p>${esc(intro)}</p>${tableHtml(rows)}<p>If something is not right, please tell the office.</p>`, company),
});
/** The salary slip of one month, with the PDF. paid: the payment it is sent for, if any. */
export async function salaryMail(state, { staff, period, paid }) {
  const st = (state.staff || []).find((s) => s.id === staff);
  const to = staffMail(state, staff);
  if (!st || !to) return null;
  const c = createEngine(state);
  const l = c.payrollLine(st, period);
  if (l.inactive) return null;
  const company = state.settings.company;
  const all = (state.salPay || []).filter((p) => p.staff === staff && p.period === period);
  const last = paid || all.at(-1);
  const rows = [
    ['Month', periodName(period)],
    ['Working days', String(l.workDays ?? '—')],
    ['Days present', String(l.present ?? '—')],
    ['Salary', inr(l.sal.basic + l.sal.allow + (l.sal.other || 0))],
    ['Incentive', inr(l.inc || 0)],
    ...(l.plus ? [['Added', inr(l.plus)]] : []),
    ...(l.leaveDed ? [['Less for leave', `− ${inr(l.leaveDed)}`]] : []),
    ['Less advances taken', `− ${inr(l.deduct || 0)}`],
    ...(l.minus ? [['Less other', `− ${inr(l.minus)}`]] : []),
    ['Salary for the month', inr(l.net), true],
    ...(last ? [[paid ? 'Paid now' : 'Last payment', inr(last.amount), true], ['Payment method', howPaid(c, last)], ['Date', fmtDate(last.date)]] : []),
    ...(l.balance > 0.5 ? [['Still to pay', inr(l.balance)]] : []),
    ...(l.carryOut ? [['Advance for next month', inr(l.carryOut)]] : []),
  ];
  const name = `Salary slip ${st.name} ${periodName(period)}`;
  return { to, name: st.name, who: staff, kind: 'salary', ref: `${period}`, subject: `Salary slip, ${periodName(period)}${last ? `: ${inr(last.amount)} paid` : ''}`, ...letter(st.name, last ? 'Your salary was paid. The slip is in the attachment.' : 'Your salary slip is in the attachment.', rows, company), files: [{ name: `${name}.pdf`, mime: 'application/pdf', content: await payslipPdf(state, staff, period) }] };
}
export async function advanceMail(state, x) {
  const st = (state.staff || []).find((s) => s.id === x.staff);
  const to = staffMail(state, x.staff);
  if (!st || !to) return null;
  const c = createEngine(state);
  const total = c.advancesIn(x.staff, c.pOf(x)).reduce((a, y) => a + y.amount, 0);
  const rows = [
    ['Advance', inr(x.amount), true],
    ['Date', fmtDate(x.date)],
    ['Payment method', howPaid(c, x)],
    ...(x.note ? [['Note', x.note]] : []),
    [`All advances in ${periodName(c.pOf(x))}`, inr(total), true],
  ];
  return { to, name: st.name, who: x.staff, kind: 'advance', ref: x.id, subject: `Advance slip: ${inr(x.amount)} on ${fmtDate(x.date)}`, ...letter(st.name, 'You received a salary advance. It will be taken off your salary.', rows, state.settings.company), files: [{ name: `Advance slip ${st.name} ${fmtDate(x.date)}.pdf`, mime: 'application/pdf', content: await advancePdf(state, x) }] };
}

const WATCHED = ['capital', 'expenses', 'salPay', 'advances', 'bin'];
/** Does this save hold something a person gets an e-mail about? */
export const hasPeople = (ops) => (ops || []).some((o) => WATCHED.includes(o.collection) && o.op !== 'delete');
/** After a save: tells each person about the new entries (only people with an e-mail address, only the kinds that are on). */
export async function mailPeople(r, ops) {
  const of = (list, op) => (ops || []).filter((o) => o.collection === list && o.op === op && o.record).map((o) => o.record);
  const live = (x) => x.status !== 'cancelled';
  const cap = (x) => !x.opening && CAPITAL_KINDS[x.kind];
  const fresh = of('capital', 'create').filter((x) => cap(x) && live(x));
  const edited = (ops || []).filter((o) => o.collection === 'capital' && o.op === 'update' && o.record && o.was && cap(o.record) && live(o.record) && o.was.status !== 'cancelled' && ['amount', 'date', 'mode'].some((k) => k in o.was && String(o.was[k] ?? '') !== String(o.record[k] ?? ''))).map((o) => o.record); // `was` holds only what is different
  const gone = (ops || []).filter((o) => o.collection === 'capital' && o.op === 'update' && o.record && cap(o.record) && !live(o.record) && o.was?.status !== 'cancelled').map((o) => o.record);
  const toPeople = (x) => x.who && PAID_TO_INVESTOR[x.cat] && live(x);
  const paid = of('expenses', 'create').filter(toPeople);
  const unpaid = of('bin', 'create').flatMap((b) => (b.rows || []).filter((y) => y.collection === 'expenses').map((y) => y.record)).filter(toPeople);
  // slips are for payments of these days, not for old salaries that are entered later
  const recent = (x) => x.date >= addDays(TODAY, -10);
  const salaries = of('salPay', 'create').filter(recent);
  const advances = of('advances', 'create').filter(recent);
  if (![fresh, edited, gone, paid, unpaid, salaries, advances].some((l) => l.length)) return 0;
  const { state } = await r.loadState();
  const sent = new Set((state.mails || []).map((m) => m.id));
  // an entry from before the e-mails started (or that was left out by the owner) gets no mail when it is cancelled
  const knows = (x) => (state.mails || []).some((m) => m.ref === x.id && m.ok);
  const list = [
    ...fresh.map((x) => proofMail(state, x)),
    ...edited.map((x) => proofMail(state, x, { as: 'edit' })),
    ...paid.map((x) => paidMail(state, x)),
    ...gone.filter(knows).map((x) => proofMail(state, x, { as: 'gone' })),
    ...unpaid.filter(knows).map((x) => paidMail(state, x, { as: 'gone' })),
  ].filter(Boolean);
  for (const x of salaries.slice(0, 40)) if (mailOn(state.settings, 'salary')) list.push(withId(await salaryMail(state, { staff: x.staff, period: x.period, paid: x }), `ML-${x.id}`));
  for (const x of advances.slice(0, 40)) if (mailOn(state.settings, 'advance')) list.push(withId(await advanceMail(state, x), `ML-${x.id}`));
  const todo = list.filter((m) => m && !sent.has(m.id));
  if (!todo.length) return 0;
  // a mail to an investor that cannot go out is noted, so that the owner sees it and can send it later
  const go = (await mailAvailable()) ? todo : todo.filter((m) => m.as);
  return go.length ? sendLogged(r, go) : 0;
}
const withId = (m, id) => m && { ...m, id };

// ---- approval requests ------------------------------------------------------------------------------------------------
const WEEKS = 14 * 864e5;
/** What the request is about, as lines of text. */
export const requestFacts = (state, c) => factsOf(state, c).map((l) => l.map((x) => (typeof x === 'string' ? shownIn(state, x) : x)));
function factsOf(state, c) {
  if (c.action === 'deleteMany') {
    const plan = planRemoval(state, c.args?.items || []);
    return plan.rows.slice(0, 40).map((x) => [`${x.how === 'cancel' ? 'Cancel' : x.how === 'blocked' ? 'Not possible' : 'Delete'} ${x.ref}${x.party ? ` · ${x.party}` : ''}`, x.how === 'blocked' ? x.why : inr(x.amount)]);
  }
  const lines = changeLines(c, state);
  return lines.length ? lines.map((l) => [l.field, `${l.was} → ${l.now}`]) : [['What', c.summary || c.label]];
}
export function requestMail(state, c, link) {
  const company = state.settings.company;
  const facts = requestFacts(state, c);
  const head = [['Who', c.byName || 'Staff'], ['What', c.label], ...(c.ref ? [['Entry', shownIn(state, c.ref)]] : []), ['When', fmtDateTime(c.at)], ['Reason', shownIn(state, c.reason) || '—']];
  const button = (label, bg, a) => `<a href="${esc(`${link}?a=${a}`)}" style="display:inline-block;background:${bg};color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;margin:0 10px 10px 0">${label}</a>`;
  const text = `${head.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${facts.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nApprove: ${link}?a=approve\nReject: ${link}?a=reject\n\nNothing changes until you approve. The links work for 14 days.\n\n${company}`;
  const html = shell(`<p><b>${esc(c.byName || 'Staff')}</b> asks for your approval.</p>${tableHtml(head)}<p style="margin-bottom:0"><b>What would change</b></p>${tableHtml(facts)}<p>${button('Approve', '#0a7d4b', 'approve')}${button('Reject', '#b3261e', 'reject')}</p><p style="color:#536680;font-size:13px">A page opens where you confirm it with one tap. Nothing changes until then. The links work for 14 days; do not forward this e-mail.</p>`, company);
  return { kind: 'approval', ref: c.id, subject: `Approve? ${c.label}${c.ref ? ` · ${shownIn(state, c.ref)}` : ''} · ${c.byName || 'Staff'}`, text, html };
}
/** Tells the company mail about new requests. → the masked addresses */
export async function mailRequests(r, origin, asked) {
  const list = asked.filter((c) => c?.status === 'pending' && c.action !== 'confirmDraft');
  if (!list.length || !(await mailAvailable())) return [];
  const { state } = await r.loadState();
  if (!mailOn(state.settings, 'approval')) return [];
  const all = approvalMails(state);
  // a delete is for the owner alone: its link goes only to the company mailbox, like the code
  const box = await companyMail();
  const to = [...new Set(list.flatMap((c) => (isDelete(c.action) && box ? [box] : all)))];
  await sendLogged(
    r,
    list.flatMap((c) => {
      const link = `${origin}/api/decide/${signData({ typ: 'decide', c: c.id }, WEEKS)}`;
      const m = requestMail(state, c, link);
      return (isDelete(c.action) && box ? [box] : all).map((mail) => ({ ...m, to: mail }));
    })
  );
  return to.map(maskEmail);
}

/** Decides one request on the newest book. All or nothing: if it is no longer possible, nothing changes.
 *  → `made`: the bills and receipts that exist now because of it (for the automatic WhatsApp messages). */
export function decideOne(s, { id, approve, comment }, user) {
  const copy = structuredClone(s);
  const c = (copy.changes || []).find((x) => x.id === id);
  const ref = decideChange(copy, { id, approve, comment }, user);
  const made = [];
  for (const [collection] of Object.entries(ENTRIES)) {
    const old = new Map((s[collection] || []).map((x) => [x.id, x]));
    for (const x of copy[collection] || []) {
      const was = old.get(x.id);
      if (was) {
        if (was.range?.status === 'pending' && x.range?.status === 'approved') made.push({ op: 'create', collection, id: x.id });
        continue;
      }
      // the person who asked entered it; the approval is in the audit log
      if (!x.enteredBy && c?.by) Object.assign(x, { enteredBy: c.by, enteredAt: new Date().toISOString() });
      made.push({ op: 'create', collection, id: x.id });
    }
  }
  copy.audit.unshift({ id: `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(), user: user.name, action: `${approve ? 'Approved' : 'Rejected'} · ${c.label}`, ref, detail: [c.byName && `asked by ${c.byName}`, c.reason, ...(c.action === 'deleteMany' ? [c.summary] : changeLines(c, s).map((l) => `${l.field}: ${l.was} → ${l.now}`)), comment].filter(Boolean).join(' · ').slice(0, 1500) });
  for (const k of Object.keys(copy)) s[k] = copy[k];
  return { id, ok: true, ref, made };
}

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
body{margin:0;background:#eef2f9;color:#12233d;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:560px;margin:0 auto;padding:24px 16px 48px}
.card{background:#fff;border-radius:18px;padding:22px;box-shadow:0 1px 3px rgba(18,35,61,.12)}h1{font-size:22px;line-height:1.25;margin:0 0 6px}p{margin:0 0 14px;color:#40536f}
table{width:100%;border-collapse:collapse;margin:0 0 18px;font-size:15px}td{padding:10px 0;border-bottom:1px solid #e3e9f3;vertical-align:top}td:first-child{color:#536680;padding-right:14px}td:last-child{text-align:right;font-weight:600;overflow-wrap:anywhere}
label{display:block;font-weight:600;margin-bottom:6px}input{box-sizing:border-box;width:100%;min-height:48px;border:1px solid #c5cfdf;border-radius:12px;padding:0 14px;font:inherit;margin-bottom:14px}
button{min-height:52px;border:0;border-radius:14px;font:inherit;font-weight:700;width:100%;margin-bottom:10px;cursor:pointer}.ok{background:#0a7d4b;color:#fff}.no{background:#fff;color:#b3261e;box-shadow:inset 0 0 0 1.5px #b3261e}
button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #1c64f2;outline-offset:2px}.err{color:#b3261e;font-weight:600}a{color:#1550c0}</style></head><body><main><div class="card">${body}</div></main></body></html>`;

/** The page behind the links in the mail. Opening it changes nothing (mail programs open links by themselves). */
export async function decidePage(r, token, a) {
  const t = readData(token);
  if (t?.typ !== 'decide') return { status: 410, html: page('Link expired', '<h1>This link has expired</h1><p>Open MARCX ERP → Approvals, or ask for the change again.</p>') };
  const { state } = await r.loadState();
  const c = (state.changes || []).find((x) => x.id === t.c);
  if (!c) return { status: 404, html: page('Not found', '<h1>This request is not there any more</h1>') };
  if (c.status !== 'pending') return { html: page('Decided', `<h1>This is ${esc(c.status)} already</h1><p>${esc(c.label)}${c.ref ? ` · ${esc(shownIn(state, c.ref))}` : ''}${c.decidedBy ? `, by ${esc(c.decidedBy)}` : ''}${c.decidedAt ? ` on ${esc(fmtDateTime(c.decidedAt))}` : ''}.</p>`) };
  const rows = [['Who', c.byName || 'Staff'], ['Entry', shownIn(state, c.ref) || '—'], ['Reason', shownIn(state, c.reason) || '—'], ...requestFacts(state, c)];
  return {
    html: page(
      c.label,
      `<h1>${esc(c.label)}</h1><p>Asked on ${esc(fmtDateTime(c.at))}. Nothing has changed yet.</p><table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
      <form method="post"><button class="ok" name="a" value="approve"${a === 'reject' ? '' : ' autofocus'}>Approve the change</button><label for="c">Why not? (needed to reject)</label><input id="c" name="comment" maxlength="200"${a === 'reject' ? ' autofocus' : ''}><button class="no" name="a" value="reject">Reject</button></form>`
    ),
  };
}
/** before(state, requests, user): writes the copies of what will be deleted; without them nothing is deleted. */
export async function decideByMail(r, token, body, after, before) {
  const t = readData(token);
  if (t?.typ !== 'decide') return { status: 410, html: page('Link expired', '<h1>This link has expired</h1><p>Open MARCX ERP → Approvals, or ask for the change again.</p>') };
  const approve = body.a === 'approve';
  const comment = String(body.comment || '').trim().slice(0, 200);
  if (!approve && comment.length < 2) return { status: 400, html: page('Reason missing', '<h1>Write why it is rejected</h1><p>Go back, write one or two words, then press Reject.</p>') };
  const by = { id: 'mail', name: 'E-mail approval', role: 'owner' };
  let copies = null;
  try {
    if (approve && before) {
      const { state } = await r.loadState();
      const c = (state.changes || []).find((x) => x.id === t.c);
      if (c?.status === 'pending' && isDelete(c.action)) {
        decideOne(structuredClone(state), { id: t.c, approve, comment }, by); // possible at all?
        copies = await before(state, [c], by);
      }
    }
    const out = await r.mutate('E-mail approval', (s) => {
      const c = (s.changes || []).find((x) => x.id === t.c);
      if (!c || c.status !== 'pending') throw new Error('This request is decided already');
      return { ...decideOne(s, { id: t.c, approve, comment }, by), label: c.label };
    });
    after?.(out.made);
    return { html: page('Done', `<h1>${approve ? 'Approved' : 'Rejected'}</h1><p>${esc(out.label)}${out.ref ? ` · ${esc(out.ref)}` : ''}. ${approve ? 'The change is in the books now.' : 'The entry stays as it was.'} You can close this page.</p>`) };
  } catch (e) {
    await copies?.undo(e.message);
    return { status: 409, html: page('Not possible', `<h1>This was not possible</h1><p class="err">${esc(e.message)}</p><p>Nothing was changed.</p>`) };
  }
}

/** "December 2026 report saved to Drive" to the people chosen in Settings. */
export async function mailReport(r, state, { ok, name, links = [], error = '', url }) {
  if (!mailOn(state.settings, 'report') || !(await mailAvailable())) return 0;
  const own = String(state.settings.reports?.mails || '').split(/[,;\s]+/).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  const to = own.length ? own : approvalMails(state);
  const company = state.settings.company;
  const subject = ok ? `${name} report saved to Drive` : `${name} report not saved – try again`;
  const text = ok ? `${subject}.\n\n${links.map((l) => `${l.name}: ${l.link || ''}`).join('\n')}\n\nAll saved reports: ${url}\n\n${company}` : `${subject}.\n\n${error}\n\nThe system tries again by itself every night. You can also press “Save report now”: ${url}\n\n${company}`;
  const html = shell(`<p><b>${esc(subject)}</b></p>${ok ? `<ul>${links.map((l) => `<li>${l.link ? `<a href="${esc(l.link)}">${esc(l.name)}</a>` : esc(l.name)}</li>`).join('')}</ul>` : `<p>${esc(error)}</p><p>The system tries again by itself every night.</p>`}<p><a href="${esc(url)}">Open the saved reports</a></p>`, company);
  return sendLogged(r, to.map((mail) => ({ to: mail, kind: 'report', ref: name, subject, text, html })));
}
