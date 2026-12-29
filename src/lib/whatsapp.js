// Automatic WhatsApp messages: the texts the owner can change, and the checks WhatsApp (Meta) makes on them.
// A company may write first only with a text that WhatsApp has approved, so every text is sent there once for approval.
// The sending is in server/whatsapp.js.
export const WA_KEYS = ['voucher', 'bill', 'payment', 'reminder', 'report'];
export const WA_TEMPLATES = {
  voucher: {
    label: 'Purchase voucher to the seller',
    when: 'when a purchase bill is saved',
    pdf: 'Purchase voucher',
    vars: { name: 'Seller', company: 'Our company', voucher: 'Voucher number', date: 'Date', items: 'Items', amount: 'Bill total', paid: 'Paid now', balance: 'Still to pay' },
    text: 'Dear {name}, thank you for selling to {company}. Your purchase voucher {voucher} of {date} is attached. Items: {items}. Amount {amount}, paid {paid}. Please keep it.',
  },
  bill: {
    label: 'Sale bill to the customer',
    when: 'when a sale bill is saved',
    pdf: 'Bill',
    vars: { name: 'Buyer', company: 'Our company', bill: 'Bill number', date: 'Date', items: 'Items', amount: 'Bill total', paid: 'Received', balance: 'Still to pay' },
    text: 'Dear {name}, thank you for buying from {company}. Your bill {bill} of {date} is attached. Items: {items}. Total {amount}, balance {balance}. Thank you.',
  },
  payment: {
    label: 'Payment received',
    when: 'when a receipt is saved',
    vars: { name: 'Dealer or buyer', company: 'Our company', receipt: 'Receipt number', date: 'Date', amount: 'Amount', balance: 'Still to pay after it' },
    text: 'Dear {name}, we received {amount} on {date}. Receipt number {receipt}. Your balance with {company} is now {balance}. Thank you.',
  },
  reminder: {
    label: 'Payment reminder to dealers',
    when: 'in the morning, to dealers whose payment is late',
    vars: { name: 'Dealer', company: 'Our company', amount: 'Amount that is late', bills: 'Bills', days: 'Days since the oldest bill' },
    text: 'Dear {name}, a friendly reminder from {company}. An amount of {amount} is open for {bills}, the oldest since {days} days. Please pay it soon. If you have paid already, please ignore this message.',
  },
  report: {
    label: 'Monthly report saved',
    when: 'to you, when the month report is in Google Drive',
    vars: { company: 'Our company', month: 'Month', profit: 'Profit of the month' },
    text: 'The report of {month} for {company} is saved in Google Drive. Profit of the month: {profit}. Open MARCX ERP to see it.',
  },
};
/** Example values, shown in the preview and sent to WhatsApp with the text. */
export const WA_EXAMPLE = { name: 'Anil', company: 'MARCX', voucher: 'PV/26-27/0001', bill: 'MRC-441', receipt: 'PR/26-27/0001', date: '29-Dec-26', items: 'Daikin 1.5 ton 3 star', amount: '₹22,000', paid: '₹20,000', balance: '₹2,000', bills: 'MRC-441, MRC-442', days: '20', month: 'December 2026', profit: '₹30,000' };

export const waText = (settings, key) => settings?.whatsapp?.texts?.[key]?.text || WA_TEMPLATES[key].text;
export const waState = (settings, key) => ({ on: false, status: '', ...(settings?.whatsapp?.texts?.[key] || {}) });
export const waOn = (settings, key) => !!settings?.whatsapp?.connected && waState(settings, key).on && waState(settings, key).status === 'APPROVED';

const HOLE = /\{(\w+)\}/g;
/** What is wrong with a text, or ''. The first rules are WhatsApp's own. */
export function waProblem(key, text) {
  const t = String(text || '').trim();
  const vars = WA_TEMPLATES[key].vars;
  if (t.length < 20) return 'The text is too short';
  if (t.length > 900) return 'The text is too long (900 letters at most)';
  const wrong = [...t.matchAll(HOLE)].map((m) => m[1]).find((v) => !vars[v]);
  if (wrong) return `{${wrong}} is not known here. Use: ${Object.keys(vars).map((v) => `{${v}}`).join(' ')}`;
  if (/[{}]/.test(t.replace(HOLE, ''))) return 'A { or } is left over. Write the fields like {name}';
  if (/^\{\w+\}/.test(t)) return 'WhatsApp does not allow a field as the first word. Start with a word, e.g. “Dear {name}”';
  if (/\{\w+\}[\s.!,]*$/.test(t)) return 'WhatsApp does not allow a field as the last word. End with a word, e.g. “Thank you.”';
  if (/\{\w+\}\s*\{\w+\}/.test(t)) return 'Write a word between two fields';
  const words = t.replace(HOLE, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
  const holes = [...t.matchAll(HOLE)].length;
  if (holes && words < holes * 2 + 1) return 'WhatsApp wants more words for so many fields';
  return '';
}
/** "Dear {name}…" → { body: "Dear {{1}}…", vars: ['name', …] } as WhatsApp wants it. */
export function waCompile(text) {
  const vars = [];
  const body = String(text).trim().replace(HOLE, (_, v) => `{{${vars.push(v)}}}`);
  return { body, vars };
}
/** One line, no empty value: WhatsApp refuses line breaks and long gaps inside a field. */
export const waValue = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || '-';
export const waFill = (text, values) => String(text).replace(HOLE, (_, v) => waValue(values[v]));
/** 9847012345 → 919847012345; +966501234567 → 966501234567; '' when it is not a mobile number. */
export function waNumber(phone) {
  const p = String(phone || '').replace(/[^\d+]/g, '');
  if (/^[6-9]\d{9}$/.test(p)) return `91${p}`;
  return /^\+\d{8,15}$/.test(p) ? p.slice(1) : '';
}
export const WA_STATUS = { sent: ['Sent', 'info'], delivered: ['Delivered', 'ok'], read: ['Read', 'ok'], failed: ['Failed', 'neg'] };
