// Where every file goes in Google Drive: one folder per month (6th → 5th), then one per category.
//
//   MARCX ERP Data/
//     Live/                                   current data + MARCX ERP Data.xlsx
//     Periods/2026-12 (06 Dec 2026 - 05 Jan 2027)/
//       Purchases/MX-452 - Seller/             bill, warranty, photos
//       Sales/MX-451 - Dealer/                invoice and challan PDF
//       Receipts/R-28 - Anil/                 payment screenshots, receipt PDF
//       Returns/RET-3 - Anil/                 credit / debit note PDF
//       Expenses/                             expense bills
//       Documents/Anil 9000000000/            files of a customer that belong to no bill
//       Backup/                               monthly Excel + JSON zip
//     KYC (private)/Seller 9000000000 - Anil/ masked Aadhaar, PAN
//     Staff/Nimisha/                          photo of the staff member
//     Backups/Daily/                          last 30 days
//     Backups/Before the start 2026-12-23/    the trial entries: backup, Excel and their files
//
// A folder is a list of { name, key }: `key` is kept on the Drive folder, so renaming a party never makes a second folder.
import { shownIn } from '../src/lib/names.js';
import { DEFAULT_PERIOD_RULES, periodOf, periodRange } from '../src/lib/periods.js';
import { billName, buyName } from '../src/lib/series.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDate = (d) => `${d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

/** Only letters, digits, spaces and - _ . in names that come from people or document numbers. */
export const clean = (s) =>
  String(s ?? '')
    .replace(/[/\\]+/g, '-')
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '')
    .slice(0, 80);

export const LIVE = [{ name: 'Live', key: 'live' }];
export const JOURNAL = [...LIVE, { name: 'Save journal', key: 'journal' }];
export const EXPORTS = [{ name: 'Exports', key: 'exports' }];
export const BACKUPS = [{ name: 'Backups', key: 'backups' }];
export const DAILY = [...BACKUPS, { name: 'Daily', key: 'backups-daily' }];
export const RESTORE_TEST = [...BACKUPS, { name: 'Restore test', key: 'backups-test' }];
/** Copies made right before a big change. */
export const BEFORE = [...BACKUPS, { name: 'Before big changes', key: 'backups-before' }];
/** The monthly report files: Reports/2026-12 December. The first folder name can be changed in Settings. */
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const reportFolder = (period, name = '') => [{ name: clean(name) || 'Reports', key: `reports:${clean(name) || 'Reports'}` }, { name: `${period} ${MONTH_NAMES[+period.slice(5, 7) - 1]}`, key: `reports:${clean(name) || 'Reports'}:${period}` }];
/** What was entered before the real business started (server/start.js). */
export const archiveFolder = (day) => [...BACKUPS, { name: `Before the start ${day}`, key: `archive:${day}` }];
export const resetFolder = (day, time) => [...BACKUPS, { name: `Before the reset ${day} ${time}`, key: `archive:${day}-${time}` }];
export const ARCHIVE_ROLES = ['periods', 'kyc', 'exports'];
const PERIODS = { name: 'Periods', key: 'periods' };
const KYC = { name: 'KYC (private)', key: 'kyc' };

export const CATEGORIES = ['Purchases', 'Sales', 'Receipts', 'Returns', 'Expenses', 'Documents', 'Backup'];

export const rulesOf = (state) => state?.settings?.periodRules || DEFAULT_PERIOD_RULES;

export function periodFolder(period, rules = DEFAULT_PERIOD_RULES) {
  const { start, end } = periodRange(period, rules);
  return [PERIODS, { name: `${period} (${longDate(start)} - ${longDate(end)})`, key: `period:${period}` }];
}
export function categoryFolder(period, category, rules) {
  return [...periodFolder(period, rules), { name: category, key: `period:${period}:${category}` }];
}

const party = (state, id) => clean((state.contacts || []).find((k) => k.id === id)?.name || '');
const docFolder = (state, category, rec, contact) => {
  const rules = rulesOf(state);
  const who = party(state, contact);
  return [...categoryFolder(rec.periodOverride || periodOf(rec.date, rules), category, rules), { name: clean(shownIn(state, category === 'Purchases' ? buyName(rec) : category === 'Sales' ? billName(rec) : rec.id)) + (who ? ` - ${who}` : ''), key: `doc:${rec.id}` }];
};

export const purchaseFolder = (state, pb) => docFolder(state, 'Purchases', pb, pb.contact);
export const saleFolder = (state, sale) => docFolder(state, 'Sales', sale, sale.contact);
export const receiptFolder = (state, rec) => docFolder(state, 'Receipts', rec, rec.contact);
export const returnFolder = (state, note, contact) => docFolder(state, 'Returns', note, contact);
/** Screenshots waiting for "Confirm received" sit in the month's Receipts folder. */
export const receiptsInbox = (state, date) => categoryFolder(periodOf(date, rulesOf(state)), 'Receipts', rulesOf(state));
export const categoryDocs = (state, contact, date) => {
  const rules = rulesOf(state);
  const period = periodOf(date, rules);
  return [...categoryFolder(period, 'Documents', rules), { name: clean(`${contact.name} ${contact.phone || ''}`), key: `docs:${contact.id}:${period}` }];
};
export const expenseFolder = (state, date) => categoryFolder(periodOf(date, rulesOf(state)), 'Expenses', rulesOf(state));
export const staffFolder = (name, id) => [{ name: 'Staff', key: 'staff' }, { name: clean(name), key: `staff:${id}` }];
export const kycFolder = (contact) => [KYC, { name: clean(`Seller ${contact.phone || contact.id} - ${contact.name}`), key: `kyc:${contact.id}` }];
