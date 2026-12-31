// Money received from dealers: typed by hand, or read from payment screenshots (one or many).
import { AlertTriangleIcon, CheckIcon, FileSpreadsheetIcon, ImageIcon, PencilIcon, PlusIcon, SearchIcon, Share2Icon, TrashIcon, XIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { alive, allocateReceipt, findUtr, isOpenDoc, needsRetype, readingLog, recordDealerReceipt, twinReceipt } from '../lib/actions.js';
import { canAsk } from '../lib/access.js';
import { canBackdate } from '../lib/live.js';
import { isApprover } from '../lib/approvals.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { matchDealer } from '../lib/payread.js';
import { useChange } from '../lib/useChange.js';
import { api, downloadPdf, photoCanvas, prepareFile, uploadFile } from '../sync/client.js';
import { createEngine } from '../lib/engine.js';
import { useStore } from '../store.jsx';
import { EntryDate, EnteredBy } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { RemarkLine, RemarkSheet, RemarksField } from './remarks.jsx';
import { useRemove } from './remove.jsx';
import { FileButtons, PhotoViewer } from './capture.jsx';
import { FilesPanel, localPreviews, openUrl } from './documents.jsx';
import { Badge, Button, Callout, DataTable, DefList, Field, Hint, Input, Modal, Segmented, Select, cx } from './ui.jsx';
import { useOpenRef } from '../lib/openref.js';

const buyers = (S) => alive(S.contacts).filter((k) => k.types.includes('dealer') || k.types.includes('customer'));

/**
 * Reads one screenshot with two readers: one inside the browser and Google Drive's own. `onFirst` gets the browser's
 * reading at once; the returned value has both. → { file, read }
 */
export async function readShot(file, company, onFirst) {
  const isPdf = file.type === 'application/pdf';
  const ready = await prepareFile(file);
  if (isPdf) return { file: ready, read: null };
  const { readPayment } = await import('../lib/ocr.js');
  const canvas = await photoCanvas(file, 2400);
  const crop = (read) => ({ ...read, amountCrop: read.amountBox ? cropOf(canvas, read.amountBox) : '' });
  const read = await readPayment(canvas, { company }, api.ocr(ready.blob).catch(() => null), onFirst && ((r) => onFirst({ file: ready, read: crop(r) })));
  return { file: ready, read: crop(read) };
}
/** The amount as it stands on the screenshot, cut out and enlarged. */
function cropOf(canvas, b) {
  const pad = b.h * 0.7;
  const x = Math.max(0, b.x - pad * 1.6);
  const y = Math.max(0, b.y - pad);
  const w = Math.min(canvas.width - x, b.w + pad * 3.2);
  const h = Math.min(canvas.height - y, b.h + pad * 2);
  const c = document.createElement('canvas');
  const k = Math.min(2, 520 / w);
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

/** "95% sure" under a field that was read from the screenshot; below 90% it asks to be checked by hand. */
function Conf({ read, field, value, original }) {
  if (!read) return null;
  const n = read.conf?.[field] ?? 0;
  if (value !== original && String(value || '') !== String(original || '')) return <span className="text-[11.5px] font-semibold text-muted">Corrected by hand</span>;
  if (!n) return <span className="text-[11.5px] font-semibold text-warn">Not read — type it</span>;
  return n >= 90 ? <span className="text-[11.5px] text-muted">Read · {n}% sure</span> : <span className="text-[11.5px] font-semibold text-warn">Only {n}% sure — check by hand</span>;
}
const doubtful = (read, field, value) => (read && (read.conf?.[field] ?? 0) < 90 && value === (read[field] || '') ? '!border-warn !bg-warn-soft' : '');

/** Tick and, for big amounts, the amount typed once more. Used by the single form and the list of screenshots. */
export function AmountCheck({ amount, checked, again, onChange, big }) {
  return (
    <div className={cx('grid gap-2.5 rounded-2xl border p-3', checked ? 'border-ok/40 bg-ok-soft/60' : 'border-warn/50 bg-warn-soft/60')}>
      {big && (
        <Field label={`Type the amount again (${inr(amount)} is a big amount)`} required error={again && +again !== +amount ? 'Not the same as the amount above — look at the screenshot' : ''}>
          <Input type="number" inputMode="decimal" autoComplete="off" value={again} onPaste={(e) => e.preventDefault()} onChange={(e) => onChange({ amountAgain: e.target.value })} aria-label="Type the amount again" />
        </Field>
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] font-bold">
        <input type="checkbox" className="h-6 w-6" checked={checked} onChange={(e) => onChange({ amountChecked: e.target.checked })} />
        Amount checked ✓ <span className="font-normal text-muted">I looked at the screenshot: {inr(amount)}</span>
      </label>
    </div>
  );
}

/** Uploads the screenshot to the month's Receipts folder just before the receipt is saved. */
async function keepShot(shot, date) {
  if (!shot) return null;
  const saved = await uploadFile({ target: { kind: 'receipt', date }, file: shot });
  if (shot.url) localPreviews.set(saved.id, shot.url);
  return { id: saved.id, name: saved.name, mime: saved.mime };
}

const need = (empty) => (empty ? '!border-warn !bg-warn-soft' : '');

/** Units of this dealer that still have something due, picked by tick, pasted serials, or the dealer's list. */
function UnitPicker({ contact, value, onChange, amount }) {
  const { c, toast } = useStore();
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = c
    .sales()
    .filter((s) => s.contact === contact && c.saleDue(s) > 0)
    .flatMap((s) => s.lines.filter((l) => !c.isReturned(s, l)).map((l) => ({ id: l.unit, u: c.U(l.unit), s, price: l.price })))
    .filter((r) => r.u);
  const add = async (text) => {
    const { matchSerials } = await import('../lib/payread.js');
    const hit = matchSerials(text, rows.map((r) => r.u)).map((u) => u.id);
    if (!hit.length) return toast('No serial from this list is due from this dealer', 'neg');
    onChange([...new Set([...value, ...hit])]);
    toast(`${hit.length} unit${hit.length === 1 ? '' : 's'} ticked`);
  };
  const fromFile = async ([file]) => {
    setBusy(true);
    try {
      if (/\.(xlsx?|csv|txt)$/i.test(file.name)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { isXls, readXls } = await import('../lib/xls.js');
        if (isXls(bytes)) await add(readXls(bytes).flat(2).join('\n'));
        else if (/\.xlsx$/i.test(file.name)) {
          const { default: ExcelJS } = await import('exceljs/dist/exceljs.min.js').then((m) => ({ default: m.default || m }));
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(bytes.buffer);
          const cells = [];
          wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((x) => cells.push(x.text))));
          await add(cells.join('\n'));
        } else await add(await file.text());
      } else {
        const { readText } = await import('../lib/ocr.js');
        await add((await readText(await photoCanvas(file, 2600), { width: 2200 })).text);
      }
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const total = rows.filter((r) => value.includes(r.id)).reduce((a, r) => a + r.price, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste or scan serials (many at once)" className="min-w-[220px] flex-1 font-mono" onKeyDown={(e) => e.key === 'Enter' && paste.trim() && (add(paste), setPaste(''))} />
        <Button variant="secondary" icon={SearchIcon} disabled={!paste.trim()} onClick={() => (add(paste), setPaste(''))}>
          Tick them
        </Button>
      </div>
      <FileButtons compact busy={busy} multiple={false} accept=".xlsx,.xls,.csv,.txt,image/*" cameraLabel="Photo of the list" uploadLabel="Dealer's list (Excel / photo)" onFiles={fromFile} />
      {busy && <Hint>Reading the list…</Hint>}
      <ul className="scroll-thin flex max-h-[300px] flex-col gap-1 overflow-y-auto rounded-2xl border border-line p-1.5">
        {rows.map((r) => (
          <li key={r.id}>
            <label className={cx('flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-[13px]', value.includes(r.id) && 'bg-brand-soft')}>
              <input type="checkbox" className="h-4 w-4" checked={value.includes(r.id)} onChange={(e) => onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))} />
              <span className="min-w-0 flex-1">
                <b className="block truncate">{c.uname(r.u)}</b>
                <span className="font-mono text-[11.5px] text-muted">
                  {r.u.serial} · {r.s.id}
                </span>
              </span>
              <b className="num">{inr(r.price)}</b>
            </label>
          </li>
        ))}
        {!rows.length && <li className="p-4 text-center text-[13px] text-muted">No unit of this dealer has a balance due.</li>}
      </ul>
      <Hint>
        {value.length} unit{value.length === 1 ? '' : 's'} ticked · {inr(total)}
        {amount > 0 && total > 0 && Math.abs(total - amount) > 1 && (total > amount ? ` · the payment covers ${inr(amount)} of it` : ` · ${inr(amount - total)} stays as advance`)}
      </Hint>
    </div>
  );
}

/** Ticked lines in the order they were ticked → { line key: amount }. A typed amount goes before the worked-out one. */
export function sharesOut(lines, picks, own, amount) {
  let left = amount;
  const out = {};
  for (const key of picks) {
    const l = lines.find((x) => x.key === key);
    if (!l) continue;
    const v = own[key] !== undefined && own[key] !== '' ? +own[key] || 0 : Math.max(0, Math.min(left, l.due));
    out[key] = Math.round(v * 100) / 100;
    left -= v;
  }
  return { manual: out, left: Math.round(left * 100) / 100 };
}
/** "What is this money for?": every open bill and old-balance line of the dealer. Nothing is chosen for the user. */
export function PickLines({ lines, picks, own, amount, onChange, all }) {
  const { manual, left } = sharesOut(lines, picks, own, amount);
  const tick = (l, on) => onChange({ picks: on ? [...picks, l.key] : picks.filter((k) => k !== l.key), own: Object.fromEntries(Object.entries(own).filter(([k]) => k !== l.key)) });
  const open = lines.filter((l) => l.due > 0.5);
  const oldest = () => {
    let rest = amount;
    const next = [];
    for (const l of open) {
      if (rest <= 0.5) break;
      next.push(l.key);
      rest -= l.due;
    }
    onChange({ picks: next, own: {} });
  };
  if (!lines.length) return <Hint>Nothing is open for this dealer. The whole amount is kept as his advance.</Hint>;
  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
        {lines.map((l) => {
          const on = picks.includes(l.key);
          const paid = l.due <= 0.5 && !on;
          return (
            <li key={l.key} className={cx('flex items-center gap-2 pr-3', on && 'bg-brand-soft/60')}>
              <label className={cx('flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pl-3.5', paid ? 'opacity-60' : 'cursor-pointer')}>
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={on} disabled={paid} onChange={(e) => tick(l, e.target.checked)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold">{l.what || l.bill}</span>
                  <span className="block text-[12px] text-muted">
                    {[l.what && l.bill, l.kind === 'old' && !l.own ? '' : fmtDate(l.date), paid ? 'paid already' : `${inr(l.due)} due`, l.hold > 0 && `${inr(l.hold)} on hold`].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </label>
              {on && <Input type="number" inputMode="decimal" aria-label={`Amount for ${l.what || l.bill}`} className="!w-28 shrink-0 text-right font-bold" value={own[l.key] ?? (manual[l.key] || '')} onChange={(e) => onChange({ picks, own: { ...own, [l.key]: e.target.value } })} />}
            </li>
          );
        })}
      </ul>
      {!all && open.length > 1 && amount > 0 && !picks.length && (
        <button type="button" onClick={oldest} className="min-h-10 self-start text-[13px] font-semibold text-brand underline underline-offset-4">
          Fill it from the oldest line
        </button>
      )}
      {amount > 0 && picks.length > 0 && Math.abs(left) > 0.5 && <p className={cx('text-[12.5px] font-semibold', left < 0 ? 'text-neg' : 'text-accent')}>{left < 0 ? `${inr(-left)} more than the money received` : `${inr(left)} is left over and stays as his advance`}</p>}
    </div>
  );
}

/** One receipt: typed, or filled from a screenshot. With `edit`, corrects an existing one (approval for staff). */
export function DealerReceiptForm({ dealer, onClose, edit, first }) {
  const { S, c, act, user, toast } = useStore();
  const change = useChange();
  const list = buyers(S);
  const [o, setO] = useState(() => ({
    contact: edit?.contact || dealer || first?.contact || '',
    date: edit?.date || first?.date || TODAY,
    time: first?.time || '',
    amount: edit ? String(edit.amount) : first?.amount ? String(first.amount) : '',
    ...(edit ? { acct: edit.acct || '', mode: edit.mode } : first?.acct ? { acct: first.acct, mode: 'Bank' } : startVia(S, user, 'in', first?.mode || '')),
    amountChecked: false,
    amountAgain: '',
    remark: edit?.remark || '',
    remarkPrint: edit?.remarkPrint !== false,
    utr: edit?.utr || first?.utr || '',
    payer: edit?.payer || first?.payer || '',
    app: edit?.app || first?.app || '',
    alloc: edit?.alloc === 'units' ? 'units' : 'manual',
    // the lines this money is for, in the order they were ticked, and amounts typed by hand
    picks: edit ? S.pay.filter((p) => p.rcpt === edit.id && p.status !== 'cancelled' && p.doc).map((p) => (p.line ? `${p.doc}#${p.line}` : p.doc)) : [],
    own: edit ? Object.fromEntries(S.pay.filter((p) => p.rcpt === edit.id && p.status !== 'cancelled' && p.doc).map((p) => [p.line ? `${p.doc}#${p.line}` : p.doc, p.amount])) : {},
    advance: false,
    paidOn: edit?.paidOn || '',
    units: edit ? S.pay.filter((p) => p.rcpt === edit.id && p.status !== 'cancelled').flatMap((p) => p.units || []) : [],
    note: edit?.note || '',
    payers: [],
  }));
  const [shot, setShot] = useState(first?.file || null);
  const [read, setRead] = useState(first?.read || null);
  const [busy, setBusy] = useState('');
  const [reason, setReason] = useState('');
  const [split, setSplit] = useState(false);
  const [guessed, setGuessed] = useState(false); // dealer suggested from the payer name, not yet checked
  const touched = useRef(new Set()); // fields typed by hand: a later reading never overwrites them
  const set = (x, by = 'hand') => {
    if (by === 'hand') Object.keys(x).forEach((k) => touched.current.add(k));
    setO((t) => ({ ...t, ...x, ...('amount' in x && String(x.amount) !== String(t.amount) ? { amountChecked: false, amountAgain: '' } : {}) }));
  };
  const amount = +o.amount || 0;
  const big = !!shot && !edit && needsRetype(S, amount);
  const checked = !shot || edit || (o.amountChecked && (!big || +o.amountAgain === amount));
  const twin = findUtr(S, o.utr, edit?.id);
  const same = !twin && amount > 0 && o.contact ? twinReceipt(S, { contact: o.contact, amount, date: o.date }, edit?.id) : null;

  // Correcting: the book without this receipt, so that every bill of the dealer can be chosen again.
  const base = useMemo(() => {
    if (!edit) return S;
    const copy = structuredClone(S);
    copy.pay.filter((p) => p.rcpt === edit.id).forEach((p) => (p.status = 'cancelled'));
    return copy;
  }, [S, edit]);
  const lines = useMemo(() => (o.contact ? (edit ? createEngine(base) : c).dealerLines(o.contact, { all: !!edit }) : []), [base, c, edit, o.contact]);
  const given = sharesOut(lines, o.picks, o.own, amount);
  const manual = Object.fromEntries(Object.entries(given.manual).filter(([, v]) => v > 0));
  // The split shown before saving is worked out by the same code that saves it.
  const plan = useMemo(() => {
    if (!o.contact || !amount) return { rows: [], advance: 0 };
    try {
      return allocateReceipt(base, { ...o, manual, amount });
    } catch (e) {
      return { rows: [], advance: 0, error: e.message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, o, amount]);
  const openLines = lines.filter((l) => l.due > 0.5);
  const mustPick = o.alloc === 'manual' && openLines.length > 0 && !Object.keys(manual).length && !o.advance;
  const freeDate = !!edit || canBackdate(S.settings, user);

  const fill = (x) => {
    const free = (k) => !touched.current.has(k);
    const put = {};
    if (free('amount')) put.amount = x.amount ? String(x.amount) : '';
    if (free('date') && x.date && freeDate) put.date = x.date;
    put.paidOn = x.date || '';
    for (const k of ['time', 'utr', 'payer', 'app']) if (free(k)) put[k] = x[k];
    if (free('acct')) Object.assign(put, startVia(S, user, 'in', x.mode));
    if (!dealer && free('contact')) {
      const guess = matchDealer(x.payer, buyers(S), S.receipts);
      setGuessed(!!guess?.id && !guess.sure);
      if (guess?.id) put.contact = guess.id;
    }
    set(put, 'read');
  };
  const pick = async ([file]) => {
    setBusy('Reading the screenshot…');
    touched.current = new Set();
    try {
      const r = await readShot(file, S.settings.company, (early) => {
        setShot(early.file);
        setRead(early.read);
        fill(early.read);
        setBusy('Checking with the second reader…');
      });
      setShot(r.file);
      setRead(r.read);
      if (r.read) {
        fill(r.read);
        toast(r.read.amountClash ? 'The amount was not clear — type it from the screenshot' : r.read.missing.length ? 'Read — please fill the yellow fields' : 'Read — please compare with the screenshot', r.read.amountClash ? 'neg' : 'ok');
      }
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const save = async () => {
    if (!o.contact) return toast('Choose the dealer', 'neg');
    if (!(amount > 0)) return toast('Enter the amount received', 'neg');
    if (twin) return toast(`This payment is already entered on ${twin.rcpt || twin.id}`, 'neg');
    if (mustPick) return toast('Tick what this money is for, or “Keep it as advance”', 'neg');
    if (plan.error) return toast(plan.error, 'neg');
    if (!checked) return toast(big && +o.amountAgain !== amount ? 'Type the amount again to confirm it' : 'Look at the screenshot and tick “Amount checked”', 'neg');
    if (edit) {
      if (await change('editReceipt', { id: edit.id, contact: o.contact, date: o.date, time: o.time, acct: o.acct, mode: o.mode, utr: o.utr, payer: o.payer, app: o.app, note: o.note, remark: o.remark, remarkPrint: o.remarkPrint, alloc: o.alloc, amount, manual: o.alloc === 'manual' ? manual : undefined, units: o.alloc === 'units' ? o.units : undefined, reason }, { ref: edit.id, summary: `${inr(edit.amount)} → ${inr(amount)}`, okMessage: 'Receipt corrected' })) onClose();
      return;
    }
    setBusy('Saving…');
    try {
      const saved = await keepShot(shot, o.date);
      const ok = await act((s) => recordDealerReceipt(s, { ...o, paidOn: o.paidOn && o.paidOn !== o.date ? o.paidOn : '', manual, amount, shot: saved, read, checkedBy: user.name, payers: split ? o.payers : [] }), { action: 'Dealer receipt', detail: [`${c.C(o.contact).name} · ${inr(amount)}`, `for ${Object.keys(manual).map((k) => lines.find((l) => l.key === k)?.bill).join(', ') || (o.alloc === 'units' ? 'chosen items' : 'advance')}`, o.utr && `UTR ${o.utr}`, readingLog(read, { ...o, amount })].filter(Boolean).join(' · ') }, `Received ${inr(amount)} · balance updated`, { ask: { title: `Save ${inr(amount)} from ${c.C(o.contact).name}?`, lines: [['Amount', inr(amount), true], ['Received by', o.mode], o.utr && ['UPI / bank number', o.utr], ['Date', fmtDate(o.date)]], yes: 'Yes, the money is received' } });
      if (ok) onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const balance = o.contact ? c.ledger(o.contact).balance : 0;
  const payerSum = o.payers.reduce((a, p) => a + (+p.amount || 0), 0);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={edit ? `Correct ${edit.id}` : 'Receive payment'}
      sub={edit ? 'Every bill and old-balance line of the dealer can be chosen again' : 'Type it or upload the payment screenshot, then tick what the money is for'}
      footer={
        <>
          <div className="mr-auto text-[13px]">
            {o.contact && !edit && (
              <>
                <span className="text-muted">Balance</span> <b className="num">{inr(balance)}</b> → <b className="num text-pos">{inr(balance - amount)}</b>
              </>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" icon={CheckIcon} disabled={busy === 'Saving…' || busy === 'Reading the screenshot…' || !!twin || !checked} onClick={save}>
            {busy === 'Saving…' ? busy : edit ? 'Save change' : 'Confirm received'}
          </Button>
        </>
      }
    >
      <div className={cx(shot?.url && !edit && 'grid gap-4 md:grid-cols-[minmax(220px,300px)_1fr] md:gap-6')}>
        {shot?.url && !edit && (
          <div className="md:sticky md:top-0 md:self-start">
            <PhotoViewer src={shot.url} title="Payment screenshot" className="max-h-[34dvh] md:max-h-[62dvh]" />
            <div className="mt-2 flex gap-2">
              <FileButtons compact multiple={false} busy={!!busy} onFiles={pick} uploadLabel="Other screenshot" cameraLabel="Photo" />
              <Button size="icon-sm" variant="ghost" icon={XIcon} aria-label="Remove screenshot" onClick={() => (setShot(null), setRead(null))} />
            </div>
          </div>
        )}
      <div className="flex min-w-0 flex-col gap-5">
        {!edit && !shot?.url && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-brand/40 bg-brand-soft/40 p-3">
            <ImageIcon className="h-8 w-8 text-brand" />
            <div className="min-w-0 flex-1">
              <b className="block text-[13.5px]">{shot ? 'PDF added' : 'Payment screenshot (GPay, PhonePe, Paytm, bank)'}</b>
              <span className="text-[12px] text-muted">{busy || (shot ? 'Saved with the receipt. Type the details from it.' : 'Amount, date, UTR and payer are filled in for you — you only check them.')}</span>
              <div className="mt-2">
                <FileButtons compact multiple={false} busy={!!busy} onFiles={pick} uploadLabel="Upload screenshot" />
              </div>
            </div>
            {shot && <Button size="icon-sm" variant="ghost" icon={XIcon} aria-label="Remove file" onClick={() => (setShot(null), setRead(null))} />}
          </div>
        )}
        {busy && shot?.url && <Hint>{busy}</Hint>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="col-span-2 flex flex-col gap-2 sm:col-span-4">
            {read?.amountClash && !o.amount && (
              <Callout tone="neg" title="The amount was not clear, so it is not filled in">
                {read.amountOptions.length ? 'Look at the screenshot and choose, or type it.' : 'Type it from the screenshot.'}
              </Callout>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received" required>
                <Input type="number" inputMode="decimal" value={o.amount} className={cx('!text-[18px] font-bold', read && !o.amount ? '!border-neg !bg-neg-soft' : doubtful(read, 'amount', +o.amount || ''))} onChange={(e) => set({ amount: e.target.value })} />
                <Conf read={read} field="amount" value={amount} original={read?.amount || 0} />
              </Field>
              {read?.amountCrop && (
                <div className="min-w-0">
                  <span className="mb-1 block text-[12px] font-semibold text-muted">On the screenshot it says</span>
                  <img src={read.amountCrop} alt="The amount on the screenshot" className="max-h-16 max-w-full rounded-lg ring-1 ring-line" />
                </div>
              )}
            </div>
            {read?.amountOptions?.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="text-muted">{o.amount ? 'Or is it' : 'Is it'}</span>
                {read.amountOptions
                  .filter((v) => v !== amount)
                  .map((v) => (
                    <Button key={v} size="sm" variant="secondary" onClick={() => set({ amount: String(v) })}>
                      {inr(v)}
                    </Button>
                  ))}
              </div>
            )}
            {shot && !edit && amount > 0 && <AmountCheck amount={amount} checked={o.amountChecked} again={o.amountAgain} big={big} onChange={(x) => set(x, 'check')} />}
          </div>
          <Field label="Dealer" required className="col-span-2" hint={guessed ? `Chosen from the payer name “${o.payer}” — check it` : ''}>
            <Select value={o.contact} className={need((!o.contact || guessed) && read)} onChange={(e) => (setGuessed(false), set({ contact: e.target.value, picks: [], own: {}, units: [], advance: false }))} options={[['', 'Choose…'], ...list.map((k) => [k.id, `${k.name} · due ${inr(c.ledger(k.id).balance)}`])]} />
          </Field>
          {freeDate ? (
            <Field label="Date" required className="col-span-2">
              <Input type="date" max={TODAY} value={o.date} className={doubtful(read, 'date', o.date) || need(read && !read.date)} onChange={(e) => set({ date: e.target.value })} />
              <Conf read={read} field="date" value={o.date} original={read?.date || ''} />
            </Field>
          ) : (
            <div className="col-span-2">
              <EntryDate value={o.date} onChange={(date) => set({ date })} />
              {o.paidOn && o.paidOn !== TODAY && <Hint className="mt-1">The dealer paid on {fmtDate(o.paidOn)}; it is noted on the receipt.</Hint>}
            </div>
          )}
          <AccountField className="col-span-2" label="Received by" use="in" acct={o.acct} mode={o.mode} onChange={set} />
          <Field label="App / bank" className="col-span-2">
            <Input value={o.app} onChange={(e) => set({ app: e.target.value })} placeholder="GPay" />
          </Field>
          <Field label="UPI transaction ID / UTR / cheque no" className="col-span-2" error={twin ? `This payment is already entered on ${twin.rcpt || twin.id}` : ''}>
            <Input value={o.utr} className={cx('font-mono', twin ? '!border-neg' : doubtful(read, 'utr', o.utr) || need(read && !o.utr && o.mode !== 'Cash'))} onChange={(e) => set({ utr: e.target.value.toUpperCase() })} placeholder={o.mode === 'Cash' ? 'Not needed for cash' : '12 digits for UPI'} />
            {!twin && <Conf read={read} field="utr" value={o.utr} original={read?.utr || ''} />}
          </Field>
          <Field label="Paid by (name on the account)" className="col-span-2">
            <Input value={o.payer} className={doubtful(read, 'payer', o.payer) || need(read && !o.payer)} onChange={(e) => set({ payer: e.target.value })} />
            <Conf read={read} field="payer" value={o.payer} original={read?.payer || ''} />
          </Field>
          <RemarksField className="col-span-2 sm:col-span-4" remark={o.remark} remarkPrint={o.remarkPrint} onChange={set} />
        </div>
        {same && (
          <Callout tone="warn" icon={AlertTriangleIcon} title="Same dealer, same amount, same day">
            {same.id} is also {inr(same.amount)} on {fmtDate(same.date)}. Save only if this is a second payment.
          </Callout>
        )}
        {!edit && (
          <div>
            <button type="button" className="text-[12.5px] font-semibold text-brand" onClick={() => (setSplit(!split), !o.payers.length && set({ payers: [{ name: '', amount: '', ref: '' }] }))}>
              {split ? '− One payer only' : '+ Money came from several accounts'}
            </button>
            {split && (
              <div className="mt-2 flex flex-col gap-2">
                {o.payers.map((p, i) => (
                  <div key={i} className="grid grid-cols-[1fr_100px_1fr_auto] gap-2">
                    {['name', 'amount', 'ref'].map((k) => (
                      <Input key={k} value={p[k]} type={k === 'amount' ? 'number' : 'text'} placeholder={{ name: 'Name', amount: '₹', ref: 'UTR' }[k]} onChange={(e) => set({ payers: o.payers.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)) })} />
                    ))}
                    <Button size="icon" variant="ghost" icon={TrashIcon} aria-label="Remove payer" onClick={() => set({ payers: o.payers.filter((_, n) => n !== i) })} />
                  </div>
                ))}
                <div className="flex items-center gap-3">
                  <Button size="sm" variant="soft" icon={PlusIcon} onClick={() => set({ payers: [...o.payers, { name: '', amount: '', ref: '' }] })}>
                    Add payer
                  </Button>
                  {payerSum > 0 && Math.abs(payerSum - amount) >= 1 && <span className="text-[12px] font-semibold text-neg">Adds up to {inr(payerSum)}, should be {inr(amount)}</span>}
                </div>
              </div>
            )}
          </div>
        )}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <b className="text-[14px]">What is this money for?</b>
            <Segmented value={o.alloc} onChange={(alloc) => set({ alloc })} options={[['manual', 'Bills'], ['units', 'Single items']]} className="w-full sm:w-64" />
          </div>
          {o.alloc === 'units' ? (
            <UnitPicker contact={o.contact} value={o.units} onChange={(units) => set({ units })} amount={amount} />
          ) : o.contact ? (
            <PickLines lines={lines} picks={o.picks} own={o.own} amount={amount} all={!!edit} onChange={(x) => set({ ...x, advance: false })} />
          ) : (
            <Hint>Choose the dealer first.</Hint>
          )}
          {o.alloc === 'manual' && openLines.length > 0 && !o.picks.length && (
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-surface2 px-3.5 text-[13.5px]">
              <input type="checkbox" className="h-5 w-5" checked={o.advance} onChange={(e) => set({ advance: e.target.checked })} /> Not for one of these. Keep it as his advance
            </label>
          )}
          {plan.error && amount > 0 && <p className="mt-2 text-[12.5px] font-semibold text-neg">{plan.error}</p>}
          {o.alloc === 'units' && plan.advance > 0 && <p className="mt-2 text-[12.5px] font-semibold text-accent">{inr(plan.advance)} stays as his advance</p>}
        </div>
        {edit && (
          <Field label="Reason for the change" required hint="Kept in the audit log">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
      </div>
    </Modal>
  );
}

/** Many screenshots at once: one row per payment with the read values, tick and confirm all. */
export function ManyScreenshots({ onClose, dealer }) {
  const { S, c, act, toast, user } = useStore();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(null);
  const patch = (key, x) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...x } : r)));
  const add = async (files) => {
    const list = files.slice(0, 30).map((f) => ({ key: Math.random().toString(36).slice(2), src: f, state: 'wait', on: false }));
    setRows((l) => [...l, ...list]);
    for (const [i, r] of list.entries()) {
      setBusy(`Reading ${i + 1} of ${list.length}…`);
      try {
        const x = await readShot(r.src, S.settings.company);
        const v = x.read || {};
        const guess = dealer ? { id: dealer, sure: true } : matchDealer(v.payer, buyers(S), S.receipts);
        patch(r.key, { state: 'ready', file: x.file, read: x.read, amount: v.amount || '', date: v.date || TODAY, time: v.time || '', utr: v.utr || '', payer: v.payer || '', app: v.app || '', ...startVia(S, user, 'in', v.mode || 'UPI'), contact: guess.id, dealerSure: guess.sure, dateSure: !!v.date, on: false });
      } catch (e) {
        patch(r.key, { state: 'error', error: e.message });
      }
    }
    setBusy('');
  };
  const problem = (r) => {
    if (r.state === 'done') return '';
    if (r.state !== 'ready') return r.error || 'Reading…';
    if (!r.contact) return 'Choose the dealer';
    if (!(+r.amount > 0)) return r.read?.amountClash ? 'The amount was not clear — press Fix and type it' : 'Amount missing — press Fix and type it';
    if (c.dealerLines(r.contact).length > 1 && !r.picks?.length && !r.advance) return 'Press Fix and tick what it is for';
    if (needsRetype(S, +r.amount) && +r.amountAgain !== +r.amount) return `${inr(+r.amount)} — press Fix and type the amount again`;
    const t = findUtr(S, r.utr);
    if (t) return `Already entered on ${t.rcpt || t.id}`;
    const k = (v) => String(v || '').replace(/\W/g, '').toUpperCase();
    if (k(r.utr).length >= 6 && rows.some((x) => x.key !== r.key && x.state !== 'done' && rows.indexOf(x) < rows.indexOf(r) && k(x.utr) === k(r.utr))) return 'Same UTR as another row';
    return '';
  };
  const ticked = rows.filter((r) => r.on && r.state === 'ready' && !problem(r));
  const save = async () => {
    let n = 0;
    for (const r of ticked) {
      setBusy(`Saving ${n + 1} of ${ticked.length}…`);
      try {
        const shot = await keepShot(r.file, r.date);
        const lines = c.dealerLines(r.contact);
        const { manual } = sharesOut(lines, r.picks?.length ? r.picks : r.advance ? [] : lines.map((l) => l.key), r.own || {}, +r.amount);
        const ok = await act((s) => recordDealerReceipt(s, { contact: r.contact, amount: +r.amount, date: canBackdate(S.settings, user) ? r.date : TODAY, paidOn: r.date !== TODAY ? r.date : '', time: r.time, mode: r.mode, acct: r.acct, utr: r.utr, payer: r.payer, app: r.app, shot, read: r.read, checkedBy: user.name, amountChecked: true, amountAgain: r.amountAgain, alloc: 'manual', manual }), { action: 'Dealer receipt', detail: [`${c.C(r.contact).name} · ${inr(+r.amount)}`, r.utr && `UTR ${r.utr}`, readingLog(r.read, r)].filter(Boolean).join(' · ') }, undefined, { ask: { title: `Save ${inr(+r.amount || 0)} from ${c.C(r.contact).name}?`, lines: [['Amount', inr(+r.amount || 0), true], ['Received by', r.mode], r.utr && ['UPI / bank number', r.utr]], yes: 'Yes, the money is received' } });
        if (ok) patch(r.key, { state: 'done', on: false }), n++;
      } catch (e) {
        patch(r.key, { state: 'error', error: e.message, on: false });
      }
    }
    setBusy('');
    toast(`${n} payment${n === 1 ? '' : 's'} saved`);
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Several payment screenshots"
      sub="One row per payment. Compare each amount with its screenshot, tick “Amount checked”, then confirm all."
      footer={
        <>
          <span className="mr-auto text-[13px]">
            {ticked.length} ticked · <b className="num">{inr(ticked.reduce((a, r) => a + (+r.amount || 0), 0))}</b>
          </span>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button variant="ok" icon={CheckIcon} disabled={!ticked.length || !!busy} onClick={save}>
            {busy || `Confirm ${ticked.length} received`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <FileButtons onFiles={add} busy={!!busy} uploadLabel="Choose screenshots" />
        {busy && <Hint>{busy}</Hint>}
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const bad = problem(r);
            return (
              <li key={r.key} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-2.5', r.state === 'done' ? 'border-ok/40 bg-ok-soft' : bad && r.state === 'ready' ? 'border-warn/40 bg-warn-soft/60' : 'border-line')}>
                {r.file?.url ? <PhotoViewer src={r.file.url} title="Payment screenshot" className="h-20 w-14 object-cover" compact /> : <ImageIcon className="h-6 w-6 text-muted" />}
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <b className="num font-display text-[16px]">{r.amount ? inr(+r.amount) : '—'}</b>
                    {r.read?.amountCrop && <img src={r.read.amountCrop} alt="The amount on the screenshot" className="h-7 max-w-[130px] rounded object-contain ring-1 ring-line" />}
                    {r.read && r.amount && +r.amount === r.read.amount && (r.read.conf?.amount || 0) < 90 && <Badge tone="warn">Only {r.read.conf?.amount || 0}% sure</Badge>}
                    <span>{r.date ? fmtDate(r.date) : ''}</span>
                    {r.state === 'ready' && r.dateSure === false && <Badge tone="warn">Date not read — today?</Badge>}
                    <span className="text-muted">{r.app}</span>
                  </div>
                  <div className="truncate text-muted">
                    {r.payer || 'Payer not read'} · <span className="font-mono">{r.utr || 'no UTR'}</span>
                  </div>
                  <div>{r.state === 'done' ? <b className="text-ok">Saved</b> : bad ? <b className="text-warn">{bad}</b> : <span>→ {c.C(r.contact).name} {r.dealerSure === false && <Badge tone="warn">Check the dealer</Badge>} <span className="text-muted">for {lineNames(c, r)}</span></span>}</div>
                </div>
                {r.state === 'ready' && (
                  <Select value={r.contact} className="h-10 w-full !py-0 sm:w-48" aria-label="Dealer" onChange={(e) => patch(r.key, { contact: e.target.value, dealerSure: true, picks: [], own: {}, advance: false, on: false })} options={[['', 'Dealer…'], ...buyers(S).map((k) => [k.id, k.name])]} />
                )}
                {r.state === 'ready' && <Button size="sm" variant="secondary" icon={PencilIcon} onClick={() => setOpen(r)}>Fix</Button>}
                {r.state !== 'done' && <Button size="icon-sm" variant="ghost" icon={TrashIcon} aria-label="Remove" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} />}
                {r.state === 'ready' && !bad && (
                  <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl bg-surface2 px-3 text-[13.5px] font-bold">
                    <input type="checkbox" aria-label="Amount checked" className="h-6 w-6" checked={!!r.on} onChange={(e) => patch(r.key, { on: e.target.checked })} />
                    Amount checked ✓ <span className="font-normal text-muted">{inr(+r.amount)}</span>
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        {!rows.length && <Callout tone="info">Choose all the screenshots together. Each one becomes a payment; a UTR that is already in the book is blocked.</Callout>}
      </div>
      {open && <FixRow row={open} onClose={() => setOpen(null)} onSave={(x) => (patch(open.key, { ...x, amount: +x.amount || '', dateSure: true, on: false }), setOpen(null))} />}
    </Modal>
  );
}
const lineNames = (c, r) => {
  const lines = c.dealerLines(r.contact);
  const mine = r.picks?.length ? lines.filter((l) => r.picks.includes(l.key)) : r.advance ? [] : lines;
  return mine.map((l) => l.what || l.bill).join(', ') || 'advance';
};
function FixRow({ row, onClose, onSave }) {
  const { S, c } = useStore();
  const lines = row.contact ? c.dealerLines(row.contact) : [];
  const [f, setF] = useState({ picks: row.picks || [], own: row.own || {}, advance: !!row.advance, amount: String(row.amount || ''), amountAgain: '', date: row.date, utr: row.utr, payer: row.payer, app: row.app, acct: row.acct, mode: row.mode });
  const big = needsRetype(S, +f.amount);
  const inp = (k, label, extra = {}) => (
    <Field label={label}>
      <Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
      <Conf read={row.read} field={k} value={k === 'amount' ? +f.amount || 0 : f[k]} original={row.read?.[k] || (k === 'amount' ? 0 : '')} />
    </Field>
  );
  return (
    <Modal
      open
      onTop
      wide
      onClose={onClose}
      title="Compare with the screenshot"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={big && +f.amountAgain !== +f.amount} onClick={() => onSave(f)}>
            Done
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[minmax(220px,300px)_1fr] md:gap-6">
        {row.file?.url && <PhotoViewer src={row.file.url} title="Payment screenshot" className="max-h-[34dvh] md:max-h-[62dvh]" />}
        <div className="grid grid-cols-2 content-start gap-3">
          {inp('amount', 'Amount', { type: 'number', inputMode: 'decimal', className: '!text-[18px] font-bold' })}
          {inp('date', 'Date', { type: 'date', max: TODAY })}
          {big && (
            <Field className="col-span-2" label="Type the amount again" required error={f.amountAgain && +f.amountAgain !== +f.amount ? 'Not the same as the amount above' : ''}>
              <Input type="number" inputMode="decimal" autoComplete="off" value={f.amountAgain} onPaste={(e) => e.preventDefault()} onChange={(e) => setF({ ...f, amountAgain: e.target.value })} />
            </Field>
          )}
          <div className="col-span-2">{inp('utr', 'UTR / transaction ID', { className: 'font-mono' })}</div>
          <div className="col-span-2">{inp('payer', 'Paid by')}</div>
          <AccountField className="col-span-2" label="Received by" use="in" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          {row.contact && (
            <div className="col-span-2">
              <b className="mb-2 block text-[13.5px]">What is it for? · {c.C(row.contact).name}</b>
              <PickLines lines={lines} picks={f.picks} own={f.own} amount={+f.amount || 0} onChange={(x) => setF({ ...f, ...x, advance: false })} />
              {lines.length > 0 && !f.picks.length && (
                <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-surface2 px-3.5 text-[13.5px]">
                  <input type="checkbox" className="h-5 w-5" checked={f.advance} onChange={(e) => setF({ ...f, advance: e.target.checked })} /> Keep it as his advance
                </label>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Shares a PDF: straight to WhatsApp as a file on phones, or as a link. */
export function SharePdfButton({ kind, id, range, phone, text, label = 'WhatsApp', variant = 'secondary', size }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      icon={Share2Icon}
      disabled={busy}
      onClick={async (e) => {
        e.stopPropagation();
        const w = window.open('', '_blank');
        setBusy(true);
        try {
          const { url } = await api.sharePdf({ kind, id, ...range });
          const go = waLink(phone || '', `${text}\n${url}`);
          if (w) w.location.href = go;
          else window.location.href = go;
        } catch (err) {
          w?.close();
          toast(err.message, 'neg');
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? 'Making link…' : label}
    </Button>
  );
}

export function ReceiptDetail({ id, onClose }) {
  const openRef = useOpenRef();
  const { S, c, user, toast } = useStore();
  const [editing, setEditing] = useState(false);
  const [remarking, setRemarking] = useState(false);
  const del = useRemove('receipts', { onDone: onClose });
  const r = (S.receipts || []).find((x) => x.id === id);
  if (!r) return null;
  const k = c.C(r.contact);
  const rows = S.pay.filter((p) => p.rcpt === r.id && (r.status === 'cancelled' || p.status !== 'cancelled'));
  const full = canAsk(user, 'receipts') && r.status !== 'cancelled';
  const openShot = async () => {
    const w = window.open('', '_blank');
    try {
      const url = await openUrl(r.shot.id, 3);
      if (w) w.location.href = url;
    } catch (e) {
      w?.close();
      toast(e.message, 'neg');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={r.id}
      sub={`${fmtDate(r.date)} · ${k.name}`}
      badge={r.status === 'cancelled' ? <Badge tone="muted">Void</Badge> : <Badge tone="ok">Received</Badge>}
      footer={
        <>
          {del.allowed && (
            <Button variant="ghost" className="mr-auto text-neg" onClick={() => del.ask(r.id)}>
              {del.word}
            </Button>
          )}
          {full && (
            <Button variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>
              {isApprover(user) ? 'Correct' : 'Ask to correct'}
            </Button>
          )}
          <Button variant="secondary" icon={FileSpreadsheetIcon} onClick={() => downloadPdf('receipt', r.id).catch((e) => toast(e.message, 'neg'))}>
            PDF
          </Button>
          <SharePdfButton kind="receipt" id={r.id} phone={k.phone} variant="ok" text={`${S.settings.brand} — receipt ${r.id}: ${inr(r.amount)} received on ${fmtDate(r.date)}. Balance now ${inr(c.ledger(r.contact).balance)}.`} />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <DefList
          rows={[
            ['Amount', inr(r.amount), true],
            ...(r.paidOn ? [['Dealer paid on', fmtDate(r.paidOn)]] : []),
            ['Received by', `${c.acctOf(r)}${r.app ? ` · ${r.app}` : ''}`],
            ...(r.read ? [['Read from the screenshot', `${r.read.amount ? inr(r.read.amount) : 'amount not read'} (${r.read.conf?.amount || 0}% sure)${r.checkedBy ? ` · checked by ${r.checkedBy}` : ''}`]] : []),
            ['UTR / transaction ID', <span className="font-mono">{r.utr || '—'}</span>],
            ['Paid by', r.payer || (r.payers || []).map((p) => `${p.name} ${inr(p.amount)}`).join(', ') || '—'],
            ...(r.note ? [['Note', r.note]] : []),
            ['Screenshot', r.shot?.id ? <Button size="sm" variant="soft" icon={ImageIcon} onClick={openShot}>Open</Button> : '—'],
            ...(r.status === 'cancelled' ? [['Void', r.cancelReason]] : []),
          ]}
        />
        <DataTable
          dense
          rows={rows}
          onRow={(p) => p.doc && !isOpenDoc(p.doc) && (onClose(), openRef(p.doc))}
          columns={[
            { key: 'doc', label: 'Set against', mobile: 'title', render: (p) => <b>{c.paidFor(p)}</b> },
            { key: 'u', label: 'Units', mobile: 'sub', render: (p) => (p.units || []).map((u) => c.U(u)?.serial).join(', ') },
            { key: 'due', label: 'Still due', num: true, render: (p) => (p.doc && c.SL(p.doc) ? inr(c.saleDue(c.SL(p.doc))) : '') },
            { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (p) => inr(p.amount) },
          ]}
        />
        <EnteredBy rec={r} />
        <RemarkLine rec={r} onEdit={full ? () => setRemarking(true) : null} />
        <FilesPanel rcpt={r.id} empty="No other files." />
        {r.history?.length > 0 && (
          <div className="text-[12.5px] text-muted">
            {r.history.map((h, i) => (
              <div key={i}>
                Before: {inr(h.amount)} · {fmtDate(h.date)} · {h.mode} · {h.reason}
              </div>
            ))}
          </div>
        )}
      </div>
      {editing && <DealerReceiptForm edit={r} onClose={() => setEditing(false)} />}
      {remarking && <RemarkSheet collection="receipts" rec={r} onClose={() => setRemarking(false)} />}
      {del.ui}
    </Modal>
  );
}
