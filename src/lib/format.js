const inrFormat0 = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});
const inrFormat2 = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const inr = (e) => `${e < 0 ? '-' : ''}₹${inrFormat0.format(Math.abs(Math.round(e || 0)))}`;
export const inr2 = (e) => `${e < 0 ? '-' : ''}₹${inrFormat2.format(Math.abs(e || 0))}`;
export const inrShort = (e) => {
  let t = Math.abs(e || 0);
  let n = e < 0 ? '-' : '';
  return t >= 10000000 /* 1e7 */
    ? `${n}₹${(t / 10000000) /* 1e7 */
        .toFixed(2)}Cr`
    : t >= 100000 /* 1e5 */
      ? `${n}₹${(t / 100000) /* 1e5 */
          .toFixed(2)}L`
      : t >= 1000 /* 1e3 */
        ? `${n}₹${(t / 1000) /* 1e3 */
            .toFixed(1)}k`
        : `${n}₹${Math.round(t)}`;
};
export const padNum = (e, t = 4) => String(e).padStart(t, '0');
const isoDate = (e) =>
  new Date(e.getTime() - e.getTimezoneOffset() * 60000 /* 6e4 */).toISOString().slice(0, 10);
/** Today's date in India (the company's place), wherever the phone or server is. */
export const indiaDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/** The hour (0–23) and the time "10:42" in India. */
export const indiaTime = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(/^24/, '00');
export const indiaHour = (d = new Date()) => +indiaTime(d).slice(0, 2);
/** "10:42" → "10:42 am" */
export const clock = (t) => (t ? `${((+t.slice(0, 2) + 11) % 12) + 1}:${t.slice(3, 5)} ${+t.slice(0, 2) < 12 ? 'am' : 'pm'}` : '');
// `TODAY` follows the clock: a page left open overnight and a long-running server both move to the new day.
export let TODAY = indiaDate();
export const refreshToday = () => (TODAY = indiaDate());
if (typeof window !== 'undefined') setInterval(refreshToday, 60_000);
export const fmtDate = (e) =>
  e
    ? new Date(`${e}T00:00:00`)
        .toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: '2-digit',
        })
        .replace(/ /g, '-')
        .replace('Sept', 'Sep')
    : '';
export const fmtDateTime = (e) =>
  e
    ? new Date(e).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : '';
export const daysBetween = (e, t) =>
  Math.round((new Date(`${t}T00:00:00`) - new Date(`${e}T00:00:00`)) / 86400000 /* 864e5 */);
export const monthOf = (e) => (e || '').slice(0, 7);
export const addDays = (e, t) => {
  let n = new Date(`${e}T00:00:00`);
  n.setDate(n.getDate() + t);
  return isoDate(n);
};
export const addMonthsKey = (e, t) => {
  let n = new Date(`${e}-01T00:00:00`);
  n.setMonth(n.getMonth() + t);
  return isoDate(n).slice(0, 7);
};
export const finYear = (e) => {
  let t = +e.slice(0, 4);
  let n = +e.slice(5, 7) >= 4 ? t : t - 1;
  return `${String(n).slice(2)}-${String(n + 1).slice(2)}`;
};
export const MOBILE_RE = /^[6-9]\d{9}$/;
/** Login mobile: Indian 10-digit, or any international number written with + and country code. */
export const LOGIN_PHONE_RE = /^(?:[6-9]\d{9}|\+\d{8,15})$/;
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const STATE_CODES = [
  ['01', 'Jammu and Kashmir'],
  ['02', 'Himachal Pradesh'],
  ['03', 'Punjab'],
  ['04', 'Chandigarh'],
  ['05', 'Uttarakhand'],
  ['06', 'Haryana'],
  ['07', 'Delhi'],
  ['08', 'Rajasthan'],
  ['09', 'Uttar Pradesh'],
  ['10', 'Bihar'],
  ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'],
  ['13', 'Nagaland'],
  ['14', 'Manipur'],
  ['15', 'Mizoram'],
  ['16', 'Tripura'],
  ['17', 'Meghalaya'],
  ['18', 'Assam'],
  ['19', 'West Bengal'],
  ['20', 'Jharkhand'],
  ['21', 'Odisha'],
  ['22', 'Chhattisgarh'],
  ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'],
  ['26', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['27', 'Maharashtra'],
  ['29', 'Karnataka'],
  ['30', 'Goa'],
  ['31', 'Lakshadweep'],
  ['32', 'Kerala'],
  ['33', 'Tamil Nadu'],
  ['34', 'Puducherry'],
  ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'],
  ['37', 'Andhra Pradesh'],
  ['38', 'Ladakh'],
];
export const stateFromGstin = (g) => (STATE_CODES.find((t) => t[0] === String(g || '').slice(0, 2)) || ['', ''])[1];
export const stateCode = (e) => (STATE_CODES.find((t) => t[1] === e) || ['', ''])[0];
const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const twoDigitWords = (e) =>
  e < 20 ? ONES[e] : TENS[Math.floor(e / 10)] + (e % 10 ? ` ${ONES[e % 10]}` : '');
const threeDigitWords = (e) =>
  e >= 100
    ? `${ONES[Math.floor(e / 100)]} Hundred${e % 100 ? ` ${twoDigitWords(e % 100)}` : ''}`
    : twoDigitWords(e);
export function amountInWords(e) {
  let t = Math.round(Math.abs(e || 0));
  if (!t) {
    return 'Zero Rupees Only';
  }
  let n = [];
  let r = Math.floor(t / 10000000 /* 1e7 */);
  t %= 10000000; /* 1e7 */
  let i = Math.floor(t / 100000 /* 1e5 */);
  t %= 100000; /* 1e5 */
  let a = Math.floor(t / 1000 /* 1e3 */);
  t %= 1000; /* 1e3 */
  if (r) {
    n.push(`${threeDigitWords(r)} Crore`);
  }
  if (i) {
    n.push(`${twoDigitWords(i)} Lakh`);
  }
  if (a) {
    n.push(`${twoDigitWords(a)} Thousand`);
  }
  if (t) {
    n.push(threeDigitWords(t));
  }
  return `Rupees ${n.join(' ')} Only`;
}
/** WhatsApp to a number as it is saved: 10 digits are Indian, +966… goes as it is. Of two numbers in one field the first counts. */
export const waNumber = (v) => {
  const d = String(v || '').split(/[,;/]/)[0].replace(/[^\d+]/g, '');
  return d.startsWith('+') ? d.slice(1) : d.length === 10 ? `91${d}` : d.replace(/^0+/, '');
};
/** Messages name records as people know them; names.js puts its rule in here. */
let words = (t) => t;
export const setWords = (f) => (words = f);
export const waLink = (e, t) => `https://wa.me/${waNumber(e)}?text=${encodeURIComponent(words(t))}`;
/** The phone of the company for bills and letters. The number of the first demo is never printed: better no number than a wrong one. */
const DEMO_PHONE = '9847012345';
export const isDemoPhone = (v) => String(v || '').replace(/\D/g, '').endsWith(DEMO_PHONE);
export const companyPhone = (settings) => (isDemoPhone(settings?.phone) ? '' : String(settings?.phone || '').trim());
export const uid = (e = '') => e + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
/** PR → R-27, PM → P-119 …: numbers without year and slash that never start again (see names.js). Discounts are D-1. */
export const SHORT_SERIES = { PR: 'R', RR: 'R', PM: 'P', RF: 'P', SR: 'RET', PRN: 'RET', CAP: 'INV', D: 'D', CN: 'CN', DN: 'DN', DC: 'DC', TR: 'TR', CR: 'CR', HR: 'HR', JC: 'JC', PF: 'PF' };
export function nextDocNo(e, t, n) {
  let s = e.settings?.numbers && SHORT_SERIES[t];
  if (s) return `${s}-${(e.n[s] = (+e.n[s] || 0) + 1)}`;
  if (t === 'D') t = 'CN';
  let r = `${t}/${finYear(n || TODAY)}`;
  e.n[r] = (e.n[r] || 0) + 1;
  return `${r}/${padNum(e.n[r])}`;
}

const NUMBERS = new Intl.Collator('en', { numeric: true });
/** Order of two numbers of the book: R-9 before R-28, D-2 before D-10. */
export const byNo = (a, b) => NUMBERS.compare(String(a ?? ''), String(b ?? ''));
