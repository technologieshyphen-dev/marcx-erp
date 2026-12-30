import { DownloadIcon, PencilIcon, PlusIcon, TagsIcon, UploadIcon } from 'lucide-react';
import { useState } from 'react';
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
  PromptDialog,
  SearchInput,
  Select,
  Sheet,
  Tabs,
  Textarea,
} from '../components/ui.jsx';
import { can, isAdmin, seesCost } from '../lib/access.js';
import { addItem, deleteRecord, importItems, restoreRecord, setBrandCode } from '../lib/actions.js';
import { BRAND_CODES, CATEGORIES, brandCode, categoryOf, makeSku } from '../lib/catalog.js';
import { inr } from '../lib/format.js';
import { pricesFor } from '../lib/prices.js';
import { textMatch } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
function ItemForm({ item, onClose }) {
  let { S, act } = useStore();
  let [i, a] = useState(
    item
      ? {
          ...item,
        }
      : {
          cat: 'AC',
          brand: '',
          model: '',
          sku: '',
          buy: '',
          sell: '',
        }
  );
  let o = (e) =>
    a((t) => ({
      ...t,
      ...e,
    }));
  let s = makeSku(i, S.settings.brandCodes);
  let c = categoryOf(i.cat);
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? `Edit ${item.sku}` : 'New item / SKU'}
      sub="SKU = category code + brand code + short model. Type brand and model — it fills in by itself; you can change it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) =>
                  addItem(e, {
                    ...i,
                    sku: i.sku || s,
                  }),
                {
                  action: item ? 'Edited item' : 'Added item',
                  ref: i.sku || s,
                },
                'Item saved'
              ) && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category">
          <Select
            value={i.cat}
            onChange={(e) =>
              o({
                cat: e.target.value,
              })
            }
            options={CATEGORIES.map((e) => [e.key, e.label])}
          />
        </Field>
        <Field
          label="Brand"
          hint={
            i.brand
              ? `Brand code ${brandCode(i.brand, {
                  ...BRAND_CODES,
                  ...S.settings.brandCodes,
                })}`
              : 'First 3 letters, editable in the Brand codes tab'
          }
        >
          <Input
            value={i.brand}
            onChange={(e) =>
              o({
                brand: e.target.value,
              })
            }
            placeholder="Daikin"
          />
        </Field>
        <Field label="Model / spec" className="sm:col-span-2">
          <Input
            value={i.model}
            onChange={(e) =>
              o({
                model: e.target.value,
              })
            }
            placeholder={c.hint}
          />
        </Field>
        <Field label="SKU" className="sm:col-span-2" hint={s ? `Suggested: ${s}` : ''}>
          <Input
            value={i.sku}
            onChange={(e) =>
              o({
                sku: e.target.value,
              })
            }
            placeholder={s}
            className="font-mono text-[15px]"
          />
        </Field>
        <Hint className="sm:col-span-2">Prices are on the page Prices. A new item is in that list at once.</Hint>
      </div>
    </Modal>
  );
}
function ItemImport({ onClose }) {
  let { act } = useStore();
  let [n, r] = useState(
    'sku,category,brand,model,hsn\nacdaik2/3,AC,Daikin,2 ton 3 star,8415\nphapl14-128,iPhone,Apple,iPhone 14 128GB,8517'
  );
  let i = n
    .trim()
    .split('\n')
    .slice(1)
    .map((e) => {
      let [t, n, r, i, a] = e.split(',').map((e) => (e || '').trim());
      return {
        sku: t,
        cat: n,
        brand: r,
        model: i,
        hsn: a,
      };
    });
  let a = null;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Import old SKU codes"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={UploadIcon}
            onClick={() =>
              act(
                (e) => {
                  a = importItems(e, i);
                },
                {
                  action: 'Imported SKUs',
                  detail: `${i.length} rows`,
                },
                'Imported — existing SKUs were kept as they are'
              ) && onClose()
            }
          >
            {'Import '}
            {i.length}
            {' rows'}
          </Button>
        </>
      }
    >
      <Field
        label="Paste CSV (sku, category, brand, model, hsn)"
        hint="Old codes stay exactly as typed and keep working in search. A SKU that already exists is skipped, never overwritten."
      >
        <Textarea
          value={n}
          onChange={(e) => r(e.target.value)}
          className="min-h-[160px] font-mono text-[12px]"
        />
      </Field>
      {a && null}
    </Sheet>
  );
}
function BrandCodes() {
  let { S, act, user } = useStore();
  let r = [...new Set(S.items.map((e) => e.brand))].sort();
  let i = {
    ...BRAND_CODES,
    ...S.settings.brandCodes,
  };
  let [a, o] = useState(null);
  return (
    <Card
      title="Brand codes"
      sub="Default = first 3 letters of the brand. Change once here; new SKUs use it (old SKUs never change)."
    >
      <DataTable
            exportName="brand-codes"
        dense
        rows={r.map((t) => ({
          id: t,
          b: t,
          code: brandCode(t, i),
          custom: !!S.settings.brandCodes?.[t],
        }))}
        columns={[
          {
            key: 'b',
            label: 'Brand',
            mobile: 'title',
            render: (e) => <b>{e.b}</b>,
          },
          {
            key: 'c',
            label: 'Code',
            mobile: 'amount',
            render: (e) => <span className="font-mono font-bold">{e.code}</span>,
          },
          {
            key: 'k',
            label: '',
            mobile: 'badge',
            render: (e) => (e.custom ? <Badge tone="accent">Edited</Badge> : <Badge>Default</Badge>),
          },
          {
            key: 'e',
            label: '',
            render: (e) =>
              can(user, 'items', 'full') && (
                <Button size="sm" variant="ghost" icon={PencilIcon} onClick={() => o(e)}>
                  Change
                </Button>
              ),
          },
        ]}
      />
      {a && (
        <Sheet
          open
          onClose={() => o(null)}
          title={`Brand code · ${a.b}`}
          footer={
            <>
              <Button variant="secondary" onClick={() => o(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  act(
                    (e) => setBrandCode(e, a.b, a.code),
                    {
                      action: 'Changed brand code',
                      detail: `${a.b} → ${a.code}`,
                    },
                    'Brand code saved'
                  ) && o(null)
                }
              >
                Save
              </Button>
            </>
          }
        >
          <Field label="Code (1–5 letters)">
            <Input
              value={a.code}
              onChange={(e) =>
                o({
                  ...a,
                  code: e.target.value.toUpperCase().slice(0, 5),
                })
              }
              className="font-mono"
              autoFocus
            />
          </Field>
        </Sheet>
      )}
    </Card>
  );
}
export function ItemsPage() {
  let { S, c: t, user, act } = useStore();
  let [removing, setRemoving] = useState(null);
  let [r, i] = useState('');
  let [a, o] = useState('');
  let [s, c] = useState(undefined);
  let [l, u] = useState(false);
  let [d, f] = useState('items');
  let p = can(user, 'items', 'full');
  let m = (t) =>
    S.units.filter((e) => e.item === t && (e.status === 'in_stock' || e.status === 'at_dealer')).length;
  let h = (t) => S.units.filter((e) => e.item === t && e.status === 'sold').length;
  let gone = S.items.filter((e) => e.deleted);
  let g = S.items
    .filter((e) => (d === 'deleted' ? e.deleted : !e.deleted) && (!a || e.cat === a) && textMatch(r, [e.sku, e.brand, e.model, e.cat, e.hsn]))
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
                  ['SKU', 'Category', 'Brand', 'Model', 'HSN', 'GST %', 'In stock', 'Sold', 'Imported code'],
                  ...g.map((e) => [
                    e.sku,
                    e.cat,
                    e.brand,
                    e.model,
                    e.hsn,
                    e.gst,
                    m(e.id),
                    h(e.id),
                    e.legacy ? 'yes' : '',
                  ]),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Excel, all details
            </Button>
            {p && (
              <>
                <Button variant="secondary" icon={UploadIcon} onClick={() => u(true)}>
                  Import old SKUs
                </Button>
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
        <BrandCodes />
      ) : (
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
              hide={seesCost(user) ? [] : ['lr']}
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
                      {e.legacy && <Badge tone="muted">old code</Badge>}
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
                    let v = pricesFor(S, { item: e.id }).retail;
                    return v ? inr(v) : '—';
                  },
                },
                {
                  key: 'x',
                  label: '',
                  render: (e) =>
                    isAdmin(user) && (
                      <span className="flex justify-end" onClick={(x) => x.stopPropagation()}>
                        {e.deleted ? (
                          <Button size="sm" variant="secondary" onClick={() => act((n) => restoreRecord(n, { collection: 'items', id: e.id }), { action: 'Restored item', ref: e.sku }, 'Item restored')}>
                            Restore
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" className="text-neg" onClick={() => setRemoving(e)}>
                            Delete
                          </Button>
                        )}
                      </span>
                    ),
                },
              ]}
              footMobile={`${g.length} items`}
            />
            <Hint>
              Examples: AcLOY1/3 (AC · Lloyd · 1 ton 3 star), AcDAI1.5/3, TV43s25m2, FRLG650, PHAPL15-128,
              LPAPLM5. SKUs are unique (capital/small letters count as the same).
            </Hint>
          </div>
        </Card>
      )}
      {s !== undefined && <ItemForm item={s} onClose={() => c(undefined)} />}
      <PromptDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete ${removing?.sku}?`}
        label="Reason"
        okText="Delete"
        tone="danger"
        hint="Not possible while units of this item are in stock. It can be restored."
        onOk={(reason) => act((n) => deleteRecord(n, { collection: 'items', id: removing.id, reason }, user), { action: 'Deleted item', ref: removing.sku, detail: reason }, 'Item deleted') && setRemoving(null)}
      />
      {l && <ItemImport onClose={() => u(false)} />}
    </>
  );
}
