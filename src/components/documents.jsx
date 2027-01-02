// v3 · L. Seller's original bill and other documents on purchases / units.
import { BadgeCheckIcon, CameraIcon, DownloadIcon, ExternalLinkIcon, FileIcon, FileTextIcon, LockIcon, PencilIcon, RefreshCwIcon, Share2Icon, TagIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BILL_STATUS, DOC_TYPES, SHAREABLE_DOCS, addDocument, docHome, docLabel, docParty, docTypeLabel, setBillStatus } from '../lib/actions.js';
import { isAdmin, isPartner } from '../lib/access.js';
import { TODAY, fmtDate, fmtDateTime, inr, waLink } from '../lib/format.js';
import { AADHAAR_TYPES, KYC_TYPES, canOpenKyc, isKycType, maskId, showPan } from '../lib/kyc.js';
import { renameText } from '../sync/renumber.js';
import { papersOf } from '../sync/bundle.js';
import { api, downloadFile, fileUrl, prepareFile, uploadFile } from '../sync/client.js';
import { aiOn, readFile } from './ai.jsx';
import { FileButtons, MaskEditor, StagedFiles, filesProblem } from './capture.jsx';
import { useRemove } from './remove.jsx';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Field, Hint, Input, Segmented, Select, Sheet, Toggle, cx } from './ui.jsx';

const BILL_TONE = { received: 'ok', pending: 'warn', none: 'muted' };
export function BillBadge({ unit, short }) {
  const { c } = useStore();
  if (!unit) return null;
  const st = c.billStatusOf(unit);
  return <Badge tone={BILL_TONE[st]}>{short ? { received: 'Bill ✓', pending: 'Seller’s bill not added', none: 'No bill' }[st] : BILL_STATUS[st]}</Badge>;
}

// Photos just uploaded from this phone are shown at once (the server learns about them at the next sync).
export const localPreviews = new Map();
/** Opens a document: the just-uploaded copy if we have it, otherwise from the server (retrying while it syncs). */
export async function openUrl(fileId, tries = 1) {
  if (localPreviews.has(fileId)) return localPreviews.get(fileId);
  for (let i = 0; ; i++) {
    try {
      return await fileUrl(fileId);
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** Small preview of a photo. */
export function Thumb({ doc }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let alive = true;
    // ID photos are not loaded for a preview: every opening is written to the audit log.
    if (doc.mime?.startsWith('image/') && doc.fileId && (!isKycType(doc.type) || localPreviews.has(doc.fileId)))
      openUrl(doc.fileId, 4)
        .then((u) => {
          if (!alive) return;
          if (!localPreviews.has(doc.fileId)) url = u;
          setSrc(u);
        })
        .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.fileId, doc.mime, doc.type]);
  return (
    <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface2 ring-1 ring-line">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : isKycType(doc.type) ? <LockIcon className="h-5 w-5 text-muted" /> : doc.mime === 'application/pdf' ? <FileTextIcon className="h-6 w-6 text-muted" /> : <FileIcon className="h-6 w-6 text-muted" />}
    </div>
  );
}

const filled = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));
/** What "Read with AI" found on an original bill, as the details kept with that file. */
const originalOf = (r) => (r ? filled({ shop: r.shop, billNo: r.billNo, billDate: r.date, price: r.amount, warrantyTill: r.warrantyTill }) : {});

/** Opens a file in a new tab (ID files are logged by the server). */
export function useOpenFile() {
  const { toast } = useStore();
  return async (d) => {
    const w = window.open('', '_blank');
    try {
      const url = await openUrl(d.fileId, 3);
      if (w) w.location.href = url;
      else window.location.href = url;
    } catch (e) {
      w?.close();
      toast(e.message, 'neg');
    }
  };
}

/**
 * Uploads chosen files one after the other and writes each into the book. target: { pb } · { sale } · { rcpt } · { contact }
 * → the files that could not be sent (each with its error), so they can be tried again.
 */
export function useSendFiles() {
  const { act, user, saveNow } = useStore();
  return async ({ target, files, unit = '', extra = {}, onStep }) => {
    const saved = await saveNow();
    if (saved.error) return files.map((f) => ({ ...f, error: saved.error }));
    const to = Object.fromEntries(Object.entries(target).map(([k, v]) => [k, renameText(v, saved.renamed || {})]));
    const failed = [];
    for (const [i, f] of files.entries()) {
      onStep?.(files.length > 1 ? `Saving file ${i + 1} of ${files.length}…` : 'Saving the file…');
      try {
        const kyc = isKycType(f.type);
        const up = await uploadFile({ target: { kind: kyc ? 'kyc' : docHome({ pb: '', ...to })[0] === 'pb' ? 'purchase' : 'deal', ...to }, type: f.type, typeName: f.typeName, file: f.file, masked: f.file.masked });
        if (f.file.url) localPreviews.set(up.id, f.file.url);
        const ok = act((s) => addDocument(s, { ...to, unit: kyc ? '' : unit, type: f.type, typeName: f.typeName, file: up, ...(f.type === 'bill' || f.type === 'warranty' ? { ...extra, original: { ...originalOf(f.read), ...filled(extra.original) } } : { note: extra.note }) }, user), {
          action: kyc ? 'Added seller ID' : 'Added a document',
          ref: to.pb || to.sale || to.rcpt || '',
          detail: docLabel(f),
        });
        if (!ok) failed.push(f);
      } catch (e) {
        failed.push({ ...f, error: e.message });
      }
    }
    return failed;
  };
}

/**
 * Adds files to a purchase, a sale, a receipt or a customer. Every file gets its own "What is this?".
 * `kycOnly`: only Aadhaar, PAN and other ID can be chosen (from the seller's profile).
 */
/** first: what the photo is when nothing else is chosen, e.g. 'bill' from “Seller’s bill not added”. */
export function AddDocSheet({ pb, sale, rcpt, contact, unit, kycOnly, first = '', onClose }) {
  const { c, toast, S, mode } = useStore();
  const send = useSendFiles();
  const target = pb ? { pb } : sale ? { sale } : rcpt ? { rcpt } : { contact };
  const purchase = pb ? c.P(pb) : null;
  const party = docParty(S, target);
  const [f, setF] = useState({ unit: unit || '', note: '', original: { shop: '', billNo: '', billDate: '', price: '', warrantyTill: '' }, warrantyTill: '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState('');
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const so = (o) => setF((x) => ({ ...x, original: { ...x.original, ...o } }));
  const has = (t) => files.some((x) => x.type === t);
  const read = async (file) => {
    try {
      const { fields } = await readFile('bill', file.file, file.type);
      const got = originalOf(fields);
      setF((x) => ({ ...x, original: { ...x.original, ...got, ...filled(x.original) }, warrantyTill: x.warrantyTill || fields.warrantyTill || '' }));
      toast(Object.keys(got).length ? 'Filled from the photo. Check it before you save' : 'Nothing could be read');
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  const save = async () => {
    const wrong = files.length ? filesProblem(files) : 'Take a photo or choose a file';
    if (wrong) return toast(wrong, 'neg');
    setBusy('Saving…');
    const failed = await send({ target, files, unit: f.unit, extra: { note: f.note, original: f.original, warrantyTill: f.warrantyTill }, onStep: setBusy });
    setBusy('');
    const done = files.length - failed.length;
    if (done) toast(`${done} file${done === 1 ? '' : 's'} saved in Google Drive`);
    if (!failed.length) return onClose();
    setFiles(failed);
    toast(`${failed.length} not saved: ${failed[0].error || 'try again'}`, 'neg');
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={first === 'bill' ? 'Photo of the seller’s bill' : `Add files · ${pb || sale || rcpt || c.C(contact).name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!!busy || !files.length}>
            {busy || `Save ${files.length || ''} file${files.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <StagedFiles value={files} onChange={setFiles} only={kycOnly ? KYC_TYPES : undefined} first={first} hint="PDF up to 5 MB." onRead={!kycOnly && aiOn(S.settings, mode) ? read : undefined} />
        {files.some((x) => isKycType(x.type)) && (
          <Callout tone="warn">
            ID files go to {c.C(party).name}&apos;s profile and stay private: only the owner, an admin and the CA can open them, every opening is logged, and they are never shared outside.
          </Callout>
        )}
        {purchase?.lines.length > 1 && files.some((x) => x.type && !isKycType(x.type)) && (
          <Field label="For which unit">
            <Select value={f.unit} onChange={(e) => set({ unit: e.target.value })} options={[['', 'Whole purchase'], ...purchase.lines.map((u) => [u, `${c.uname(c.U(u))} · ${c.tag(u)}`])]} />
          </Field>
        )}
        {has('bill') && (
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-surface2 p-3">
            <b className="col-span-2 text-[12.5px]">From the original bill (all optional)</b>
            <Field label="Shop / seller name">
              <Input value={f.original.shop} onChange={(e) => so({ shop: e.target.value })} placeholder="Amazon / Reliance Digital…" />
            </Field>
            <Field label="Bill no.">
              <Input value={f.original.billNo} onChange={(e) => so({ billNo: e.target.value })} />
            </Field>
            <Field label="Bill date">
              <Input type="date" value={f.original.billDate} max={TODAY} onChange={(e) => so({ billDate: e.target.value })} />
            </Field>
            <Field label="Original price">
              <Input type="number" inputMode="decimal" value={f.original.price} onChange={(e) => so({ price: e.target.value })} />
            </Field>
            <Field label="Warranty valid till" className="col-span-2">
              <Input type="date" value={f.original.warrantyTill} onChange={(e) => so({ warrantyTill: e.target.value })} />
            </Field>
          </div>
        )}
        {has('warranty') && !has('bill') && (
          <Field label="Warranty valid till">
            <Input type="date" value={f.warrantyTill} onChange={(e) => set({ warrantyTill: e.target.value })} />
          </Field>
        )}
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}

/** Another answer to "What is this?" for a saved file. An Aadhaar photo must be covered first. */
export function ChangeTypeSheet({ doc, onClose }) {
  const { toast, syncNow, saveNow, S } = useStore();
  const [type, setType] = useState(doc.type);
  const [typeName, setName] = useState(doc.typeName || '');
  const [mask, setMask] = useState(null);
  const [busy, setBusy] = useState(false);
  const finish = async (file) => {
    setBusy(true);
    try {
      await saveNow();
      await api.docType(doc.id, { type, typeName, file });
      await syncNow();
      toast(`Now marked as ${type === 'other' ? typeName : DOC_TYPES[type]}`);
      onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!AADHAAR_TYPES.includes(type) || doc.masked) return finish(null);
    if (doc.mime === 'application/pdf') return toast('A PDF cannot be covered. Take a photo of the Aadhaar and upload that.', 'neg');
    setBusy(true);
    try {
      const blob = await (await fetch(await openUrl(doc.fileId, 2))).blob();
      setMask(new File([blob], doc.name || 'aadhaar.jpg', { type: blob.type || 'image/jpeg' }));
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="What is this?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || (type === doc.type && typeName === (doc.typeName || '')) || (type === 'other' && !typeName.trim())} onClick={save}>
            {busy ? 'Saving…' : AADHAAR_TYPES.includes(type) && !doc.masked ? 'Next: cover the number' : 'Save type'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Type of the file" required>
          <Select value={type} onChange={(e) => setType(e.target.value)} options={Object.entries(DOC_TYPES)} />
        </Field>
        {type === 'other' && (
          <Field label="Name" required>
            <Input value={typeName} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Courier slip" />
          </Field>
        )}
        {isKycType(type) && !isKycType(doc.type) && <Callout tone="warn">It moves to the private ID folder. After that only the owner, an admin and the CA can open it.</Callout>}
        <Hint>The change is written to the audit log.</Hint>
      </div>
      {mask && (
        <MaskEditor
          file={mask}
          title={`${DOC_TYPES[type]} · cover the number`}
          onCancel={() => setMask(null)}
          onDone={async (file) => {
            setMask(null);
            setBusy(true);
            try {
              finish(await uploadFile({ target: { kind: 'kyc', contact: docParty(S, doc) }, type, file, masked: true }));
            } catch (e) {
              toast(e.message, 'neg');
              setBusy(false);
            }
          }}
        />
      )}
    </Sheet>
  );
}

/** A better photo in the place of a saved file. An Aadhaar photo is covered first. */
function ReplaceSheet({ doc, onClose }) {
  const { toast, syncNow, saveNow, S, user } = useStore();
  const [busy, setBusy] = useState(false);
  const [mask, setMask] = useState(null);
  const [unclear, setUnclear] = useState(null);
  const send = async (file) => {
    setBusy(true);
    setUnclear(null);
    try {
      await saveNow();
      const kyc = isKycType(doc.type);
      const target = kyc ? { kind: 'kyc', contact: docParty(S, doc) } : { kind: doc.pb ? 'purchase' : 'deal', pb: doc.pb, sale: doc.sale, rcpt: doc.rcpt, contact: doc.contact, replace: doc.id };
      const up = await uploadFile({ target, type: doc.type, typeName: doc.typeName, file, masked: file.masked });
      if (file.url) localPreviews.set(up.id, file.url);
      await api.docEdit(doc.id, { file: { ...up, masked: !!file.masked } });
      await syncNow();
      toast('The new file is in its place. The old one is kept with it');
      onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const take = async ([f]) => {
    if (AADHAAR_TYPES.includes(doc.type)) return f.type === 'application/pdf' ? toast('Take a photo of the Aadhaar. A PDF cannot be covered', 'neg') : setMask(f);
    setBusy(true);
    try {
      await send(await prepareFile(f, { strict: true }));
    } catch (e) {
      if (e.unclear) setUnclear({ why: e.message, file: await prepareFile(f).catch(() => null) });
      else toast(e.message, 'neg');
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={() => !busy && onClose()} title={`Replace ${docLabel(doc)}`}>
      <div className="grid gap-3">
        {busy ? <Callout tone="info">Saving the new file…</Callout> : <FileButtons multiple={false} onFiles={take} />}
        {unclear && (
          <Callout
            tone="neg"
            title={unclear.why}
            action={
              isAdmin(user) &&
              unclear.file && (
                <Button size="sm" variant="secondary" onClick={() => send(unclear.file)}>
                  I can read it, keep it
                </Button>
              )
            }
          />
        )}
        <Hint>The type and the bill stay the same.</Hint>
      </div>
      {mask && (
        <MaskEditor
          file={mask}
          title={`${DOC_TYPES[doc.type]} · cover the number`}
          onCancel={() => setMask(null)}
          onDone={(file) => {
            setMask(null);
            send(file);
          }}
        />
      )}
    </Sheet>
  );
}

/** "Download all as one file": one PDF with a cover page, or a ZIP with the original files. */
export function DownloadAll({ name, bills, extra = [], size = 'sm' }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState('');
  const files = bills.reduce((a, b) => a + b.docs.length, 0) + extra.length;
  if (!bills.length) return null;
  const run = async (kind) => {
    setBusy('Starting…');
    try {
      const { downloadPapers } = await import('../sync/bundle.js');
      const missing = await downloadPapers(kind, name, bills, extra, setBusy);
      toast(missing.length ? `Ready, but ${missing.length} file(s) are missing: ${missing[0]}` : 'The file is ready in your downloads', missing.length ? 'neg' : 'ok');
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size={size} variant="secondary" icon={DownloadIcon} disabled={!!busy} onClick={() => run('pdf')}>
        {busy || 'Download all as one file'}
      </Button>
      <Button size={size} variant="ghost" disabled={!!busy} onClick={() => run('zip')}>
        ZIP with the original files
      </Button>
      <span className="text-[12px] text-muted">
        {files} file{files === 1 ? '' : 's'}
        {bills.length > 1 ? ` of ${bills.length} bills` : ''}
      </span>
    </div>
  );
}

/** One saved file: preview, whose it is, and what can be done with it. */
export function DocRow({ doc, showDeal, note }) {
  const { S, c, user, toast } = useStore();
  const del = useRemove('docs');
  const { saveNow, syncNow } = useStore();
  const open = useOpenFile();
  const [sheet, setSheet] = useState('');
  const kyc = isKycType(doc.type);
  const locked = !doc.fileId; // an ID file this login may not open
  const deal = c.billNo(doc.pb || doc.sale || doc.rcpt || '');
  const share = SHAREABLE_DOCS.includes(doc.type);
  const mayChange = !locked && (!kyc || canOpenKyc(user)) && user.role !== 'investor';
  const act = 'min-h-10 min-w-10';
  const rename = async (title) => {
    try {
      await saveNow();
      await api.docEdit(doc.id, { title });
      await syncNow();
      toast('Name saved');
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-line p-2.5">
      <button type="button" disabled={locked} onClick={() => open(doc)} aria-label={`Open ${docLabel(doc)}`}>
        <Thumb doc={doc} />
      </button>
      <div className="min-w-[190px] flex-1 text-[12.5px]">
        <b className="block">{docLabel(doc)}</b>
        {doc.title && <span className="block text-muted">{docTypeLabel(doc)}</span>}
        {doc.original && (doc.original.shop || doc.original.billNo) && (
          <span className="block text-muted">{[doc.original.shop, doc.original.billNo && `#${doc.original.billNo}`, doc.original.billDate && fmtDate(doc.original.billDate), doc.original.price ? inr(doc.original.price) : ''].filter(Boolean).join(' · ')}</span>
        )}
        <span className="block text-[11.5px] text-muted">{[showDeal && c.C(docParty(S, doc)).name, showDeal && (deal || 'No bill'), doc.unit && c.tag(doc.unit), doc.byName, fmtDateTime(doc.at)].filter(Boolean).join(' · ')}</span>
        {kyc && doc.type !== 'pan' && doc.masked === false && <Badge tone="neg">Old photo, number not covered — replace it</Badge>}
        {locked && <span className="block text-[11.5px] font-semibold text-muted">Only the owner, an admin and the CA can open it</span>}
        {note}
        {!locked && doc.versions?.length > 0 && (
          <button type="button" className="min-h-8 text-[11.5px] font-semibold text-brand underline" onClick={() => open(doc.versions[0])}>
            Older file of {fmtDateTime(doc.versions[0].at)}
          </button>
        )}
      </div>
      <span className="ml-auto flex flex-wrap items-center gap-0.5">
        {!locked && <Button size="icon-sm" variant="ghost" className={act} icon={ExternalLinkIcon} aria-label="Open" onClick={() => open(doc)} />}
        {!locked && <Button size="icon-sm" variant="ghost" className={act} icon={DownloadIcon} aria-label="Download" onClick={() => downloadFile(doc.fileId).catch((e) => toast(e.message, 'neg'))} />}
        {share && !locked && <Button size="icon-sm" variant="ghost" className={act} icon={Share2Icon} aria-label="Share" onClick={() => setSheet('share')} />}
        {mayChange && <Button size="icon-sm" variant="ghost" className={act} icon={PencilIcon} aria-label="Rename" onClick={() => setSheet('name')} />}
        {mayChange && <Button size="icon-sm" variant="ghost" className={act} icon={RefreshCwIcon} aria-label="Replace with a new photo" onClick={() => setSheet('replace')} />}
        {mayChange && <Button size="icon-sm" variant="ghost" className={act} icon={TagIcon} aria-label="Change the type" onClick={() => setSheet('type')} />}
        {del.allowed && <Button size="icon-sm" variant="ghost" className={cx(act, 'text-neg')} icon={Trash2Icon} aria-label={del.word} onClick={() => del.ask(doc.id)} />}
      </span>
      {sheet === 'type' && <ChangeTypeSheet doc={doc} onClose={() => setSheet('')} />}
      {sheet === 'share' && <ShareDocsSheet docs={[doc]} phone="" title={`Share ${docLabel(doc)}`} onClose={() => setSheet('')} />}
      {sheet === 'replace' && <ReplaceSheet doc={doc} onClose={() => setSheet('')} />}
      {sheet === 'name' && <RenameSheet doc={doc} onClose={() => setSheet('')} onSave={rename} />}
      {del.ui}
    </li>
  );
}

function RenameSheet({ doc, onClose, onSave }) {
  const [name, setName] = useState(docLabel(doc));
  const save = () => (onSave(name), onClose());
  return (
    <Sheet
      open
      onClose={onClose}
      title="Rename the file"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!name.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Name" hint={`Type: ${docTypeLabel(doc)}`}>
        <Input autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && save()} />
      </Field>
    </Sheet>
  );
}

/** Files of a sale, a receipt or a customer: list and "Add files". */
export function FilesPanel({ sale, rcpt, contact, empty = 'No files yet.' }) {
  const { S, user } = useStore();
  const [add, setAdd] = useState(false);
  const target = sale ? { sale } : rcpt ? { rcpt } : { contact };
  const [k, id] = docHome(target);
  const docs = (S.docs || []).filter((d) => d.status !== 'removed' && !isKycType(d.type) && docHome(d)[0] === k && docHome(d)[1] === id);
  return (
    <div className="flex flex-col gap-3">
      {docs.length > 0 && (
        <ul className="grid gap-2">
          {docs.map((d) => (
            <DocRow key={d.id} doc={d} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {!isPartner(user) && (
          <Button size="sm" variant="soft" icon={CameraIcon} onClick={() => setAdd(true)}>
            Add files
          </Button>
        )}
        {!docs.length && <Hint>{empty}</Hint>}
      </div>
      {add && <AddDocSheet {...target} onClose={() => setAdd(false)} />}
    </div>
  );
}

/** Small "KYC on file ✓" / "ID missing" mark for a seller. */
export function KycBadge({ contact }) {
  const { c } = useStore();
  if (!contact) return null;
  const n = c.kycOf(contact).length;
  if (n) return <Badge tone="ok">ID on file ✓</Badge>;
  const k = c.C(contact);
  return <Badge tone="warn">{k.idno || k.pan ? 'ID number only' : 'No seller ID'}</Badge>;
}

/** Seller's ID on their profile: files, last digits, add / open / replace. */
export function KycCard({ contact, compact }) {
  const { c, user } = useStore();
  const [add, setAdd] = useState(false);
  const k = c.C(contact);
  const docs = c.kycOf(contact);
  if (isPartner(user)) return null; // ID numbers and photos are not for partners
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <BadgeCheckIcon className={cx('h-5 w-5', docs.length ? 'text-ok' : 'text-warn')} />
        <b className="text-[13.5px]">Seller ID (KYC)</b>
        <KycBadge contact={contact} />
        <Button size="sm" variant="soft" icon={CameraIcon} className="ml-auto" onClick={() => setAdd(true)}>
          Add ID
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
        <span>
          <span className="text-muted">Aadhaar / ID</span> <b className="font-mono">{maskId(k.idno) || '—'}</b>
        </span>
        <span>
          <span className="text-muted">PAN</span> <b className="font-mono">{showPan(k.pan, user) || '—'}</b>
        </span>
      </div>
      {docs.length > 0 && (
        <ul className={cx('grid grid-cols-1 gap-2', !compact && 'lg:grid-cols-2')}>
          {docs.map((d) => (
            <DocRow key={d.id} doc={d} />
          ))}
        </ul>
      )}
      {add && <AddDocSheet contact={contact} kycOnly onClose={() => setAdd(false)} />}
    </div>
  );
}

/** Documents of a purchase (or of one unit of it) with add / open / remove and bill status. */
export function DocsPanel({ pb, unit, compact }) {
  const { S, c, act, user } = useStore();
  const [add, setAdd] = useState(false);
  const docs = c.docsOf(pb, unit).filter((d) => !isKycType(d.type));
  const purchase = c.P(pb);
  const units = (unit ? [unit] : purchase?.lines || []).map((u) => c.U(u)).filter(Boolean);
  const canAdd = !isPartner(user) && (!!purchase?.contact || ['owner', 'admin', 'accountant', 'ops'].includes(user.role));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {units.map((u) => (
          <span key={u.id} className="inline-flex items-center gap-1.5 text-[12.5px]">
            {units.length > 1 && <b className="text-[12px]">{c.mx(u)}</b>}
            <BillBadge unit={u} />
            {u.warrantyTill && <Badge tone={u.warrantyTill >= TODAY ? 'ok' : 'muted'}>Warranty till {fmtDate(u.warrantyTill)}</Badge>}
          </span>
        ))}
        {canAdd && (
          <span className="ml-auto flex gap-1.5">
            {units.some((u) => c.billStatusOf(u) === 'pending') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  act((s) => setBillStatus(s, { units: units.filter((u) => c.billStatusOf(u) === 'pending').map((u) => u.id), status: 'none' }), { action: 'Marked: seller has no bill', ref: pb }, 'Marked “no bill”', { ask: { title: 'The seller has no bill?', text: 'These items are marked “no bill”. You can still add a bill later.', yes: 'Yes, mark it' } })
                }
              >
                Seller has no bill
              </Button>
            )}
            {units.some((u) => c.billStatusOf(u) === 'pending') && (
              <Button size="sm" icon={CameraIcon} onClick={() => setAdd('bill')}>
                Add photo
              </Button>
            )}
            <Button size="sm" variant={units.some((u) => c.billStatusOf(u) === 'pending') ? 'secondary' : 'primary'} icon={units.some((u) => c.billStatusOf(u) === 'pending') ? undefined : CameraIcon} onClick={() => setAdd('file')}>
              Add file
            </Button>
          </span>
        )}
      </div>
      {docs.length ? (
        <ul className={cx('grid gap-2', !compact && 'lg:grid-cols-2')}>
          {docs.map((d) => (
            <DocRow key={d.id} doc={d} />
          ))}
        </ul>
      ) : (
        <Hint>No files yet. Add the seller&apos;s original bill, warranty card and condition photos — any time, even weeks later.</Hint>
      )}
      {purchase?.contact && !unit && <DownloadAll name={`${c.billNo(purchase.id)} ${c.C(purchase.contact).name}`} bills={[{ pb: purchase, docs: papersOf(S, purchase) }]} />}
      {purchase?.contact && <KycCard contact={purchase.contact} compact={compact} />}
      {add && <AddDocSheet pb={pb} unit={unit} first={add === 'bill' ? 'bill' : ''} onClose={() => setAdd(false)} />}
    </div>
  );
}

/** Sends bill / warranty / product photos to a dealer by WhatsApp: a view-only link that expires. Never the seller ID. */
export function ShareDocsSheet({ unitIds = [], docs: given, phone, title, onClose }) {
  const { c, act, toast, S } = useStore();
  const docs = given || unitIds.flatMap((id) => {
    const u = c.U(id);
    return u ? c.docsOf(u.pb, u.id).filter((d) => SHAREABLE_DOCS.includes(d.type)) : [];
  });
  const uniq = [...new Map(docs.map((d) => [d.id, d])).values()];
  const [pick, setPick] = useState(() => Object.fromEntries(uniq.map((d) => [d.id, true])));
  const [days, setDays] = useState('7');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const ids = uniq.filter((d) => pick[d.id]).map((d) => d.id);
      const r = await api.shareDocs({ docs: ids, days: +days });
      setLink(r.url);
      act(() => {}, { action: 'Shared bill with dealer', ref: unitIds.map((u) => c.mx(u)).join(', ') || uniq[0]?.pb || uniq[0]?.sale || '', detail: `${ids.length} file(s) · link for ${days} days` });
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const text = `${S.settings.brand} — documents${unitIds.length ? ` for ${unitIds.map((u) => `${c.uname(c.U(u))} (${c.tag(u)})`).join(', ')}` : ''}:\n${link}`;
  return (
    <Sheet open onClose={onClose} title={title || 'Share bill with dealer'}>
      {uniq.length ? (
        <div className="grid gap-3">
          {uniq.map((d) => (
            <Toggle key={d.id} checked={!!pick[d.id]} onChange={(v) => setPick({ ...pick, [d.id]: v })} label={`${docLabel(d)} · ${c.mx(d.unit) || c.billNo(d.pb || d.sale || d.rcpt || '')}`} hint={d.original?.shop || d.note || ''} />
          ))}
          <Field label="Link works for">
            <Segmented
              value={days}
              onChange={setDays}
              options={[
                ['3', '3 days'],
                ['7', '7 days'],
                ['30', '30 days'],
              ]}
            />
          </Field>
          <Hint>Only the bill, warranty card and product photos can be shared. Seller ID is never included.</Hint>
          {!link ? (
            <Button icon={Share2Icon} disabled={busy || !uniq.some((d) => pick[d.id])} onClick={make}>
              {busy ? 'Making the link…' : 'Make view-only link'}
            </Button>
          ) : (
            <div className="grid gap-2">
              <Input readOnly value={link} onFocus={(e) => e.target.select()} />
              <a href={waLink(phone || '', text)} target="_blank" rel="noreferrer">
                <Button variant="ok" icon={Share2Icon} className="w-full">
                  Send on WhatsApp
                </Button>
              </a>
            </div>
          )}
        </div>
      ) : (
        <Callout tone="warn">No shareable file (bill, warranty card, product photo) on {unitIds.length === 1 ? 'this unit' : 'these units'} yet.</Callout>
      )}
    </Sheet>
  );
}
