import {
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  IndianRupeeIcon,
  PackageCheckIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwClockIcon,
  SearchIcon,
  Trash2Icon,
  TrashIcon,
  Undo2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { startVia } from '../components/money.jsx';
import { ContactPicker, No, Panel, PaymentDialog, PaymentFields, StepRow } from '../components/shared.jsx';
import { PayStatus, PurchaseStatus, UnitStatus } from '../components/status.jsx';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DefList,
  Field,
  Hint,
  Input,
  Modal,
  MoreActions,
  PageHeader,
  PeriodFilter,
  PeriodTag,
  SearchInput,
  Segmented,
  Select,
  Sheet,
  Steps,
  Tabs,
  cx,
  periodMatch,
} from '../components/ui.jsx';
import { ByFilter, EnteredBy, EntryDate, FundField, WhoField } from '../components/entry.jsx';
import { billName, buyName, nextBuyName, oldBuyNo } from '../lib/series.js';
import { asIs, shown } from '../lib/names.js';
import { can, canAdd, canAsk, isOwnOnly, ownWorkOnly, seesCost, seesDues, seesInvestors, seesTotals } from '../lib/access.js';
import { createPurchase, docLabel, kycNeed, rangeFor, receivePurchase, recordPayment, teamForStaff } from '../lib/actions.js';
import { KYC_TYPES, maskId, normalizeId, showPan } from '../lib/kyc.js';
import { MOBILE_RE, byNo } from '../lib/format.js';
import { StagedFiles, filesProblem } from '../components/capture.jsx';
import { AiMark, ReadWithAi, aiOn, readFile } from '../components/ai.jsx';
import { APPLE, BuyRate, NewItemForm } from '../components/prices.jsx';
import { SkuPicker } from '../components/skupicker.jsx';
import { RemarkLine, RemarkSheet, RemarksField } from '../components/remarks.jsx';
import { useRemove } from '../components/remove.jsx';
import { ScanButton } from '../components/scan.jsx';
import { renameText } from '../sync/renumber.js';
import { api, downloadPdf } from '../sync/client.js';
import { SharePdfButton } from '../components/receipts.jsx';
import { teamsOf } from '../lib/access.js';
import { isApprover, requestChange } from '../lib/approvals.js';
import { useChange } from '../lib/useChange.js';
import { DocsPanel, KycBadge, useSendFiles } from '../components/documents.jsx';
import { AddSerialSheet, ChecklistSheet, SerialTag } from '../components/unitExtras.jsx';
import { CATEGORIES, categoryOf } from '../lib/catalog.js';
import { SkuField } from '../components/sku.jsx';
import { CONDITIONS } from '../lib/constants.js';
import { TODAY, daysBetween, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
const blankLine = () => ({
  item: '',
  cat: 'AC',
  brand: '',
  model: '',
  sku: '',
  serial: '',
  noSerial: false,
  noSerialReason: '',
  cond: 'Used',
  color: '',
  price: '',
});
function PriceHistory({ itemId }) {
  let { c } = useStore();
  let n = c.priceHistory('', itemId);
  return n.rows.length ? (
    <div className="rounded-xl bg-brand-soft/40 p-2.5 text-[12px]">
      <div className="mb-1 flex flex-wrap items-center gap-x-3 font-semibold text-brand">
        <RotateCcwClockIcon className="h-3.5 w-3.5" />
        {'Last '}
        {n.rows.length}
        {' purchase rates'}
        {n.lastSell && (
          <span className="text-ink">
            {'· last sold '}
            {inr(n.lastSell.price)}
            {' to '}
            {n.lastSell.to}
            {' ('}
            {fmtDate(n.lastSell.date)})
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {n.rows.map(({ u, pb }) => (
          <span
            key={u.id}
            title={`${fmtDate(pb.date)} · ${c.C(pb.contact).name} · ${u.cond}`}
            className="num rounded-lg bg-surface px-2 py-1 ring-1 ring-line"
          >
            <b>{inr(u.price)}</b> <span className="text-muted">{fmtDate(pb.date).slice(0, 6)}</span>
          </span>
        ))}
      </div>
    </div>
  ) : (
    <Hint>This model was not bought before.</Hint>
  );
}
function PriceLookup() {
  let { c } = useStore();
  let [t, n] = useState('');
  let r =
    t.trim().length >= 2
      ? c.priceHistory(t)
      : {
          rows: [],
        };
  return (
    <Panel className="!bg-brand-soft/40">
      <div className="mb-2 flex items-center gap-2 text-[13px] font-bold text-brand">
        <RotateCcwClockIcon className="h-4 w-4" />
        {' Check last purchase rate'}
      </div>
      <label className="relative flex items-center">
        <SearchIcon className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
        <input
          className="field h-10 !py-0 pl-9"
          placeholder="Brand or model, e.g. Daikin 1.5, iPhone 15"
          value={t}
          onChange={(e) => n(e.target.value)}
        />
      </label>
      {r.rows.length > 0 && (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {r.rows.slice(0, 10).map(({ u, pb }) => (
            <li key={u.id} className="flex items-center gap-3 px-3 py-2 text-[12.5px]">
              <div className="min-w-0 flex-1">
                <b className="block truncate">
                  {c.uname(u)} <span className="font-mono text-[11px] font-normal text-muted">{u.sku}</span>
                </b>
                <span className="text-muted">
                  {fmtDate(pb.date)}
                  {' · '}
                  {c.C(pb.contact).name}
                  {' · '}
                  {u.cond}
                </span>
              </div>
              <b className="num text-[13.5px]">{inr(u.price)}</b>
            </li>
          ))}
        </ul>
      )}
      {r.lastSell && (
        <Hint className="mt-1.5">
          {'Last sold '}
          {inr(r.lastSell.price)}
          {' to '}
          {r.lastSell.to}
          {' on '}
          {fmtDate(r.lastSell.date)}
        </Hint>
      )}
      {t.trim().length >= 2 && !r.rows.length && (
        <Hint className="mt-2">No earlier purchase found for “{t}”.</Hint>
      )}
    </Panel>
  );
}
/** A seller who sold to us before: ID on file, the last bill, "Repeat last item", and all old bills on a tap. */
function KnownSeller({ id, onRepeat }) {
  let { c, S } = useStore();
  let [all, setAll] = useState(false);
  let k = c.C(id);
  let bills = c
    .purchases()
    .filter((p) => p.contact === id)
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.enteredAt || '').localeCompare(String(a.enteredAt || '')) || byNo(b.id, a.id));
  let last = bills[0];
  let unit = last && c.U(last.lines.at(-1));
  // A staff login has only its own bills; of the others' the server tells how many, when and which item, without a price.
  let total = S.sellerBills?.[id];
  let others = total && (!last || total.pb !== last.id) ? total : null;
  let count = total ? total.bills : bills.length;
  let again = others ? others.last : unit;
  let photo = c.kycOf(id).length > 0;
  return (
    <div className="rounded-2xl border border-ok/30 bg-ok-soft/50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {photo ? <Badge tone="ok">ID already on file ✓</Badge> : <Badge tone="warn">{k.idno || k.pan ? 'ID number only, no photo' : 'No ID on file'}</Badge>}
        {count ? (
          <button type="button" className="min-h-9 text-left" aria-expanded={all} onClick={() => setAll(!all)}>
            <b>{count} bill{count === 1 ? '' : 's'}</b>, last on {fmtDate(others ? others.date : last.date)}
            {again && (
              <>
                : {others ? `${again.brand} ${again.model}` : c.uname(unit)}
                {!others && unit.price != null && <b className="num"> {inr(unit.price)}</b>}
              </>
            )}{' '}
            <span className="font-semibold text-brand underline">{all ? 'Hide' : 'See all'}</span>
          </button>
        ) : (
          <span className="text-muted">No purchase from this person yet</span>
        )}
        {again && (
          <Button size="sm" variant="secondary" icon={CopyIcon} className="ml-auto" onClick={() => onRepeat(again)}>
            Repeat last item
          </Button>
        )}
      </div>
      {all && (
        <ul className="scroll-thin mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface text-[12.5px]">
          {bills.map((p) => (
            <li key={p.id} className="flex items-start gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                <b>{fmtDate(p.date)}</b> <span className="text-muted">{c.billNo(p.id)}</span>
                <span className="block text-muted">{p.lines.map((u) => `${c.uname(c.U(u))} (${c.tag(u)})`).join(', ')}</span>
              </span>
              {p.total != null && <b className="num">{inr(p.total)}</b>}
            </li>
          ))}
          {count > bills.length && (
            <li className="px-3 py-2 text-muted">
              {count - bills.length} bill{count - bills.length === 1 ? '' : 's'} by another person
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
/** What was changed in the details of a known seller: [[what, saved, typed]] */
const sellerChanges = (k, v) => {
  if (!k) return [];
  let same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  let id = normalizeId(v.idno);
  let typed = id.pan || id.idno || '';
  return [
    ['Name', k.name, v.name],
    ['Place', k.place, v.place],
    ...(typed && !same(typed, k.idno) && !same(typed, k.pan) && !/•/.test(typed) ? [['ID number', maskId(k.idno || k.pan) || 'none', maskId(typed)]] : []),
  ].filter(([what, a, b]) => what === 'ID number' || (!same(a, b) && String(b || '').trim()));
};
/**
 * A login that sees only its own work asks the server two things while it types: do we know this number, and is a serial number in use.
 * Only yes or no comes back. → { known, id, taken: Set }
 */
function useKnown(on, phone, serials) {
  let [got, setGot] = useState({ known: false, id: false, taken: new Set() });
  let key = on ? JSON.stringify([MOBILE_RE.test(phone || '') ? phone : '', serials.filter(Boolean)]) : '';
  useEffect(() => {
    if (!key || key === '["",[]]') return setGot({ known: false, id: false, taken: new Set() });
    let gone = false;
    let t = setTimeout(() => {
      let [p, list] = JSON.parse(key);
      api.known({ phone: p, serials: list }).then((r) => !gone && setGot({ known: r.known, id: r.id, taken: new Set(r.taken) }), () => {});
    }, 450);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [key]);
  return got;
}
function PurchaseForm({ open, onClose, onSaved }) {
  let { S, c: i, act, user, saveNow, toast, mode } = useStore();
  let [files, setFiles] = useState([]);
  let [kycReason, setKycReason] = useState('');
  let [busy, setBusy] = useState('');
  let [left, setLeft] = useState(null); // files that could not be uploaded: { pb, files }
  let [ai, setAi] = useState({}); // fields that were filled from a photo: { name: true, 'l0.brand': true }
  let [newSku, setNewSku] = useState(null); // "+ New SKU" for one line: { line, text }
  let [askSeller, setAskSeller] = useState(null); // details of a known seller were changed: save them too?
  let s = user.staffId || '';
  let [c, l] = useState(() => ({
    date: TODAY,
    seller: {
      phone: '',
    },
    staff: s || '',
    rangeReason: '',
    goods: 'received',
    payNow: '',
    ...startVia(S, user, 'out'),
    ref: '',
    lines: [blankLine()],
    notes: '',
    remark: '',
    remarkPrint: true,
    fund: [],
  }));
  let u = (e) =>
    l((t) => ({
      ...t,
      ...e,
    }));
  let d = (e, t) =>
    l((n) => ({
      ...n,
      lines: n.lines.map((n, r) =>
        r === e
          ? {
              ...n,
              ...t,
            }
          : n
      ),
    }));
  let f = useMemo(() => c.lines.reduce((e, t) => e + (+t.price || 0), 0), [c.lines]);
  let team = teamForStaff(S, c.staff) || (user.team ?? '');
  let rangeOf = (ln) => (ln.item ? rangeFor(S, { item: ln.item, cond: ln.cond, team }) : null);
  let overAny = c.lines.some((ln) => {
    let rg = rangeOf(ln);
    return rg && +ln.price > rg.max;
  });
  let ownOnly = ownWorkOnly(user) && mode === 'server';
  let met = useKnown(ownOnly, c.seller.phone, c.lines.map((x) => String(x.serial || '').trim().toUpperCase()));
  let p = (e) => e && (met.taken.has(e.trim().toUpperCase()) || S.units.some((t) => t.serial.toUpperCase() === e.trim().toUpperCase() && !['returned', 'sent_back'].includes(t.status)));
  let known = MOBILE_RE.test(c.seller.phone || '') ? S.contacts.find((k) => k.phone === c.seller.phone) : c.seller.use ? S.contacts.find((k) => k.id === c.seller.use) : null;
  let changes = sellerChanges(known, c.seller);
  /** An empty line, or a new one: { cat, brand, model, … } goes there. */
  let fillLine = (list, y) => {
    let x = { ...y, fresh: !y.item }; // without a SKU the brand and the model stay open to correct them
    let at = list.findIndex((l) => !l.item && !l.brand && !l.model && !l.serial && !l.price);
    return at < 0 ? [[...list, { ...blankLine(), ...x }], list.length] : [list.map((l, i) => (i === at ? { ...l, ...x } : l)), at];
  };
  let repeat = (u) => {
    let it = i.item(u.item);
    let x = it && !it.deleted ? { item: it.id, cat: it.cat, brand: it.brand, model: it.model, sku: it.sku } : { item: '', cat: u.cat, brand: u.brand, model: u.model, sku: u.sku || '' };
    l((t) => ({ ...t, lines: fillLine(t.lines, { ...x, cond: u.cond || 'Used' })[0] }));
    toast(`${x.brand} ${x.model} is filled. Type the serial number and the price`);
  };
  let latest = useRef(c);
  latest.current = c;
  /** What a photo says goes into the form: only into empty fields, and each one is marked. */
  let fillFrom = ({ kind, type, fields: r, by }, file, keep = true) => {
    let t = latest.current;
    let mark = {};
    let old = kind !== 'id' && r.date && daysBetween(r.date, TODAY) > 30; // an older bill shows the price when it was new
    if (kind === 'id') {
      let s = { ...t.seller };
      for (let [k, v] of [['name', r.name], ['place', r.place], ['idno', r.pan || (r.last4 ? `XXXX XXXX ${r.last4}` : '')]]) if (v && !s[k]) (s[k] = v), (mark[k] = true);
      u({ seller: s });
    } else {
      let lines = t.lines;
      let low = (x) => String(x || '').trim().toLowerCase();
      for (let x of r.items) {
        let hit = S.items.find((m) => !m.deleted && low(m.brand) === low(x.brand) && low(m.model) === low(x.model));
        let price = old ? 0 : x.price || (r.items.length === 1 ? r.amount : 0);
        // the item was typed already ("Repeat last item"): only its serial number and price are missing
        let at = lines.findIndex((q) => q.brand && !q.serial && !q.noSerial && low(q.brand) === low(x.brand));
        let was = lines[at];
        if (was) lines = lines.map((q, n) => (n === at ? { ...q, serial: x.serial, price: q.price || (price ? String(price) : '') } : q));
        else [lines, at] = fillLine(lines, { item: hit?.id || '', cat: hit?.cat || x.cat || 'AC', brand: hit?.brand || x.brand, model: hit?.model || x.model, sku: hit?.sku || '', serial: x.serial, price: price ? String(price) : '' });
        for (let k of ['brand', 'model', 'serial', 'price']) if (lines[at][k] && lines[at][k] !== was?.[k]) mark[`l${at}.${k}`] = true;
      }
      u({ lines });
    }
    if (keep) setFiles((list) => [...list, { key: Math.random().toString(36).slice(2), type, typeName: '', file, source: null, read: r }]);
    setAi((a) => ({ ...a, ...mark }));
    let what = Object.keys(mark).length ? 'Check every field before you save' : 'Nothing new was found for the form';
    toast(`${by === 'ai' ? 'Read by AI' : 'Read by the simple reader'}. ${what}${old && r.amount ? `. The bill of ${fmtDate(r.date)} says ${inr(r.amount)}, the price when it was new` : ''}`);
  };
  let readStaged = async (f) => {
    let kind = KYC_TYPES.includes(f.type) ? 'id' : 'bill';
    try {
      let r = await readFile(kind, f.file, f.type);
      fillFrom({ kind, type: f.type, ...r }, f.file, false);
      setFiles((list) => list.map((x) => (x.key === f.key ? { ...x, read: r.fields } : x)));
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  let idHere = !known && met.id; // known to the company, not from an own bill
  let kyc = idHere ? { need: false, above: 0 } : kycNeed(S, known?.id, f, files);
  let send = useSendFiles();
  /** Files are sent after the bill is safely saved (and has its final number). */
  let sendFiles = async (pb, list) => {
    let failed = await send({ target: { pb }, files: list, onStep: setBusy });
    setBusy('');
    if (failed.length) {
      setLeft({ pb, files: failed });
      return false;
    }
    toast(`${list.length} file${list.length === 1 ? '' : 's'} saved in Google Drive`);
    return true;
  };
  /** update: true = the seller's saved details too, false = only on this bill */
  let save = async (update) => {
    let wrong = filesProblem(files);
    if (wrong) return toast(wrong, 'neg');
    if (ownOnly) {
      // the serials of the others are not on this phone: ask once more before the form closes
      let r = await api.known({ phone: '', serials: c.lines.map((x) => x.serial || '') }).catch(() => null);
      if (r?.taken?.length) return toast(`Serial / IMEI ${r.taken.join(', ')} is already in the system. Check the number on the item`, 'neg');
    }
    if (changes.length && typeof update !== 'boolean') return setAskSeller(changes);
    setAskSeller(null);
    let seller = changes.length && !update ? { use: known.id } : c.seller;
    let sellerAs = changes.length && !update ? { name: c.seller.name, place: c.seller.place || '', ...(changes.some(([w]) => w === 'ID number') ? { idno: c.seller.idno } : {}) } : null;
    let e = '';
    let ok = await act(
      (t) => {
        e = createPurchase(t, { ...c, seller, sellerAs, noPhone: !!c.seller.noPhone && !seller.use, kycReason, kycFiles: files.map((x) => ({ type: x.type })), kycOnFile: idHere, byAdmin: isApprover(user) }, user.id);
        let pb = t.purchases.find((x) => x.id === e);
        if (pb.range?.status === 'pending') {
          requestChange(
            t,
            {
              action: 'priceOverRange',
              args: { id: e, reason: pb.range.reason },
              ref: e,
              summary: pb.range.over.map((x) => `${x.sku} ${inr(x.price)} > max ${inr(x.max)}`).join(' · '),
            },
            user
          );
        }
      },
      { action: 'Created purchase bill', detail: `${c.lines.length} item(s) · ${inr(f)}` },
      'Purchase bill saved', { ask: { title: `Save this bill for ${inr(f)}?`, lines: [['Seller', c.seller.name || known?.name || ''], ...c.lines.slice(0, 6).map((l) => [[l.brand, l.model].filter(Boolean).join(' ') || l.sku || 'Item', inr(+l.price || 0)]), c.lines.length > 6 && `and ${c.lines.length - 6} more`, ['Date', fmtDate(c.date)], ['Paid now', +c.payNow > 0 ? `${inr(+c.payNow)} · ${i.acctOf(c)}` : inr(0), true], f - (+c.payNow || 0) > 0.5 && ['Still to pay', inr(f - (+c.payNow || 0))]].filter(Boolean), amount: f } }
    );
    if (!ok) return;
    if (files.length) {
      setBusy('Saving the bill…');
      let r = await saveNow();
      if (r.error) {
        setBusy('');
        setLeft({ pb: e, files, wait: true });
        return toast(`The bill is saved on this phone; files wait: ${r.error}`, 'neg');
      }
      e = renameText(e, r.renamed || {});
      if (!(await sendFiles(e, files))) return;
    }
    onSaved?.(e);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="New purchase bill"
      sub="One line per item. No serial on the machine? Tick “No serial number”."
      footer={
        <>
          <div className="mr-auto text-[13px]">
            <span className="text-muted">Bill total</span>{' '}
            <b className="num font-display text-[18px]">{inr(f)}</b>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={left ? async () => (await sendFiles(left.pb, left.files)) && (onSaved?.(left.pb), onClose()) : () => save()} disabled={!!busy}>
            {busy || (left ? 'Send the files again' : 'Save bill')}
          </Button>
        </>
      }
    >
      {left && (
        <div className="mb-4 rounded-2xl border border-warn/40 bg-warn-soft p-3 text-[13px]">
          <b className="text-warn">{left.pb} is saved. {left.files.length} file(s) are still on this phone.</b>
          <ul className="mt-1">
            {left.files.map((x) => (
              <li key={x.key}>
                {docLabel(x)} {x.error ? `· ${x.error}` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-1">Press “Send the files again”, or close and add them later from the bill.</p>
        </div>
      )}
      <div className={cx('flex flex-col gap-6', left && 'pointer-events-none opacity-50')}>
        <ReadWithAi kinds={['bill', 'id']} onRead={fillFrom} />
        <section>
          <StepRow n={1}>Seller</StepRow>
          <ContactPicker
            noPhone
            kind="seller"
            ai={ai}
            value={c.seller}
            onChange={(e) =>
              u({
                seller: e,
              })
            }
          >
            {known && <KnownSeller key={known.id} id={known.id} onRepeat={repeat} />}
            {!known && met.known && (
              <div className="rounded-2xl border border-ok/30 bg-ok-soft/50 p-3 text-[13px]">
                This number is in our list already. {met.id ? <Badge tone="ok">ID already on file ✓</Badge> : 'There is no ID photo yet, please add it.'}
              </div>
            )}
          </ContactPicker>
        </section>
        <section>
          <StepRow n={2}>Bill details</StepRow>
          <div className="grid gap-3 sm:grid-cols-2">
            <EntryDate value={c.date} onChange={(date) => u({ date })} />
            <WhoField label="Bought by" required hint="Counts in their target" value={c.staff} onChange={(staff) => u({ staff })} />
          </div>
        </section>
        {seesCost(user) && <PriceLookup />}
        <section>
          <StepRow
            n={3}
            right={
              <Button
                variant="soft"
                size="sm"
                icon={PlusIcon}
                onClick={() =>
                  u({
                    lines: [...c.lines, blankLine()],
                  })
                }
              >
                Add item
              </Button>
            }
          >
            Items
          </StepRow>
          <div className="flex flex-col gap-3">
            {c.lines.map((e, t) => {
              let n = e.item ? i.item(e.item) : null;
              let a = categoryOf(n ? n.cat : e.cat);
              let l = p(e.serial);
              return (
                <div key={t} className="relative rounded-2xl border border-line bg-surface p-3.5 shadow-card">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[12px] font-bold uppercase tracking-wide text-muted">
                      {'Item '}
                      {t + 1}
                      {(e.item || e.fresh) && ` · ${a.label}`}
                    </span>
                    {c.lines.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        icon={TrashIcon}
                        onClick={() =>
                          u({
                            lines: c.lines.filter((e, n) => n !== t),
                          })
                        }
                        aria-label="Remove item"
                      />
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
                    <Field label="SKU" mark={<AiMark on={ai[`l${t}.brand`] && !!e.item} />} className="col-span-2 md:col-span-4">
                      <SkuPicker
                        value={e.item}
                        onPick={(r) => d(t, { item: r.id, cat: r.cat, brand: r.brand, model: r.model, sku: r.sku, fresh: false })}
                        onNew={(text) => setNewSku({ line: t, text })}
                      />
                    </Field>
                    {!e.item && e.fresh && (
                      <>
                        <Hint className="col-span-2 md:col-span-6">This model has no SKU yet. It gets one when you save the bill.</Hint>
                        <Field label="Category" className="md:col-span-2">
                          <Select
                            value={e.cat}
                            onChange={(n) =>
                              d(t, {
                                cat: n.target.value,
                                brand: APPLE.includes(n.target.value) ? 'Apple' : e.brand,
                              })
                            }
                            options={CATEGORIES.map((e) => [e.key, e.label])}
                          />
                        </Field>
                        <Field label="Brand" mark={<AiMark on={ai[`l${t}.brand`]} />} className="md:col-span-2">
                          <Input
                            value={e.brand}
                            onChange={(e) =>
                              d(t, {
                                brand: e.target.value,
                              })
                            }
                            placeholder="Daikin"
                          />
                        </Field>
                        <Field label="Model / spec" mark={<AiMark on={ai[`l${t}.model`]} />} className="col-span-2 md:col-span-2">
                          <Input
                            value={e.model}
                            onChange={(e) =>
                              d(t, {
                                model: e.target.value,
                              })
                            }
                            placeholder={a.hint}
                          />
                        </Field>
                        <SkuField t={{ cat: e.cat, brand: e.brand, model: e.model, sku: e.sku }} onChange={(v) => d(t, { sku: v })} className="col-span-2 md:col-span-6" />
                      </>
                    )}
                    <Field label="Condition" className="md:col-span-1">
                      <Select
                        value={e.cond}
                        onChange={(e) =>
                          d(t, {
                            cond: e.target.value,
                          })
                        }
                        options={CONDITIONS}
                      />
                    </Field>
                    <Field label="Agreed price" mark={<AiMark on={ai[`l${t}.price`]} />} className="md:col-span-1">
                      <Input
                        type="number"
                        inputMode="decimal"
                        value={e.price}
                        onChange={(e) =>
                          d(t, {
                            price: e.target.value,
                          })
                        }
                        placeholder="₹"
                      />
                    </Field>
                    <Field label="Colour, if it matters" className="col-span-2 md:col-span-2">
                      <Input value={e.color || ''} onChange={(ev) => d(t, { color: ev.target.value })} placeholder="Black" />
                    </Field>
                    {e.item && (
                      <div className="col-span-2 md:col-span-6">
                        <BuyRate range={rangeOf(e)} price={+e.price} />
                      </div>
                    )}
                    {e.item && seesCost(user) && (
                      <div className="col-span-2 md:col-span-6">
                        <PriceHistory itemId={e.item} />
                      </div>
                    )}
                    <div className="col-span-2 flex flex-col gap-2 md:col-span-6">
                      {!e.noSerial && (
                        <Field label={a.serialLabel} mark={<AiMark on={ai[`l${t}.serial`]} />} required error={l ? 'Already in the system — duplicate refused' : ''}>
                          <div className="flex gap-2">
                            <Input value={e.serial} onChange={(e) => d(t, { serial: e.target.value.toUpperCase() })} placeholder={a.serialLabel === 'IMEI' ? '15-digit IMEI' : 'Serial number'} className={cx('min-w-0 flex-1 font-mono', l && '!border-neg')} />
                            <ScanButton onRead={(v) => d(t, { serial: v.toUpperCase() })} className="shrink-0" />
                          </div>
                        </Field>
                      )}
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[13.5px] font-semibold">
                        <input type="checkbox" className="h-5 w-5" checked={!!e.noSerial} onChange={(ev) => d(t, { noSerial: ev.target.checked, serial: '' })} />
                        No serial number
                      </label>
                      {e.noSerial && (
                        <Field label="Why is there no serial number?" required hint="The bill and the stock list say “No serial yet”. Add the real one later from the Stock room.">
                          <Input value={e.noSerialReason} onChange={(ev) => d(t, { noSerialReason: ev.target.value })} placeholder="Sticker removed" />
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {['Sticker removed', 'Cannot be read', 'Will add later'].map((x) => (
                              <button key={x} type="button" className={cx('min-h-9 rounded-full border px-3 text-[12.5px] font-semibold', e.noSerialReason === x ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted')} onClick={() => d(t, { noSerialReason: x })}>
                                {x}
                              </button>
                            ))}
                          </div>
                        </Field>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
        <section>
          <StepRow n={4}>Goods & payment</StepRow>
          <div className="flex flex-col gap-3">
            <Segmented
              value={c.goods}
              onChange={(e) =>
                u({
                  goods: e,
                })
              }
              options={[
                ['received', 'Received now → Stock room'],
                ['ordered', 'Not received yet → Incoming'],
              ]}
            />
            <Hint>
              {c.goods === 'received'
                ? 'Each item goes into the Stock room as “In stock”.'
                : 'Advance / full payment before pickup. Items wait under “Incoming” until you mark the bill received.'}
            </Hint>
            <PaymentFields
              amount={c.payNow}
              acct={c.acct}
              mode={c.mode}
              refNo={c.ref}
              max={f}
              onChange={(e) =>
                u({
                  ...(e.amount != null && {
                    payNow: e.amount,
                  }),
                  ...(e.acct && { acct: e.acct, mode: e.mode }),
                  ...(e.ref != null && {
                    ref: e.ref,
                  }),
                })
              }
            />
            {f > 0 && seesInvestors(user) && <FundField value={c.fund} onChange={(fund) => u({ fund })} total={f} />}
            <RemarksField remark={c.remark} remarkPrint={c.remarkPrint} onChange={u} />
            {overAny && (
              <Field label="Why more than the purchase price?" required className="sm:col-span-2" hint="The owner or an admin approves it. It is listed under Prices, Bought for more">
                <Input value={c.rangeReason} onChange={(e) => u({ rangeReason: e.target.value })} placeholder="Customer would not sell lower; box + bill included" />
              </Field>
            )}
          </div>
        </section>
        <section>
          <StepRow n={5}>Documents</StepRow>
          <StagedFiles value={files} onChange={setFiles} kycOnFile={idHere || (!!known && i.kycOf(known.id).length > 0)} onRead={aiOn(S.settings, mode) ? readStaged : undefined} />
          {kyc.need && f > 0 && (
            <div className="mt-3 rounded-2xl border border-warn/40 bg-warn-soft p-3">
              <Field label="Seller ID (Aadhaar / PAN photo) is missing. Write why, e.g. customer will send it by WhatsApp." required={!isApprover(user)} hint={isApprover(user) ? 'An admin may leave it empty. The purchase goes to the list “Purchases without seller ID”.' : `Needed${kyc.above > 0 ? ` above ${inr(kyc.above)}` : ''}, or add the photo above. The purchase goes to the list “Purchases without seller ID”.`}>
                <Input value={kycReason} onChange={(e) => setKycReason(e.target.value)} placeholder="Customer will send it by WhatsApp" />
              </Field>
            </div>
          )}
        </section>
      </div>
      {newSku && (
        <NewItemForm
          start={newSku.text}
          onClose={() => setNewSku(null)}
          onDone={(r) => {
            d(newSku.line, { item: r.id, cat: r.cat, brand: r.brand, model: r.model, sku: r.sku, fresh: false });
            setNewSku(null);
          }}
        />
      )}
      {askSeller && (
        <Sheet
          open
          onClose={() => setAskSeller(null)}
          title="Update this seller’s saved details too?"
          footer={
            <>
              <Button variant="secondary" className="flex-1" onClick={() => save(false)}>
                No, only this bill
              </Button>
              <Button className="flex-1" onClick={() => save(true)}>
                Yes, update
              </Button>
            </>
          }
        >
          <DefList rows={askSeller.map(([what, was, now]) => [what, `${was || 'nothing'} → ${now}`])} />
        </Sheet>
      )}
    </Modal>
  );
}
function PurchaseDetail({ id, onClose }) {
  const openRef = useOpenRef();
  let { c: n, S, act, user, toast } = useStore();
  let del = useRemove('purchases', { onDone: onClose });
  let [serialFor, setSerialFor] = useState(null);
  let [remarking, setRemarking] = useState(false);
  let [qcUnit, setQcUnit] = useState(null);
  let [editing, setEditing] = useState(false);
  let [funding, setFunding] = useState(false);
  let o = useNavigate();
  let [s, c] = useState(false);
  let d = n.P(id);
  if (!d) {
    return null;
  }
  let f = n.pbStatus(d);
  let p = n.pbDue(d);
  let m = n.C(d.contact);
  let h = S.pay.filter((e) => e.doc === d.id);
  let g = can(user, 'purchases', 'own');
  let open = d.total != null; // an older bill comes without its price, except for the admins
  let canSend = open && !!m.phone;
  return (
    <Modal
      open
      onClose={onClose}
      title={buyName(d)}
      sub={[fmtDate(d.date), m.name, m.phone || 'no mobile'].filter(Boolean).join(' · ')}
      badge={
        <>
          <PurchaseStatus pb={d} />
          {open && <PayStatus status={f.pay} />}
        </>
      }
      footer={
        d.status !== 'cancelled' &&
        g && (
          <>
            <MoreActions>
            {del.allowed && (
              <Button variant="ghost" icon={Trash2Icon} onClick={() => del.ask(d.id)} className="mr-auto text-neg">
                {del.word}
              </Button>
            )}
            {open && <Button variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>
              Edit
            </Button>}
            {can(user, 'returns') && d.lines.some((x) => ['in_stock', 'damaged', 'incoming'].includes(n.U(x)?.status)) && (
              <Button variant="secondary" icon={Undo2Icon} onClick={() => o(`/returns?f=purchases&new=purchase&pb=${encodeURIComponent(d.id)}`)}>
                Purchase return
              </Button>
            )}
            {open && <Button variant="secondary" icon={FileTextIcon} onClick={() => downloadPdf('purchase', d.id).catch((e) => toast(e.message, 'neg'))}>
              Voucher PDF
            </Button>}
            </MoreActions>
            {canSend && <SharePdfButton kind="purchase" id={d.id} phone={m.phone} label="Voucher on WhatsApp" text={`${S.settings.brand || S.settings.company}: purchase voucher ${buyName(d)} · ${inr(d.total)}. Thank you.`} />}
            {p > 0 && (!ownWorkOnly(user) || canAdd(user, 'payments')) && (
              <Button variant="secondary" icon={IndianRupeeIcon} onClick={() => c(true)}>
                Record payment
              </Button>
            )}
            {d.status === 'ordered' && (
              <Button
                icon={PackageCheckIcon}
                onClick={() =>
                  act(
                    (e) => receivePurchase(e, d.id),
                    {
                      action: 'Marked goods received',
                      ref: d.id,
                    },
                    'Goods received — items are in the Stock room', { ask: { title: `Are the goods of ${buyName(d)} here?`, text: 'Then they are in stock.', yes: 'Yes, received' } }
                  )
                }
              >
                Mark received
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {d.status === 'cancelled' ? (
          <div className="rounded-xl bg-surface2 p-3 text-[13px]">
            <b>Cancelled.</b>
            {' Reason: '}
            {d.cancelReason}
          </div>
        ) : (
          <Steps
            steps={['Bill saved', 'Goods received', ...(open ? ['Seller paid'] : [])]}
            at={d.status === 'received' ? (open && f.pay === 'Paid' ? 3 : 2) : 1}
          />
        )}
        <DefList
          rows={[
            ...(open
              ? [
                  ['Bill total', inr(d.total), true],
                  ['Paid', inr(n.pbPaid(d))],
                  ['Balance to pay seller', <span className={p ? 'text-neg' : ''}>{inr(p)}</span>],
                ]
              : []),
            ...(oldBuyNo(d) ? [['Old number', <span className="text-muted">{asIs(d.id)}</span>]] : []),
            ['Bought by', n.staffName(d.staff)],
            ['Counts in', n.pName(n.pOf(d))],
            ...(d.team ? [['Team', teamsOf(S.settings).find((t) => t.id === d.team)?.name || '—']] : []),
            ...(seesInvestors(user) ? [['Money of', <span className="inline-flex flex-wrap items-center justify-end gap-2">{d.fund?.length ? d.fund.map((x) => `${n.person(x.who).name} ${inr(x.amount)}`).join(', ') : 'Company'}{d.status !== 'cancelled' && canAsk(user, 'purchases') && <Button size="sm" variant="ghost" onClick={() => setFunding(true)}>Change</Button>}</span>]] : []),
            ...(d.range?.over?.length
              ? [
                  [
                    'Price range',
                    <Badge tone={d.range.status === 'approved' ? 'ok' : 'warn'}>
                      Above max · {d.range.status === 'approved' ? 'approved' : 'waiting for approval'}
                    </Badge>,
                  ],
                  ['Reason', d.range.reason],
                ]
              : d.range?.below?.length
                ? [['Price range', <Badge tone="warn">Below min</Badge>]]
                : []),
            ['Goods received on', d.receivedOn ? fmtDate(d.receivedOn) : '— not yet'],
            [
              'Seller ID',
              <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                {[maskId(m.idno), showPan(m.pan, user) && `PAN ${showPan(m.pan, user)}`].filter(Boolean).join(' · ')}
                <KycBadge contact={d.contact} />
              </span>,
            ],
            ...(d.kycSkip && !d.kycSkip.addedLater ? [['No ID photo', d.kycSkip.reason]] : []),
          ]}
        />
        <EnteredBy rec={d} />
        <RemarkLine rec={d} onEdit={d.status !== 'cancelled' && g ? () => setRemarking(true) : null} />
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Items</h3>
          <DataTable
            dense
            hide={open ? [] : ['p']}
            rows={d.lines.map(n.U).filter(Boolean)}
            onRow={can(user, 'stock') ? (u) => openRef(u.id) : undefined}
            columns={[
              {
                key: 'id',
                label: 'Item no',
                mobile: 'sub',
                render: (e) => <b className="whitespace-nowrap text-brand">{n.mx(e)}</b>,
              },
              {
                key: 'item',
                label: 'SKU',
                mobile: 'title',
                render: (e) => (
                  <div>
                    <b className="font-mono">{e.sku}</b>
                    <div className="text-[12.5px] font-normal text-muted">{n.uname(e)}</div>
                  </div>
                ),
              },
              {
                key: 'serial',
                label: 'Serial / IMEI',
                render: (e) => <SerialTag unit={e} onAdd={() => setSerialFor(e)} />,
              },
              {
                key: 'cond',
                label: 'Condition',
                render: (e) => e.cond,
              },
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (e) => <UnitStatus u={e} />,
              },
              {
                key: 'p',
                label: 'Price',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.price),
              },
            ]}
          />
        </div>
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Documents · original bill, warranty, photos, ID</h3>
          <DocsPanel pb={d.id} />
          <div className="mt-2 flex flex-wrap gap-2">
            {d.lines.map((uid) => (
              <Button key={uid} size="sm" variant="ghost" onClick={() => setQcUnit(n.U(uid))}>
                {n.U(uid)?.qc ? '✓ Checklist' : 'Checklist'}{d.lines.length > 1 ? ` · ${n.mx(uid)}` : ''}
              </Button>
            ))}
          </div>
          {qcUnit && <ChecklistSheet unit={qcUnit} onClose={() => setQcUnit(null)} />}
        </div>
        {open && <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Payments made</h3>
          <DataTable
            dense
            rows={h}
            empty="No payment yet"
            columns={[
              {
                key: 'id',
                label: 'No',
                mobile: 'title',
                render: (e) => <No id={e.id} />,
              },
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'mode',
                label: 'Paid from',
                render: (e) => `${n.acctOf(e)}${e.ref ? ` · ${e.ref}` : ''}`,
              },
              {
                key: 'amt',
                label: 'Amount',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.amount),
              },
            ]}
          />
        </div>}
      </div>
      <PaymentDialog
        open={s}
        onClose={() => c(false)}
        title={`Pay seller · ${buyName(d)}`}
        max={p}
        onSave={async (e) =>
          await act(
            (t) =>
              recordPayment(t, {
                kind: 'out',
                doc: d.id,
                ...e,
              }),
            {
              action: 'Payment made',
              ref: d.id,
              detail: inr(e.amount),
            },
            'Payment saved', { ask: { amount: +e.amount, title: `Pay ${inr(+e.amount || 0)} to ${m.name}?`, lines: [['Seller', m.name], ['Bill', buyName(d)], ['Amount', inr(+e.amount || 0), true], ['Paid by', n.acctOf(e)], ['Date', fmtDate(e.date)], e.ref && ['Reference', e.ref]].filter(Boolean) } }
          ) && c(false)
        }
      />
      {editing && <EditPurchase pb={d} onClose={() => setEditing(false)} />}
      {funding && <FundSheet pb={d} onClose={() => setFunding(false)} />}
      {serialFor && <AddSerialSheet unit={serialFor} onClose={() => setSerialFor(null)} />}
      {remarking && <RemarkSheet collection="purchases" rec={d} onClose={() => setRemarking(false)} />}
      {del.ui}
    </Modal>
  );
}
/** Investor money on a saved bill. */
function FundSheet({ pb, onClose }) {
  const { c } = useStore();
  const change = useChange();
  const [fund, setFund] = useState((pb.fund || []).map((x) => ({ who: x.who, amount: String(x.amount) })));
  const [reason, setReason] = useState('');
  const words = (l) => (l?.length ? l.map((x) => `${c.person(x.who).name} ${inr(+x.amount)}`).join(', ') : 'company money');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Whose money paid ${buyName(pb)}?`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={reason.trim().length < 4} onClick={async () => await change('setFund', { id: pb.id, fund, reason }, { ref: pb.id, summary: `${words(pb.fund)} → ${words(fund)}`, okMessage: 'Saved' }) && onClose()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <FundField value={fund} onChange={setFund} total={pb.total} />
        <Field label="Reason" required hint="Kept in the log">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}
/** Correct a bill: date, staff, serial, condition, price, notes. Staff corrections wait for approval. */
function EditPurchase({ pb, onClose }) {
  let { c, S, user } = useStore();
  let change = useChange();
  let [f, setF] = useState(() => ({ date: pb.date, staff: pb.staff, notes: pb.notes || '', reason: '', lines: pb.lines.map((id) => ({ unit: id, price: String(c.U(id).price ?? ''), serial: c.U(id).noSerial ? '' : c.U(id).serial, cond: c.U(id).cond })) }));
  let line = (i, x) => setF({ ...f, lines: f.lines.map((l, n) => (n === i ? { ...l, ...x } : l)) });
  let total = f.lines.reduce((a, l) => a + (+l.price || 0), 0);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${buyName(pb)}`}
      sub="The old values stay in the history"
      footer={
        <>
          <span className="mr-auto text-[13px]">
            {inr(pb.total)} → <b>{inr(total)}</b>
          </span>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={async () => await change('editPurchase', { id: pb.id, ...f, lines: f.lines.map((l) => (c.U(l.unit)?.noSerial && !l.serial.trim() ? { ...l, serial: undefined } : l)) }, { ref: pb.id, summary: total !== pb.total ? `${inr(pb.total)} → ${inr(total)}` : 'Details corrected', okMessage: 'Bill updated', ask: { amount: total, lines: [['Bill', buyName(pb)], ['Bill total', Math.abs(total - pb.total) > 0.5 ? `${inr(pb.total)} → ${inr(total)}` : inr(total), true], f.reason && ['Reason', f.reason]].filter(Boolean) } }) && onClose()}>Save change</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" max={TODAY} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Bought by" hint={user.role === 'owner' ? '' : 'Only the owner can change it'}>
            <Select disabled={user.role !== 'owner'} value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} options={S.staff.map((x) => [x.id, x.name])} />
          </Field>
        </div>
        {f.lines.map((l, i) => (
          <div key={l.unit} className="rounded-2xl border border-line p-3">
            <b className="mb-2 block text-[13px]">{c.mx(l.unit)} {c.uname(c.U(l.unit))}</b>
            <div className="grid grid-cols-2 gap-3">
              <Field label={c.U(l.unit)?.noSerial ? 'Serial / IMEI (no serial yet)' : 'Serial / IMEI'} className="col-span-2">
                <Input className="font-mono" value={l.serial} onChange={(e) => line(i, { serial: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Condition">
                <Select value={l.cond} onChange={(e) => line(i, { cond: e.target.value })} options={CONDITIONS} />
              </Field>
              <Field label="Agreed price">
                <Input type="number" value={l.price} onChange={(e) => line(i, { price: e.target.value })} />
              </Field>
            </div>
          </div>
        ))}
        <Field label="Notes">
          <Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        <Field label="Reason for the change" required hint="Kept in the audit log">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
export function PurchasesPage() {
  let { c: e, S: t, user, month } = useStore();
  let teamName = (id) => teamsOf(t.settings).find((x) => x.id === id)?.name || '';
  let [i, a] = useFilterParam('all');
  let [o, s] = useState('');
  let [c, l] = useState('');
  let [u, d] = useState('all');
  let [by, setBy] = useState('');
  let { isNew, setNew, openId, setOpenId } = useOpenParams();
  let del = useRemove('purchases');
  let g = isOwnOnly(user, 'purchases') ? user.staffId || 'own' : '';
  let _ = e
    .purchases()
    .concat(t.purchases.filter((e) => e.status === 'cancelled'))
    .filter((t) => (!c || t.staff === c) && (!by || e.enteredBy(t) === by) && periodMatch(e, month, u, t))
    .sort((e, t) => t.date.localeCompare(e.date));
  let y = _.filter((e) => e.status !== 'cancelled');
  let b = {
    all: y,
    incoming: y.filter((e) => e.status === 'ordered'),
    received: y.filter((e) => e.status === 'received'),
    due: y.filter((t) => e.pbDue(t) > 0),
    cancelled: _.filter((e) => e.status === 'cancelled'),
  };
  let x = (b[i] || b.all).filter((t) =>
    textMatch(o, [
      t.id,
      buyName(t),
      billName(t),
      e.C(t.contact).name,
      e.C(t.contact).phone,
      e.staffName(t.staff),
      e.enteredBy(t),
      t.remark,
      ...t.lines.map((t) => `${e.mx(t)} ${e.uname(e.U(t))} ${e.U(t)?.serial} ${e.U(t)?.tempId || ''} ${e.skuWords(e.U(t))}`),
    ])
  );
  let S = (e) => x.reduce((t, n) => t + e(n), 0);
  return (
    <>
      <PageHeader
        title="Purchases"
        sub={`${g ? 'Your own purchases.' : 'What we bought. Items go into the Stock room when they are received.'}${nextBuyName(t) ? ` The next bill is ${nextBuyName(t)}.` : ''}`}
        actions={
          <>
            {seesCost(user) && <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-imei-register', [
                  [
                    'Item number',
                    'SKU',
                    'Category',
                    'Brand',
                    'Model',
                    'IMEI / Serial',
                    'Condition',
                    'Bill',
                    'Date',
                    'Period',
                    'Seller',
                    'Seller phone',
                    'Seller ID',
                    'Bought by',
                    'Agreed price',
                    'Status',
                    'Sold on invoice',
                    'Sold to',
                  ],
                  ...x.flatMap((t) =>
                    t.lines.map((n) => {
                      let r = e.U(n);
                      let i = e.SL(r.sale);
                      return [
                        e.mx(r),
                        r.sku,
                        r.cat,
                        r.brand,
                        r.model,
                        e.sn(r),
                        r.cond,
                        buyName(t),
                        t.date,
                        e.pShort(e.pOf(t)),
                        e.C(t.contact).name,
                        e.C(t.contact).phone,
                        maskId(e.C(t.contact).idno),
                        e.staffName(t.staff),
                        r.price,
                        r.status,
                        i ? e.billNo(i.id) : '',
                        i ? e.C(i.contact).name : '',
                      ];
                    })
                  ),
                ])
              }
              className="hidden sm:inline-flex"
            >
              IMEI register
            </Button>}
            {seesCost(user) && <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-purchases', [
                  [
                    'Bill',
                    'Date',
                    'Seller',
                    'Phone',
                    'Items',
                    'Staff',
                    'Team',
                    'Total',
                    'Paid',
                    'Balance',
                    'Goods',
                  ],
                  ...x.map((t) => [
                    buyName(t),
                    t.date,
                    e.C(t.contact).name,
                    e.C(t.contact).phone,
                    t.lines.map((t) => e.uname(e.U(t))).join(' | '),
                    e.staffName(t.staff),
                    teamName(t.team),
                    t.total,
                    e.pbPaid(t),
                    e.pbDue(t),
                    t.status,
                  ]),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Excel, all details
            </Button>}
            {canAdd(user, 'purchases') && (
              <Button icon={PlusIcon} onClick={() => setNew(true)}>
                New purchase
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput
              value={o}
              onChange={s}
              placeholder={g ? 'Search bill, seller, phone, model, IMEI…' : 'Search bill, seller, phone, model, IMEI, staff…'}
              className="flex-1"
            />
            <PeriodFilter value={u} onChange={d} className="sm:w-60" />
            {!g && (
              <Select
                value={c}
                onChange={(e) => l(e.target.value)}
                options={[['', 'All staff'], ...t.staff.map((e) => [e.id, e.name])]}
                className="sm:w-44"
              />
            )}
            {!g && <ByFilter rows={t.purchases} value={by} onChange={setBy} className="sm:w-48" />}
          </div>
          <Tabs
            quiet={!g && !seesTotals(user)}
            value={i}
            onChange={a}
            items={[
              ['all', 'All', b.all.length],
              ['incoming', 'Not received yet', b.incoming.length],
              ['received', 'Received', b.received.length],
              ...(seesDues(user) || g ? [['due', 'Payment due', b.due.length, 'neg']] : []),
              ['cancelled', 'Cancelled', b.cancelled.length],
            ]}
          />
          <DataTable
            exportName="purchases"
            hide={g ? ['staff'] : seesDues(user) ? [] : ['total', 'paid', 'bal', 'pay']}
            rows={x}
            pick={del.pick}
            onRow={(e) => setOpenId(e.id)}
            empty="No purchase bills here"
            columns={[
              {
                key: 'id',
                label: 'Bill no',
                mobile: 'sub',
                render: (t) => <No id={t.id} now={shown(buyName(t))} />,
              },
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap md:flex-col md:items-start md:gap-1">
                    {fmtDate(e.date)} <PeriodTag rec={e} />
                  </span>
                ),
              },
              {
                key: 'seller',
                label: 'Seller',
                render: (t) => (
                  <div>
                    <b>{e.C(t.contact).name}</b>
                    <div className="text-[11.5px] text-muted">{e.C(t.contact).phone}</div>
                  </div>
                ),
                mobile: 'hide',
              },
              {
                key: 'items',
                label: 'Items',
                mobile: 'title',
                render: (t) => (
                  <div className="max-w-[260px] md:min-w-[140px]">
                    <span className="line-clamp-1 md:line-clamp-2">{t.lines.map((u) => (t.lines.length > 1 ? `${e.mx(u)} ${e.uname(e.U(u))}` : e.uname(e.U(u)))).join(', ')}</span>
                    <span className="text-[11.5px] text-muted md:hidden">{e.C(t.contact).name}</span>
                  </div>
                ),
              },
              {
                key: 'staff',
                label: 'Bought by',
                render: (t) => (
                  <span className="block md:min-w-[120px]">
                    {e.staffName(t.staff)}
                    {teamName(t.team) && <span className="block text-[12px] text-muted">{teamName(t.team)}</span>}
                    {e.enteredBy(t) && e.enteredBy(t) !== e.staffName(t.staff) && <span className="block text-[12px] text-muted">Entered by {e.enteredBy(t)}</span>}
                    {t.range?.over?.length > 0 && <Badge tone={t.range.status === 'approved' ? 'muted' : 'warn'}>Above range</Badge>}
                  </span>
                ),
              },
              {
                key: 'total',
                label: 'Total',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.total),
              },
              {
                key: 'paid',
                label: 'Paid',
                num: true,
                render: (t) => inr(e.pbPaid(t)),
              },
              {
                key: 'bal',
                label: 'Balance',
                num: true,
                render: (t) => (
                  <span className={e.pbDue(t) ? 'text-neg' : 'text-muted'}>{inr(e.pbDue(t))}</span>
                ),
              },
              {
                key: 'goods',
                label: 'Goods',
                render: (e) => <PurchaseStatus pb={e} />,
              },
              {
                key: 'pay',
                label: 'Payment',
                mobile: 'badge',
                render: (t) =>
                  t.status === 'cancelled' ? (
                    <Badge>Cancelled</Badge>
                  ) : (
                    <PayStatus status={e.pbStatus(t).pay} />
                  ),
              },
            ]}
            foot={seesDues(user) && [
              `${x.length} bills`,
              '',
              '',
              '',
              '',
              inr(S((e) => e.total)),
              inr(S(e.pbPaid)),
              <span key="b" className={S(e.pbDue) ? 'text-neg' : ''}>
                {inr(S(e.pbDue))}
              </span>,
              '',
              '',
            ]}
            footMobile={
              <div className="flex justify-between">
                {seesDues(user) && (
                <span>
                  {x.length}
                  {' bills'}
                </span>
                )}
                {seesDues(user) && (
                  <span className="num">
                    {'Total '}
                    {inr(S((e) => e.total))}
                    {' · Due '}
                    <span className="text-neg">{inr(S(e.pbDue))}</span>
                  </span>
                )}
              </div>
            }
          />
        </div>
      </Card>
      {isNew && <PurchaseForm open onClose={() => setNew(false)} onSaved={(e) => setOpenId(e)} />}
      {openId && <PurchaseDetail id={openId} onClose={() => setOpenId('')} />}
      {del.ui}
    </>
  );
}
