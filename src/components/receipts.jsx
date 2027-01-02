// Money received from dealers: typed by hand, or read from payment screenshots (one or many).
import { AlertTriangleIcon, CheckIcon, FileSpreadsheetIcon, ImageIcon, PencilIcon, PlusIcon, SearchIcon, Share2Icon, TrashIcon, XIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { alive, allocateReceipt, findUtr, isOpenDoc, needsRetype, readingLog, recordDealerReceipt, twinReceipt } from '../lib/actions.js';
import { canAsk, seesDues } from '../lib/access.js';
import { canBackdate } from '../lib/live.js';
import { isApprover, requestChange } from '../lib/approvals.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { matchDealer } from '../lib/payread.js';
import { NEW_SPLIT, shareOut } from '../lib/split.js';
import { useChange } from '../lib/useChange.js';
import { api, downloadPdf, photoCanvas, prepareFile, uploadFile } from '../sync/client.js';
import { createEngine } from '../lib/engine.js';
import { useStore } from '../store.jsx';
import { EntryDate, EnteredBy } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { RemarkLine, RemarkSheet, RemarksField } from './remarks.jsx';
import { useRemove } from './remove.jsx';
import { FileButtons, PhotoViewer } from './capture.jsx';
import { CloseBill, SplitLines, lineName, splitRows } from './split.jsx';
import { FilesPanel, localPreviews, openUrl } from './documents.jsx';
import { Badge, Button, Callout, DataTable, DefList, Field, Hint, Input, Modal, Select, cx } from './ui.jsx';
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

/** The dealer's own list of what he paid for: serials pasted, scanned, or from his Excel or photo. Ticks these items only. */
function TickByList({ lines, onTick }) {
  const { c, toast } = useStore();
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (text) => {
    const { matchSerials } = await import('../lib/payread.js');
    const hit = matchSerials(text, lines.map((l) => c.U(l.unit)).filter(Boolean)).map((u) => u.id);
    if (!hit.length) return toast('No serial from this list is due from this dealer', 'neg');
    onTick(lines.filter((l) => hit.includes(l.unit)).map((l) => l.key));
    toast(`${hit.length} item${hit.length === 1 ? '' : 's'} ticked`);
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
  return (
    <details className="mt-2 rounded-xl border border-line px-3.5">
      <summary className="min-h-11 cursor-pointer py-3 text-[13px] font-semibold text-brand">He sent a list of serials? Tick from it</summary>
      <div className="flex flex-col gap-3 pb-3.5">
        <div className="flex flex-wrap gap-2">
          <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste or scan serials (many at once)" className="min-w-[220px] flex-1 font-mono" onKeyDown={(e) => e.key === 'Enter' && paste.trim() && (add(paste), setPaste(''))} />
          <Button variant="secondary" icon={SearchIcon} disabled={!paste.trim()} onClick={() => (add(paste), setPaste(''))}>
            Tick them
          </Button>
        </div>
        <FileButtons compact busy={busy} multiple={false} accept=".xlsx,.xls,.csv,.txt,image/*" cameraLabel="Photo of the list" uploadLabel="Dealer's list (Excel / photo)" onFiles={fromFile} />
        {busy && <Hint>Reading the list…</Hint>}
      </div>
    </details>
  );
}

const splitOf = (o) => ({ how: o.how, one: o.one, first: o.first, off: o.off, own: o.own });
const freshSplit = (extra) => ({ ...NEW_SPLIT, close: false, closeOn: '', closeReason: '', ...extra });
/** What a saved payment gave, as lines of the form: { 'MX-451#<unit>': 500 } */
const given = (c, lines, p) => {
  if (isOpenDoc(p.doc)) return [[p.line ? `${p.doc}#${p.line}` : p.doc, p.amount]];
  const key = (unit) => (lines.some((l) => l.key === p.doc) ? p.doc : `${p.doc}#${unit}`);
  return p.items ? Object.entries(p.items).map(([u, v]) => [key(u), v]) : c.payItems(p).map((x) => [key(x.unit), x.amount]);
};

/** The split of a saved receipt, as it is put into the form again: the same lines, and amounts by hand only where they were. */
function savedSplit(c, lines, edit, rows, cut) {
  const on = cut && (lines.find((l) => l.doc === cut.invoice && (!cut.item || l.unit === cut.item)) || {}).key;
  const close = cut ? { close: true, closeOn: on || '', closeReason: cut.reason } : {};
  const mine = {};
  for (const p of rows.filter((x) => x.doc)) for (const [k, v] of given(c, lines, p)) mine[k] = Math.round(((mine[k] || 0) + v) * 100) / 100;
  if (Object.keys(mine).some((k) => !lines.some((l) => l.key === k))) return freshSplit(close);
  const off = lines.filter((l) => l.due > 0.5 && !(l.key in mine)).map((l) => l.key);
  const auto = shareOut(lines, edit.amount, { off, ...(cut ? { close: true, closeOn: on } : {}) });
  const same = Object.keys({ ...mine, ...auto.manual }).every((k) => Math.abs((mine[k] || 0) - (auto.manual[k] || 0)) < 0.5);
  // the lines that got nothing are closed only when other open lines got something
  const plain = shareOut(lines, edit.amount, cut ? { close: true, closeOn: on } : {});
  const byItself = Object.keys({ ...mine, ...plain.manual }).every((k) => Math.abs((mine[k] || 0) - (plain.manual[k] || 0)) < 0.5);
  if (byItself) return freshSplit(close);
  return freshSplit({ off, own: same ? {} : Object.fromEntries(Object.entries(mine).map(([k, v]) => [k, String(v)])), ...close });
}

/**
 * One receipt: typed, or filled from a screenshot. With `edit`, corrects an existing one (approval for staff).
 * `bill`: opened from a sale bill ("Record payment"), the money goes there first. `short`: the dealer paid less, the bill is
 * closed with a discount; the money can be 0 then.
 */
export function DealerReceiptForm({ dealer, onClose, edit, first, bill, short }) {
  const { S, c, act, user, toast } = useStore();
  const change = useChange();
  const admin = isApprover(user);
  const list = buyers(S);
  const sale = bill ? c.SL(bill) : null;
  // Correcting: the book without this receipt, so that every bill of the dealer can be chosen again.
  const { base, cut } = useMemo(() => {
    if (!edit) return { base: S };
    const copy = structuredClone(S);
    copy.pay.filter((p) => p.rcpt === edit.id).forEach((p) => (p.status = 'cancelled'));
    const note = (copy.notes || []).find((n) => n.rcpt === edit.id && n.status !== 'cancelled');
    if (note) note.status = 'cancelled';
    return { base: copy, cut: note };
  }, [S, edit]);
  const linesOf = (id) => (id ? (edit ? createEngine(base) : c).payLines(id, { all: !!edit }) : []);
  const [o, setO] = useState(() => ({
    contact: edit?.contact || sale?.contact || dealer || first?.contact || '',
    date: edit?.date || first?.date || TODAY,
    time: first?.time || '',
    amount: edit ? String(edit.amount) : sale ? String(c.saleDue(sale)) : first?.amount ? String(first.amount) : '',
    ...(edit ? { acct: edit.acct || '', mode: edit.mode } : first?.acct ? { acct: first.acct, mode: 'Bank' } : startVia(S, user, 'in', first?.mode || '')),
    amountChecked: false,
    amountAgain: '',
    remark: edit?.remark || '',
    // the remark of a payment is for us: printed only when it is ticked
    remarkPrint: edit ? edit.remarkPrint !== false && !!edit.remark : false,
    utr: edit?.utr || first?.utr || '',
    payer: edit?.payer || first?.payer || '',
    app: edit?.app || first?.app || '',
    paidOn: edit?.paidOn || '',
    note: edit?.note || '',
    payers: [],
    ...(edit ? savedSplit(c, linesOf(edit.contact), edit, S.pay.filter((p) => p.rcpt === edit.id && p.status !== 'cancelled'), cut) : freshSplit(sale ? { close: !!short } : {})),
  }));
  const [shot, setShot] = useState(first?.file || null);
  const [read, setRead] = useState(first?.read || null);
  const [busy, setBusy] = useState('');
  const [reason, setReason] = useState('');
  const [split, setSplit] = useState(false);
  const [tried, setTried] = useState(false); // Confirm was pressed once: from now on every field says what is missing
  const [guessed, setGuessed] = useState(false); // dealer suggested from the payer name, not yet checked
  const box = useRef(null);
  const kept = useRef({ shot: null, saved: null });
  const touched = useRef(new Set()); // fields typed by hand: a later reading never overwrites them
  const set = (x, by = 'hand') => {
    if (by === 'hand') Object.keys(x).forEach((k) => touched.current.add(k));
    setO((t) => ({ ...t, ...x, ...('amount' in x && String(x.amount) !== String(t.amount) ? { amountChecked: false, amountAgain: '' } : {}) }));
  };
  const amount = Math.round((+o.amount || 0) * 100) / 100;
  const nothing = !!short && o.amount !== '' && amount === 0; // closed without any money: only the discount
  const big = !!shot && !edit && needsRetype(S, amount);
  const checked = !shot || edit || nothing || (o.amountChecked && (!big || +o.amountAgain === amount));
  const twin = findUtr(S, o.utr, edit?.id);
  const same = !twin && amount > 0 && o.contact ? twinReceipt(S, { contact: o.contact, amount, date: o.date }, edit?.id) : null;

  // From a bill of a login that does not see the dues of the dealer, only this bill is offered.
  const others = !sale || seesDues(user);
  const [wide, setWide] = useState(false); // opened from a bill: also his other bills
  const lines = useMemo(() => linesOf(o.contact).filter((l) => others || l.group === bill), [base, c, edit, o.contact, others, bill]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = sale ? lines.filter((l) => l.group === bill) : lines;
  const shownLines = wide ? lines : mine;
  const out = useMemo(() => shareOut(wide ? lines : lines.filter((l) => !bill || l.group === bill), amount, { ...splitOf(o), close: o.close, closeOn: o.closeOn, zero: !!short }), [lines, wide, bill, amount, o, short]);
  // The split shown before saving is worked out by the same code that saves it.
  const plan = useMemo(() => {
    if (!o.contact || !(amount > 0)) return { rows: [], advance: 0 };
    try {
      return allocateReceipt(base, { contact: o.contact, alloc: 'manual', manual: out.manual, amount });
    } catch (e) {
      return { rows: [], advance: 0, error: e.message };
    }
  }, [base, o.contact, out, amount]);
  const close = o.close && out.discount ? { invoice: out.discount.doc, item: out.discount.item || '', amount: out.discount.amount, reason: o.closeReason.trim(), by: admin ? user.name : '' } : null;
  const freeDate = !!edit || canBackdate(S.settings, user);
  const payerSum = o.payers.reduce((a, p) => a + (+p.amount || 0), 0);

  /** What is missing, field by field. Shown after the first press of Confirm, which never does nothing. */
  const missing = {
    amount: short ? (o.amount === '' || amount < 0 ? 'Type what he really paid. If he paid nothing now, type 0' : !close ? 'He paid less than the due? Type what he really paid, then the rest is the discount' : '') : !(amount > 0) ? 'Type the amount he paid' : '',
    check: !checked ? (o.amountChecked ? 'Type the amount again' : 'Look at the screenshot and tick “Amount checked”') : '',
    contact: !o.contact ? 'Choose the dealer' : '',
    date: !o.date ? 'Choose the date' : o.date > TODAY ? 'This date is in the future' : '',
    mode: !o.mode && !nothing ? 'Choose Cash, Bank or UPI' : '',
    utr: twin ? `This payment is already entered on ${twin.rcpt || twin.id}` : '',
    payers: split && o.payers.some((p) => p.name || p.amount) && Math.abs(payerSum - amount) >= 1 ? `The accounts add up to ${inr(payerSum)}, it should be ${inr(amount)}` : '',
    split: !o.contact || !(amount > 0) ? '' : o.how !== 'auto' && shownLines.length && !out.parts.length ? (o.how === 'item' ? 'Choose the item' : 'Choose the bill') : out.over > 0 || Object.keys(out.wrong).length ? 'The split is not equal to the amount' : plan.error || '',
    close: close && close.reason.length < 4 ? 'Choose or write the reason' : '',
    reason: edit && reason.trim().length < 4 ? 'Write why it is corrected (at least 4 letters)' : '',
  };
  const firstMissing = Object.values(missing).find(Boolean) || '';
  const bad = (k) => (tried ? missing[k] : '');

  const fill = (x) => {
    const free = (k) => !touched.current.has(k);
    const put = {};
    if (free('amount')) put.amount = x.amount ? String(x.amount) : '';
    if (free('date') && x.date && freeDate) put.date = x.date;
    put.paidOn = x.date || '';
    for (const k of ['time', 'utr', 'payer', 'app']) if (free(k)) put[k] = x[k];
    if (free('acct')) Object.assign(put, startVia(S, user, 'in', x.mode));
    if (!dealer && !sale && free('contact')) {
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
    setTried(true);
    if (firstMissing) {
      // after the red lines are on the screen: go to the first one
      setTimeout(() => box.current?.querySelector('[data-err]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
      return;
    }
    const name = c.C(o.contact).name;
    const goes = out.parts.filter((p) => p.amount > 0).map((p) => [`${lineName(p.line)}${p.line.kind === 'bill' && p.line.name !== p.line.bill ? ` (${p.line.bill})` : ''}`, p.amount]);
    const extra = out.advance;
    const on = close && (out.discount.name === out.discount.bill ? out.discount.bill : `${out.discount.name} · ${out.discount.bill}`);
    const ask = {
      amount,
      title: nothing ? `Close ${out.discount.bill} with a discount of ${inr(close.amount)}?` : edit ? `Change ${edit.id} to ${inr(amount)}?` : `Save ${inr(amount)} from ${name}?`,
      lines: [
        ['Dealer', name],
        !nothing && ['Amount', edit && Math.abs(edit.amount - amount) > 0.5 ? `${inr(edit.amount)} → ${inr(amount)}` : inr(amount), true],
        !nothing && ['Received by', o.mode],
        ['Date', fmtDate(o.date)],
        o.utr && ['UPI / bank number', o.utr],
        ...splitRows(out, !!close && !admin),
        extra > 0 && ['Kept as his advance', inr(extra)],
        close && [admin ? `Discount on ${on}` : `Discount asked for on ${on}`, inr(close.amount), true],
        close && ['Reason', close.reason],
        edit && ['Reason for the change', reason.trim()],
      ].filter(Boolean),
      ...(close && !admin ? { text: 'The owner or an Admin must say yes to the discount. Until then it stays due on the bill.' } : {}),
      ...(nothing ? { amount: 0, yes: admin ? `Yes, give ${inr(close.amount)}` : 'Yes, ask for it' } : {}),
    };
    const cutArgs = close && { invoice: close.invoice, item: close.item, amount: close.amount, reason: close.reason, date: o.date };
    if (nothing) {
      if (await change('giveDiscount', cutArgs, { ref: out.discount.bill, summary: `${name} · discount ${inr(close.amount)}`, okMessage: `${out.discount.bill} is closed. Discount ${inr(close.amount)}`, ask })) onClose();
      return;
    }
    if (edit) {
      if (
        await change(
          'editReceipt',
          { id: edit.id, contact: o.contact, date: o.date, time: o.time, acct: o.acct, mode: o.mode, utr: o.utr, payer: o.payer, app: o.app, note: o.note, remark: o.remark, remarkPrint: o.remarkPrint, alloc: 'manual', amount, manual: out.manual, ...(close || cut ? { close: close ? { ...close, by: '' } : null } : {}), reason },
          { ref: edit.id, summary: [`${inr(edit.amount)} → ${inr(amount)}`, close && `discount ${inr(close.amount)}`].filter(Boolean).join(' · '), okMessage: 'Receipt corrected', ask }
        )
      )
        onClose();
      return;
    }
    if (shot) setBusy('Saving…');
    try {
      // the picture goes up once, also when the window is closed with Cancel and opened again
      if (kept.current.shot !== shot) kept.current = { shot, saved: await keepShot(shot, o.date) };
      const { saved } = kept.current;
      setBusy('');
      const ok = await act(
        (s) => {
          const id = recordDealerReceipt(s, { ...o, alloc: 'manual', paidOn: o.paidOn && o.paidOn !== o.date ? o.paidOn : '', manual: out.manual, amount, shot: saved, read, checkedBy: user.name, payers: split ? o.payers : [], close: admin ? close : null });
          if (close && !admin) requestChange(s, { action: 'giveDiscount', args: { ...cutArgs, rcpt: id }, ref: out.discount.bill, summary: `${name} · discount ${inr(close.amount)}` }, user);
        },
        { action: 'Dealer receipt', detail: [`${name} · ${inr(amount)}`, `for ${goes.map(([to, v]) => `${to} ${inr(v)}`).join(', ') || 'advance'}`, goes.length > 0 && extra > 0 && `${inr(extra)} advance`, close && `${admin ? 'discount' : 'asked for a discount of'} ${inr(close.amount)} on ${on}: ${close.reason}`, o.utr && `UTR ${o.utr}`, readingLog(read, { ...o, amount })].filter(Boolean).join(' · ') },
        close && !admin ? `Received ${inr(amount)}. The discount waits for approval` : `Received ${inr(amount)} · balance updated`,
        { ask }
      );
      if (ok) onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const balance = o.contact ? c.ledger(o.contact).balance : 0;
  const billName = sale ? c.billNo(sale.id) : '';
  const billBox = (
    <div>
      <b className="mb-2 block text-[14px]">What is this money for?</b>
      {!o.contact ? (
        <Hint>Choose the dealer first.</Hint>
      ) : (
        <>
          {sale && lines.some((l) => l.group !== bill) && (
            <label className="mb-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-surface2 px-3.5 text-[13.5px] font-semibold">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={wide} onChange={(e) => (setWide(e.target.checked), set({ ...NEW_SPLIT, first: e.target.checked ? mine.map((l) => l.key) : [] }))} />
              Split over his other bills too ({new Set(lines.map((l) => l.group)).size - 1} more open)
            </label>
          )}
          {(!sale || wide || mine.length > 1) && <SplitLines lines={shownLines} value={splitOf(o)} out={out} amount={amount} onChange={set} />}
          {!sale && lines.length > 1 && <TickByList lines={lines} onTick={(keys) => set({ how: 'auto', first: keys, off: lines.map((l) => l.key).filter((k) => !keys.includes(k)), own: {} })} />}
          {sale && !wide && mine.length === 1 && out.parts.length > 0 && (
            <p className="num rounded-xl border border-line px-3.5 py-3 text-[14px]">
              <b>{lineName(out.parts[0].line)}</b> {inr(out.parts[0].line.due)} → <b>{inr(out.parts[0].after)}</b>
              {out.advance > 0 && <span className="mt-1 block text-[13px] font-semibold text-accent">{inr(out.advance)} kept as advance. His next bill uses it first.</span>}
            </p>
          )}
        </>
      )}
      {bad('split') && !out.over && !Object.keys(out.wrong).length && (
        <p data-err role="alert" className="mt-2 text-[12.5px] font-semibold text-neg">
          {missing.split}
        </p>
      )}
    </div>
  );
  const closeBox = (amount > 0 || short) && <CloseBill out={out} value={o} fixed={!!short} admin={admin} onChange={set} error={bad('close')} />;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={edit ? `Correct ${edit.id}` : short ? `Discount / short paid · ${billName}` : sale ? `Money received for ${billName}` : 'Receive payment'}
      sub={edit ? 'Every bill and old-balance line of the dealer can be chosen again' : short ? `${c.C(o.contact).name} · ${inr(c.saleDue(sale))} due. Type what he really paid, the rest is the discount` : sale ? `${c.C(o.contact).name} · ${inr(c.saleDue(sale))} due` : 'Type the amount. It is split by itself, the oldest bill first'}
      footer={
        <>
          <div className="mr-auto min-w-0 text-[13px]">
            {tried && firstMissing ? (
              <span role="alert" className="font-semibold text-neg">
                Not saved yet. {firstMissing}
              </span>
            ) : (
              o.contact &&
              !edit &&
              others && (
                <>
                  <span className="text-muted">He owes</span> <b className="num">{inr(balance)}</b> → <b className="num text-pos">{inr(balance - amount - (close && admin ? close.amount : 0))}</b>
                </>
              )
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" icon={CheckIcon} disabled={busy === 'Saving…' || busy === 'Reading the screenshot…'} onClick={save}>
            {busy === 'Saving…' ? busy : edit ? 'Save change' : nothing ? 'Close the bill' : 'Confirm received'}
          </Button>
        </>
      }
    >
      <div ref={box} className={cx(shot?.url && !edit && 'grid gap-4 md:grid-cols-[minmax(220px,300px)_1fr] md:gap-6')}>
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
        {!edit && !shot?.url && !short && (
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
              <Field label={short ? 'What he really paid' : 'Amount received'} required error={bad('amount')}>
                <Input type="number" inputMode="decimal" min="0" autoFocus={!!short} value={o.amount} className={cx('!text-[18px] font-bold', bad('amount') || (read && !o.amount) ? '!border-neg !bg-neg-soft' : doubtful(read, 'amount', +o.amount || ''))} onChange={(e) => set({ amount: e.target.value })} />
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
            {bad('check') && (
              <p data-err role="alert" className="text-[12.5px] font-semibold text-neg">
                {missing.check}
              </p>
            )}
          </div>
          {short && <div className="col-span-2 flex flex-col gap-3 sm:col-span-4">{out.discount ? closeBox : <Hint>The due is filled in. Type what he really paid; the rest becomes the discount.</Hint>}</div>}
          {!sale && <Field label="Dealer" required className="col-span-2" error={bad('contact')} hint={guessed ? `Chosen from the payer name “${o.payer}” — check it` : ''}>
            <Select value={o.contact} className={need((!o.contact || guessed) && read)} onChange={(e) => (setGuessed(false), set({ contact: e.target.value, ...freshSplit() }))} options={[['', 'Choose…'], ...list.map((k) => [k.id, `${k.name} · due ${inr(c.ledger(k.id).balance)}`])]} />
          </Field>}
          {freeDate ? (
            <Field label="Date" required className="col-span-2" error={bad('date')}>
              <Input type="date" max={TODAY} value={o.date} className={doubtful(read, 'date', o.date) || need(read && !read.date)} onChange={(e) => set({ date: e.target.value })} />
              <Conf read={read} field="date" value={o.date} original={read?.date || ''} />
            </Field>
          ) : (
            <div className="col-span-2">
              <EntryDate value={o.date} onChange={(date) => set({ date })} />
              {o.paidOn && o.paidOn !== TODAY && <Hint className="mt-1">The dealer paid on {fmtDate(o.paidOn)}; it is noted on the receipt.</Hint>}
            </div>
          )}
          {!nothing && <AccountField className="col-span-2" label="Received by" use="in" acct={o.acct} mode={o.mode} onChange={set} error={bad('mode')} />}
        </div>
        {same && (
          <Callout tone="warn" icon={AlertTriangleIcon} title="Same dealer, same amount, same day">
            {same.id} is also {inr(same.amount)} on {fmtDate(same.date)}. Save only if this is a second payment.
          </Callout>
        )}
        {!(short && !wide && mine.length === 1) && billBox}
        {!short && closeBox}
        {!nothing && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
          </div>
        )}
        {!nothing && <RemarksField remark={o.remark} remarkPrint={o.remarkPrint} onChange={set} quick={false} placeholder="e.g. Paid by his brother" />}
        {!edit && !nothing && (
          <div>
            <button type="button" className="min-h-10 text-[12.5px] font-semibold text-brand" onClick={() => (setSplit(!split), !o.payers.length && set({ payers: [{ name: '', amount: '', ref: '' }] }))}>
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
                  {(bad('payers') || (payerSum > 0 && Math.abs(payerSum - amount) >= 1)) && <span data-err role="alert" className="text-[12.5px] font-semibold text-neg">Adds up to {inr(payerSum)}, should be {inr(amount)}</span>}
                </div>
              </div>
            )}
          </div>
        )}
        {edit && (
          <Field label="Reason for the change" required hint="Kept in the audit log" error={bad('reason')}>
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
  // while several rows are saved one after the other, each one looks at what is open now
  const book = useRef(c);
  book.current = c;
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
    const out = rowSplit(c, r);
    if (out.over || Object.keys(out.wrong).length) return 'The split is not equal to the amount. Press Fix';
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
        const out = rowSplit(book.current, r);
        const ok = await act((s) => recordDealerReceipt(s, { contact: r.contact, amount: +r.amount, date: canBackdate(S.settings, user) ? r.date : TODAY, paidOn: r.date !== TODAY ? r.date : '', time: r.time, mode: r.mode, acct: r.acct, utr: r.utr, payer: r.payer, app: r.app, shot, read: r.read, checkedBy: user.name, amountChecked: true, amountAgain: r.amountAgain, alloc: 'manual', manual: out.manual }), { action: 'Dealer receipt', detail: [`${c.C(r.contact).name} · ${inr(+r.amount)}`, r.utr && `UTR ${r.utr}`, readingLog(r.read, r)].filter(Boolean).join(' · ') }, undefined, { ask: { amount: +r.amount, title: `Save ${inr(+r.amount)} from ${c.C(r.contact).name}?`, lines: [['Dealer', c.C(r.contact).name], ['Amount', inr(+r.amount), true], ['Received by', r.mode], ['Date', fmtDate(canBackdate(S.settings, user) ? r.date : TODAY)], r.utr && ['UPI / bank number', r.utr], ...splitRows(out), out.advance > 0 && ['Kept as his advance', inr(out.advance)]].filter(Boolean) } });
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
                  <Select value={r.contact} className="h-10 w-full !py-0 sm:w-48" aria-label="Dealer" onChange={(e) => patch(r.key, { contact: e.target.value, dealerSure: true, split: NEW_SPLIT, on: false })} options={[['', 'Dealer…'], ...buyers(S).map((k) => [k.id, k.name])]} />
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
/** The split of one row: oldest bill first, or as it was changed under Fix. */
const rowSplit = (c, r) => shareOut(c.payLines(r.contact), +r.amount, r.split || NEW_SPLIT);
const lineNames = (c, r) => {
  const out = rowSplit(c, r);
  return [...out.parts.filter((p) => p.amount > 0).map((p) => `${lineName(p.line)} ${inr(p.amount)}`), out.advance > 0 && `advance ${inr(out.advance)}`].filter(Boolean).join(', ');
};
function FixRow({ row, onClose, onSave }) {
  const { S, c } = useStore();
  const lines = row.contact ? c.payLines(row.contact) : [];
  const [f, setF] = useState({ split: row.split || NEW_SPLIT, amount: String(row.amount || ''), amountAgain: '', date: row.date, utr: row.utr, payer: row.payer, app: row.app, acct: row.acct, mode: row.mode });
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
              <SplitLines lines={lines} value={f.split} out={shareOut(lines, +f.amount || 0, f.split)} amount={+f.amount || 0} onChange={(x) => setF({ ...f, split: { ...f.split, ...x } })} />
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
            ...(S.notes || []).filter((n) => n.rcpt === r.id && n.status !== 'cancelled').map((n) => [`Discount ${n.id}`, `${inr(n.amount)} on ${[n.item && c.mx(n.item), c.billNo(n.invoice)].filter(Boolean).join(' · ')} · ${n.reason}`]),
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
            { key: 'u', label: 'Items', mobile: 'sub', render: (p) => c.payItems(p).map((x) => <span key={x.unit} className="num block">{x.name} · {inr(x.amount)}</span>) },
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
