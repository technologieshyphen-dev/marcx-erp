import { useStore } from '../store.jsx';
import { Badge } from './ui.jsx';
export function UnitStatus({ u }) {
  let { c } = useStore();
  switch (u.status) {
    case 'in_stock':
      return c.onHold(u) ? (
        <Badge tone="warn" dot>
          On hold – {c.onHold(u) === true ? 'proforma' : c.onHold(u)}
        </Badge>
      ) : (
        <Badge tone="info" dot>
          In stock
        </Badge>
      );
    case 'at_dealer':
      return (
        <Badge tone="warn" dot>
          Reserved · at {u.dealer ? c.C(u.dealer).name : 'a dealer'}
        </Badge>
      );
    case 'incoming':
      return (
        <Badge tone="accent" dot>
          Incoming · paid
        </Badge>
      );
    case 'sold':
      return (
        <Badge tone="ok" dot>
          Sold
        </Badge>
      );
    case 'damaged':
      return (
        <Badge tone="neg" dot>
          Damaged
        </Badge>
      );
    case 'sent_back':
      return <Badge tone="muted">Sent back to seller</Badge>;
    default:
      return <Badge tone="muted">Returned</Badge>;
  }
}
export function SaleStatus({ s }) {
  let t = {
    confirmed: ['brand', 'Confirmed'],
    shipped: ['warn', 'Shipped'],
    delivered: ['ok', 'Delivered'],
    cancelled: ['muted', 'Cancelled'],
  };
  let [n, r] = t[s.status] || t.confirmed;
  return (
    <Badge tone={n} dot>
      {r}
    </Badge>
  );
}
const PAY_TONES = {
  Paid: 'ok',
  'Part paid': 'warn',
  Unpaid: 'neg',
  'Fully credited': 'muted',
  Returned: 'muted',
  'Refund due': 'warn',
  Cancelled: 'muted',
};
export function PayStatus({ status }) {
  return <Badge tone={PAY_TONES[status] || 'neg'}>{status === 'Unpaid' ? 'Payment due' : status}</Badge>;
}
export function PurchaseStatus({ pb }) {
  if (pb.status === 'cancelled') {
    return <Badge tone="muted">Cancelled</Badge>;
  }
  if (pb.status === 'received') {
    return (
      <Badge tone="ok" dot>
        Received
      </Badge>
    );
  }
  return (
    <Badge tone="accent" dot>
      Not received
    </Badge>
  );
}
export const TAX_LABELS = {
  margin: 'GST bill, GST on our profit',
  full: 'GST bill, 18% on the full price',
  bos: 'Normal bill',
};
