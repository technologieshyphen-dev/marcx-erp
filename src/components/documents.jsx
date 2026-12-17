// v3 · L. Seller's original bill and other documents on purchases / units.
import { CameraIcon, ExternalLinkIcon, FileIcon, FileTextIcon, Share2Icon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BILL_STATUS, DOC_TYPES, SHAREABLE_DOCS, addDocument, setBillStatus } from '../lib/actions.js';
import { TODAY, fmtDate, fmtDateTime, inr, waLink } from '../lib/format.js';
import { useChange } from '../lib/useChange.js';
import { api, docUrl, prepareBill } from '../sync/client.js';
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
const localPreviews = new Map();
/** Opens a document: the just-uploaded copy if we have it, otherwise from the server (retrying while it syncs). */
async function openUrl(fileId, tries = 1) {
  if (localPreviews.has(fileId)) return localPreviews.get(fileId);
  for (let i = 0; ; i++) {
    try {
      return await docUrl(fileId);
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** Small preview of a photo. */
function Thumb({ doc }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let alive = true;
    if (doc.mime?.startsWith('image/'))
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
  }, [doc.fileId, doc.mime]);
  return (
    <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface2 ring-1 ring-line">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : doc.mime === 'application/pdf' ? <FileTextIcon className="h-6 w-6 text-muted" /> : <FileIcon className="h-6 w-6 text-muted" />}
    </div>
  );
}

export function AddDocSheet({ pb, unit, onClose, defaultType = 'bill' }) {
  const { c, act, user, toast } = useStore();
  const purchase = c.P(pb);
  const [f, setF] = useState({ type: defaultType, unit: unit || '', note: '', original: { shop: '', billNo: '', billDate: '', price: '', warrantyTill: '' }, warrantyTill: '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const so = (o) => setF((x) => ({ ...x, original: { ...x.original, ...o } }));
  const save = async () => {
    if (!files.length) return toast('Choose a photo or PDF', 'neg');
    setBusy(true);
    try {
      const up = [];
      for (const file of files) {
        const prepared = await prepareBill(file);
        const saved = await api.uploadDoc({ pb, ...prepared });
        localPreviews.set(saved.id, `data:${prepared.mime};base64,${prepared.data}`);
        up.push(saved);
      }
      const ok = act(
        (s) => up.forEach((file) => addDocument(s, { pb, unit: f.unit, type: f.type, file, note: f.note, original: f.original, warrantyTill: f.warrantyTill }, user)),
        { action: 'Added purchase document', ref: pb, detail: `${DOC_TYPES[f.type]} · ${up.map((x) => x.name).join(', ')}${f.unit ? ` · ${c.U(f.unit)?.serial}` : ''}` },
        `${up.length} file${up.length === 1 ? '' : 's'} saved`
      );
      if (ok) onClose();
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
      title={`Add document · ${pb}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Uploading…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Document type">
          <Select value={f.type} onChange={(e) => set({ type: e.target.value })} options={Object.entries(DOC_TYPES)} />
        </Field>
        {f.type === 'seller_id' && <Callout tone="warn">Seller ID stays private — it is never shared with a dealer.</Callout>}
        {purchase?.lines.length > 1 && (
          <Field label="For which unit">
            <Select value={f.unit} onChange={(e) => set({ unit: e.target.value })} options={[['', 'Whole purchase'], ...purchase.lines.map((u) => [u, `${c.uname(c.U(u))} · ${c.U(u)?.serial}`])]} />
          </Field>
        )}
        <Field label="Photos or PDF" hint="Up to 10 files per purchase · photos are shrunk to about 1 MB">
          <Input type="file" accept="image/*,application/pdf" capture="environment" multiple className="!py-2 text-[12px]" onChange={(e) => setFiles([...e.target.files].slice(0, 10))} />
        </Field>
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
    </Sheet>
  );
}

/** Documents of a purchase (or of one unit of it) with add / open / remove and bill status. */
export function DocsPanel({ pb, unit, compact }) {
  const { c, act, user, toast } = useStore();
  const change = useChange();
  const [add, setAdd] = useState(false);
  const [removing, setRemoving] = useState(null);
  const docs = c.docsOf(pb, unit);
  const purchase = c.P(pb);
  const units = (unit ? [unit] : purchase?.lines || []).map((u) => c.U(u)).filter(Boolean);
  const canAdd = !!purchase?.contact || ['owner', 'admin', 'accountant', 'ops'].includes(user.role);
  const open = async (d) => {
    const w = window.open('', '_blank');
    try {
      const url = await openUrl(d.fileId, 3);
      if (w) {
        if (url.startsWith('data:')) w.document.write(`<title>${DOC_TYPES[d.type]}</title><img src="${url}" style="max-width:100%">`);
        else w.location.href = url;
      }
    } catch (e) {
      w?.close();
      toast(e.message, 'neg');
    }
  };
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
          <Hint>Seller ID (Aadhaar) is never included. The dealer can only view the files.</Hint>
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
        <Callout tone="warn">No shareable file (bill, warranty card, product photo, box sticker) on {unitIds.length === 1 ? 'this unit' : 'these units'} yet.</Callout>
      )}
    </Sheet>
  );
}
