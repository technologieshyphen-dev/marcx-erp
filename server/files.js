// Files people attach: seller bills, KYC photos, payment screenshots, expense bills.
// Every upload names what it belongs to; the server decides the Drive folder and checks the login.
import crypto from 'node:crypto';
import { isAdmin } from '../src/lib/access.js';
import { DOC_TYPES, MAX_DOCS_PER_PURCHASE } from '../src/lib/actions.js';
import { TODAY } from '../src/lib/format.js';
import { AADHAAR_TYPES, canOpenKyc, isKycType } from '../src/lib/kyc.js';
import { clean, expenseFolder, kycFolder, purchaseFolder, receiptsInbox } from './layout.js';
import { canSeePurchase, visibleDocs } from './policy.js';
import { signData, readData } from './auth.js';

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
export const MAX_PHOTO = 3 * 1024 * 1024; // photos are shrunk to about 0.5 MB before upload
export const MAX_PDF = 5 * 1024 * 1024;
export const PIECE = 2 * 1024 * 1024; // a multiple of 256 KB, small enough for one request

const rand = () => crypto.randomBytes(3).toString('hex');
const find = (list, id) => (list || []).find((r) => r.id === id);

/** Checks the target and works out folder + file name. */
function place(state, user, { target = {}, type, mime, name, masked }) {
  if (!user || user.role === 'investor') throw httpError(403, 'Not allowed');
  const ext = EXT[mime];
  if (!ext) throw httpError(400, 'Only photos (JPG / PNG / WebP) or PDF');
  if (target.kind === 'expense') {
    if (!['owner', 'admin', 'accountant', 'ops'].includes(user.role)) throw httpError(403, 'Your role cannot add expense bills');
    const date = target.date || TODAY;
    return { folder: expenseFolder(state, date), name: `${date} expense bill ${rand()}.${ext}` };
  }
  if (target.kind === 'receipt') {
    if (!['owner', 'admin', 'accountant', 'ops', 'billing'].includes(user.role)) throw httpError(403, 'Your role cannot add payment screenshots');
    const date = target.date || TODAY;
    return { folder: receiptsInbox(state, date), name: `${date} payment screenshot ${rand()}.${ext}` };
  }
  if (!DOC_TYPES[type]) throw httpError(400, 'Choose the document type');
  if (isKycType(type)) {
    const pb = target.pb ? find(state.purchases, target.pb) : null;
    const contact = find(state.contacts, target.contact || pb?.contact);
    if (!contact) throw httpError(404, 'Seller not found');
    if (user.role === 'billing') throw httpError(403, 'Your role cannot add seller ID');
    if (AADHAAR_TYPES.includes(type)) {
      if (ext === 'pdf') throw httpError(400, 'Take a photo or screenshot of the Aadhaar — a PDF cannot be masked');
      if (masked !== true) throw httpError(400, 'Cover the first 8 digits and the QR code before saving an Aadhaar photo');
    }
    return { folder: kycFolder(contact), name: `${clean(DOC_TYPES[type])}${masked ? ' (masked)' : ''} ${TODAY} ${rand()}.${ext}` };
  }
  const pb = find(state.purchases, target.pb);
  if (!pb || !canSeePurchase(state, user, pb.id)) throw httpError(403, 'You cannot add files to this purchase');
  const live = (state.docs || []).filter((d) => d.pb === pb.id && d.status !== 'removed').length;
  if (live >= MAX_DOCS_PER_PURCHASE) throw httpError(400, `A purchase can keep ${MAX_DOCS_PER_PURCHASE} files — remove one first`);
  const original = clean(String(name || '').replace(/\.[^.]+$/, '')).slice(0, 40);
  return { folder: purchaseFolder(state, pb), name: `${clean(DOC_TYPES[type])}${original ? ` - ${original}` : ''} ${rand()}.${ext}` };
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
  const doc = (state.docs || []).find((d) => d.fileId === id && d.status !== 'removed');
  let what = null;
  if (doc) {
    if (isKycType(doc.type)) {
      if (!canOpenKyc(user)) throw httpError(403, 'Only the owner, an admin or the CA can open ID files');
      const k = find(state.contacts, doc.contact);
      await r.log(user, download ? 'Downloaded seller ID file' : 'Opened seller ID file', k?.name || doc.pb, `${DOC_TYPES[doc.type]}${doc.pb ? ` · ${doc.pb}` : ''}`);
    } else if (!visibleDocs(state, user).some((d) => d.id === doc.id)) throw httpError(404, 'Not found');
    what = doc.mime;
  } else {
    const money = isAdmin(user) || ['accountant', 'ops'].includes(user.role);
    const receipt = (state.receipts || []).find((x) => x.shot?.id === id);
    const expense = (state.expenses || []).find((x) => x.bill?.id === id);
    if (receipt && (money || user.role === 'billing')) what = receipt.shot.mime;
    else if (expense && money) what = expense.bill.mime;
    else throw httpError(404, 'Not found');
  }
  const f = await r.storage.readById(id);
  if (!f) throw httpError(404, 'File missing from Drive');
  return { buffer: f.buffer, mime: f.mimeType || what || 'application/octet-stream', name: f.name };
}
