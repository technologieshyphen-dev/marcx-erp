import { ArrowRightIcon, HandCoinsIcon, ListPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { OldBalanceSheet, PendingLines } from '../components/dues.jsx';
import { DealerReceiptForm } from '../components/receipts.jsx';
import { Badge, Button, Card, Empty, PageHeader, SearchInput, Stat, Tabs } from '../components/ui.jsx';
import { canAdd, isAdmin } from '../lib/access.js';
import { inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { useStore } from '../store.jsx';

/** "Dealers owe us" and "We owe sellers": person by person, line by line. */
export function DuesPage() {
  const { c, user } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const side = params.get('f') === 'sellers' ? 'sellers' : 'dealers';
  const who = params.get('who') || '';
  const [q, setQ] = useState('');
  const [pay, setPay] = useState('');
  const [split, setSplit] = useState('');
  const dealers = c.dealersOwe();
  const sellers = c.weOwe();
  const list = side === 'dealers' ? dealers : sellers;
  const total = (l) => l.reduce((a, x) => a + x.due, 0);
  const shown = list.filter((x) => (!who || x.k.id === who) && textMatch(q, [x.k.name, x.k.phone, ...x.lines.flatMap((l) => [l.bill, l.doc, l.what, l.due, ...(l.items || []).map((i) => i.name)])]));
  const go = (f, id = '') => setParams({ ...(f === 'sellers' ? { f } : {}), ...(id ? { who: id } : {}) }, { replace: true });
  return (
    <>
      <PageHeader title={side === 'dealers' ? 'Dealers owe us' : 'We owe sellers'} ml={side === 'dealers' ? 'Namukku kittanum' : 'Nammal kodukkanum'} sub="Every open line with what it is for. Tap a line to open the bill." />
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Dealers owe us" value={inr(total(dealers))} sub={`${dealers.length} ${dealers.length === 1 ? 'dealer' : 'dealers'}`} tone="ok" onClick={() => go('dealers')} />
        <Stat label="We owe sellers" value={inr(total(sellers))} sub={`${sellers.length} ${sellers.length === 1 ? 'seller' : 'sellers'}`} tone="warn" onClick={() => go('sellers')} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={side} onChange={(f) => go(f)} items={[['dealers', 'Dealers owe us', dealers.length], ['sellers', 'We owe sellers', sellers.length]]} />
        <SearchInput value={q} onChange={setQ} placeholder="Name, bill, item, amount" className="min-w-[220px] flex-1" />
        {who && (
          <Button variant="secondary" onClick={() => go(side)}>
            Show everybody
          </Button>
        )}
      </div>
      {!shown.length && <Empty text={side === 'dealers' ? 'No dealer owes us anything' : 'We owe nobody anything'} />}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {shown.map((x) => (
          <Card
            key={x.k.id}
            title={x.k.name}
            sub={[x.k.phone, `${x.lines.length} open ${x.lines.length === 1 ? 'line' : 'lines'}`, `oldest ${x.oldest} days`].filter(Boolean).join(' · ')}
            actions={<b className="num font-display text-[20px]">{inr(x.due)}</b>}
          >
            <PendingLines lines={x.lines} side={side} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {side === 'dealers' && canAdd(user, 'receipts') && (
                <Button size="sm" icon={HandCoinsIcon} onClick={() => setPay(x.k.id)}>
                  He paid
                </Button>
              )}
              <Button size="sm" variant="secondary" iconRight={ArrowRightIcon} onClick={() => nav(`/party/${encodeURIComponent(x.k.id)}`)}>
                Whole account
              </Button>
              {isAdmin(user) && +x.k.opening !== 0 && (
                <Button size="sm" variant="ghost" icon={ListPlusIcon} onClick={() => setSplit(x.k.id)}>
                  Split the old balance
                </Button>
              )}
              {x.k.openingNote && !x.lines.some((l) => l.what === x.k.openingNote) && <Badge className="!whitespace-normal">Note: {x.k.openingNote}</Badge>}
            </div>
          </Card>
        ))}
      </div>
      {pay && <DealerReceiptForm dealer={pay} onClose={() => setPay('')} />}
      {split && <OldBalanceSheet contact={split} onClose={() => setSplit('')} />}
    </>
  );
}
