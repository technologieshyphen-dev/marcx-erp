// "Download all as one file": the papers of a purchase bill (or of all bills of a seller) as one PDF, or as a ZIP with
// the original files. Made in the browser: every file is fetched with the login, so nobody gets a paper he may not open,
// and every seller ID in it is written to the audit log.
import { docLabel, docParty } from '../lib/actions.js';
import { isKycType } from '../lib/kyc.js';
import { buyName } from '../lib/series.js';
import { fetchFile, fetchPdf, saveBlob } from './client.js';

const live = (d) => d.status !== 'removed' && d.fileId;
const safe = (s) => String(s).replace(/[^\p{L}\p{N} ._()-]+/gu, '-').trim();
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** The papers of one bill that this login can open; the seller's ID comes last. */
export function papersOf(S, pb, { withId = true } = {}) {
  const docs = (S.docs || []).filter(live);
  const own = docs.filter((d) => d.pb === pb.id && !isKycType(d.type));
  return withId ? [...own, ...docs.filter((d) => isKycType(d.type) && docParty(S, d) === pb.contact)] : own;
}

async function asJpeg(blob) {
  const img = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);
  return new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9));
}
async function addPaper(lib, out, font, label, blob) {
  const type = blob.type;
  if (type === 'application/pdf') {
    const src = await lib.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
    return;
  }
  const img = type === 'image/png' ? await out.embedPng(await blob.arrayBuffer()) : await out.embedJpg(await (type === 'image/jpeg' ? blob : await asJpeg(blob)).arrayBuffer());
  const wide = img.width > img.height * 1.15;
  const [W, H] = wide ? [841.89, 595.28] : [595.28, 841.89];
  const page = out.addPage([W, H]);
  page.drawText(label.replace(/[^\x20-\x7e]/g, ' '), { x: 36, y: H - 32, size: 11, font });
  const k = Math.min((W - 72) / img.width, (H - 84) / img.height, 2);
  page.drawImage(img, { x: (W - img.width * k) / 2, y: (H - 44 - img.height * k) / 2, width: img.width * k, height: img.height * k });
}

/** bills: purchase bills with their papers [{ pb, docs }], extra: papers that belong to the seller. onStep(text) */
async function makePdf(bills, extra, onStep) {
  const lib = await import('pdf-lib');
  const out = await lib.PDFDocument.create();
  const font = await out.embedFont(lib.StandardFonts.HelveticaBold);
  const total = bills.reduce((a, b) => a + b.docs.length + 1, 0) + extra.length;
  const missing = [];
  let n = 0;
  const paper = async (label, get) => {
    onStep?.(`File ${++n} of ${total}…`);
    try {
      await addPaper(lib, out, font, label, (await get()).blob);
    } catch (e) {
      missing.push(`${label}: ${e.message}`);
    }
  };
  for (const { pb, docs } of bills) {
    await paper(buyName(pb), () => fetchPdf('cover', pb.id));
    for (const d of docs) await paper(`${buyName(pb)}   ${docLabel(d)}`, () => fetchFile(d.fileId, { download: true }));
  }
  for (const d of extra) await paper(docLabel(d), () => fetchFile(d.fileId, { download: true }));
  if (!out.getPageCount()) throw new Error(missing[0] || 'There is nothing to put into the file');
  return { blob: new Blob([await out.save()], { type: 'application/pdf' }), missing };
}
async function makeZip(bills, extra, onStep) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const total = bills.reduce((a, b) => a + b.docs.length + 1, 0) + extra.length;
  const missing = [];
  let n = 0;
  const put = async (folder, label, i, get) => {
    onStep?.(`File ${++n} of ${total}…`);
    try {
      const { blob } = await get();
      zip.file(`${folder ? `${safe(folder)}/` : ''}${String(i).padStart(2, '0')} ${safe(label)}.${EXT[blob.type] || 'bin'}`, blob);
    } catch (e) {
      missing.push(`${label}: ${e.message}`);
    }
  };
  for (const { pb, docs } of bills) {
    const folder = bills.length > 1 || extra.length ? buyName(pb) : '';
    await put(folder, `Cover ${buyName(pb)}`, 0, () => fetchPdf('cover', pb.id));
    for (const [i, d] of docs.entries()) await put(folder, docLabel(d), i + 1, () => fetchFile(d.fileId, { download: true }));
  }
  for (const [i, d] of extra.entries()) await put('Seller ID (private)', docLabel(d), i + 1, () => fetchFile(d.fileId, { download: true }));
  return { blob: await zip.generateAsync({ type: 'blob' }), missing };
}
/** kind: 'pdf' | 'zip'. → files that could not be put in */
export async function downloadPapers(kind, name, bills, extra, onStep) {
  const { blob, missing } = await (kind === 'zip' ? makeZip : makePdf)(bills, extra, onStep);
  saveBlob(blob, `${safe(name)}.${kind}`);
  return missing;
}
