// Money received from dealers: typed by hand, or read from payment screenshots (one or many).
import { AlertTriangleIcon, CheckIcon, FileSpreadsheetIcon, ImageIcon, PencilIcon, PlusIcon, SearchIcon, Share2Icon, TrashIcon, XIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { alive, allocateReceipt, findUtr, recordDealerReceipt, twinReceipt } from '../lib/actions.js';
import { canAsk } from '../lib/access.js';
import { isApprover } from '../lib/approvals.js';
import { PAY_MODES } from '../lib/constants.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { matchDealer } from '../lib/payread.js';
import { useChange } from '../lib/useChange.js';
import { api, downloadPdf, photoCanvas, prepareFile, uploadFile } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { FileButtons } from './capture.jsx';
import { localPreviews, openUrl } from './documents.jsx';
import { Badge, Button, Callout, DataTable, DefList, Field, Hint, Input, Modal, PromptDialog, Segmented, Select, Sheet, cx } from './ui.jsx';

const buyers = (S) => alive(S.contacts).filter((k) => k.types.includes('dealer') || k.types.includes('customer'));

/** Reads one screenshot: shrinks it for Drive and finds amount, date, UTR, payer and app. */
export async function readShot(file, company) {
  const isPdf = file.type === 'application/pdf';
  const ready = await prepareFile(file);
  if (isPdf) return { file: ready, read: null };
  const { readPayment } = await import('../lib/ocr.js');
  const canvas = await photoCanvas(file, 2400);
  return { file: ready, read: await readPayment(canvas, { company }) };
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
      if (/\.(xlsx|csv|txt)$/i.test(file.name)) {
        if (/\.xlsx$/i.test(file.name)) {
          const { default: ExcelJS } = await import('exceljs/dist/exceljs.min.js').then((m) => ({ default: m.default || m }));
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(await file.arrayBuffer());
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
      <FileButtons compact busy={busy} multiple={false} accept=".xlsx,.csv,.txt,image/*" cameraLabel="Photo of the list" uploadLabel="Dealer's list (Excel / photo)" onFiles={fromFile} />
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
    mode: edit?.mode || first?.mode || 'UPI',
    utr: edit?.utr || first?.utr || '',
    payer: edit?.payer || first?.payer || '',
    app: edit?.app || first?.app || '',
    alloc: edit ? (edit.alloc === 'units' ? 'units' : 'fifo') : 'fifo',
    manual: {},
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
  const set = (x) => setO((t) => ({ ...t, ...x }));
  const amount = +o.amount || 0;
  const twin = findUtr(S, o.utr, edit?.id);
  const same = !twin && amount > 0 && o.contact ? twinReceipt(S, { contact: o.contact, amount, date: o.date }, edit?.id) : null;

  // The split shown before saving is worked out by the same code that saves it.
  const plan = useMemo(() => {
    if (!o.contact || !amount) return { rows: [], advance: 0, due: [] };
    try {
      let base = S;
      if (edit) {
        base = structuredClone(S);
        base.pay.filter((p) => p.rcpt === edit.id).forEach((p) => (p.status = 'cancelled'));
      }
      return allocateReceipt(base, { ...o, amount });
    } catch (e) {
      return { rows: [], advance: 0, due: [], error: e.message };
    }
  }, [S, o, amount, edit]);
  const dueList = c.sales().filter((s) => s.contact === o.contact && c.saleDue(s) > 0).sort((a, b) => a.date.localeCompare(b.date));

  const pick = async ([file]) => {
    setBusy('Reading the screenshot…');
    try {
      const r = await readShot(file, S.settings.company);
      setShot(r.file);
      setRead(r.read);
      if (r.read) {
        const x = r.read;
        const guess = !dealer && !o.contact ? matchDealer(x.payer, buyers(S), S.receipts) : null;
        setGuessed(!!guess?.id && !guess.sure);
        set({ amount: x.amount ? String(x.amount) : '', date: x.date || o.date, time: x.time, utr: x.utr, payer: x.payer, app: x.app, mode: x.mode, ...(guess ? { contact: guess.id } : {}) });
        toast(x.missing.length ? 'Read — please fill the highlighted fields' : 'Read — please check and confirm');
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
    if (edit) {
      if (change('editReceipt', { id: edit.id, ...o, amount, manual: o.alloc === 'manual' ? o.manual : undefined, units: o.alloc === 'units' ? o.units : undefined, reason }, { ref: edit.id, summary: `${inr(edit.amount)} → ${inr(amount)}`, okMessage: 'Receipt corrected' })) onClose();
      return;
    }
    setBusy('Saving…');
    try {
      const saved = await keepShot(shot, o.date);
      const ok = act((s) => recordDealerReceipt(s, { ...o, amount, shot: saved, payers: split ? o.payers : [] }), { action: 'Dealer receipt', detail: `${c.C(o.contact).name} · ${inr(amount)}${o.utr ? ` · UTR ${o.utr}` : ''}` }, `Received ${inr(amount)} · balance updated`);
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
      sub={edit ? 'The old split is cancelled and made again. Staff changes wait for approval.' : 'Type it, or upload the payment screenshot — then check and confirm'}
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
          <Button variant="ok" icon={CheckIcon} disabled={!!busy || !!twin} onClick={save}>
            {busy === 'Saving…' ? busy : edit ? 'Save change' : 'Confirm received'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {!edit && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-brand/40 bg-brand-soft/40 p-3">
            {shot?.url ? <img src={shot.url} alt="Payment screenshot" className="h-24 w-16 rounded-lg object-cover ring-1 ring-line" /> : <ImageIcon className="h-8 w-8 text-brand" />}
            <div className="min-w-0 flex-1">
              <b className="block text-[13.5px]">{shot ? 'Screenshot added' : 'Payment screenshot (GPay, PhonePe, Paytm, bank)'}</b>
              <span className="text-[12px] text-muted">{busy || (shot ? 'Saved with the receipt in Google Drive. The values are read from it — check them.' : 'Amount, date, UTR and payer are filled in for you.')}</span>
              <div className="mt-2">
                <FileButtons compact multiple={false} busy={!!busy} onFiles={pick} uploadLabel="Upload screenshot" />
              </div>
            </div>
            {shot && <Button size="icon-sm" variant="ghost" icon={XIcon} aria-label="Remove screenshot" onClick={() => (setShot(null), setRead(null))} />}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Dealer" required className="col-span-2" hint={guessed ? `Chosen from the payer name “${o.payer}” — check it` : ''}>
            <Select value={o.contact} className={need((!o.contact || guessed) && read)} onChange={(e) => (setGuessed(false), set({ contact: e.target.value, manual: {}, units: [] }))} options={[['', 'Choose…'], ...list.map((k) => [k.id, `${k.name} · due ${inr(c.ledger(k.id).balance)}`])]} />
          </Field>
          <Field label="Amount received" required hint={read && !read.amountSure && o.amount ? 'Check this against the screenshot' : ''}>
            <Input type="number" inputMode="decimal" value={o.amount} className={need(read && (!o.amount || !read.amountSure))} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
          <Field label="Date" required>
            <Input type="date" max={TODAY} value={o.date} className={need(read && !read.date)} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          {read?.amountOptions?.length > 0 && (
            <div className="col-span-2 flex flex-wrap items-center gap-2 text-[12.5px] sm:col-span-4">
              <span className="text-muted">Or is it</span>
              {read.amountOptions.map((v) => (
                <Button key={v} size="sm" variant="secondary" onClick={() => set({ amount: String(v) })}>
                  {inr(v)}
                </Button>
              ))}
            </div>
          )}
          <Field label="How">
            <Select value={o.mode} onChange={(e) => set({ mode: e.target.value })} options={PAY_MODES} />
          </Field>
          <Field label="UPI transaction ID / UTR / cheque no" className="col-span-2 sm:col-span-2" error={twin ? `This payment is already entered on ${twin.rcpt || twin.id}` : ''}>
            <Input value={o.utr} className={cx('font-mono', twin ? '!border-neg' : need(read && !read.utr && o.mode !== 'Cash'))} onChange={(e) => set({ utr: e.target.value.toUpperCase() })} placeholder={o.mode === 'Cash' ? 'Not needed for cash' : '12 digits for UPI'} />
          </Field>
          <Field label="App / bank">
            <Input value={o.app} onChange={(e) => set({ app: e.target.value })} placeholder="GPay" />
          </Field>
          <Field label="Paid by (name on the account)" className="col-span-2">
            <Input value={o.payer} className={need(read && !read.payer)} onChange={(e) => set({ payer: e.target.value })} />
          </Field>
          <Field label="Note" className="col-span-2">
            <Input value={o.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>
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
            <b className="text-[13.5px]">Set against</b>
            <Segmented
              value={o.alloc}
              onChange={(alloc) => set({ alloc })}
              options={[
                ['fifo', 'Oldest first'],
                ['manual', 'Invoices'],
                ['units', 'Units'],
              ]}
              className="w-full sm:w-80"
            />
          </div>
          {o.alloc === 'units' ? (
            <UnitPicker contact={o.contact} value={o.units} onChange={(units) => set({ units })} amount={amount} />
          ) : (
            <DataTable
              dense
              rows={dueList}
              empty={o.contact ? 'Nothing due — the whole amount is kept as advance' : 'Choose the dealer first'}
              columns={[
                { key: 'id', label: 'Invoice', mobile: 'title', render: (s) => <b>{s.id}</b> },
                { key: 'd', label: 'Date', mobile: 'sub', render: (s) => fmtDate(s.date) },
                { key: 'due', label: 'Due', num: true, mobile: 'sub', render: (s) => inr(c.saleDue(s)) },
                { key: 'h', label: 'On hold', num: true, render: (s) => (c.holdOf(s) ? <span className="text-warn">{inr(c.holdOf(s))}</span> : '—') },
                {
                  key: 'a',
                  label: 'This receipt',
                  num: true,
                  mobile: 'amount',
                  render: (s) => (o.alloc === 'manual' ? <Input type="number" className="h-9 w-28 !py-0 text-right" value={o.manual[s.id] || ''} onChange={(e) => set({ manual: { ...o.manual, [s.id]: e.target.value } })} /> : <b className="text-pos">{inr(plan.rows.find((r) => r.doc === s.id)?.amount || 0)}</b>),
                },
              ]}
            />
          )}
          {plan.error && amount > 0 && <p className="mt-2 text-[12.5px] font-semibold text-warn">{plan.error}</p>}
          {plan.advance > 0 && <p className="mt-2 text-[12.5px] font-semibold text-accent">+ {inr(plan.advance)} is kept as advance</p>}
        </div>
        {edit && (
          <Field label="Reason for the change" required hint="Kept in the audit log">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

/** Many screenshots at once: one row per payment with the read values, tick and confirm all. */
export function ManyScreenshots({ onClose, dealer }) {
  const { S, c, act, toast } = useStore();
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
        patch(r.key, { state: 'ready', file: x.file, read: x.read, amount: v.amount || '', date: v.date || TODAY, time: v.time || '', utr: v.utr || '', payer: v.payer || '', app: v.app || '', mode: v.mode || 'UPI', contact: guess.id, dealerSure: guess.sure, dateSure: !!v.date, on: !!(guess.id && guess.sure && v.amount && v.amountSure && v.date && v.utr) });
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
    if (!(+r.amount > 0)) return 'Amount missing';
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
        const ok = act((s) => recordDealerReceipt(s, { contact: r.contact, amount: +r.amount, date: r.date, time: r.time, mode: r.mode, utr: r.utr, payer: r.payer, app: r.app, shot, alloc: 'fifo' }), { action: 'Dealer receipt', detail: `${c.C(r.contact).name} · ${inr(+r.amount)}${r.utr ? ` · UTR ${r.utr}` : ''}` });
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
      sub="One row per payment. Check the values, tick, confirm all."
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
                <input type="checkbox" aria-label="Confirm this payment" className="h-5 w-5" disabled={r.state !== 'ready' || !!bad} checked={!!r.on && !bad} onChange={(e) => patch(r.key, { on: e.target.checked })} />
                {r.file?.url ? <img src={r.file.url} alt="" className="h-16 w-11 rounded-lg object-cover ring-1 ring-line" /> : <ImageIcon className="h-6 w-6 text-muted" />}
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <b className="num font-display text-[16px]">{r.amount ? inr(+r.amount) : '—'}</b>
                    {r.read && !r.read.amountSure && r.amount && <Badge tone="warn">Check amount</Badge>}
                    <span>{r.date ? fmtDate(r.date) : ''}</span>
                    {r.state === 'ready' && r.dateSure === false && <Badge tone="warn">Date not read — today?</Badge>}
                    <span className="text-muted">{r.app}</span>
                  </div>
                  <div className="truncate text-muted">
                    {r.payer || 'Payer not read'} · <span className="font-mono">{r.utr || 'no UTR'}</span>
                  </div>
                  <div>{r.state === 'done' ? <b className="text-ok">Saved</b> : bad ? <b className="text-warn">{bad}</b> : <span>→ {c.C(r.contact).name} {r.dealerSure === false && <Badge tone="warn">Check the dealer</Badge>}</span>}</div>
                </div>
                {r.state === 'ready' && (
                  <Select value={r.contact} className="h-10 w-full !py-0 sm:w-48" aria-label="Dealer" onChange={(e) => patch(r.key, { contact: e.target.value, dealerSure: true, on: !!e.target.value && +r.amount > 0 })} options={[['', 'Dealer…'], ...buyers(S).map((k) => [k.id, k.name])]} />
                )}
                {r.state === 'ready' && <Button size="sm" variant="secondary" icon={PencilIcon} onClick={() => setOpen(r)}>Fix</Button>}
                {r.state !== 'done' && <Button size="icon-sm" variant="ghost" icon={TrashIcon} aria-label="Remove" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} />}
              </li>
            );
          })}
        </ul>
        {!rows.length && <Callout tone="info">Choose all the screenshots together. Each one becomes a payment; a UTR that is already in the book is blocked.</Callout>}
      </div>
      {open && <FixRow row={open} onClose={() => setOpen(null)} onSave={(x) => (patch(open.key, { ...x, dateSure: true, on: !!(x.contact || open.contact) && +x.amount > 0, read: { ...open.read, amountSure: true } }), setOpen(null))} />}
    </Modal>
  );
}
function FixRow({ row, onClose, onSave }) {
  const [f, setF] = useState({ amount: String(row.amount || ''), date: row.date, utr: row.utr, payer: row.payer, app: row.app, mode: row.mode });
  const inp = (k, label, extra = {}) => (
    <Field label={label}>
      <Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
    </Field>
  );
  return (
    <Sheet
      open
      onClose={onClose}
      title="Check against the screenshot"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(f)}>Done</Button>
        </>
      }
    >
      {row.file?.url && <img src={row.file.url} alt="Payment screenshot" className="mx-auto mb-3 max-h-[38dvh] rounded-xl ring-1 ring-line" />}
      <div className="grid grid-cols-2 gap-3">
        {inp('amount', 'Amount', { type: 'number' })}
        {inp('date', 'Date', { type: 'date', max: TODAY })}
        {inp('utr', 'UTR / transaction ID', { className: 'font-mono' })}
        {inp('app', 'App / bank')}
        {inp('payer', 'Paid by')}
        <Field label="How">
          <Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={PAY_MODES} />
        </Field>
      </div>
    </Sheet>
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
  const { S, c, user, toast } = useStore();
  const change = useChange();
  const [editing, setEditing] = useState(false);
  const [voiding, setVoiding] = useState(false);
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
          {full && (
            <Button variant="ghost" className="mr-auto text-neg" onClick={() => setVoiding(true)}>
              {isApprover(user) ? 'Void' : 'Ask to void'}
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
            ['How', `${r.mode}${r.app ? ` · ${r.app}` : ''}`],
            ['UTR / transaction ID', <span className="font-mono">{r.utr || '—'}</span>],
            ['Paid by', r.payer || (r.payers || []).map((p) => `${p.name} ${inr(p.amount)}`).join(', ') || '—'],
            ['Note', r.note || '—'],
            ['Screenshot', r.shot?.id ? <Button size="sm" variant="soft" icon={ImageIcon} onClick={openShot}>Open</Button> : '—'],
            ...(r.status === 'cancelled' ? [['Void', r.cancelReason]] : []),
          ]}
        />
        <DataTable
          dense
          rows={rows}
          columns={[
            { key: 'doc', label: 'Set against', mobile: 'title', render: (p) => <b>{p.doc || 'Advance'}</b> },
            { key: 'u', label: 'Units', mobile: 'sub', render: (p) => (p.units || []).map((u) => c.U(u)?.serial).join(', ') },
            { key: 'due', label: 'Still due', num: true, render: (p) => (p.doc && c.SL(p.doc) ? inr(c.saleDue(c.SL(p.doc))) : '') },
            { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (p) => inr(p.amount) },
          ]}
        />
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
      <PromptDialog open={voiding} onClose={() => setVoiding(false)} title={`Void ${r.id}?`} label="Reason (kept in the audit log)" okText={isApprover(user) ? 'Void' : 'Send for approval'} tone="danger" hint="The invoices become due again. The receipt stays in the book marked void." onOk={(reason) => change('voidPayment', { id: rows[0]?.id, rcpt: r.id, reason }, { ref: r.id, okMessage: 'Receipt voided' }) && setVoiding(false)} />
    </Modal>
  );
}
