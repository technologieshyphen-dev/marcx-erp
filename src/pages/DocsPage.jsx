import { DownloadIcon, FileTextIcon, PrinterIcon } from 'lucide-react';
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
import { SharePdfButton } from '../components/receipts.jsx';
import { maskId } from '../lib/kyc.js';
import { amountInWords, companyPhone, finYear, fmtDate, inr, inr2, stateCode } from '../lib/format.js';
import { downloadPdf } from '../sync/client.js';
import { textMatch, useOpenParams } from '../lib/hooks.js';
import { oldBuyNo } from '../lib/series.js';
import { PF_STATES, pfAdvance, pfTotal } from '../lib/proforma.js';
import { pfState } from '../lib/holds.js';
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
          {[a_settings.address, [companyPhone(a_settings) && `Ph ${companyPhone(a_settings)}`, a_settings.email].filter(Boolean).join(' · ')].filter(Boolean).map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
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
/** Same box as on the PDF: only when “Print on bill” is ticked. */
function DocRemarks({ text, print }) {
  return text && print !== false ? (
    <div className="mt-4 rounded-lg border border-line p-3 text-[12px]">
      <b className="block text-[10.5px] uppercase tracking-wide text-muted">Remarks</b>
      <span className="whitespace-pre-line">{text}</span>
    </div>
  ) : null;
}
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
/** GST bill (margin scheme or full price) or a simple Normal bill without tax lines. */
function InvoiceDoc({ s: e }) {
  let { c: t, S } = useStore();
  let n = t.C(e.contact);
  let inter = t.saleInter(e);
  let total = t.saleTotal(e);
  let normal = e.tax === 'bos';
  let full = e.tax === 'full';
  let rows = e.lines.map((l, i) => ({ i, u: t.U(l.unit) || {}, l, base: full ? (l.base ?? l.price / 1.18) : l.price }));
  let tax = full ? rows.reduce((a, x) => a + x.l.price - x.base, 0) : 0;
  let item = (x) => (
    <>
      <b>{t.uname(x.u)}</b>
      <br />
      <span className="font-mono text-[10.5px]">{x.u.serial}</span>
      {' · '}
      {x.u.cond}
    </>
  );
  return (
    <>
      <DocHeader
        title={normal ? 'Bill' : 'Tax invoice'}
        subtitle={normal ? '' : full ? 'GST on full price' : 'Margin scheme – Rule 32(5)'}
        no={normal ? t.billNo(e.id) : e.id}
        date={e.date}
        extra={
          !normal && (
            <>
              {t.billNo(e.id) !== e.id && (
                <>
                  <br />
                  <b>Our no:</b> {t.billNo(e.id)}
                </>
              )}
              <br />
              <b>Place of supply:</b> {t.posOf(e)}
              {' ('}
              {stateCode(t.posOf(e))})
            </>
          )
        }
      />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <DocParty label="Bill to" k={n} />
        {(!normal || e.challan || e.eway) && (
          <div className="rounded-lg border border-line p-3 text-[12px]">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted">Supply</div>
            {!normal && (n.gstin ? 'B2B (registered buyer)' : 'B2C (unregistered buyer)')}
            {full && <div>{inter ? 'Other state → IGST 18%' : 'Same state → CGST 9% + SGST 9%'}</div>}
            {e.challan && <div>Delivery challan: {e.challan}</div>}
            {e.eway && e.eway !== 'NA' && <div>E-way bill: {e.eway}</div>}
          </div>
        )}
      </div>
      <div className="mt-4 overflow-x-auto">
        {full ? (
          <DocTable
            num={[3, 4, 5]}
            head={['#', 'Description / serial', 'HSN', 'Taxable value', 'GST 18%', 'Amount']}
            rows={rows.map((x) => [x.i + 1, item(x), x.u.hsn, inr2(x.base), inr2(x.l.price - x.base), inr2(x.l.price)])}
            foot={['', 'Total', '', inr2(total - tax), inr2(tax), inr2(total)]}
          />
        ) : normal ? (
          <DocTable num={[2, 3]} head={['#', 'Item / serial', 'Qty', 'Price']} rows={rows.map((x) => [x.i + 1, item(x), 1, inr2(x.l.price)])} foot={['', 'Total', rows.length, inr2(total)]} />
        ) : (
          <DocTable num={[3, 4]} head={['#', 'Description / serial', 'HSN', 'Qty', 'Price']} rows={rows.map((x) => [x.i + 1, item(x), x.u.hsn, 1, inr2(x.l.price)])} foot={['', 'Total', '', rows.length, inr2(total)]} />
        )}
      </div>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:justify-between">
        <div className="text-[12px] sm:max-w-[55%]">
          <b>Amount in words:</b> {amountInWords(total)}
          {e.tax === 'margin' && (
            <p className="mt-2 text-[11px] text-muted">
              Second-hand goods sold under the margin scheme, Rule 32(5) CGST Rules. Tax is included in the price. Input tax credit is not available on this invoice.
            </p>
          )}
        </div>
        <table className="text-[12px] sm:w-[300px]">
          <tbody>
            {full &&
              (inter ? [['IGST 18%', tax]] : [['CGST 9%', tax / 2], ['SGST 9%', tax / 2]]).map(([k, v]) => (
                <tr key={k}>
                  <td className="py-0.5 text-muted">{k}</td>
                  <td className="num text-right">{inr2(v)}</td>
                </tr>
              ))}
            <tr className="border-t-2 border-ink font-display text-[15px] font-bold">
              <td className="pt-1.5">{normal ? 'Bill total' : 'Invoice total'}</td>
              <td className="num pt-1.5 text-right">{inr2(total)}</td>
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
      <DocRemarks text={e.remark} print={e.remarkPrint} />
      <DocFooter note={S.settings.terms} />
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
        no={c.billNo(pb.id)}
        date={pb.date}
        extra={
          oldBuyNo(pb) ? (
            <>
              <br />
              <b>Old number:</b> {pb.id}
            </>
          ) : null
        }
      />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <DocParty
          label="Seller"
          k={r}
          extra={
            <>
              <br />
              <b>ID:</b> {[maskId(r.idno), r.pan && `PAN ${maskId(r.pan)}`].filter(Boolean).join(' · ') || '—'}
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
      <DocRemarks text={pb.remark} print={pb.remarkPrint} />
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
function ChallanDoc({ no, date, to, units, reason, remark, print }) {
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
      <DocRemarks text={remark} print={print} />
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
            <b>Against bill:</b> {n.tax === 'bos' ? c.billNo(n.id) : n.id}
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
        {a && n.tax === 'full' ? (
          <>
            <br />
            {n.tax === 'full' ? `GST included: ${inr2(a)}` : ''}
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
            <b>Against bill:</b> {c.billNo(e.pb)}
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
  let { c, S } = useStore();
  let k = c.C(p.contact);
  let full = p.tax === 'full';
  let inter = k.state && k.state !== S.settings.state;
  let n = (l) => (l.unit ? 1 : +l.qty || 1) - (+l.off || 0);
  let lines = p.lines.filter((l) => n(l) > 0);
  let each = (l) => (full ? (l.base ?? l.price / 1.18) : l.price);
  let net = lines.reduce((a, l) => a + each(l) * n(l), 0);
  let total = pfTotal(p);
  let adv = pfAdvance(S, p).all;
  return (
    <>
      <DocHeader title="Proforma invoice" subtitle="This is not a tax invoice" no={p.id} date={p.date} />
      <div className="mt-4">
        <DocParty label="To" k={k} />
      </div>
      {p.validUntil && (
        <p className="mt-3 text-[12px]">
          <b>Valid until:</b> {fmtDate(p.validUntil)}
        </p>
      )}
      <div className="mt-4 overflow-x-auto">
        <DocTable
          num={[2, 3, 4]}
          head={['#', 'Item', 'Qty', full ? 'Price before GST' : 'Price', 'Amount']}
          rows={lines.map((l, i) => {
            let u = c.U(l.unit);
            let it = c.item(l.item || u?.item) || u || {};
            return [i + 1, [it.sku, `${it.brand || ''} ${it.model || ''}`.trim(), u?.serial].filter(Boolean).join(' · '), n(l), inr2(each(l)), inr2(each(l) * n(l))];
          })}
          foot={['', 'Total', lines.reduce((a, l) => a + n(l), 0), '', inr2(net)]}
        />
      </div>
      <p className="mt-3 text-[12px]">
        {full && (
          <>
            <b>{inter ? 'IGST 18%' : 'CGST 9% + SGST 9%'} (estimate):</b> {inr2(total - net)}
            <br />
          </>
        )}
        <b>Total:</b> {inr2(total)} ({amountInWords(total)})
        {adv > 0 && (
          <>
            <br />
            <b>Advance received:</b> {inr2(adv)} · <b>Balance:</b> {inr2(Math.max(0, total - adv))}
          </>
        )}
        {p.note && (
          <>
            <br />
            <b>Note:</b> {p.note}
          </>
        )}
      </p>
      <DocFooter note="A price offer, not a tax invoice. The bill with its own number is made when you confirm." />
    </>
  );
}
function ReceiptDoc({ p }) {
  let { S, c } = useStore();
  let rec = (S.receipts || []).find((x) => x.id === p.rcpt);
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
        {p.utr || p.ref ? ` · ref ${p.utr || p.ref}` : ''}
        {' against '}
        <b>{c.paidFor(p)}</b>.
        {p.payers?.length > 0 && (
          <div className="mt-2 text-[12px]">
            {'Paid from: '}
            {p.payers.map((e) => `${e.name} ${inr(e.amount)}`).join(' · ')}
          </div>
        )}
      </div>
      <DocRemarks text={rec?.remark} print={rec?.remarkPrint} />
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
          remark={e.challanRemark}
          print={e.challanRemarkPrint}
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
      no: e.billNo(t.id),
      date: t.date,
      type: t.tax === 'bos' ? 'Normal bill' : 'GST bill',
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
        sub: `Goods of bill ${e.billNo(t.id)}`,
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
  t.purchases.filter((t) => t.total != null).forEach((t) =>
    n.push({
      id: `PV:${t.id}`,
      no: e.billNo(t.id),
      date: t.date,
      type: 'Purchase voucher',
      sub: oldBuyNo(t) ? `Old number ${t.id}` : 'Purchase bill',
      party: e.C(t.contact),
      amt: t.total,
      cancelled: t.status === 'cancelled',
    })
  );
  t.pay.filter((t) => t.status !== 'cancelled' && t.type !== 'realloc').forEach((t) =>
    n.push({
      id: `RC:${t.id}`,
      no: t.id,
      date: t.date,
      type: t.kind === 'in' ? 'Payment receipt' : 'Payment voucher',
      sub: e.paidFor(t),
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
      sub: e.billNo(t.pb),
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
      sub: `${t.units?.length ? 'Goods came back, ' : t.discount ? 'Discount, ' : ''}bill ${e.billNo(t.invoice)}`,
      party: e.C(e.SL(t.invoice)?.contact),
      amt: t.amount,
    })
  );
  (t.proformas || []).filter((t) => !t.deleted).forEach((t) =>
    n.push({
      id: `PF:${t.id}`,
      no: t.id,
      date: t.date,
      type: 'Proforma',
      sub: t.invoices?.length ? `Bill ${t.invoices.map((x) => e.billNo(x)).join(', ')}` : PF_STATES[pfState(t)][0],
      cancelled: t.status === 'cancelled',
      party: e.C(t.contact),
      amt: pfTotal(t),
    })
  );
  return n.sort((e, t) => (t.date || '').localeCompare(e.date || '') || t.no.localeCompare(e.no));
}
export function DocsPage() {
  let { c: e, S, toast } = useStore();
  let [n, r] = useState('all');
  let [i, a] = useState('');
  let { openId, setOpenId } = useOpenParams();
  let c = listDocuments(e, S);
  let l = [
    'GST bill',
    'Normal bill',
    'Sales return',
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
  // Documents that also exist as a real PDF (saved in Google Drive, can be sent on WhatsApp)
  let pdf = null;
  if (d) {
    let [k, id] = d.id.split(/:(.*)/s);
    if (k === 'INV') pdf = ['sale', id];
    else if (k === 'DC') pdf = ['challan', id];
    else if (k === 'CN') pdf = ['note', id];
    else if (k === 'PV') pdf = ['purchase', id];
    else if (k === 'PRN') pdf = ['preturn', id];
    else if (k === 'PF') pdf = ['proforma', id];
    else if (k === 'DCU') pdf = ['approval', id];
    else if (k === 'RC') {
      let rcpt = S.pay.find((p) => p.id === id)?.rcpt;
      pdf = (S.receipts || []).some((r) => r.id === rcpt) ? ['receipt', rcpt] : ['payment', id];
    }
  }
  return (
    <>
      <PageHeader
        title="Documents"
        sub="Every bill, note and voucher, to print or to send. A cancelled one keeps its number."
      />
      <Card>
        <div className="flex flex-col gap-3">
          {!S.settings.gstin && (
            <Callout tone="warn" title="The GST number of the company is missing">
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
            exportName="documents"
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
                        : e.type === 'GST bill'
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
              <SharePdfButton kind={pdf[0]} id={pdf[1]} phone={d.party?.phone} text={`${S.settings.company} — ${d.type} ${d.no} · ${inr(d.amt)}`} />
              <Button variant="secondary" icon={DownloadIcon} onClick={() => downloadPdf(pdf[0], pdf[1]).catch((x) => toast(x.message, 'neg'))}>
                PDF
              </Button>
              <Button icon={PrinterIcon} onClick={() => window.print()}>
                Print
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
