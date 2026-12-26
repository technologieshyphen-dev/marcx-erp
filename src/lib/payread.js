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

// Indian apps group 3-2-2: 3,000 · 23,000 · 2,35,000 — never 235,000 or 1,000,000.
const GROUPED = /^\d{1,2}(,\d{2})*,\d{3}(\.\d{1,2})?$/;
// Words that say "this is the payment", and words that say "this is some other amount".
const PAID = /\b(paid|received|amount|sent|credited|debited|transferred|transfer|payment|total)\b/i;
const NOT_PAID = /balance|\bbal\b|avl|avail|limit|cashback|reward|\bfee\b|charge|offer|\bemi\b|save|won\b/i;

/**
 * The reader often sees ₹ as "2" or "7" ("₹3,000" → "23,000"). Every Indian payment screen prints a sign before the
 * amount, so when no sign was read and the number starts with 2 or 7, the number without that digit is possible too.
 */
export function withoutSign(shown, first = '27') {
  const t = String(shown).replace(/\s/g, '');
  if (!first.includes(t[0]) || !/^\d\d/.test(t)) return 0;
  const rest = t.slice(1);
  if (/^0/.test(rest)) return 0;
  // 23,000 → 3,000 · 21,00,000 → 1,00,000 · 2500 → 500 (a real 2,500 would have a comma)
  const ok = /,/.test(t) ? GROUPED.test(rest) : /^\d{1,3}(\.\d{1,2})?$/.test(rest);
  return ok ? num(rest) : 0;
}

/** Every place on the screenshot where an amount is written. → { words, places: [{ value, alt, signed, kind, raw }] } */
function findAmounts(lines, text) {
  const words = wordsToNumber((text.match(/rupees?\s+([a-z\s-]{3,120}?)\s+only/i) || text.match(/^([a-z\s-]*(?:hundred|thousand|lakh|crore)[a-z\s-]*)\s+only/im) || [])[1]);
  const places = [];
  const push = (shown, signed, kind, line) => {
    const value = num(shown);
    const raw = String(shown).replace(/\s/g, '');
    const sure = signed === 'sure';
    const odd = !sure && /,/.test(raw) && !GROUPED.test(raw); // grouped as no Indian app does: a digit was read wrong
    if (value > 0 && value < 1e9) places.push({ value, alt: signed ? 0 : odd ? withoutSign(raw, '123456789') : withoutSign(raw), odd, signed: sure, kind, raw, line });
  };
  lines.forEach((line, i) => {
    const l = line.trim();
    const taken = [];
    const near = (at) => l.slice(Math.max(0, at - 24), at);
    const kindOf = (rest) => (rest.replace(/[\s:.,/-]/g, '').length === 0 ? 'big' : PAID.test(l) || PAID.test(lines[i - 1] || '') ? 'text' : 'other');
    // a real currency sign in front
    for (const m of l.matchAll(new RegExp(`${SIGN}\\s*(${NUMBER})`, 'gi'))) {
      taken.push([m.index, m.index + m[0].length]);
      if (NOT_PAID.test(near(m.index))) continue;
      push(m[1], 'sure', kindOf(l.replace(m[0], '')), i);
    }
    const free = (at) => !taken.some(([x, y]) => at >= x && at < y);
    // a sign the reader took for ₹ (¥ $ * < …) right before a number with commas, anywhere on the line
    for (const m of l.matchAll(/(?:^|\s)[¥$€£*<>%&?=]\s?(\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?)(?=\s|$)/g)) {
      if (!free(m.index + 1) || NOT_PAID.test(near(m.index))) continue;
      taken.push([m.index, m.index + m[0].length]);
      push(m[1], 'like', kindOf(l.replace(m[0], '')), i);
    }
    // the amount alone on its line; the ₹ sign is often read as another character
    const alone = l.match(new RegExp(`^([^\\dA-Za-z\\s]|[A-Za-z?&%€£¥<]{1,2})?\\s*(${NUMBER})\\s*(?:/-)?$`));
    if (alone && free(0) && !/^\d{9,}$/.test(l.replace(/\s/g, ''))) {
      const v = num(alone[2]);
      if (NOT_PAID.test(lines[i - 1] || '') && !alone[1]) return;
      if (/,/.test(alone[2]) || (v >= 10 && l.length <= 9)) push(alone[2], alone[1] ? 'like' : '', 'big', i);
      return;
    }
    // "Paid 23,000 to …" where the sign got lost
    const said = l.match(new RegExp(`\\b(?:paid|received|amount|sent|credited|debited|transferred)(?:\\s+(?:of|a|an))*[\\s:=.-]{1,5}(${NUMBER})(?![\\d:/-])`, 'i'));
    if (said && free(said.index + said[0].length - said[1].length) && (/,/.test(said[1]) || num(said[1]) >= 100) && !/^\d{7,}$/.test(said[1]) && !NOT_PAID.test(said[0])) push(said[1], '', 'text', i);
    // a name and its amount in one row, the sign lost: “SRI MOBILES CHENNAI   3,000”
    const end = l.match(/[^\d,.:/-]\s+(\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?)$/);
    if (end && free(l.length - end[1].length) && !NOT_PAID.test(l)) push(end[1], '', PAID.test(l) ? 'text' : 'row', i);
  });
  return { words, places };
}

/**
 * Decides the amount from every place it was read, in one or more readings of the same picture. Each place allows one
 * or two values ("23,000" without a sign: 23,000 or 3,000); the amount is the value every place allows.
 * `place.look` (from the picture, see firstSign): the first character looks like a 'rupee' sign or a 'digit'.
 * → { amount, conf, clash, options } — amount 0 with `clash` when places say different things.
 */
export function decideAmount(readings) {
  const none = { amount: 0, conf: 0, clash: false, options: [] };
  const word = readings.map((r) => r.words).find(Boolean);
  if (word) return { ...none, amount: word, conf: 99 };
  const all = readings.flatMap((r, n) => r.places.map((p) => ({ ...p, n })));
  // the payment is written big, or next to "Paid / Received / Amount"; other amounts count only when there is nothing better
  const top = ['big', 'text', 'row', 'other'].find((k) => all.some((p) => p.kind === k));
  if (!top) return none;
  let main = all.filter((p) => ['big', 'text'].includes(p.kind));
  if (!main.length) main = all.filter((p) => p.kind === top);
  if (top === 'row' || top === 'other') main = main.filter((p) => p.value === main[0].value || p.alt === main[0].value || p.value === main[0].alt);
  const views = main.map((p) => {
    const bare = p.look === 'rupee' && !p.signed ? withoutSign(p.raw, '123456789') || p.alt : 0;
    const allows = bare ? [bare] : p.odd ? (p.alt ? [p.alt] : []) : p.alt && p.look !== 'digit' ? [p.value, p.alt] : [p.value];
    return { ...p, allows, firm: p.signed || !!bare || (p.look === 'digit' && !p.odd) };
  });
  const options = [...new Set(views.flatMap((v) => [...v.allows, v.value, ...(v.odd && !v.alt && v.value % 10 === 0 ? [v.value / 10] : [])]))];
  const useful = views.filter((v) => v.allows.length);
  if (!useful.length) return { ...none, clash: true, options: options.slice(0, 4) };
  const common = useful[0].allows.filter((x) => useful.every((v) => v.allows.includes(x)));
  if (!common.length) return { ...none, clash: true, options: options.slice(0, 4) };
  const amount = common.length > 1 ? Math.min(...common) : common[0]; // both possible: ₹ was read as 2 or 7
  const places = new Set(useful.map((v) => `${v.n}:${v.line}`)).size;
  const readers = new Set(useful.map((v) => v.n)).size;
  const firm = useful.some((v) => v.firm);
  let conf = common.length > 1 ? 60 : firm ? (places > 1 ? 97 : 92) : places > 1 && readers > 1 ? 91 : useful[0].alt || useful[0].odd ? 60 : 80;
  if (views.length > useful.length) conf = Math.min(conf, 88);
  return { amount, conf, clash: false, options: options.filter((x) => x !== amount).slice(0, 3) };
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
  const found = findAmounts(lines, text);
  const a = decideAmount([found]);
  const u = readUtr(lines, text);
  const app = APPS.find(([, re]) => re.test(text))?.[0] || (BANKS.test(text) ? 'Bank app' : '');
  const out = {
    amount: a.amount || '',
    amountSure: a.conf >= 90,
    amountClash: a.clash,
    amountOptions: a.options,
    found, // every amount seen, to compare several readings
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
export const mergeReads = (a, b) => joinReads([a, b]);

/**
 * Joins several readings of the same picture and says how certain each field is (`conf`, 0–100).
 * Two readings that agree: 97. One clear reading: 92. Readings that differ: 55, to be checked by hand.
 */
export function joinReads(reads) {
  const list = reads.filter(Boolean);
  const a = decideAmount(list.map((r) => r.found));
  const out = { ...list[0], amount: a.amount || '', amountSure: a.conf >= 90, amountClash: a.clash, amountOptions: a.options };
  const conf = { amount: a.amount ? a.conf : 0 };
  const squash = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const alike = (x, y, k) => (k === 'payer' ? squash(x).includes(squash(y)) || squash(y).includes(squash(x)) : squash(x) === squash(y));
  for (const k of ['date', 'time', 'utr', 'payer']) {
    const vals = list.map((r) => ({ v: r[k], sure: k !== 'utr' || r.utrSure })).filter((x) => x.v);
    // a clearly labelled UTR goes before a loose one
    const best = vals.find((x) => x.sure) || vals[0];
    out[k] = best?.v || '';
    if (k === 'time') continue;
    if (!best) conf[k] = 0;
    else {
      const same = vals.filter((x) => alike(x.v, best.v, k)).length;
      const differ = vals.some((x) => x.sure && !alike(x.v, best.v, k));
      conf[k] = differ && same < 2 ? 55 : same > 1 ? 97 : best.sure ? (k === 'payer' ? 90 : 92) : 70;
    }
  }
  out.utrSure = conf.utr >= 90;
  const app = list.map((r) => r.app).filter(Boolean);
  out.app = app.find((x) => !/bank/i.test(x)) || app[0] || '';
  out.mode = list.find((r) => r.mode !== 'UPI')?.mode && !app.some((x) => !/bank/i.test(x)) ? list.find((r) => r.mode !== 'UPI').mode : list[0].mode;
  out.conf = conf;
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
