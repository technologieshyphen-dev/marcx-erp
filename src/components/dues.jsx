// Open lines of a dealer or seller, and the old balance written item by item.
import { ChevronRightIcon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { setOpeningLines } from '../lib/actions.js';
import { openingLines } from '../lib/dues.js';
import { fmtDate, inr } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Field, Hint, Input, Modal, cx } from './ui.jsx';

/** One row for each open line: bill or old balance, item, date, amount due. */
export function PendingLines({ lines, side = 'dealers', paidToo }) {
  const nav = useNavigate();
  const { c } = useStore();
  const go = (l) => (l.kind === 'bill' ? `/${side === 'dealers' ? 'sales' : 'purchases'}?open=${encodeURIComponent(l.doc)}` : `/party/${encodeURIComponent(l.doc.slice(5))}`);
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
      {lines.map((l) => (
        <li key={l.key}>
          <button type="button" onClick={() => nav(go(l))} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left transition hover:bg-brand-soft/40">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold">{l.items?.length === 1 ? <><span className="text-brand">{l.items[0].name}</span> {l.items[0].what}</> : l.items?.length > 1 ? `Bill ${l.bill} · ${l.items.length} items` : l.what || l.bill}</span>
              <span className="block text-[12px] text-muted">
                {[(l.items ? l.items.length === 1 && l.items[0].name !== l.bill : l.what) && l.bill, l.kind === 'old' && !l.own ? '' : fmtDate(l.date), l.kind === 'old' && l.bill !== 'Old balance' ? 'old balance' : '', l.paid > 0.5 && `${inr(l.paid)} of ${inr(l.total)} paid`].filter(Boolean).join(' · ')}
              </span>
            </span>
            {l.kind === 'bill' && side === 'dealers' && c.overdueDays({ date: l.date, contact: c.SL(l.doc)?.contact }) > 0 && l.due > 0.5 && <Badge tone="neg">{l.days} days</Badge>}
            <b className={cx('num shrink-0 text-[14.5px]', l.due <= 0.5 && 'text-muted')}>{paidToo && l.due <= 0.5 ? 'Paid' : inr(l.due)}</b>
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />
          </button>
          {side === 'dealers' && l.items?.length > 1 && (
            <ul className="border-t border-line bg-surface2/50 py-1 pl-7 pr-3.5">
              {l.items.map((x) => (
                <li key={x.unit} className="flex items-baseline gap-2 py-1 text-[13px]">
                  <span className="min-w-0 flex-1">
                    <b className="text-brand">{x.name}</b> {x.what}
                    <span className="num block text-[12px] text-muted">{[inr(x.price - x.cut), x.paid > 0.5 && `${inr(x.paid)} paid`, x.cut > 0.5 && `${inr(x.cut)} discount`, x.hold && 'on hold'].filter(Boolean).join(' · ')}</span>
                  </span>
                  <b className={cx('num shrink-0', x.due <= 0.5 && 'text-ok')}>{x.due <= 0.5 ? 'Paid' : inr(x.due)}</b>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

const blank = () => ({ key: Math.random().toString(36).slice(2), what: '', bill: '', date: '', amount: '' });
/** "Sony Bravia S25M2 (mrc-354, 22-Nov) ₹46,000": what an old balance is made of. The total does not change. */
export function OldBalanceSheet({ contact, onClose }) {
  const { S, c, act } = useStore();
  const k = c.C(contact);
  const total = Math.abs(+k.opening || 0);
  const [rows, setRows] = useState(() => {
    const have = openingLines(k).filter((l) => l.id).map((l) => ({ ...l, key: l.id, amount: String(l.amount) }));
    return have.length ? have : [blank()];
  });
  const sum = rows.reduce((a, r) => a + (+r.amount || 0), 0);
  const left = Math.round((total - sum) * 100) / 100;
  const set = (key, patch) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <Modal
      open
      onTop
      onClose={onClose}
      title={`Old balance of ${k.name}`}
      sub={`${inr(total)} from before ${fmtDate(S.settings.openingDate)}. Write what it is for.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={left < -0.5} onClick={async () => await act((s) => setOpeningLines(s, { contact, lines: rows }), { action: 'Split an old balance', ref: k.name, detail: rows.filter((r) => r.what).map((r) => `${r.what} ${inr(+r.amount)}`).join(' · ') }, 'Saved. The total is the same', { ask: { title: 'Save these old balances?', lines: rows.filter((r) => r.what).map((r) => [r.what, inr(+r.amount || 0)]), yes: 'Yes, save' } }) && onClose()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {k.openingNote && <Hint>Note from the opening list: {k.openingNote}</Hint>}
        {rows.map((r, i) => (
          <div key={r.key} className="grid grid-cols-2 gap-2.5 rounded-xl border border-line p-3">
            <Field label={`Item ${i + 1}`} className="col-span-2">
              <div className="flex gap-2">
                <Input value={r.what} onChange={(e) => set(r.key, { what: e.target.value })} placeholder="Sony Bravia S25M2" />
                <button type="button" aria-label={`Remove item ${i + 1}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted hover:text-neg" onClick={() => setRows(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [blank()])}>
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            </Field>
            <Field label="Old bill number">
              <Input value={r.bill} onChange={(e) => set(r.key, { bill: e.target.value })} placeholder="MRC-354" />
            </Field>
            <Field label="Sold on">
              <Input type="date" value={r.date} onChange={(e) => set(r.key, { date: e.target.value })} />
            </Field>
            <Field label="Amount" className="col-span-2">
              <Input type="number" inputMode="decimal" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} />
            </Field>
          </div>
        ))}
        <Button variant="soft" icon={PlusIcon} onClick={() => setRows([...rows, blank()])}>
          Another item
        </Button>
        <div className={cx('flex justify-between rounded-xl px-3.5 py-3 text-[14px] font-bold', left < -0.5 ? 'bg-neg-soft text-neg' : 'bg-surface2')}>
          <span>{left < -0.5 ? 'Too much by' : left > 0.5 ? 'Not split yet (stays as “rest”)' : 'All of it is split'}</span>
          <span className="num">{inr(Math.abs(left))}</span>
        </div>
      </div>
    </Modal>
  );
}
