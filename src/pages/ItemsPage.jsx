import { DownloadIcon, PlusIcon, TagsIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Tabs,
} from '../components/ui.jsx';
import { can, isAdmin, seesCost, seesRetail } from '../lib/access.js';
import { addItem, restoreRecord } from '../lib/actions.js';
import { APPLE } from '../components/prices.jsx';
import { BrandCodesCard, SkuChangeCard, SkuField, skuState } from '../components/sku.jsx';
import { CATEGORIES, brandCode, categoryOf } from '../lib/catalog.js';
import { codesOf, isNewSku } from '../lib/sku.js';
import { fmtDate, inr } from '../lib/format.js';
import { pricesFor, rangeText } from '../lib/prices.js';
import { textMatch } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { useRemove } from '../components/remove.jsx';
import { useStore } from '../store.jsx';
function ItemForm({ item, onClose }) {
  const { S, act } = useStore();
  const [f, setF] = useState(() => (item ? { ...item } : { cat: 'AC', brand: '', model: '', sku: '' }));
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const { sku, ok } = skuState(S, f);
  const save = async () => {
    const codes = item && sku !== item.sku ? ` · ${item.sku} → ${sku}` : '';
    await act((s) => addItem(s, { ...f, sku }), { action: item ? 'Edited item' : 'Added item', ref: sku, detail: `${f.brand} ${f.model}${codes}` }, 'Item saved', { ask: { title: item ? `Change ${item.sku}?` : `Add ${sku}?`, lines: [item && item.sku !== sku && ['SKU', `${item.sku} → ${sku}`, true], `${f.brand} ${f.model}`.trim()], effect: false, money: false, yes: 'Yes, save' } }) && onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? `Edit ${item.sku}` : 'New item / SKU'}
      sub="Type brand and model, the SKU is made by itself."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ok || !String(f.brand).trim() || !String(f.model).trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category">
          <Select value={f.cat} onChange={(e) => set({ cat: e.target.value, brand: APPLE.includes(e.target.value) && !f.brand ? 'Apple' : f.brand })} options={CATEGORIES.map((e) => [e.key, e.label])} />
        </Field>
        <Field label="Brand" hint={f.brand ? `Code ${brandCode(f.brand, S.settings.brandCodes)}, see SKU in Settings` : ''}>
          <Input value={f.brand} onChange={(e) => set({ brand: e.target.value })} placeholder="Daikin" />
        </Field>
        <Field label="Model / spec" className="sm:col-span-2">
          <Input value={f.model} onChange={(e) => set({ model: e.target.value })} placeholder={categoryOf(f.cat).hint} />
        </Field>
        <SkuField t={f} onChange={(v) => set({ sku: v })} className="sm:col-span-2" />
        {codesOf(item).length > 1 && <Hint className="sm:col-span-2">Old code: {codesOf(item).slice(1).join(', ')}. It is accepted in the search and in the price file{item.codesTill ? ` until ${fmtDate(item.codesTill)}` : ''}.</Hint>}
        <Hint className="sm:col-span-2">Colour, condition and serial number are not in the SKU, they belong to each piece. Prices are on the page Prices.</Hint>
      </div>
    </Modal>
  );
}
export function ItemsPage() {
  let { S, c: t, user, act } = useStore();
  let del = useRemove('items');
  let [query] = useSearchParams();
  let [r, i] = useState(query.get('q') || ''); // opened from the search
  let [a, o] = useState('');
  let [s, c] = useState(undefined);
  let [d, f] = useState('items');
  let p = can(user, 'items', 'full');
  let m = (t) =>
    S.units.filter((e) => e.item === t && (e.status === 'in_stock' || e.status === 'at_dealer')).length;
  let h = (t) => S.units.filter((e) => e.item === t && e.status === 'sold').length;
  let gone = S.items.filter((e) => e.deleted);
  let g = S.items
    .filter((e) => (d === 'deleted' ? e.deleted : !e.deleted) && (!a || e.cat === a) && textMatch(r, [...codesOf(e), e.brand, e.model, e.cat, e.hsn]))
    .sort((e, t) => e.cat.localeCompare(t.cat) || e.sku.localeCompare(t.sku));
  return (
    <>
      <PageHeader
        title="Items & SKU master"
        sub="One SKU per model. Every purchased unit is linked to an SKU, so stock, last rates and reports group cleanly."
        actions={
          <>
            <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-sku-master', [
                  ['SKU', 'Category', 'Brand', 'Model', 'HSN', 'GST %', 'In stock', 'Sold', 'Old code'],
                  ...g.map((e) => [
                    e.sku,
                    e.cat,
                    e.brand,
                    e.model,
                    e.hsn,
                    e.gst,
                    m(e.id),
                    h(e.id),
                    (e.codes || []).join(', '),
                  ]),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Excel, all details
            </Button>
            {p && (
              <>
                <Button icon={PlusIcon} onClick={() => c(null)}>
                  New item
                </Button>
              </>
            )}
          </>
        }
      />
      <Tabs
        value={d}
        onChange={f}
        items={[
          ['items', 'Items', S.items.length - gone.length],
          ['brands', 'Brand codes'],
          ...(gone.length ? [['deleted', 'Deleted', gone.length]] : []),
        ]}
      />
      {d === 'brands' ? (
        <BrandCodesCard />
      ) : (
        <>
        {d === 'items' && <SkuChangeCard />}
        <Card>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <SearchInput
                value={r}
                onChange={i}
                placeholder="Search SKU, brand, model…"
                className="flex-1"
              />
              <Select
                value={a}
                onChange={(e) => o(e.target.value)}
                options={[['', 'All categories'], ...CATEGORIES.map((e) => [e.key, e.label])]}
                className="sm:w-52"
              />
            </div>
            <DataTable
            exportName="items"
              hide={[!seesCost(user) && 'lr', !seesRetail(user) && 'pr'].filter(Boolean)}
              rows={g}
              onRow={(e) => p && !e.deleted && c(e)}
              columns={[
                {
                  key: 'sku',
                  label: 'SKU',
                  mobile: 'title',
                  render: (e) => (
                    <span className="inline-flex items-center gap-1.5">
                      <TagsIcon className="h-3.5 w-3.5 text-brand" />
                      <b className="font-mono">{e.sku}</b>
                      {!isNewSku(e.sku) && <Badge tone="warn">to fix</Badge>}
                      {e.off && <Badge tone="muted">not active</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'cat',
                  label: 'Category',
                  mobile: 'badge',
                  render: (e) => <Badge tone="brand">{categoryOf(e.cat).label}</Badge>,
                },
                {
                  key: 'n',
                  label: 'Brand · model',
                  mobile: 'sub',
                  render: (e) => `${e.brand} · ${e.model}`,
                },
                {
                  key: 'h',
                  label: 'HSN (goods code)',
                  render: (e) => <span className="num">{e.hsn}</span>,
                },
                {
                  key: 'st',
                  label: 'In stock',
                  num: true,
                  render: (e) => m(e.id) || '—',
                },
                {
                  key: 'so',
                  label: 'Sold',
                  num: true,
                  render: (e) => h(e.id) || '—',
                },
                {
                  key: 'lr',
                  label: 'Last rate',
                  num: true,
                  mobile: 'amount',
                  render: (e) => {
                    let n = t.priceHistory('', e.id).rows[0];
                    return n ? inr(n.u.price) : '—';
                  },
                },
                {
                  key: 'pr',
                  label: 'Retail today',
                  num: true,
                  render: (e) => {
                    let p = pricesFor(S, { item: e.id });
                    return rangeText(p.retailMin, p.retail) || '—';
                  },
                },
                {
                  key: 'x',
                  label: '',
                  render: (e) =>
                    isAdmin(user) && (
                      <span className="flex justify-end" onClick={(x) => x.stopPropagation()}>
                        {e.deleted ? (
                          <Button size="sm" variant="secondary" onClick={() => act((n) => restoreRecord(n, { collection: 'items', id: e.id }), { action: 'Restored item', ref: e.sku }, 'Item restored', { ask: { title: `Bring back ${e.sku}?`, yes: 'Yes, bring it back' } })}>
                            Restore
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" className="text-neg" onClick={() => del.ask(e.id)}>
                            {del.word}
                          </Button>
                        )}
                      </span>
                    ),
                },
              ]}
              footMobile={`${g.length} items`}
            />
            <Hint>Every SKU is short: DAI-1.5/5, SNY-65-S25M2, APL-IPH17-256. Two items never have the same one.</Hint>
          </div>
        </Card>
        </>
      )}
      {s !== undefined && <ItemForm item={s} onClose={() => c(undefined)} />}
      {del.ui}
    </>
  );
}
