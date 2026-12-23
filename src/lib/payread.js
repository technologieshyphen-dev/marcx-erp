// Turns the text of a payment screenshot (GPay, PhonePe, Paytm, bank app, bank SMS) into fields.
// Every value is a suggestion: a field that is not certain is left empty or marked for checking.
import { indiaDate } from './format.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y, m, d) => {
  y = +y < 100 ? 2000 + +y : +y;
  if (!(y >= 2020 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "Rupees One Lakh Five Thousand Only" → 105000 (0 when it is not an amount in words). */
export function wordsToNumber(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/);
  let total = 0;
  let cur = 0;
  let any = false;
  for (const w of words) {
    if (w in UNITS) (cur += UNITS[w]), (any = true);
    else if (w === 'hundred') cur *= 100;
    else if (w === 'thousand') (total += cur * 1000), (cur = 0);
    else if (/^lakhs?$|^lacs?$/.test(w)) (total += cur * 1e5), (cur = 0);
    else if (/^crores?$/.test(w)) (total += cur * 1e7), (cur = 0);
  }
  return any ? total + cur : 0;
}

const num = (s) => Number(String(s).replace(/[,\s]/g, ''));
// 1,00,000 · 100,000 · 100000 · 1,00,000.00
const NUMBER = String.raw`\d{1,3}(?:[,.]\d{2,3})*,\d{3}(?:\.\d{1,2})?|\d{1,8}(?:\.\d{1,2})?`;
const SIGN = String.raw`(?:₹|rs\.?|inr|rupees)`;

function readAmount(lines, text) {
  const words = wordsToNumber((text.match(/rupees?\s+([a-z\s-]{3,120}?)\s+only/i) || text.match(/^([a-z\s-]*(?:hundred|thousand|lakh|crore)[a-z\s-]*)\s+only/im) || [])[1]);
  const found = [];
  const push = (value, sure, weight) => value > 0 && value < 1e9 && found.push({ value, sure, weight });
  lines.forEach((line, i) => {
    const l = line.trim();
    // a real currency sign in front
    for (const m of l.matchAll(new RegExp(`${SIGN}\\s*(${NUMBER})`, 'gi'))) {
      const near = `${lines[i - 1] || ''} ${l}`;
      if (/balance|avl|avail|limit|cashback|reward/i.test(l.slice(Math.max(0, m.index - 22), m.index))) continue;
      push(num(m[1]), true, 10 + (/credited|received|paid|amount|debited|sent/i.test(near) ? 4 : 0) - i * 0.05);
    }
    // a sign the reader took for ₹ (¥ $ * < …) right before a number with commas, anywhere on the line
    for (const m of l.matchAll(/(?:^|\s)[¥$€£*<>%&?=]\s?(\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?)(?=\s|$)/g)) push(num(m[1]), true, 8 - i * 0.05);
    // the amount alone on its line; the ₹ sign is often read as another character
    const alone = l.match(new RegExp(`^([^\\dA-Za-z\\s]|[A-Za-z?&%€£¥<]{1,2})?\\s*(${NUMBER})\\s*(?:/-)?$`));
    if (alone && !/^\d{9,}$/.test(l.replace(/\s/g, ''))) {
      const v = num(alone[2]);
      const grouped = /,/.test(alone[2]);
      if (alone[1]) push(v, grouped || v >= 10, 7 - i * 0.05);
      else if (grouped || (v >= 10 && l.length <= 9)) push(v, false, 4 + (grouped ? 1.5 : 0) - i * 0.05);
    }
  });
  if (words) return { amount: words, sure: true, others: [] };
  found.sort((a, b) => b.weight - a.weight);
  if (!found.length) return { amount: 0, sure: false, others: [] };
  const best = found[0];
  const others = [];
  if (!best.sure) {
    // "21,00,000" may be "₹1,00,000": offer the number without its first digit as well
    const s = String(Math.trunc(best.value));
    if (s.length > 2 && /^[2378]/.test(s) && s[1] !== '0') others.push(+s.slice(1));
  }
  const second = found.find((f) => f.value !== best.value && f.sure);
  return { amount: best.value, sure: best.sure && !(second && second.weight > best.weight - 2), others: [...others, ...(second ? [second.value] : [])].slice(0, 2) };
}

function readDate(text) {
  const m1 = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.,']*(\d{4}|\d{2}(?!\d|:))?/i);
  if (m1) {
    const y = m1[3] || indiaDate().slice(0, 4);
    let d = iso(y, MONTHS[m1[2].toLowerCase()], +m1[1]);
    // no year on the screenshot (Paytm): the latest such day that is not in the future
    if (d && !m1[3] && d > indiaDate()) d = iso(+y - 1, MONTHS[m1[2].toLowerCase()], +m1[1]);
    if (d) return d;
  }
  const m2 = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i);
  if (m2) return iso(m2[3], MONTHS[m2[1].toLowerCase()], +m2[2]);
  const m3 = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m3) return iso(m3[3], +m3[2], +m3[1]);
  const m4 = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  return m4 ? iso(m4[1], +m4[2], +m4[3]) : '';
}
function readTime(text) {
  const m = text.match(/\b(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([ap])\.?\s?m\b/i) || text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?\b()/);
  if (!m || +m[2] > 59) return '';
  let h = +m[1];
  if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
  return h < 24 ? `${String(h).padStart(2, '0')}:${m[2]}` : '';
}

/** Letters that the reader mixes up with digits, fixed only inside a number that should be all digits. */
const digits = (s) => s.replace(/[oOQD]/g, '0').replace(/[lI|!]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/\D/g, '');

function readUtr(lines, text) {
  const flat = lines.join('\n');
  // labelled: "UPI transaction ID", "UTR", "UPI Ref No", "Ref. No", "RRN", "UPI/4356…/NAME"
  const label = /(?:upi\s*(?:transaction|txn|ref(?:erence)?|rrn)[\s.]*(?:id|no|number)?|utr(?:\s*(?:no|number))?|rrn|(?:bank\s*)?ref(?:erence)?[\s.]*(?:no|number|id|#)?|imps\s*ref[\s.]*(?:no)?|transaction\s*(?:id|ref(?:erence)?)|txn\s*id)[\s.:#-]*/gi;
  const hits = [];
  for (const m of flat.matchAll(label)) {
    const rest = flat.slice(m.index + m[0].length, m.index + m[0].length + 60).replace(/^\s+/, '');
    const first = rest.split('\n').slice(0, 2);
    for (const part of first) {
      const twelve = part.match(/^[^A-Za-z0-9]*((?:[\dOolISB][ -]?){12})(?!\d)/);
      if (twelve && digits(twelve[1]).length === 12) {
        hits.push({ v: digits(twelve[1]), w: /google|phonepe|paytm/i.test(flat.slice(Math.max(0, m.index - 12), m.index)) ? 1 : 10 });
        break;
      }
      const bank = part.match(/^[^A-Za-z0-9]*([A-Z]{4}[A-Z0-9]\d{10,18}|[NRS]\d{13,17}|[A-Z]{4}[A-Z0-9]{8,20}\d)\b/);
      if (bank) {
        hits.push({ v: bank[1], w: /utr|ref|rrn/i.test(m[0]) ? 9 : 4 });
        break;
      }
    }
  }
  const upiPath = text.match(/\bUPI\w?[/ -](?:CR|DR|P2A|P2M)?[/ -]?(\d{12})\b/i);
  if (upiPath) hits.push({ v: upiPath[1], w: 10 });
  if (!hits.length) {
    const loose = [...text.matchAll(/(?<!\d)(\d{12})(?!\d)/g)].map((m) => m[1]);
    if (loose.length === 1) hits.push({ v: loose[0], w: 3 });
  }
  hits.sort((a, b) => b.w - a.w);
  return hits[0] ? { utr: hits[0].v, sure: hits[0].w >= 9 } : { utr: '', sure: false };
}

const APPS = [
  ['GPay', /google\s*(?:pay|transaction)|g\s?pay\b/i],
  ['PhonePe', /phone\s?pe|\bT\d{18,}\b/i],
  ['Paytm', /paytm/i],
  ['BHIM', /\bbhim\b/i],
  ['Amazon Pay', /amazon\s*pay/i],
  ['CRED', /\bcred\b/i],
  ['Bank SMS', /a\/?c\s*(?:no\.?\s*)?[x*]+\d|credited to (?:your )?a\/?c|is credited|avl\.?\s*bal/i],
  ['Bank transfer', /\b(?:neft|rtgs|imps)\b/i],
];
const BANKS = /\b(hdfc|sbi|state bank|icici|axis|federal|canara|kotak|indian bank|iob|union bank|bank of baroda|south indian|idfc|yes bank|city union|karur|tmb)\b/i;

function readPayer(lines, text, company) {
  const mine = String(company || '').toLowerCase().split(/\s+/)[0];
  const ok = (s) => {
    const v = String(s || '')
      .replace(/\(.*$/, '')
      .replace(/[^\p{L} .&'-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (v.length < 3 || /^(bank|upi|account|google|phonepe|paytm|completed|success|details|transaction)/i.test(v)) return '';
    return mine && v.toLowerCase().includes(mine) ? '' : v.slice(0, 60);
  };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(?:received\s+from|payment\s+from|paid\s+by|from|sender|remitter)\s*[:\-]?\s*(.*)$/i);
    if (m) {
      const v = ok(m[1]) || ok(lines[i + 1]);
      if (v) return v;
    }
  }
  const sms = text.match(/\bUPI\w?[/ -](?:CR[/ -])?\d{12}[/ -]([A-Za-z ]{3,40})/i) || text.match(/\b(?:by|from)\s+(?:UPI[/ -])?([A-Z][A-Za-z .]{3,40}?)(?:\s*\(|\s+on\b|\s+ref|\s+upi|[.,/]|$)/m);
  return sms ? ok(sms[1]) : '';
}

/**
 * @returns {{ amount, amountSure, amountOptions, date, time, utr, utrSure, payer, app, mode, missing: string[] }}
 */
export function parsePayment(raw, { company } = {}) {
  const text = String(raw || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const a = readAmount(lines, text);
  const u = readUtr(lines, text);
  const app = APPS.find(([, re]) => re.test(text))?.[0] || (BANKS.test(text) ? 'Bank app' : '');
  const out = {
    amount: a.amount || '',
    amountSure: a.sure,
    amountOptions: a.others,
    date: readDate(text),
    time: readTime(text),
    utr: u.utr,
    utrSure: u.sure,
    payer: readPayer(lines, text, company),
    app,
    mode: /\b(neft|rtgs|imps)\b/i.test(text) && !/upi/i.test(text) ? 'Bank' : /cheque|chq/i.test(text) ? 'Cheque' : 'UPI',
  };
  if (out.date > indiaDate()) out.date = '';
  out.missing = ['amount', 'date', 'utr', 'payer'].filter((k) => !out[k]);
  return out;
}

/** Joins two readings of the same picture: the first wins, the second fills what it could not see. */
export function mergeReads(a, b) {
  const out = { ...a };
  if (!out.amount || (!out.amountSure && b.amountSure)) Object.assign(out, { amount: b.amount, amountSure: b.amountSure, amountOptions: b.amountOptions });
  if (!out.utr || (!out.utrSure && b.utrSure)) Object.assign(out, { utr: b.utr, utrSure: b.utrSure });
  for (const k of ['date', 'time', 'payer']) out[k] ||= b[k];
  if (!out.app || /bank/i.test(out.app)) out.app = b.app && !/bank/i.test(b.app) ? b.app : out.app;
  out.missing = ['amount', 'date', 'utr', 'payer'].filter((k) => !out[k]);
  return out;
}

/** Serial numbers from a dealer's list (photo text or spreadsheet cells) that match the given units. */
export function matchSerials(text, units) {
  const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const alike = (s) => squash(s).replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
  const all = squash(text);
  const tokens = new Set(String(text || '').split(/[\s,;|]+/).map(alike));
  const loose = alike(text);
  return units.filter((u) => {
    const s = squash(u.serial);
    if (s.length < 3) return false;
    if (s.length >= 6) return all.includes(s) || loose.includes(alike(s));
    return tokens.has(alike(s));
  });
}

// Words that many dealers share: they never decide whose money it is.
const COMMON = new Set(
  'the and of mr mrs ms sri shri new india indian trader traders trading mobile mobiles phone phones electronic electronics electrical electricals enterprise enterprises agency agencies dealer dealers store stores shop center centre digital home appliance appliances sales service services ac acs air conditioner conditioning world company co pvt ltd private limited llp bank upi account hdfc sbi icici axis federal canara kotak paytm phonepe google chennai kerala tamil nadu tamilnadu kochi cochin kozhikode calicut kannur thrissur malappuram palakkad coimbatore madurai salem trichy tirupur bangalore bengaluru karnataka mumbai delhi hyderabad'.split(' ')
);
const nameWords = (s) => String(s || '').toLowerCase().replace(/[^\p{L} ]/gu, ' ').split(/\s+/).filter((w) => w.length > 1);

/**
 * Whose payment is it? Compares the payer name on the screenshot with the dealers.
 * @returns {{ id: string, sure: boolean }} sure = the same name, or this payer paid for this dealer before
 */
export function matchDealer(payer, people, receipts = []) {
  const words = nameWords(payer);
  const same = (a, b) => nameWords(a).join(' ') === nameWords(b).join(' ');
  if (!words.length) return { id: '', sure: false };
  const known = new Set(people.map((k) => k.id));
  const before = [...receipts].reverse().filter((r) => r.status !== 'cancelled' && known.has(r.contact) && r.payer && same(r.payer, payer));
  if (before.length && new Set(before.map((r) => r.contact)).size === 1) return { id: before[0].contact, sure: true };
  const exact = people.filter((k) => same(k.name, payer));
  if (exact.length === 1) return { id: exact[0].id, sure: true };
  // otherwise only a suggestion, from words that are special to one dealer
  const own = words.filter((w) => w.length > 2 && !COMMON.has(w));
  const hits = people.map((k) => ({ id: k.id, n: nameWords(k.name).filter((w) => own.includes(w)).length })).filter((x) => x.n);
  hits.sort((a, b) => b.n - a.n);
  return hits.length && (hits.length === 1 || hits[0].n > hits[1].n) ? { id: hits[0].id, sure: false } : { id: '', sure: false };
}
