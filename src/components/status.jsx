import { useStore } from '../store.jsx';
import { Badge } from './ui.jsx';
export function UnitStatus({ u }) {
  let { c } = useStore();
  switch (u.status) {
    case 'in_stock':
      return (
        <Badge tone="info" dot>
          In stock
        </Badge>
      );
    case 'at_dealer':
      return (
        <Badge tone="warn" dot>
          {'At '}
          {c.C(u.dealer).name}
          {' · price pending'}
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
export function PayStatus({ status }) {
  return <Badge tone={status === 'Paid' ? 'ok' : status === 'Part paid' ? 'warn' : 'neg'}>{status}</Badge>;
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
  margin: 'Tax invoice · margin scheme',
  full: 'Tax invoice · full value',
  bos: 'Bill of supply',
};
