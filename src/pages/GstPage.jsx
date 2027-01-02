import { DownloadIcon, PrinterIcon } from 'lucide-react';
import { TAX_LABELS } from '../components/status.jsx';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Hint,
  PageHeader,
  Select,
  Stat,
  Tabs,
} from '../components/ui.jsx';
import { CATEGORIES } from '../lib/catalog.js';
import { fmtDate, inr, inr2, stateCode, byNo } from '../lib/format.js';
import { asIs } from '../lib/names.js';
import { downloadCsv, useFilterParam } from '../lib/hooks.js';
import { TODAY } from '../lib/format.js';
import { maskId } from '../lib/kyc.js';
import { periodName } from '../lib/periods.js';
import { useState } from 'react';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
const hsnLabel = (e) => CATEGORIES.find((t) => t.hsn === e)?.label || e;
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** GST periods follow the calendar (month or quarter), not the 6th → 5th accounting month. */
function gstPeriods(cycle, first) {
  let out = [];
  let y = +TODAY.slice(0, 4);
  let m = +TODAY.slice(5, 7);
  if (cycle === 'quarterly') {
    let q = Math.floor((m - 1) / 3);
    for (let i = 0; i < 9; i++) {
      let a = q * 3 + 1;
      out.push({ key: `${y}-Q${q + 1}`, label: `${['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'][q]} ${y}`, start: `${y}-${pad(a)}-01`, end: `${y}-${pad(a + 2)}-${lastDay(y, a + 2)}` });
      if (--q < 0) (q = 3), y--;
    }
  } else {
    for (let i = 0; i < 24; i++) {
      out.push({ key: `${y}-${pad(m)}`, label: periodName(`${y}-${pad(m)}`), start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${lastDay(y, m)}` });
      if (--m < 1) (m = 12), y--;
    }
  }
  return out.filter((p, i) => i === 0 || !first || p.end >= first);
}
export function GstPage() {
  const openRef = useOpenRef();
  let { c: e, S } = useStore();
  let cycle = S.settings.gstCycle === 'quarterly' ? 'quarterly' : 'monthly';
  let periods = gstPeriods(cycle, S.settings.openingDate);
  let [key, setKey] = useState(periods[0].key);
  let P = periods.find((x) => x.key === key) || periods[0];
  let within = (r) => r.date >= P.start && r.date <= P.end;
  let [r, i] = useFilterParam('summary');
  let a = e.sales().filter(within).sort((x, y) => x.date.localeCompare(y.date) || byNo(x.id, y.id));
  // Normal bills print no tax, but GST on their margin is reported like any margin-scheme sale — never as exempt.
  let o = a;
  let s = a.filter((e) => e.tax === 'bos');
  let c = (t) => {
    let n = e.C(t.contact);
    let r = e.gstOf(t);
    let i = e.saleInter(t);
    let a = t.tax === 'full' ? e.gstFull(t).taxable : (e.gstMargin(t).margin * 100) / 118;
    return {
      id: t.id,
      s: t,
      k: n,
      value: e.saleTotal(t),
      tax: r,
      taxable: a,
      igst: i ? r : 0,
      cgst: i ? 0 : r / 2,
      sgst: i ? 0 : r / 2,
      inter: i,
      pos: e.posOf(t),
      b2b: !!n.gstin,
    };
  };
  let l = o.map(c);
  let u = (e, t) => e.reduce((e, n) => e + (typeof t == 'function' ? t(n) : n[t]), 0);
  let d = (S.notes || [])
    .filter((t) => t.status !== 'cancelled' && within(t) && e.SL(t.invoice) && e.SL(t.invoice).status !== 'cancelled')
    .map((t) => {
      let n = e.SL(t.invoice);
      let r = e.C(n.contact);
      // Margin scheme: a note can only move the margin (never below zero), so tax never goes negative.
      let g = e.noteGst(t);
      let a = g.tax;
      let o = e.saleInter(n);
      return {
        id: t.id,
        n: t,
        s: n,
        k: r,
        tax: a,
        taxable: g.taxable,
        igst: o ? a : 0,
        cgst: o ? 0 : a / 2,
        value: t.kind === 'credit' ? -t.amount : t.amount,
      };
    });
  let f = {};
  l.forEach((t) =>
    t.s.lines.forEach((n) => {
      let r = e.U(n.unit);
      let i = (f[r.hsn] ||= {
        hsn: r.hsn,
        qty: 0,
        value: 0,
        taxable: 0,
        tax: 0,
      });
      let a = n.price / (t.value || 1);
      i.qty++;
      i.value += n.price;
      i.taxable += t.taxable * a;
      i.tax += t.tax * a;
    })
  );
  let p = Object.values(f).sort((e, t) => e.hsn.localeCompare(t.hsn));
  let m = e.purchases().filter(within);
  let h = u(s, (t) => e.saleTotal(t));
  let normalTax = u(l.filter((x) => x.s.tax === 'bos'), 'tax');
  let g = u(
    l.filter((e) => e.s.tax !== 'full'),
    (e) => e.value - e.taxable - e.tax
  );
  let _ = u(l, 'tax') + u(d, 'tax');
  let y = `${P.key}_${P.start}_${P.end}`;
  // Table 13: documents issued, by number series
  let series = {};
  let note = (id, cancelled) => {
    let k = id.replace(/[-/]\d+$/, ''); // INV/26-27/0001 and MRC-440
    let nr = (x) => +(x.match(/(\d+)$/) || [])[1] || 0;
    let x = (series[k] ||= { id: k, from: id, to: id, total: 0, cancelled: 0 });
    if (nr(id) < nr(x.from)) x.from = id;
    if (nr(id) > nr(x.to)) x.to = id;
    x.total++;
    if (cancelled) x.cancelled++;
  };
  S.sales.filter(within).forEach((x) => note(x.tax === 'bos' ? e.billNo(x.id) : x.id, x.status === 'cancelled'));
  (S.notes || []).filter(within).forEach((x) => note(x.id, x.status === 'cancelled'));
  let docsIssued = Object.values(series).sort((x, z) => byNo(x.id, z.id));
  let b = {
    gstr1: () =>
      downloadCsv(`gstr1-${y}`, [
        [
          'Section',
          'Invoice',
          'Date',
          'Buyer',
          'GSTIN',
          'Place of supply',
          'Scheme',
          'Invoice value',
          'Taxable',
          'IGST',
          'CGST',
          'SGST',
        ],
        ...l.map((e) => [
          e.b2b ? 'B2B' : e.inter && e.value > 100000 ? 'B2CL' : 'B2CS',
          asIs(e.id),
          e.s.date,
          e.k.name,
          e.b2b ? e.k.gstin : '',
          `${stateCode(e.pos)}-${e.pos}`,
          TAX_LABELS[e.s.tax],
          e.value,
          e.taxable.toFixed(2),
          e.igst.toFixed(2),
          e.cgst.toFixed(2),
          e.sgst.toFixed(2),
        ]),
        [],
        ['CDN', 'Note', 'Date', 'Against', 'Party', 'Value', 'Tax'],
        ...d.map((e) => [
          e.n.kind === 'credit' ? 'Credit note' : 'Debit note',
          asIs(e.id),
          e.n.date,
          asIs(e.s.id),
          e.k.name,
          e.value,
          e.tax.toFixed(2),
        ]),
        [],
        ['HSN', 'Description', 'Qty', 'Value', 'Taxable', 'Tax'],
        ...p.map((e) => [e.hsn, hsnLabel(e.hsn), e.qty, e.value, e.taxable.toFixed(2), e.tax.toFixed(2)]),
        [],
        ['Documents issued', 'From', 'To', 'Total', 'Cancelled'],
        ...docsIssued.map((x) => [x.id, x.from, x.to, x.total, x.cancelled]),
        [],
        ['Nil-rated / exempt supplies', '', '', 0],
        ['Of which Normal bills (GST on margin counted above)', s.length, '', h, normalTax.toFixed(2)],
      ]),
    sales: () =>
      downloadCsv(`sales-register-${y}`, [
        ['No', 'Date', 'Party', 'GSTIN', 'Type', 'Value', 'Taxable', 'Tax', 'Status'],
        ...a.map((t) => {
          let n = c(t);
          return [
            t.id,
            t.date,
            e.C(t.contact).name,
            e.C(t.contact).gstin,
            TAX_LABELS[t.tax],
            e.saleTotal(t),
            n.taxable.toFixed(2),
            n.tax.toFixed(2),
            t.status,
          ];
        }),
      ]),
    purchases: () =>
      downloadCsv(`purchase-register-${y}`, [
        ['Bill', 'Date', 'Seller', 'Phone', 'ID', 'Items', 'HSN', 'Value', 'Type'],
        ...m.map((t) => [
          t.id,
          t.date,
          e.C(t.contact).name,
          e.C(t.contact).phone,
          maskId(e.C(t.contact).idno),
          t.lines.length,
          [...new Set(t.lines.map((t) => e.U(t).hsn))].join(' '),
          t.total,
          'Unregistered (used goods)',
        ]),
      ]),
  };
  return (
    <>
      <PageHeader
        title={`GST, ${P.label}`}
        sub={`GST goes by the calendar ${cycle === 'quarterly' ? 'quarter' : 'month'}: ${fmtDate(P.start)} to ${fmtDate(P.end)}. The lists below are for the CA.`}
        actions={
          <>
            <Select aria-label="GST month" className="w-44" value={P.key} onChange={(x) => setKey(x.target.value)} options={periods.map((x) => [x.key, x.label])} />
            <Button variant="secondary" icon={DownloadIcon} onClick={b.gstr1}>
              GSTR-1 (CSV)
            </Button>
            <Button
              variant="secondary"
              icon={PrinterIcon}
              onClick={() => window.print()}
              className="hidden sm:inline-flex"
            >
              Print
            </Button>
          </>
        }
      />
      <Card title={`GST to pay for ${P.label}: ${inr(_)}`} sub="GST is the government’s tax on what you earn from a sale">
        <ul className="grid gap-x-8 gap-y-2 text-[13.5px] sm:grid-cols-2">
          <li><b>GST on our profit</b> (“margin”): the profit has 18% GST inside it, profit × 18 ÷ 118. It is on almost every bill, also on Normal bills.</li>
          <li><b>GST on the full price</b>: 18% is put on top of the price and the dealer pays it. You only pass it on.</li>
          <li><b>CGST + SGST</b>: the two halves of the GST for a buyer in Kerala. <b>IGST</b>: the same amount in one line for a buyer in another state.</li>
          <li><b>GSTR-1, GSTR-3B</b>: the two forms the CA files every month. <b>HSN</b>: the government’s code for the kind of goods.</li>
        </ul>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Bills with GST counted"
          value={l.length}
          sub={`${l.filter((e) => e.b2b).length} to GST dealers (B2B), ${l.filter((e) => !e.b2b).length} to others (B2C)`}
        />
        <Stat label="Amount the GST is counted on" value={inr(u(l, 'taxable'))} tone="ok" />
        <Stat label="GST to pay" value={inr(_)} tone="warn" />
        <Stat
          label="Normal bills"
          value={inr(h)}
          sub={`${s.length} bills, GST on the profit ${inr(normalTax)}`}
          tone="muted"
        />
        <Stat
          label="All sales"
          value={inr(u(a, (t) => e.saleTotal(t)))}
          sub={`${a.length} bills`}
          tone="brand"
          className="col-span-2 lg:col-span-1"
        />
      </div>
      <Tabs
        value={r}
        onChange={i}
        items={[
          ['summary', 'GSTR-3B summary'],
          ['gstr1', 'GSTR-1 detail', l.length],
          ['cdn', 'Price changes and returns', d.length],
          ['hsn', 'HSN summary', p.length],
          ['docs', 'Documents issued', docsIssued.length],
          ['registers', 'Registers'],
        ]}
      />
      <div className="print-area flex flex-col gap-5">
        {r === 'summary' && (
          <Card title="GSTR-3B · Table 3.1" sub="Margin-scheme and Normal bills: taxable value = margin × 100 ÷ 118">
            <DataTable
            exportName="gstr-3b"
              rows={[
                {
                  id: 'a',
                  l: '(a) Outward taxable supplies (after credit / debit notes)',
                  v: u(l, 'taxable') + u(d, 'taxable'),
                  i: u(l, 'igst') + u(d, 'igst'),
                  cs: u(l, 'cgst') + u(d, 'cgst'),
                },
                {
                  id: 'c',
                  l: '(c) Nil-rated / exempted',
                  v: 0,
                  i: 0,
                  cs: 0,
                },
                {
                  id: 'e',
                  l: 'For information: purchase value inside margin-scheme and Normal bills (no tax, Rule 32(5))',
                  v: g,
                  i: 0,
                  cs: 0,
                },
              ]}
              columns={[
                {
                  key: 'l',
                  label: 'Nature of supply',
                  mobile: 'title',
                  render: (e) => <b>{e.l}</b>,
                },
                {
                  key: 'v',
                  label: 'Total value',
                  num: true,
                  mobile: 'amount',
                  render: (e) => inr2(e.v),
                },
                {
                  key: 'i',
                  label: 'IGST',
                  num: true,
                  render: (e) => inr2(e.i),
                },
                {
                  key: 'c',
                  label: 'CGST',
                  num: true,
                  render: (e) => inr2(e.cs),
                },
                {
                  key: 's',
                  label: 'SGST',
                  num: true,
                  render: (e) => inr2(e.cs),
                },
              ]}
            />
            <Hint className="mt-3">
              Purchases are from unregistered sellers of used goods — no GST and no input credit. Normal bills are
              counted here with GST on their margin, not as exempt; your CA should confirm this treatment.
              Taxable + tax + purchase value = all sales.
            </Hint>
          </Card>
        )}
        {r === 'gstr1' && (
          <Card
            title="GSTR-1 · invoices"
            actions={
              <Button variant="secondary" size="sm" icon={DownloadIcon} onClick={b.gstr1}>
                CSV
              </Button>
            }
          >
            <DataTable
            exportName="gstr-1"
              rows={l}
              onRow={(x) => openRef(x.id)}
              columns={[
                {
                  key: 'id',
                  label: 'Invoice',
                  mobile: 'sub',
                  render: (e) => <b className="text-brand">{asIs(e.id)}</b>, // a GST bill keeps the number it was issued with
                },
                {
                  key: 'd',
                  label: 'Date',
                  mobile: 'sub',
                  render: (e) => fmtDate(e.s.date),
                },
                {
                  key: 'k',
                  label: 'Buyer',
                  mobile: 'title',
                  render: (e) => (
                    <div>
                      <b>{e.k.name}</b>
                      <div className="font-mono text-[11px] text-muted">{e.k.gstin || 'Unregistered'}</div>
                    </div>
                  ),
                },
                {
                  key: 'sec',
                  label: 'Section',
                  mobile: 'badge',
                  render: (e) => (
                    <Badge tone={e.b2b ? 'brand' : 'muted'}>
                      {e.b2b ? 'B2B' : e.inter && e.value > 100000 ? 'B2CL' : 'B2CS'}
                      {e.s.tax === 'bos' ? ' · Normal' : ''}
                    </Badge>
                  ),
                },
                {
                  key: 'v',
                  label: 'Value',
                  num: true,
                  render: (e) => inr(e.value),
                },
                {
                  key: 't',
                  label: 'Taxable',
                  num: true,
                  mobile: 'amount',
                  render: (e) => inr2(e.taxable),
                },
                {
                  key: 'ig',
                  label: 'IGST',
                  num: true,
                  render: (e) => inr2(e.igst),
                },
                {
                  key: 'cg',
                  label: 'CGST+SGST',
                  num: true,
                  render: (e) => inr2(e.cgst + e.sgst),
                },
              ]}
              foot={[
                'Total',
                '',
                '',
                '',
                inr(u(l, 'value')),
                inr2(u(l, 'taxable')),
                inr2(u(l, 'igst')),
                inr2(u(l, 'cgst') * 2),
              ]}
            />
          </Card>
        )}
        {r === 'cdn' && (
          <Card title="Credit and debit notes" sub="Price changes and goods that came back">
            <DataTable
            exportName="credit-debit-notes"
              rows={d}
              onRow={(x) => openRef(x.id)}
              empty="No notes in this month"
              columns={[
                {
                  key: 'id',
                  label: 'Note',
                  mobile: 'title',
                  render: (e) => <b>{e.id}</b>,
                },
                {
                  key: 'd',
                  label: 'Date',
                  mobile: 'sub',
                  render: (e) => fmtDate(e.n.date),
                },
                {
                  key: 's',
                  label: 'Invoice',
                  render: (e) => e.s.id,
                },
                {
                  key: 'k',
                  label: 'Party',
                  render: (e) => e.k.name,
                },
                {
                  key: 'v',
                  label: 'Value',
                  num: true,
                  mobile: 'amount',
                  render: (e) => inr(e.value),
                },
                {
                  key: 't',
                  label: 'Tax',
                  num: true,
                  render: (e) => inr2(e.tax),
                },
              ]}
            />
          </Card>
        )}
        {r === 'hsn' && (
          <Card title="HSN summary">
            <DataTable
            exportName="hsn-summary"
              rows={p}
              rowKey={(e) => e.hsn}
              empty="No sales in this month"
              columns={[
                {
                  key: 'h',
                  label: 'HSN',
                  mobile: 'title',
                  render: (e) => (
                    <b>
                      {e.hsn}
                      {' · '}
                      {hsnLabel(e.hsn)}
                    </b>
                  ),
                },
                {
                  key: 'q',
                  label: 'Qty',
                  num: true,
                  mobile: 'sub',
                  render: (e) => `${e.qty} nos`,
                },
                {
                  key: 'v',
                  label: 'Value',
                  num: true,
                  render: (e) => inr(e.value),
                },
                {
                  key: 't',
                  label: 'Taxable',
                  num: true,
                  render: (e) => inr2(e.taxable),
                },
                {
                  key: 'x',
                  label: 'Tax',
                  num: true,
                  mobile: 'amount',
                  render: (e) => inr2(e.tax),
                },
              ]}
            />
          </Card>
        )}
        {r === 'docs' && (
          <Card title="Documents issued (Table 13)" sub="Bill numbers used, the cancelled ones too">
            <DataTable
            exportName="documents-issued"
              rows={docsIssued}
              onRow={(x) => openRef(x.to, x.from)}
              empty="No bills in this month"
              columns={[
                { key: 'id', label: 'Series', mobile: 'title', render: (x) => <b>{x.id}</b> },
                { key: 'f', label: 'From', mobile: 'sub', render: (x) => x.from },
                { key: 't', label: 'To', mobile: 'sub', render: (x) => x.to },
                { key: 'n', label: 'Total', num: true, mobile: 'amount', render: (x) => x.total },
                { key: 'c', label: 'Cancelled', num: true, render: (x) => x.cancelled },
              ]}
            />
            <Hint className="mt-3">Purchases and sales share the MX numbers. A number that is missing here belongs to a purchase bill. No number is ever used twice, and a cancelled bill keeps its number.</Hint>
          </Card>
        )}
        {r === 'registers' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              title="Sales register"
              sub={`${a.length} bills, Normal bills included`}
              actions={
                <Button variant="secondary" size="sm" icon={DownloadIcon} onClick={b.sales}>
                  CSV
                </Button>
              }
            >
              <DataTable
            exportName="sales-register"
                dense
                onRow={(x) => openRef(x.id)}
                rows={a}
                columns={[
                  {
                    key: 'id',
                    label: 'No',
                    mobile: 'title',
                    render: (e) => <b>{e.id}</b>,
                  },
                  {
                    key: 't',
                    label: 'Type',
                    mobile: 'badge',
                    render: (e) => (
                      <Badge tone={e.tax === 'bos' ? 'muted' : 'brand'}>
                        {e.tax === 'bos' ? 'Normal' : e.tax === 'margin' ? 'Margin' : 'Full'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'v',
                    label: 'Value',
                    num: true,
                    mobile: 'amount',
                    render: (t) => inr(e.saleTotal(t)),
                  },
                ]}
              />
            </Card>
            <Card
              title="Purchase register"
              sub="Unregistered sellers (used goods)"
              actions={
                <Button variant="secondary" size="sm" icon={DownloadIcon} onClick={b.purchases}>
                  CSV
                </Button>
              }
            >
              <DataTable
            exportName="purchase-register"
                dense
                onRow={(x) => openRef(x.id)}
                rows={m}
                columns={[
                  {
                    key: 'id',
                    label: 'Bill',
                    mobile: 'title',
                    render: (e) => <b>{e.id}</b>,
                  },
                  {
                    key: 'k',
                    label: 'Seller',
                    mobile: 'sub',
                    render: (t) => e.C(t.contact).name,
                  },
                  {
                    key: 'v',
                    label: 'Value',
                    num: true,
                    mobile: 'amount',
                    render: (e) => inr(e.total),
                  },
                ]}
              />
            </Card>
          </div>
        )}
        <Callout tone="info" title="One legal book, no hidden mode">
          Every GST bill and Normal bill is numbered in sequence and visible to the owner, the accountant
          and any auditor. The tax filter at the top is only a labelled view; it never removes anything from
          totals or returns.
        </Callout>
      </div>
    </>
  );
}
