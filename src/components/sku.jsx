// The short SKUs on the screen: the box that suggests and checks a SKU, the codes of the brands, and "SKUs to fix".
import { ArrowRightIcon, CheckIcon, PencilIcon, PlusIcon, TagsIcon } from 'lucide-react';
import { useState } from 'react';
import { setBrandCode } from '../lib/actions.js';
import { categoryOf } from '../lib/catalog.js';
import { CODE, SKU_KINDS, SKU_MAX, brandList, changeSkus, findBySku, findItem, planProblems, skuPlan, skuProblem, suggestSku } from '../lib/sku.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Card, Field, Input, Sheet, cx } from './ui.jsx';

/** What the app says about the SKU of a form { cat, brand, model, sku, id }: → { sku, auto, need, bad, twin, ok } */
export function skuState(S, t) {
  const own = S.settings.brandCodes;
  const was = t.id ? S.items.find((i) => i.id === t.id) : null;
  const s = suggestSku(t, own, S.items);
  const typed = String(t.sku || '').trim();
  const auto = s.need ? '' : s.sku;
  const sku = typed || auto;
  const kept = !!was && typed.toLowerCase() === String(was.sku).toLowerCase();
  const bad = typed && !kept ? skuProblem(typed, t, own) : '';
  const others = S.items.filter((i) => i.id !== t.id);
  const twin = sku ? (was ? findBySku(others, sku) : findItem(S.items, { ...t, sku }, own)) : undefined;
  return { sku, auto, need: s.need, bad, twin, ok: !!sku && !bad && !twin };
}

export function SkuField({ t, onChange, label = 'SKU', className }) {
  const { S } = useStore();
  const x = skuState(S, t);
  const kind = SKU_KINDS[t.cat];
  const named = String(t.brand || '').trim() && String(t.model || '').trim();
  return (
    <Field
      label={label}
      className={className}
      error={x.twin ? `${x.sku} is ${x.twin.brand} ${x.twin.model} already${x.twin.deleted ? ' (deleted)' : ''}` : x.bad}
      hint={x.auto && String(t.sku || '').trim() && x.auto !== String(t.sku).trim() ? `Suggested: ${x.auto}` : !x.auto && named && !String(t.sku || '').trim() ? `Write ${x.need} in the model, then the SKU is made by itself` : kind ? `${kind.pattern}, like ${kind.example}` : ''}
    >
      <Input value={t.sku || ''} maxLength={SKU_MAX} onChange={(e) => onChange(e.target.value.toUpperCase().replace(/\s+/g, '-'))} placeholder={x.auto || 'Fills by itself'} autoCapitalize="characters" className="font-mono text-[15px]" />
    </Field>
  );
}

/** The code of each brand. New SKUs use them; the ones that are there do not change. */
export function BrandCodesCard() {
  const { S, act, user } = useStore();
  const admin = ['owner', 'admin'].includes(user.role);
  const [edit, setEdit] = useState(null);
  const list = brandList(S.settings.brandCodes, S.items);
  const save = async () => await act((s) => setBrandCode(s, edit.brand, edit.code), { action: 'Changed brand code', detail: `${edit.brand} → ${edit.code}` }, 'Brand code saved', { ask: { title: `Use ${edit.code} for ${edit.brand}?`, text: 'For new SKUs. SKUs that are there already stay as they are.', money: false, effect: false, yes: 'Yes, save' } }) && setEdit(null);
  return (
    <Card
      id="sku"
      title="SKU: codes of the brands"
      icon={TagsIcon}
      sub="Every SKU is short: brand and model, for example DAI-1.5/3. The category stands in it only when a brand has more than one kind of item (always for LG and Apple)"
      actions={
        admin && (
          <Button size="sm" icon={PlusIcon} onClick={() => setEdit({ brand: '', code: '', fresh: true })}>
            Add brand
          </Button>
        )
      }
    >
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {list.map((b) => (
          <li key={b.brand}>
            <button type="button" disabled={!admin} onClick={() => setEdit({ brand: b.brand, code: b.code })} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-3 py-1.5 text-left enabled:hover:border-brand/50">
              <b className="font-mono text-[14px]">{b.code}</b>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{b.brand}</span>
              {admin && <PencilIcon className="h-3.5 w-3.5 shrink-0 text-muted" />}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[440px] text-[13px]">
          <thead>
            <tr className="bg-surface2 text-left text-muted">
              <th className="px-3 py-2 font-semibold">Category</th>
              <th className="px-3 py-2 font-semibold">Model and variant</th>
              <th className="px-3 py-2 font-semibold">Example</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(SKU_KINDS).map(([k, x]) => (
              <tr key={k} className="border-t border-line">
                <td className="px-3 py-2">
                  <b className="font-mono">{x.code}</b> {categoryOf(k).label}
                </td>
                <td className="px-3 py-2 text-muted">{x.pattern}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono">{x.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Sheet
          open
          onClose={() => setEdit(null)}
          title={edit.fresh ? 'New brand' : `Code of ${edit.brand}`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button disabled={!edit.brand.trim() || !CODE.test(edit.code)} onClick={save}>
                Save
              </Button>
            </>
          }
        >
          <div className="grid gap-3">
            {edit.fresh && (
              <Field label="Brand" required>
                <Input value={edit.brand} autoFocus onChange={(e) => setEdit({ ...edit, brand: e.target.value })} placeholder="Bosch" />
              </Field>
            )}
            <Field label="Code, 2 to 5 letters" required hint="For new SKUs. SKUs that are there already stay as they are">
              <Input value={edit.code} autoFocus={!edit.fresh} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) })} className="font-mono" placeholder="BOS" />
            </Field>
          </div>
        </Sheet>
      )}
    </Card>
  );
}

/** SKUs that could not get the short style by themselves (tvS25m2: the size is not known). */
export function SkuChangeCard() {
  const { S, act, user } = useStore();
  const [typed, setTyped] = useState({});
  const [off, setOff] = useState({});
  const plan = skuPlan(S);
  if (user.role !== 'owner' || !plan.length) return null;
  const rows = plan.map((r) => ({ ...r, sku: typed[r.id] ?? r.next }));
  const chosen = rows.filter((r) => !off[r.id] && r.sku && !r.sku.includes('??'));
  const wrong = planProblems(S, chosen.map(({ id, sku }) => ({ id, sku })));
  const ready = chosen.filter((r) => !wrong[r.id]);
  const open = rows.filter((r) => !off[r.id] && (!r.sku || r.sku.includes('??')));
  const save = async () => {
    let done = [];
    const ok = await act(
      (s) => (done = changeSkus(s, ready.map(({ id, sku }) => ({ id, sku })))),
      { action: 'Changed SKUs', ref: `${ready.length} items`, detail: ready.map((r) => `${r.old} → ${r.sku}`).join(' · ') },
      `${ready.length} SKUs changed. The old codes are still found in the search`,
      {
        undo: false,
        ask: {
          title: `Change ${ready.length} SKU${ready.length === 1 ? '' : 's'} now?`,
          lines: ready.map((r) => [r.old, r.sku]),
          text: 'Only the SKU and the spelling of the name change, everywhere at once. No bill number, date, amount, payment, stock count or serial number changes. The old codes are still found in the search.',
          warn: open.length ? `${open.map((r) => r.old).join(', ')} stay${open.length === 1 ? 's' : ''} as it is: ${open.map((r) => r.need || 'the new SKU').join(', ')} is missing.` : '',
          word: 'CHANGE',
          backup: 'Change SKUs',
          yes: 'Yes, change them',
        },
      }
    );
    if (ok && done.length) setTyped({});
  };
  return (
    <Card title={`SKUs to fix (${plan.length})`} icon={TagsIcon} sub="Something is missing in these codes. Fill it in and press the button. Bills, stock and history stay with the item, and the old code is still found for 90 days">
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {rows.map((r) => {
          const gap = !r.sku || r.sku.includes('??');
          const bad = !off[r.id] && !gap ? wrong[r.id] : '';
          return (
            <li key={r.id} className={cx('grid grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-3.5 py-3 sm:grid-cols-[28px_minmax(0,1fr)_20px_minmax(0,300px)]', off[r.id] && 'opacity-50')}>
              <input type="checkbox" className="h-6 w-6" aria-label={`Change ${r.old}`} checked={!off[r.id]} onChange={(e) => setOff({ ...off, [r.id]: !e.target.checked })} />
              <span className="min-w-0">
                <b className="font-mono text-[13.5px]">{r.old}</b>
                <span className="block truncate text-[12.5px] text-muted">{r.name}</span>
              </span>
              <ArrowRightIcon className="hidden h-4 w-4 text-muted sm:block" />
              <span className="col-start-2 min-w-0 sm:col-start-auto">
                <Input aria-label={`New SKU of ${r.old}`} value={r.sku} disabled={!!off[r.id]} maxLength={SKU_MAX} onChange={(e) => setTyped({ ...typed, [r.id]: e.target.value.toUpperCase().replace(/\s+/g, '-') })} className={cx('font-mono text-[14px]', (bad || (gap && !off[r.id])) && '!border-warn')} />
                {gap && !off[r.id] && <span className="mt-1 block text-[12px] font-semibold text-warn">Type {r.need || 'the SKU'}{r.sku.includes('??') ? ' in place of ??' : ''}</span>}
                {bad && <span className="mt-1 block text-[12px] font-semibold text-neg">{bad}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button icon={CheckIcon} disabled={!ready.length || Object.keys(wrong).length > 0} onClick={save}>
          Change {ready.length} SKU{ready.length === 1 ? '' : 's'}
        </Button>
        {open.length > 0 && <Badge tone="warn">{open.length} still open, they stay as they are</Badge>}
      </div>
    </Card>
  );
}
