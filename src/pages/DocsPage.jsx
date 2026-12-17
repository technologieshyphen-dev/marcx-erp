import { FileTextIcon, PrinterIcon, Share2Icon } from 'lucide-react';
import { useState } from 'react';
import { TAX_LABELS } from '../components/status.jsx';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Logo,
  Modal,
  PageHeader,
  SearchInput,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { amountInWords, finYear, fmtDate, inr, inr2, stateCode, waLink } from '../lib/format.js';
import { textMatch, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
function DocHeader({ title, subtitle, no, date, extra }) {
  let { S } = useStore();
  let a_settings = S.settings;
  return (
    <div className="flex flex-col gap-4 border-b-2 border-ink pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <Logo paper size="xl" className="-ml-1" />
        <div className="mt-2 text-[11.5px] leading-relaxed text-ink/80">
          <b className="text-ink">{a_settings.company}</b>
          <br />
          {a_settings.address}
          <br />
          {'Ph '}
          {a_settings.phone}
          {' · '}
          {a_settings.email}
          <br />
          <b>GSTIN:</b> {a_settings.gstin || <span className="text-neg">not entered (Settings)</span>}
          {' · State: '}
          {a_settings.state}
          {' ('}
          {stateCode(a_settings.state)})
        </div>
      </div>
      <div className="sm:text-right">
        <div className="font-display text-[20px] font-extrabold uppercase tracking-wide">{title}</div>
        {subtitle && <div className="text-[11px] font-semibold text-muted">{subtitle}</div>}
        <div className="mt-2 text-[12px]">
          <b>No:</b> {no}
          <br />
          <b>Date:</b> {fmtDate(date)}
          <br />
          <b>FY:</b> {finYear(date)}
          {extra}
        </div>
      </div>
    </div>
  );
}
function DocParty({ label, k, extra }) {
  return (
    <div className="rounded-lg border border-line p-3 text-[12px]">
      <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">{label}</div>
      <b className="text-[13.5px]">{k.name}</b>
      <br />
      {k.place && (
        <>
          {k.place}
          {', '}
        </>
      )}
      {k.state}
      {' ('}
      {stateCode(k.state)})<br />
      {'Mobile: '}
      {k.phone}
      {k.gstin && (
        <>
          <br />
          <b>GSTIN:</b> {k.gstin}
        </>
      )}
      {extra}
    </div>
  );
}
const DocTable = ({ head, rows, foot, num = [] }) => (
  <table className="w-full border-collapse text-[11.5px]">
    <thead>
      <tr className="bg-surface2">
        {head.map((e, t) => (
          <th
            key={t}
            className={cx(
              'border border-line px-2 py-1.5 font-bold',
              num.includes(t) ? 'text-right' : 'text-left'
            )}
          >
            {e}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((e, t) => (
        <tr key={t}>
          {e.map((e, t) => (
            <td
              key={t}
              className={cx('border border-line px-2 py-1.5 align-top', num.includes(t) && 'num text-right')}
            >
              {e}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
    {foot && (
      <tfoot>
        <tr className="bg-surface2 font-bold">
          {foot.map((e, t) => (
            <td key={t} className={cx('border border-line px-2 py-1.5', num.includes(t) && 'num text-right')}>
              {e}
            </td>
          ))}
        </tr>
      </tfoot>
    )}
  </table>
);
function DocFooter({ note }) {
  let { S } = useStore();
  return (
    <div className="mt-6 grid gap-4 text-[11.5px] sm:grid-cols-2">
      <div className="text-ink/80">
        <b>Bank:</b> {S.settings.bank}
        <br />
        <b>UPI:</b> {S.settings.upi}
        {note && <p className="mt-2 text-muted">{note}</p>}
      </div>
      <div className="flex flex-col items-end justify-end">
        <div className="h-12" />
        <div className="border-t border-ink pt-1 font-semibold">
          {'For '}
          {S.settings.company}
          {' · Authorised signatory'}
        </div>
      </div>
    </div>
  );
}
function InvoiceDoc({ s: e }) {
  let { c: t } = useStore();
  let n = t.C(e.contact);
  let r = t.isInterState(e.contact);
  let i = t.saleTotal(e);
  let a = e.tax === 'bos' ? 'Bill of supply' : 'Tax invoice';
  let o =
    e.tax === 'margin'
      ? 'Second-hand goods — margin scheme, Rule 32(5) CGST Rules'
      : e.tax === 'full'
        ? 'GST on full value'
        : 'Exempt supply — no GST charged';
  let s = e.lines.map((n, r) => {
    let i = t.U(n.unit);
    let a = t.unitCost(i);
    let o = Math.max(0, n.price - a);
    let s = e.tax === 'margin' ? (o * 100) / 118 : e.tax === 'full' ? n.price / 1.18 : 0;
    return {
      i: r,
      u: i,
      l: n,
      pc: a,
      margin: o,
      taxable: s,
      tax: e.tax === 'bos' ? 0 : s * 0.18,
    };
  });
  let c = s.reduce((e, t) => e + t.tax, 0);
  let l = s.reduce((e, t) => e + t.taxable, 0);
  return (
    <>
      <DocHeader
        title={a}
        subtitle={o}
        no={e.id}
        date={e.date}
        extra={
          <>
            <br />
            <b>Place of supply:</b> {n.state}
            {' ('}
            {stateCode(n.state)})
          </>
        }
      />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <DocParty label="Bill to" k={n} />
        <div className="rounded-lg border border-line p-3 text-[12px]">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Supply</div>
          {n.gstin ? 'B2B (registered buyer)' : 'B2C (unregistered buyer)'}
          <br />
          {e.tax === 'bos' ? 'No GST' : r ? 'Inter-state → IGST 18%' : 'Intra-state → CGST 9% + SGST 9%'}
          {e.challan && (
            <>
              <br />
              {'Delivery challan: '}
              {e.challan}
            </>
          )}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        {e.tax === 'margin' ? (
          <DocTable
            num={[3, 4, 5, 6]}
            head={[
              '#',
              'Description / serial',
              'HSN',
              'Purchase price',
              'Sale value',
              'Margin',
              'Taxable (margin)',
            ]}
            rows={s.map((e) => [
              e.i + 1,
              <>
                <b>{t.uname(e.u)}</b>
                <br />
                <span className="font-mono text-[10.5px]">{e.u.serial}</span>
                {' · '}
                {e.u.cond}
              </>,
              e.u.hsn,
              inr2(e.pc),
              inr2(e.l.price),
              inr2(e.margin),
              inr2(e.taxable),
            ])}
            foot={[
              '',
              'Total',
              '',
              inr2(s.reduce((e, t) => e + t.pc, 0)),
              inr2(i),
              inr2(s.reduce((e, t) => e + t.margin, 0)),
              inr2(l),
            ]}
          />
        ) : (
          <DocTable
            num={[3, 4, 5]}
            head={[
              '#',
              'Description / serial',
              'HSN',
              'Qty',
              e.tax === 'full' ? 'Taxable value' : 'Value',
              'Amount',
            ]}
            rows={s.map((n) => [
              n.i + 1,
              <>
                <b>{t.uname(n.u)}</b>
                <br />
                <span className="font-mono text-[10.5px]">{n.u.serial}</span>
              </>,
              n.u.hsn,
              1,
              inr2(e.tax === 'full' ? n.taxable : n.l.price),
              inr2(n.l.price),
            ])}
            foot={['', 'Total', '', s.length, inr2(e.tax === 'full' ? l : i), inr2(i)]}
          />
        )}
      </div>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:justify-between">
        <div className="text-[12px] sm:max-w-[55%]">
          <b>Amount in words:</b> {amountInWords(i)}
          {e.tax === 'margin' && (
            <p className="mt-2 text-[11px] text-muted">
              GST on margin = margin × 18 ÷ 118 — tax is included in the price, nothing added on top. Input
              tax credit is not available on this invoice.
            </p>
          )}
        </div>
        <table className="text-[12px] sm:w-[300px]">
          <tbody>
            {e.tax !== 'bos' &&
              (r ? (
                <tr>
                  <td className="py-0.5 text-muted">IGST 18%</td>
                  <td className="num text-right">{inr2(c)}</td>
                </tr>
              ) : (
                <>
                  <tr>
                    <td className="py-0.5 text-muted">CGST 9%</td>
                    <td className="num text-right">{inr2(c / 2)}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-muted">SGST 9%</td>
                    <td className="num text-right">{inr2(c / 2)}</td>
                  </tr>
                </>
              ))}
            <tr className="border-t-2 border-ink font-display text-[15px] font-bold">
              <td className="pt-1.5">Invoice total</td>
              <td className="num pt-1.5 text-right">{inr2(i)}</td>
            </tr>
            <tr>
              <td className="text-muted">Received</td>
              <td className="num text-right">{inr2(t.docPaid(e.id))}</td>
            </tr>
            <tr className="font-bold">
              <td>Balance due</td>
              <td className="num text-right">{inr2(t.saleDue(e))}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <DocFooter note="Goods once sold are covered by the condition stated above. Subject to Kozhikode jurisdiction." />
    </>
  );
}
function PurchaseBillDoc({ pb }) {
  let { c, S } = useStore();
  let r = c.C(pb.contact);
  return (
    <>
      <DocHeader
        title="Purchase voucher"
        subtitle="Purchase from unregistered person (used goods)"
        no={pb.id.replace(/^PB/, 'PV')}
        date={pb.date}
        extra={
          <>
            <br />
            <b>Bill:</b> {pb.id}
          </>
        }
      />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <DocParty
          label="Seller"
          k={r}
          extra={
            <>
              <br />
              <b>Aadhaar / ID:</b> {r.idno || '—'}
            </>
          }
        />
        <div className="rounded-lg border border-line p-3 text-[12px]">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Details</div>
          {'Bought by: '}
          {c.staffName(pb.staff)}
          <br />
          {'Goods: '}
          {pb.status === 'received' ? `received ${fmtDate(pb.receivedOn)}` : 'not received yet'}
          <br />
          {'Paid: '}
          {inr(c.pbPaid(pb))}
          {' of '}
          {inr(pb.total)}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <DocTable
          num={[4]}
          head={['#', 'Item', 'Serial / IMEI', 'HSN · condition', 'Price']}
          rows={pb.lines.map((e, n) => {
            let r = c.U(e);
            return [
              n + 1,
              c.uname(r),
              <span className="font-mono">{r.serial}</span>,
              `${r.hsn} · ${r.cond}`,
              inr2(r.price),
            ];
          })}
          foot={['', 'Total', '', '', inr2(pb.total)]}
        />
      </div>
      <p className="mt-3 text-[12px]">
        <b>Amount in words:</b> {amountInWords(pb.total)}
      </p>
      <div className="mt-4 rounded-lg border border-dashed border-line p-3 text-[11.5px] text-ink/80">
        <b>Seller declaration:</b>
        {' I, '}
        {r.name}
        {
          ', declare that I am the lawful owner of the goods above, they are not stolen or under any loan, and I have sold them to '
        }
        {S.settings.company}
        {' of my own free will.'}
      </div>
      <div className="mt-8 grid grid-cols-2 gap-6 text-[11.5px]">
        <div className="border-t border-ink pt-1 font-semibold">Seller signature</div>
        <div className="border-t border-ink pt-1 text-right font-semibold">Authorised signatory</div>
      </div>
    </>
  );
}
function ChallanDoc({ no, date, to, units, reason }) {
  let { c } = useStore();
  return (
    <>
      <DocHeader title="Delivery challan" subtitle={reason} no={no} date={date} />
      <div className="mt-4">
        <DocParty label="Consignee" k={to} />
      </div>
      <div className="mt-4 overflow-x-auto">
        <DocTable
          head={['#', 'Item', 'Serial / IMEI', 'HSN', 'Qty']}
          num={[4]}
          rows={units.map((e, t) => [
            t + 1,
            c.uname(e),
            <span className="font-mono">{e.serial}</span>,
            e.hsn,
            1,
          ])}
          foot={['', 'Total', '', '', units.length]}
        />
      </div>
      <p className="mt-3 text-[11.5px] text-muted">
        {'Not a tax invoice. Goods sent for '}
        {reason.toLowerCase()}.
      </p>
      <DocFooter />
    </>
  );
}
function NoteDoc({ n: e }) {
  let { c } = useStore();
  let n = c.SL(e.invoice);
  let r = c.C(n.contact);
  let i = e.units?.length;
  let a = Math.abs(c.noteGst(e).tax);
  return (
    <>
      <DocHeader
        title={i ? 'Sales return (credit note)' : e.kind === 'credit' ? 'Credit note' : 'Debit note'}
        subtitle={i ? 'Sales return — goods received back' : 'Change in value after invoice'}
        no={e.id}
        date={e.date}
        extra={
          <>
            <br />
            <b>Against invoice:</b> {n.id}
            {' ('}
            {fmtDate(n.date)})
          </>
        }
      />
      <div className="mt-4">
        <DocParty label="Party" k={r} />
      </div>
      <div className="mt-4 overflow-x-auto">
        <DocTable
          num={[2]}
          head={['#', 'Details', 'Amount']}
          rows={
            i
              ? e.units.map((e, r) => {
                  let i = c.U(e);
                  return [
                    r + 1,
                    <>
                      <b>{c.uname(i)}</b>
                      {' · '}
                      <span className="font-mono">{i.serial}</span>
                    </>,
                    inr2(n.lines.find((t) => t.unit === e)?.price || 0),
                  ];
                })
              : [[1, e.reason, inr2(e.amount)]]
          }
          foot={['', 'Total', inr2(e.amount)]}
        />
      </div>
      <p className="mt-3 text-[12px]">
        <b>Reason:</b> {e.reason}
        <br />
        <b>Amount in words:</b> {amountInWords(e.amount)}
        {a ? (
          <>
            <br />
            {n.tax === 'margin' ? 'GST effect (margin scheme, never below zero): ' : 'GST included: '}
            {inr2(a)}
          </>
        ) : null}
      </p>
      <DocFooter />
    </>
  );
}
function PurchaseReturnDoc({ r: e }) {
  let { c } = useStore();
  let pb = c.P(e.pb);
  return (
    <>
      <DocHeader
        title="Purchase return (debit note to supplier)"
        subtitle="Goods sent back to the seller"
        no={e.id}
        date={e.date}
        extra={
          <>
            <br />
            <b>Against bill:</b> {e.pb}
            {pb ? ` (${fmtDate(pb.date)})` : ''}
          </>
        }
      />
      <div className="mt-4">
        <DocParty label="Seller / dealer" k={c.C(e.contact)} />
      </div>
      <div className="mt-4 overflow-x-auto">
        <DocTable
          num={[2]}
          head={['#', 'Item', 'Value']}
          rows={e.units.map((u, i) => {
            let x = c.U(u);
            return [
              i + 1,
              <>
                <b>{c.uname(x)}</b> · <span className="font-mono">{x?.serial}</span>
              </>,
              inr2(x?.price || 0),
            ];
          })}
          foot={['', 'Total', inr2(e.amount)]}
        />
      </div>
      <p className="mt-3 text-[12px]">
        <b>Reason:</b> {e.reason}
        <br />
        <b>Money:</b> {e.refundMode === 'adjust' ? 'Adjusted against the amount we owe' : `Refunded by ${e.refundMode}`}
        <br />
        <b>Amount in words:</b> {amountInWords(e.amount)}
      </p>
      <DocFooter />
    </>
  );
}
function ProformaDoc({ p }) {
  let { c } = useStore();
  let n = c.C(p.contact);
  let r = p.lines.reduce((e, t) => e + t.price, 0);
  return (
    <>
      <DocHeader title="Proforma invoice" subtitle="Quotation — not a tax invoice" no={p.id} date={p.date} />
      <div className="mt-4">
        <DocParty label="To" k={n} />
      </div>
      <div className="mt-4 overflow-x-auto">
        <DocTable
          num={[3]}
          head={['#', 'Item', 'Serial / IMEI', 'Price']}
          rows={p.lines.map((e, n) => {
            let r = c.U(e.unit);
            return [n + 1, c.uname(r), <span className="font-mono">{r.serial}</span>, inr2(e.price)];
          })}
          foot={['', 'Total', '', inr2(r)]}
        />
      </div>
      <p className="mt-3 text-[12px]">
        <b>Amount in words:</b> {amountInWords(r)}
      </p>
      <DocFooter note="Prices valid subject to stock. A numbered tax invoice is issued on confirmation." />
    </>
  );
}
function ReceiptDoc({ p }) {
  let { c } = useStore();
  let n = p.kind === 'in' ? c.SL(p.doc) : c.P(p.doc);
  let r = c.C(p.contact || n?.contact);
  return (
    <>
      <DocHeader title={p.kind === 'in' ? 'Payment receipt' : 'Payment voucher'} no={p.id} date={p.date} />
      <div className="mt-4 rounded-xl border border-line p-4 text-[13px]">
        {p.kind === 'in' ? 'Received with thanks from' : 'Paid to'} <b>{r.name}</b>
        {' ('}
        {r.phone}
        {') the sum of '}
        <b>{inr2(p.amount)}</b>
        <br />
        <span className="text-[12px]">({amountInWords(p.amount)})</span>
        <br />
        {'by '}
        {p.mode}
        {p.ref ? ` · ref ${p.ref}` : ''}
        {' against '}
        <b>{p.doc || 'account (advance)'}</b>.
        {p.payers?.length > 0 && (
          <div className="mt-2 text-[12px]">
            {'Paid from: '}
            {p.payers.map((e) => `${e.name} ${inr(e.amount)}`).join(' · ')}
          </div>
        )}
      </div>
      <DocFooter />
    </>
  );
}
function DocViewer({ id }) {
  let { c, S } = useStore();
  let [r, i] = id.split(/:(.*)/s);
  let a = null;
  if (r === 'INV') {
    let e = c.SL(i);
    if (e) {
      a = <InvoiceDoc s={e} />;
    }
  }
  if (r === 'PV') {
    let e = c.P(i);
    if (e) {
      a = <PurchaseBillDoc pb={e} />;
    }
  }
  if (r === 'DC') {
    let e = c.SL(i);
    if (e) {
      a = (
        <ChallanDoc
          no={e.challan || 'DC'}
          date={e.shippedOn || e.date}
          to={c.C(e.contact)}
          units={e.lines.map((e) => c.U(e.unit))}
          reason="Shipping a sale"
        />
      );
    }
  }
  if (r === 'DCU') {
    let e = c.U(i);
    if (e) {
      a = (
        <ChallanDoc
          no={e.challan || 'DC'}
          date={e.sentOn}
          to={c.C(e.dealer)}
          units={[e]}
          reason="Sale on approval at dealer"
        />
      );
    }
  }
  if (r === 'PRN') {
    let e = (S.purchaseReturns || []).find((e) => e.id === i);
    if (e) {
      a = <PurchaseReturnDoc r={e} />;
    }
  }
  if (r === 'CN' || r === 'SR') {
    let e = (S.notes || []).find((e) => e.id === i);
    if (e) {
      a = <NoteDoc n={e} />;
    }
  }
  if (r === 'PF') {
    let e = (S.proformas || []).find((e) => e.id === i);
    if (e) {
      a = <ProformaDoc p={e} />;
    }
  }
  if (r === 'RC') {
    let e = S.pay.find((e) => e.id === i);
    if (e) {
      a = <ReceiptDoc p={e} />;
    }
  }
  return a ? (
    <article className="print-area mx-auto w-full max-w-[820px] rounded-xl bg-white p-5 text-[#141A33] shadow-card ring-1 ring-line sm:p-8 [&_.text-muted]:text-[#596180] [&_.border-line]:border-[#E2E6F0] [&_.bg-surface2]:bg-[#F4F6FB]">
      {a}
    </article>
  ) : (
    <p className="text-muted">Document not found.</p>
  );
}
function listDocuments(e, t) {
  let n = [];
  t.sales.forEach((t) => {
    n.push({
      id: `INV:${t.id}`,
      no: t.id,
      date: t.date,
      type: t.tax === 'bos' ? 'Bill of supply' : 'Tax invoice',
      sub: TAX_LABELS[t.tax],
      party: e.C(t.contact),
      amt: e.saleTotal(t),
      cancelled: t.status === 'cancelled',
    });
    if (t.challan) {
      n.push({
        id: `DC:${t.id}`,
        no: t.challan,
        date: t.shippedOn,
        type: 'Delivery challan',
        sub: `Shipping ${t.id}`,
        party: e.C(t.contact),
        amt: e.saleTotal(t),
      });
    }
  });
  t.units
    .filter((e) => e.challan && e.dealer)
    .forEach((t) =>
      n.push({
        id: `DCU:${t.id}`,
        no: t.challan,
        date: t.sentOn,
        type: 'Delivery challan',
        sub: `At dealer · ${t.id}`,
        party: e.C(t.dealer),
        amt: t.price,
      })
    );
  t.purchases.forEach((t) =>
    n.push({
      id: `PV:${t.id}`,
      no: t.id.replace('PB', 'PV'),
      date: t.date,
      type: 'Purchase voucher',
      sub: t.id,
      party: e.C(t.contact),
      amt: t.total,
      cancelled: t.status === 'cancelled',
    })
  );
  t.pay.forEach((t) =>
    n.push({
      id: `RC:${t.id}`,
      no: t.id,
      date: t.date,
      type: t.kind === 'in' ? 'Payment receipt' : 'Payment voucher',
      sub: t.doc || 'Advance',
      party: e.C(t.contact || (t.kind === 'in' ? e.SL(t.doc) : e.P(t.doc))?.contact),
      amt: t.amount,
    })
  );
  (t.purchaseReturns || []).forEach((t) =>
    n.push({
      id: `PRN:${t.id}`,
      no: t.id,
      date: t.date,
      type: 'Purchase return',
      sub: t.pb,
      party: e.C(t.contact),
      amt: t.amount,
      cancelled: t.status === 'cancelled',
    })
  );
  (t.notes || []).forEach((t) =>
    n.push({
      id: `CN:${t.id}`,
      no: t.id,
      date: t.date,
      cancelled: t.status === 'cancelled',
      type: t.units?.length ? 'Sales return' : t.kind === 'credit' ? 'Credit note' : 'Debit note',
      sub: (t.units?.length ? 'Sales return · ' : '') + t.invoice,
      party: e.C(e.SL(t.invoice)?.contact),
      amt: t.amount,
    })
  );
  (t.proformas || []).forEach((t) =>
    n.push({
      id: `PF:${t.id}`,
      no: t.id,
      date: t.date,
      type: 'Proforma',
      sub: t.status === 'converted' ? `→ ${t.invoice}` : 'Draft',
      party: e.C(t.contact),
      amt: t.lines.reduce((e, t) => e + t.price, 0),
    })
  );
  return n.sort((e, t) => (t.date || '').localeCompare(e.date || '') || t.no.localeCompare(e.no));
}
export function DocsPage() {
  let { c: e, S } = useStore();
  let [n, r] = useState('all');
  let [i, a] = useState('');
  let { openId, setOpenId } = useOpenParams();
  let c = listDocuments(e, S);
  let l = [
    'Tax invoice',
    'Bill of supply',
    'Credit note',
    'Debit note',
    'Proforma',
    'Purchase voucher',
    'Delivery challan',
    'Payment receipt',
    'Payment voucher',
  ];
  let u = c.filter(
    (e) => (n === 'all' || e.type === n) && textMatch(i, [e.no, e.type, e.sub, e.party?.name, e.party?.phone])
  );
  let d = c.find((e) => e.id === openId);
  return (
    <>
      <PageHeader
        title="Documents"
        sub="All documents in one book, own number series per financial year (INV/26-27/0001…). Cancelled ones keep their number."
      />
      <Card>
        <div className="flex flex-col gap-3">
          {!S.settings.gstin && (
            <Callout tone="warn" title="Company GSTIN missing">
              Enter it once in Settings — it prints on every document automatically.
            </Callout>
          )}
          <SearchInput value={i} onChange={a} placeholder="Search document no, party, phone…" />
          <Tabs
            value={n}
            onChange={r}
            items={[['all', 'All', c.length], ...l.map((e) => [e, e, c.filter((t) => t.type === e).length])]}
          />
          <DataTable
            rows={u.slice(0, 200)}
            onRow={(e) => setOpenId(e.id)}
            columns={[
              {
                key: 'no',
                label: 'No',
                mobile: 'title',
                render: (e) => (
                  <span className="font-semibold text-brand">
                    <FileTextIcon className="mr-1.5 inline h-3.5 w-3.5" />
                    {e.no}
                  </span>
                ),
              },
              {
                key: 'type',
                label: 'Document',
                mobile: 'badge',
                render: (e) => (
                  <Badge
                    tone={
                      e.cancelled
                        ? 'muted'
                        : e.type.startsWith('Tax')
                          ? 'brand'
                          : e.type.includes('voucher')
                            ? 'accent'
                            : 'muted'
                    }
                  >
                    {e.type}
                    {e.cancelled ? ' · cancelled' : ''}
                  </Badge>
                ),
              },
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'party',
                label: 'Party',
                mobile: 'sub',
                render: (e) => e.party?.name,
              },
              {
                key: 'sub',
                label: 'Details',
                render: (e) => <span className="text-[12px] text-muted">{e.sub}</span>,
              },
              {
                key: 'amt',
                label: 'Amount',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.amt),
              },
            ]}
          />
        </div>
      </Card>
      {d && (
        <Modal
          open
          wide
          onClose={() => setOpenId('')}
          title={`${d.type} · ${d.no}`}
          sub={d.party?.name}
          footer={
            <>
              {d.party?.phone && (
                <a
                  href={waLink(d.party.phone, `${S.settings.company} — ${d.type} ${d.no} · ${inr(d.amt)}`)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button variant="secondary" icon={Share2Icon}>
                    WhatsApp
                  </Button>
                </a>
              )}
              <Button icon={PrinterIcon} onClick={() => window.print()}>
                Print / Save PDF
              </Button>
            </>
          }
        >
          <div className="-mx-2 sm:mx-0">
            <DocViewer id={d.id} />
          </div>
        </Modal>
      )}
    </>
  );
}
