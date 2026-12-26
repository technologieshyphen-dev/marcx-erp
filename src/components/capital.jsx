// Shared pieces for partners' and investors' capital accounts.
import { BanIcon, PrinterIcon, Share2Icon } from 'lucide-react';
import { useState } from 'react';
import { CAPITAL_KINDS } from '../lib/capital.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { addCapitalEntry } from '../lib/actions.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { AccountField, startVia } from './money.jsx';
import { Badge, Button, DataTable, DefList, Field, Input, Modal, PromptDialog, Select, Sheet } from './ui.jsx';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Opens a clean printable page (Save as PDF from the print dialog). */
export function printTable(title, sub, head, rows, foot = []) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  const td = (v, i) => `<td style="text-align:${i === 0 || typeof v === 'string' && !/^[−\-₹\d]/.test(v) ? 'left' : 'right'}">${esc(v)}</td>`;
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
    body{font:13px system-ui,sans-serif;margin:32px;color:#111}h1{font-size:20px;margin:0}p{color:#555;margin:4px 0 16px}
    table{width:100%;border-collapse:collapse}th,td{padding:6px 8px;border-bottom:1px solid #ddd}th{background:#f3f4f6;text-align:left;font-size:11px;text-transform:uppercase}
    tfoot td{font-weight:700;background:#f9fafb}</style></head><body>
    <h1>${esc(title)}</h1><p>${esc(sub)}</p>
    <table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody>
    ${foot.length ? `<tfoot><tr>${foot.map(td).join('')}</tr></tfoot>` : ''}</table>
    <p style="margin-top:24px">Printed ${new Date().toLocaleString('en-IN')}</p></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

/** Full running statement of one partner / investor with print (PDF) and WhatsApp share. */
export function CapitalStatement({ who, onClose }) {
  const { c, S, user } = useStore();
  const change = useChange();
  const p = c.person(who);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(TODAY);
  const [voiding, setVoiding] = useState(null);
  const L = c.capLedger(who, from, to || '9999-12-31');
  const admin = ['owner', 'admin', 'accountant'].includes(user.role);
  const text = `${S.settings.brand} — ${p.kind === 'partner' ? 'Partner' : 'Investor'} statement · ${p.name}\n${from ? `From ${fmtDate(from)} ` : ''}to ${fmtDate(to)}\nCapital introduced ${inr(L.introduced)}\nWithdrawn ${inr(L.withdrawn + L.drawings)}\nProfit credited ${inr(L.credited)}\nProfit paid ${inr(L.paid)}\nBalance ${inr(L.closing)}`;
  const print = () =>
    printTable(
      `${p.name} — ${p.kind === 'partner' ? 'partner capital account' : 'investor statement'}`,
      `${S.settings.company} · ${from ? fmtDate(from) : 'start'} to ${fmtDate(to)}`,
      ['Date', 'Entry', 'Remark', 'Money in / credit', 'Money out / debit', 'Balance'],
      [['', 'Opening balance', '', '', '', inr(L.opening)], ...L.rows.map((r) => [fmtDate(r.date), r.label, r.remark || '', r.credit ? inr(r.credit) : '', r.debit ? inr(r.debit) : '', inr(r.bal)])],
      ['', 'Closing balance', '', '', '', inr(L.closing)]
    );
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={p.name}
      sub={p.kind === 'partner' ? `Partner · profit share ${c.splitAt(c.curPeriod())[p.id] ?? 0}%` : 'Investor'}
      footer={
        <>
          <a href={waLink(p.phone || '', text)} target="_blank" rel="noreferrer">
            <Button variant="secondary" icon={Share2Icon}>
              WhatsApp
            </Button>
          </a>
          <Button icon={PrinterIcon} onClick={print}>
            Print / PDF
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr]">
          <Field label="From">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <DefList
            rows={[
              ['Capital introduced', inr(L.introduced)],
              ['Withdrawn + drawings', inr(L.withdrawn + L.drawings)],
              ['Profit credited / loss debited', `${inr(L.credited)} / ${inr(L.debited)}`],
              ['Profit paid out', inr(L.paid)],
              ['Balance', inr(L.closing), true],
            ]}
          />
        </div>
        <DataTable
          dense
          exportName={`statement-${p.name}`}
          rows={[{ id: 'open', date: from || '', label: 'Opening balance', bal: L.opening, credit: 0, debit: 0 }, ...L.rows]}
          columns={[
            { key: 'date', label: 'Date', mobile: 'sub', render: (r) => (r.date ? fmtDate(r.date) : '') },
            {
              key: 'e',
              label: 'Entry',
              mobile: 'title',
              render: (r) => (
                <div>
                  <b>{r.label}</b> {r.closing && <Badge tone="muted">month close</Badge>}
                  {r.remark && <div className="text-[12px] text-muted">{r.remark}</div>}
                </div>
              ),
            },
            { key: 'mode', label: 'Account', render: (r) => c.acctOf(r) },
            { key: 'in', label: 'In / credit', num: true, render: (r) => (r.credit ? inr(r.credit) : '') },
            { key: 'out', label: 'Out / debit', num: true, render: (r) => (r.debit ? inr(r.debit) : '') },
            { key: 'bal', label: 'Balance', num: true, mobile: 'amount', render: (r) => inr(r.bal) },
            {
              key: 'x',
              label: '',
              render: (r) =>
                admin && r.id !== 'open' && !r.closing && <Button size="icon-sm" variant="ghost" icon={BanIcon} className="text-neg" aria-label="Void" onClick={() => setVoiding(r)} />,
            },
          ]}
        />
      </div>
      <PromptDialog
        open={!!voiding}
        onClose={() => setVoiding(null)}
        title={`Void ${voiding?.id}?`}
        label="Reason"
        okText="Void entry"
        tone="danger"
        onOk={(reason) => change('voidCapital', { id: voiding.id, reason }, { ref: voiding.id, okMessage: 'Entry voided' }) && setVoiding(null)}
      />
    </Modal>
  );
}

/** Capital introduced / withdrawn, drawings, profit paid — moves cash or bank. */
export function CapitalEntryForm({ who: whoIn, kinds, onClose }) {
  const { S, c, act, user } = useStore();
  const list = [...c.partners(), ...c.investors()];
  const [f, setF] = useState({ who: whoIn || list[0]?.id || '', kind: kinds[0], date: TODAY, amount: '', ...startVia(S, user, 'capital'), remark: '' });
  const p = c.person(f.who);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Capital account entry"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => addCapitalEntry(s, f), { action: CAPITAL_KINDS[f.kind].label, ref: p.name, detail: inr(+f.amount) }, 'Saved · Cash & Bank updated') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Partner / investor">
          <Select value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })} options={list.map((x) => [x.id, `${x.name} · ${x.kind === 'partner' ? 'partner' : 'investor'}`])} />
        </Field>
        <Field label="Entry" hint={f.kind === 'drawings' ? 'Drawings are not an expense — they reduce the partner’s capital account' : `Balance now ${inr(c.capBalance(f.who))}`}>
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={kinds.map((k) => [k, CAPITAL_KINDS[k].label])} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" value={f.date} max={TODAY} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Amount">
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <AccountField className="col-span-2" label={CAPITAL_KINDS[f.kind].cash === 'in' ? 'Received in' : 'Paid from'} use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          <Field label="Remark" className="col-span-2">
            <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
          </Field>
        </div>
      </div>
    </Sheet>
  );
}
