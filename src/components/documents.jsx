// v3 · L. Seller's original bill and other documents on purchases / units.
import { BadgeCheckIcon, CameraIcon, DownloadIcon, ExternalLinkIcon, FileIcon, FileTextIcon, LockIcon, Share2Icon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BILL_STATUS, DOC_TYPES, SHAREABLE_DOCS, addDocument, setBillStatus } from '../lib/actions.js';
import { TODAY, fmtDate, fmtDateTime, inr, waLink } from '../lib/format.js';
import { useChange } from '../lib/useChange.js';
import { AADHAAR_TYPES, KYC_TYPES, canOpenKyc, isKycType, maskId, showPan } from '../lib/kyc.js';
import { api, downloadFile, fileUrl, prepareFile, uploadFile } from '../sync/client.js';
import { FileButtons, MaskEditor } from './capture.jsx';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Field, Hint, Input, PromptDialog, Segmented, Select, Sheet, Toggle, cx } from './ui.jsx';

const BILL_TONE = { received: 'ok', pending: 'warn', none: 'muted' };
export function BillBadge({ unit, short }) {
  const { c } = useStore();
  if (!unit) return null;
  const st = c.billStatusOf(unit);
  return <Badge tone={BILL_TONE[st]}>{short ? { received: 'Bill ✓', pending: 'Bill pending', none: 'No bill' }[st] : BILL_STATUS[st]}</Badge>;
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

/** Opens a file in a new tab (ID files are logged by the server). */
function useOpenFile() {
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
 * Adds files to a purchase, or — with `contact` — a seller's ID to their profile.
 * Aadhaar photos go through the cover editor first.
 */
export function AddDocSheet({ pb, unit, contact, onClose, defaultType = 'bill' }) {
  const { c, act, user, toast, saveNow } = useStore();
  const purchase = pb ? c.P(pb) : null;
  const owner = contact || purchase?.contact || '';
  const [f, setF] = useState({ type: contact ? 'aadhaar_front' : defaultType, unit: unit || '', note: '', original: { shop: '', billNo: '', billDate: '', price: '', warrantyTill: '' }, warrantyTill: '' });
  const [files, setFiles] = useState([]);
  const [mask, setMask] = useState(null);
  const [busy, setBusy] = useState('');
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const so = (o) => setF((x) => ({ ...x, original: { ...x.original, ...o } }));
  const kyc = isKycType(f.type);
  const aadhaar = AADHAAR_TYPES.includes(f.type);
  const pick = async (list) => {
    if (aadhaar) {
      if (list[0].type === 'application/pdf') return toast('Take a photo or screenshot of the Aadhaar — a PDF cannot be covered', 'neg');
      return setMask(list[0]);
    }
    setBusy('Preparing…');
    for (const x of list.slice(0, 15)) {
      try {
        const ready = await prepareFile(x);
        setFiles((l) => [...l, ready]);
      } catch (e) {
        toast(e.message, 'neg');
      }
    }
    setBusy('');
  };
  const save = async () => {
    if (!files.length) return toast('Take a photo or choose a file', 'neg');
    setBusy('Uploading…');
    try {
      await saveNow();
      const up = [];
      for (const [i, file] of files.entries()) {
        setBusy(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading…');
        const saved = await uploadFile({ target: kyc ? { kind: 'kyc', contact: owner, pb } : { kind: 'purchase', pb }, type: f.type, file, masked: file.masked, onProgress: (p) => setBusy(`Uploading… ${Math.round(p * 100)}%`) });
        if (file.url) localPreviews.set(saved.id, file.url);
        up.push(saved);
      }
      const ok = act(
        (s) => up.forEach((file) => addDocument(s, { pb, contact: owner, unit: kyc ? '' : f.unit, type: f.type, file, note: f.note, original: f.original, warrantyTill: f.warrantyTill }, user)),
        { action: kyc ? 'Added seller ID' : 'Added purchase document', ref: pb || c.C(owner).name, detail: `${DOC_TYPES[f.type]} · ${up.length} file${up.length === 1 ? '' : 's'}${f.unit && !kyc ? ` · ${c.U(f.unit)?.serial}` : ''}` },
        `${up.length} file${up.length === 1 ? '' : 's'} saved in Google Drive`
      );
      if (ok) onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const types = contact ? KYC_TYPES.map((k) => [k, DOC_TYPES[k]]) : Object.entries(DOC_TYPES);
  return (
    <Sheet
      open
      onClose={onClose}
      title={contact ? `Add ID · ${c.C(contact).name}` : `Add document · ${pb}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!!busy || !files.length}>
            {busy || 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Document type">
          <Select
            value={f.type}
            onChange={(e) => {
              set({ type: e.target.value });
              setFiles([]);
            }}
            options={types}
          />
        </Field>
        {kyc && <Callout tone="warn">ID files stay private: only the owner, an admin and the CA can open them, every opening is logged, and they are never shared with a dealer.</Callout>}
        {!kyc && purchase?.lines.length > 1 && (
          <Field label="For which unit">
            <Select value={f.unit} onChange={(e) => set({ unit: e.target.value })} options={[['', 'Whole purchase'], ...purchase.lines.map((u) => [u, `${c.uname(c.U(u))} · ${c.U(u)?.serial}`])]} />
          </Field>
        )}
        <FileButtons onFiles={pick} busy={!!busy} multiple={!aadhaar} accept={aadhaar ? 'image/*' : undefined} />
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {files.map((x, i) => (
              <li key={i} className="relative">
                <span className="grid h-20 w-20 place-items-center overflow-hidden rounded-xl bg-surface2 ring-1 ring-line">{x.url ? <img src={x.url} alt="" className="h-full w-full object-cover" /> : <FileTextIcon className="h-7 w-7 text-muted" />}</span>
                <button type="button" aria-label="Remove" className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink text-surface" onClick={() => setFiles(files.filter((_, n) => n !== i))}>
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Hint>{contact ? 'Photos are shrunk before saving.' : 'Up to 15 files per purchase · photos about 300–500 KB, PDF up to 5 MB'}</Hint>
        {f.type === 'bill' && (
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
              <Input type="number" value={f.original.price} onChange={(e) => so({ price: e.target.value })} />
            </Field>
            <Field label="Warranty valid till" className="col-span-2">
              <Input type="date" value={f.original.warrantyTill} onChange={(e) => so({ warrantyTill: e.target.value })} />
            </Field>
          </div>
        )}
        {f.type === 'warranty' && (
          <Field label="Warranty valid till">
            <Input type="date" value={f.warrantyTill} onChange={(e) => set({ warrantyTill: e.target.value })} />
          </Field>
        )}
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
      {mask && (
        <MaskEditor
          file={mask}
          title={`${DOC_TYPES[f.type]} · cover the number`}
          onCancel={() => setMask(null)}
          onDone={(file) => {
            setFiles([file]);
            setMask(null);
          }}
        />
      )}
    </Sheet>
  );
}

/** Small "KYC on file ✓" / "ID missing" mark for a seller. */
export function KycBadge({ contact }) {
  const { c } = useStore();
  if (!contact) return null;
  const n = c.kycOf(contact).length;
  if (n) return <Badge tone="ok">KYC on file ✓</Badge>;
  const k = c.C(contact);
  return <Badge tone="warn">{k.idno || k.pan ? 'ID number only' : 'No seller ID'}</Badge>;
}

/** Seller's ID on their profile: files, last digits, add / open / replace. */
export function KycCard({ contact, pb, compact }) {
  const { c, user, toast } = useStore();
  const change = useChange();
  const open = useOpenFile();
  const [add, setAdd] = useState(false);
  const [removing, setRemoving] = useState(null);
  const k = c.C(contact);
  const docs = c.kycOf(contact);
  const mayOpen = canOpenKyc(user);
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
        <ul className={cx('grid grid-cols-1 gap-2', !compact && 'sm:grid-cols-2')}>
          {docs.map((d) => (
            <li key={d.id} className="flex min-w-0 items-center gap-2.5 rounded-xl bg-surface2 px-3 py-2 text-[12.5px]">
              <LockIcon className="h-4 w-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <b className="block">{DOC_TYPES[d.type] || 'Seller ID'}</b>
                <span className="text-[11.5px] text-muted">
                  {d.byName} · {fmtDateTime(d.at)}
                </span>
                {/* only files from before the cover tool have masked = false */}
                {d.type !== 'pan' && d.masked === false && <Badge tone="neg">Old photo, number not covered — replace it</Badge>}
              </span>
              {mayOpen && (
                <>
                  <Button size="icon-sm" variant="ghost" icon={ExternalLinkIcon} aria-label="Open ID file" onClick={() => open(d)} />
                  <Button size="icon-sm" variant="ghost" icon={DownloadIcon} aria-label="Download ID file" onClick={() => downloadFile(d.fileId).catch((e) => toast(e.message, 'neg'))} />
                </>
              )}
              <Button size="icon-sm" variant="ghost" className="text-neg" icon={Trash2Icon} aria-label="Remove ID file" onClick={() => setRemoving(d)} />
            </li>
          ))}
        </ul>
      )}
      {!mayOpen && docs.length > 0 && <Hint>Only the owner, an admin and the CA can open ID files.</Hint>}
      {add && <AddDocSheet contact={contact} pb={pb} onClose={() => setAdd(false)} />}
      <PromptDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this ID file?"
        label="Reason (an admin approves removals)"
        okText="Remove"
        tone="danger"
        onOk={(reason) => change('removeDocument', { id: removing.id, reason }, { ref: k.name, okMessage: 'ID file removed' }) && setRemoving(null)}
      />
    </div>
  );
}

/** Documents of a purchase (or of one unit of it) with add / open / remove and bill status. */
export function DocsPanel({ pb, unit, compact }) {
  const { c, act, user } = useStore();
  const change = useChange();
  const [add, setAdd] = useState(false);
  const [removing, setRemoving] = useState(null);
  const docs = c.docsOf(pb, unit).filter((d) => !isKycType(d.type));
  const openFile = useOpenFile();
  const purchase = c.P(pb);
  const units = (unit ? [unit] : purchase?.lines || []).map((u) => c.U(u)).filter(Boolean);
  const canAdd = !!purchase?.contact || ['owner', 'admin', 'accountant', 'ops'].includes(user.role);
  const open = openFile;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {units.map((u) => (
          <span key={u.id} className="inline-flex items-center gap-1.5 text-[12.5px]">
            {units.length > 1 && <span className="font-mono text-[11.5px]">{u.serial}</span>}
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
                  act((s) => setBillStatus(s, { units: units.filter((u) => c.billStatusOf(u) === 'pending').map((u) => u.id), status: 'none' }), { action: 'Marked: seller has no bill', ref: pb }, 'Marked “no bill”')
                }
              >
                Seller has no bill
              </Button>
            )}
            <Button size="sm" icon={CameraIcon} onClick={() => setAdd(true)}>
              Add file
            </Button>
          </span>
        )}
      </div>
      {docs.length ? (
        <ul className={cx('grid gap-2', !compact && 'sm:grid-cols-2')}>
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 rounded-xl border border-line p-2">
              <button type="button" onClick={() => open(d)} aria-label="Open">
                <Thumb doc={d} />
              </button>
              <div className="min-w-0 flex-1 text-[12.5px]">
                <b className="block">{DOC_TYPES[d.type]}</b>
                {d.original && (d.original.shop || d.original.billNo) && (
                  <span className="block text-muted">
                    {[d.original.shop, d.original.billNo && `#${d.original.billNo}`, d.original.billDate && fmtDate(d.original.billDate), d.original.price ? inr(d.original.price) : ''].filter(Boolean).join(' · ')}
                  </span>
                )}
                <span className="block text-[11.5px] text-muted">
                  {d.unit ? `${c.U(d.unit)?.serial} · ` : ''}
                  {d.byName} · {fmtDateTime(d.at)}
                </span>
              </div>
              <span className="flex flex-col gap-1">
                <Button size="icon-sm" variant="ghost" icon={ExternalLinkIcon} aria-label="Open" onClick={() => open(d)} />
                {canAdd && <Button size="icon-sm" variant="ghost" icon={Trash2Icon} className="text-neg" aria-label="Remove (needs approval)" onClick={() => setRemoving(d)} />}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Hint>No files yet. Add the seller&apos;s original bill, warranty card and condition photos — any time, even weeks later.</Hint>
      )}
      {purchase?.contact && <KycCard contact={purchase.contact} pb={pb} compact={compact} />}
      {add && <AddDocSheet pb={pb} unit={unit} onClose={() => setAdd(false)} />}
      <PromptDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this file?"
        label="Reason (an admin approves removals)"
        okText="Remove"
        tone="danger"
        onOk={(reason) => change('removeDocument', { id: removing.id, reason }, { ref: pb, okMessage: 'File removed' }) && setRemoving(null)}
      />
    </div>
  );
}

/** Sends bill / warranty / product photos to a dealer by WhatsApp: a view-only link that expires. Never the seller ID. */
export function ShareDocsSheet({ unitIds, phone, title, onClose }) {
  const { c, act, toast, S } = useStore();
  const docs = unitIds.flatMap((id) => {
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
      act(() => {}, { action: 'Shared bill with dealer', ref: unitIds.map((u) => c.U(u)?.serial).join(', '), detail: `${ids.length} file(s) · link for ${days} days` });
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const text = `${S.settings.brand} — documents for ${unitIds.map((u) => `${c.uname(c.U(u))} (${c.U(u)?.serial})`).join(', ')}:\n${link}`;
  return (
    <Sheet open onClose={onClose} title={title || 'Share bill with dealer'}>
      {uniq.length ? (
        <div className="grid gap-3">
          {uniq.map((d) => (
            <Toggle key={d.id} checked={!!pick[d.id]} onChange={(v) => setPick({ ...pick, [d.id]: v })} label={`${DOC_TYPES[d.type]} · ${c.U(d.unit)?.serial || c.P(d.pb)?.id}`} hint={d.original?.shop || d.note || ''} />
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
