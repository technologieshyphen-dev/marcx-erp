import { ArrowLeftRightIcon, BoxesIcon, HandCoinsIcon, ReceiptIcon, ShoppingCartIcon, UsersIcon } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { UnitStatus } from '../components/status.jsx';
import { Card, Empty, PageHeader } from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { alive } from '../lib/actions.js';
import { billName, oldBuyNo } from '../lib/series.js';
import { fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
export function SearchPage() {
  let [e] = useSearchParams();
  let t = e.get('q') || '';
  let { c, S, user } = useStore();
  let a = useNavigate();
  let rem = (e) => (e.remark ? ` · ${e.remark.split('\n').join(', ').slice(0, 60)}` : '');
  let o = [
    can(user, 'stock') && [
      'Items',
      BoxesIcon,
      S.units
        .filter((e) => textMatch(t, [e.id, e.serial, e.tempId, c.uname(e), c.skuWords(e), c.C(c.P(e.pb)?.contact).name, ...c.docsOf(e.pb, e.id).flatMap((d) => [d.original?.billNo, d.original?.shop])]))
        .map((e) => {
          let ob = c.originalBill(e);
          return {
            k: e.id,
            t: c.uname(e),
            s: `${e.id} · ${e.serial}${ob && (ob.billNo || ob.shop) ? ` · original bill ${[ob.shop, ob.billNo].filter(Boolean).join(' #')}` : ''}`,
            r: <UnitStatus u={e} />,
            go: `/stock?unit=${encodeURIComponent(e.id)}`,
          };
        }),
    ],
    can(user, 'contacts') && [
      'Contacts',
      UsersIcon,
      alive(S.contacts)
        .filter((e) => textMatch(t, [e.name, e.phone, e.gstin, e.place]))
        .map((e) => ({
          k: e.id,
          t: e.name,
          s: `${e.phone} · ${e.place}`,
          r: e.types.join(', '),
          go: `/party/${e.id}`,
        })),
    ],
    can(user, 'purchases') && [
      'Purchase bills',
      ShoppingCartIcon,
      S.purchases
        .filter((e) => textMatch(t, [e.id, billName(e), c.billNo(e.id), c.C(e.contact).name, c.C(e.contact).phone, e.remark, e.notes, ...e.lines.map((u) => c.U(u)?.serial)]))
        .map((e) => ({
          k: e.id,
          t: `${c.billNo(e.id)}${oldBuyNo(e) ? ` (old number ${e.id})` : ''}`,
          s: [fmtDate(e.date), c.C(e.contact).name, e.lines.map((u) => c.uname(c.U(u))).join(', ')].filter(Boolean).join(' · ') + rem(e),
          r: e.total == null ? '' : inr(e.total),
          go: `/purchases?open=${encodeURIComponent(e.id)}`,
        })),
    ],
    can(user, 'sales') && [
      'Sales',
      ReceiptIcon,
      S.sales
        .filter((e) =>
          textMatch(t, [
            e.id,
            c.billNo(e.id),
            c.C(e.contact).name,
            c.C(e.contact).phone,
            e.remark,
            e.challanRemark,
            e.challan,
            e.notes,
            ...e.lines.map((e) => c.U(e.unit)?.serial),
          ])
        )
        .map((e) => ({
          k: e.id,
          t: c.billNo(e.id),
          s: [fmtDate(e.date), c.C(e.contact).name, e.lines.map((l) => c.uname(c.U(l.unit))).join(', ')].filter(Boolean).join(' · ') + rem(e),
          r: inr(c.saleTotal(e)),
          go: `/sales?open=${encodeURIComponent(e.id)}`,
        })),
    ],
    can(user, 'receipts') && [
      'Dealer receipts',
      HandCoinsIcon,
      (S.receipts || [])
        .filter((e) => textMatch(t, [e.id, c.C(e.contact).name, e.utr, e.payer, e.note, e.remark]))
        .map((e) => ({ k: e.id, t: e.id, s: `${fmtDate(e.date)} · ${c.C(e.contact).name}${rem(e)}`, r: inr(e.amount), go: `/receipts?open=${encodeURIComponent(e.id)}` })),
    ],
    can(user, 'payments') && [
      'Payments',
      ArrowLeftRightIcon,
      S.pay
        .filter((e) => textMatch(t, [e.id, e.ref, e.doc, c.billNo(e.doc || '')]))
        .filter((e) => e.doc && !String(e.doc).startsWith('OPEN:'))
        .map((e) => ({
          k: e.id,
          t: e.id,
          s: `${fmtDate(e.date)} · for ${c.billNo(e.doc)}`,
          r: inr(e.amount),
          go: (c.SL(e.doc) ? '/sales?open=' : '/purchases?open=') + encodeURIComponent(e.doc),
        })),
    ],
  ]
    .filter(Boolean)
    .filter((e) => e[2].length);
  return (
    <>
      <PageHeader title={`Results for “${t}”`} sub="IMEI, serial, phone, name, bill number or remark" />
      {!o.length && <Empty text="Nothing found. Try the last 4–6 digits of an IMEI or a phone number." />}
      {o.map(([e, t, n]) => (
        <Card key={e} title={`${e} · ${n.length}`} icon={t}>
          <ul className="divide-y divide-line">
            {n.slice(0, 20).map((e) => (
              <li key={e.k}>
                <button
                  onClick={() => a(e.go)}
                  className="flex w-full items-center gap-3 py-2.5 text-left hover:text-brand"
                >
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-[13.5px]">{e.t}</b>
                    <span className="block truncate text-[12px] text-muted">{e.s}</span>
                  </div>
                  <div className="shrink-0 text-[13px] font-semibold">{e.r}</div>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
