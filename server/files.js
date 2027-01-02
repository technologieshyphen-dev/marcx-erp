// Files people attach: seller bills, KYC photos, payment screenshots, expense bills.
// Every upload names what it belongs to; the server decides the Drive folder and checks the login.
import crypto from 'node:crypto';
import { canAdd, isAdmin, isPartner } from '../src/lib/access.js';
import { DOC_TYPES, MAX_DOCS_PER_PURCHASE, docHome, docLabel, docParty } from '../src/lib/actions.js';
import { TODAY } from '../src/lib/format.js';
import { AADHAAR_TYPES, canOpenKyc, isKycType } from '../src/lib/kyc.js';
import { categoryDocs, clean, expenseFolder, kycFolder, purchaseFolder, receiptFolder, receiptsInbox, saleFolder, staffFolder } from './layout.js';
import { canSeeBill, canUseDeal, visibleDocs } from './policy.js';
import { signData, readData } from './auth.js';

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
export const MAX_PHOTO = 3 * 1024 * 1024; // photos are shrunk to about 0.5 MB before upload
export const MAX_PDF = 5 * 1024 * 1024;
export const PIECE = 2 * 1024 * 1024; // a multiple of 256 KB, small enough for one request

const rand = () => crypto.randomBytes(3).toString('hex');
const find = (list, id) => (list || []).find((r) => r.id === id);

/** Checks the target and works out folder + file name. */
function place(state, user, { target = {}, type, typeName, mime, name, masked }) {
  if (!user || user.role === 'investor') throw httpError(403, 'Not allowed');
  const ext = EXT[mime];
  if (!ext) throw httpError(400, 'Only photos (JPG / PNG / WebP) or PDF');
  if (target.kind === 'expense') {
    if (!['owner', 'admin', 'accountant', 'ops'].includes(user.role) && !(isPartner(user) && canAdd(user, 'expenses'))) throw httpError(403, 'Your role cannot add expense bills');
    const date = target.date || TODAY;
    return { folder: expenseFolder(state, date), name: `${date} expense bill ${rand()}.${ext}` };
  }
  if (target.kind === 'staff') {
    if (!['owner', 'admin', 'accountant', 'ops'].includes(user.role)) throw httpError(403, 'Your role cannot add staff photos');
    const st = find(state.staff, target.staff);
    return { folder: staffFolder(st?.name || 'New staff', target.staff || 'new'), name: `Photo ${clean(st?.name || '')} ${TODAY} ${rand()}.${ext}` };
  }
  if (target.kind === 'receipt') {
    if (!['owner', 'admin', 'accountant', 'ops', 'billing'].includes(user.role) && !canAdd(user, 'receipts')) throw httpError(403, 'Your role cannot add payment screenshots');
    const date = target.date || TODAY;
    return { folder: receiptsInbox(state, date), name: `${date} payment screenshot ${rand()}.${ext}` };
  }
  if (isPartner(user)) throw httpError(403, 'Your login is view only');
  if (!DOC_TYPES[type]) throw httpError(400, 'Choose “What is this?” for the file');
  const party = docParty(state, target);
  if (isKycType(type)) {
    const contact = find(state.contacts, party);
    if (!contact) throw httpError(404, 'Seller not found');
    if (user.role === 'billing') throw httpError(403, 'Your role cannot add seller ID');
    if (AADHAAR_TYPES.includes(type)) {
      if (ext === 'pdf') throw httpError(400, 'Take a photo or screenshot of the Aadhaar — a PDF cannot be masked');
      if (masked !== true) throw httpError(400, 'Cover the first 8 digits and the QR code before saving an Aadhaar photo');
    }
    return { folder: kycFolder(contact), name: `${fileType({ type })}${masked ? ' (masked)' : ''} ${TODAY} ${rand()}.${ext}` };
  }
  const home = { pb: target.pb || '', sale: target.sale || '', rcpt: target.rcpt || '', contact: target.contact || '' };
  if (!canUseDeal(state, user, home)) throw httpError(403, home.pb ? 'You cannot add files to this purchase' : 'You cannot add files here');
  const [kind, id] = docHome(home);
  const here = (state.docs || []).filter((d) => d.status !== 'removed' && docHome(d)[0] === kind && docHome(d)[1] === id);
  if (here.length >= MAX_DOCS_PER_PURCHASE && !here.some((d) => d.id === target.replace)) throw httpError(400, `${kind === 'contact' ? 'A customer' : 'A deal'} can keep ${MAX_DOCS_PER_PURCHASE} files — remove one first`);
  const original = clean(String(name || '').replace(/\.[^.]+$/, '')).slice(0, 40);
  return { folder: dealFolder(state, home, party), name: `${fileType({ type, typeName })}${original ? ` - ${original}` : ''} ${rand()}.${ext}` };
}

/** Name of a type inside a file name (no slash). */
const fileType = (d) => clean(d.type === 'bill' && !d.title ? 'Original purchase bill' : docLabel(d));
function dealFolder(state, home, party) {
  const [kind, id] = docHome(home);
  if (kind === 'pb') return purchaseFolder(state, find(state.purchases, id));
  if (kind === 'sale') return saleFolder(state, find(state.sales, id));
  if (kind === 'rcpt') return receiptFolder(state, find(state.receipts, id));
  return categoryDocs(state, find(state.contacts, party), TODAY);
}

/** After "What is this?" was changed: the file gets the right name, and an ID file goes into the private folder (or out of it). */
export async function placeAgain(r, state, d) {
  const contact = find(state.contacts, docParty(state, d));
  const ext = EXT[d.mime] || 'jpg';
  const folder = isKycType(d.type) ? kycFolder(contact) : dealFolder(state, d, contact?.id);
  await r.storage.moveTo(d.fileId, folder, `${fileType(d)}${d.masked && isKycType(d.type) ? ' (masked)' : ''} ${String(d.at).slice(0, 10)} ${rand()}.${ext}`);
}

function checkSize(mime, size) {
  if (!size) throw httpError(400, 'Empty file');
  const max = mime === 'application/pdf' ? MAX_PDF : MAX_PHOTO;
  if (size > max) throw httpError(413, `File too large (max ${Math.round(max / 1024 / 1024)} MB)`);
}

/** One-request upload (photos and small PDFs). */
export async function saveUpload(r, user, body) {
  const { state } = await r.loadState();
  const mime = String(body.mime || 'image/jpeg');
  const to = place(state, user, { ...body, mime });
  const buf = Buffer.from(String(body.data || ''), 'base64');
  checkSize(mime, buf.length);
  const saved = await r.storage.saveTo(to.folder, { name: to.name, content: buf, mime, props: { marcxFile: body.type || body.target?.kind || 'file' } });
  return { id: saved.id, name: saved.name, link: saved.link || '', mime, size: buf.length, ...(body.masked ? { masked: true } : {}) };
}

/** Bigger PDFs come in pieces. The signed ticket carries everything, so any server can take the next piece. */
export async function startUpload(r, user, body) {
  const { state } = await r.loadState();
  const mime = String(body.mime || '');
  const size = +body.size || 0;
  const to = place(state, user, { ...body, mime });
  checkSize(mime, size);
  const url = await r.storage.startUpload(to.folder, { name: to.name, mime, size });
  return { ticket: signData({ typ: 'upload', url, size, mime, by: user.id }, 30 * 60_000), piece: PIECE };
}
export async function uploadPiece(r, user, body) {
  const t = readData(body.ticket);
  if (!t || t.typ !== 'upload' || t.by !== user.id) throw httpError(410, 'Upload expired — choose the file again');
  const buf = Buffer.from(String(body.data || ''), 'base64');
  const start = +body.start || 0;
  if (!buf.length || start + buf.length > t.size) throw httpError(400, 'Wrong piece');
  const f = await r.storage.uploadPiece(t.url, buf, start, t.size);
  return f ? { done: true, saved: { id: f.id, name: f.name, link: f.webViewLink || f.link || '', mime: t.mime, size: t.size } } : { done: false, next: start + buf.length };
}

/**
 * Opens a file only through the record it belongs to. ID files: owner, admin and CA, and every
 * opening is written to the audit log.
 */
export async function openFile(r, user, id, { download = false } = {}) {
  const { state } = await r.loadState();
  if (user.role === 'investor') throw httpError(404, 'Not found');
  const doc = (state.docs || []).find((d) => d.status !== 'removed' && (d.fileId === id || (d.versions || []).some((v) => v.fileId === id)));
  let what = null;
  if (doc) {
    if (isKycType(doc.type)) {
      if (!canOpenKyc(user)) throw httpError(403, 'Only the owner, an admin or the CA can open ID files');
      const k = find(state.contacts, doc.contact);
      await r.log(user, download ? 'Downloaded seller ID file' : 'Opened seller ID file', k?.name || doc.pb, `${docLabel(doc)}${doc.pb ? ` · ${doc.pb}` : ''}`);
    } else if (!visibleDocs(state, user).some((d) => d.id === doc.id)) throw httpError(404, 'Not found');
    what = doc.mime;
  } else {
    const money = isAdmin(user) || ['accountant', 'ops'].includes(user.role);
    const looks = isPartner(user); // bills of expenses, never a photo of a person
    const receipt = (state.receipts || []).find((x) => x.shot?.id === id);
    const staff = (state.staff || []).find((x) => x.photo?.id === id);
    const expense = (state.expenses || []).find((x) => x.bill?.id === id);
    if (receipt && canSeeBill(state, user, 'receipts', receipt.id)) what = receipt.shot.mime;
    else if (expense && (money || looks)) what = expense.bill.mime;
    else if (staff && (money || user.staffId === staff.id)) what = staff.photo.mime;
    else throw httpError(404, 'Not found');
  }
  const f = await r.storage.readById(id);
  if (!f) throw httpError(404, 'File missing from Drive');
  return { buffer: f.buffer, mime: f.mimeType || what || 'application/octet-stream', name: f.name };
}
