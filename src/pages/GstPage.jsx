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
  PeriodChip,
  Stat,
  Tabs,
} from '../components/ui.jsx';
import { CATEGORIES } from '../lib/catalog.js';
import { fmtDate, inr, inr2 } from '../lib/format.js';
import { downloadCsv, useFilterParam } from '../lib/hooks.js';
import { periodName, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
const hsnLabel = (e) => CATEGORIES.find((t) => t.hsn === e)?.label || e;
export function GstPage() {
  let { c: e, S, month } = useStore();
  let [r, i] = useFilterParam('summary');
  let a = e.sales().filter((t) => e.pOf(t) === month);
  let o = a.filter((e) => e.tax !== 'bos');
  let s = a.filter((e) => e.tax === 'bos');
  let c = (t) => {
    let n = e.C(t.contact);
    let r = e.gstOf(t);
    let i = e.isInterState(t.contact);
    let a = t.tax === 'margin' ? (e.gstMargin(t).margin * 100) / 118 : e.gstFull(t).taxable;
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
      b2b: !!n.gstin,
    };
  };
  let l = o.map(c);
  let u = (e, t) => e.reduce((e, n) => e + (typeof t == 'function' ? t(n) : n[t]), 0);
  let d = (S.notes || [])
    .filter((t) => t.status !== 'cancelled' && e.pOf(t) === month)
    .map((t) => {
      let n = e.SL(t.invoice);
      let r = e.C(n.contact);
      let i = n.tax === 'full' ? t.amount - t.amount / 1.18 : n.tax === 'margin' ? (t.amount * 18) / 118 : 0;
      let a = t.kind === 'credit' ? -i : i;
      let o = e.isInterState(n.contact);
      return {
        id: t.id,
        n: t,
        s: n,
        k: r,
        tax: a,
        taxable: a / 0.18,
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
  let m = e.purchases().filter((t) => e.pOf(t) === month);
  let h = u(s, (t) => e.saleTotal(t));
  let g = u(
    l.filter((e) => e.s.tax === 'margin'),
    (e) => e.value - e.taxable - e.tax
  );
  let _ = u(l, 'tax') + u(d, 'tax');
  let v = e.pRange(month);
  let y = `${month}_${v.start}_${v.end}`;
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
          e.b2b ? 'B2B' : 'B2C',
          e.id,
          e.s.date,
          e.k.name,
          e.k.gstin,
          e.k.state,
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
          e.id,
          e.n.date,
          e.s.id,
          e.k.name,
          e.value,
          e.tax.toFixed(2),
        ]),
        [],
        ['HSN', 'Description', 'Qty', 'Value', 'Taxable', 'Tax'],
        ...p.map((e) => [e.hsn, hsnLabel(e.hsn), e.qty, e.value, e.taxable.toFixed(2), e.tax.toFixed(2)]),
        [],
        ['Exempt / non-GST (bill of supply)', '', '', h],
      ]),
    sales: () =>
      downloadCsv(`sales-register-${y}`, [
        ['No', 'Date', 'Party', 'GSTIN', 'Type', 'Value', 'Taxable', 'Tax', 'Status'],
        ...a.map((t) => {
          let n =
            t.tax === 'bos'
              ? {
                  taxable: 0,
                  tax: 0,
                }
              : c(t);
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
          e.C(t.contact).idno,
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
        title={`GST workspace · ${periodName(month)}`}
        sub={`For the accountant / CA. Accounting period ${periodSpan(month, e.RULES)} — check with your CA whether returns are filed by calendar month.`}
        actions={
          <>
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
      <PeriodChip />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Tax invoices"
          value={l.length}
          sub={`${l.filter((e) => e.b2b).length} B2B · ${l.filter((e) => !e.b2b).length} B2C`}
        />
        <Stat label="Taxable value" value={inr(u(l, 'taxable'))} tone="ok" />
        <Stat label="Output tax (after notes)" value={inr(_)} tone="warn" />
        <Stat
          label="Exempt / non-GST sales"
          value={inr(h)}
          sub={`${s.length} bill(s) of supply`}
          tone="muted"
        />
        <Stat
          label="All sales (one book)"
          value={inr(u(a, (t) => e.saleTotal(t)))}
          sub={`${a.length} documents`}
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
          ['cdn', 'Credit / debit notes', d.length],
          ['hsn', 'HSN summary', p.length],
          ['registers', 'Registers'],
        ]}
      />
      <div className="print-area flex flex-col gap-5">
        {r === 'summary' && (
          <Card title="GSTR-3B · Table 3.1" sub="Margin-scheme invoices: taxable value = margin × 100 ÷ 118">
            <DataTable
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
                  v: h,
                  i: 0,
                  cs: 0,
                },
                {
                  id: 'e',
                  l: '(e) Non-GST — purchase value part of margin-scheme sales',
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
              Inward supplies are from unregistered sellers of used goods — no input tax credit. Exempt and
              non-GST totals are shown so the whole book reconciles: taxable + tax + exempt + non-GST = all
              sales.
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
              rows={l}
              columns={[
                {
                  key: 'id',
                  label: 'Invoice',
                  mobile: 'sub',
                  render: (e) => <b className="text-brand">{e.id}</b>,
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
                      {e.b2b ? 'B2B' : e.inter && e.value > 250000 /* 25e4 */ ? 'B2CL' : 'B2CS'}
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
          <Card title="Credit / debit notes this period">
            <DataTable
              rows={d}
              empty="No notes this period"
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
              rows={p}
              rowKey={(e) => e.hsn}
              empty="No taxable sales this period"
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
        {r === 'registers' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              title="Sales register"
              sub={`${a.length} documents incl. bills of supply`}
              actions={
                <Button variant="secondary" size="sm" icon={DownloadIcon} onClick={b.sales}>
                  CSV
                </Button>
              }
            >
              <DataTable
                dense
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
                        {e.tax === 'bos' ? 'BOS' : e.tax === 'margin' ? 'Margin' : 'Full'}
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
                dense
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
        <Callout tone="info" title="One legal book — no hidden mode">
          Every taxable and non-taxable sale is numbered in sequence and visible to the owner, the accountant
          and any auditor. The tax filter at the top is only a labelled view; it never removes anything from
          totals or returns.
        </Callout>
      </div>
    </>
  );
}
