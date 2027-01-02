// Items on hold for a proforma. Nothing here changes the books: a hold is worked out from the open proformas.
//   A line with a serial number holds that unit. A line with only a SKU holds as many units of the SKU as it still needs,
//   the oldest first; any other unit of the SKU can still be sold as long as enough are left.
import { itemNo } from './names.js';
import { TODAY, byNo } from './format.js';

const byId = (list, id) => (list || []).find((x) => x.id === id);

/** How many pieces of a line are not billed yet. Older proformas have one unit per line and no quantity. */
export const openQty = (p, l) => (p.status === 'converted' || p.status === 'cancelled' ? 0 : Math.max(0, (l.unit ? 1 : +l.qty || 1) - (l.used || []).length - (+l.off || 0)));
/** 'draft' | 'sent' | 'part' | 'converted' | 'cancelled' | 'expired' | 'released' */
export function pfState(p, today = TODAY) {
  if (p.deleted || p.status === 'cancelled') return 'cancelled';
  if (p.status === 'converted') return 'converted';
  if (p.validUntil && p.validUntil < today) return 'expired';
  if (p.released) return 'released';
  return p.invoices?.length ? 'part' : p.status === 'sent' ? 'sent' : 'draft';
}
export const holdsNow = (p, today = TODAY) => ['draft', 'sent', 'part'].includes(pfState(p, today));

/**
 * → { byUnit: Map(unit id → proforma id), exact: Set(unit ids named on a proforma), soft: Map(item id → pieces held by SKU only),
 *     short: Map(`${proforma}|${line}` → pieces we do not have) }
 */
export function holds(state, today = TODAY) {
  const byUnit = new Map();
  const exact = new Set();
  const soft = new Map();
  const short = new Map();
  const open = (state.proformas || []).filter((p) => holdsNow(p, today)).sort((a, b) => String(a.enteredAt || a.date).localeCompare(String(b.enteredAt || b.date)) || byNo(a.id, b.id));
  if (!open.length) return { byUnit, exact, soft, short };
  const units = new Map((state.units || []).map((u) => [u.id, u]));
  const here = (u) => u && ['in_stock', 'at_dealer'].includes(u.status);
  for (const p of open)
    for (const l of p.lines || []) {
      if (!l.unit || !openQty(p, l)) continue;
      if (here(units.get(l.unit)) && !byUnit.has(l.unit)) {
        byUnit.set(l.unit, p.id);
        exact.add(l.unit);
      } else short.set(`${p.id}|${l.key || l.unit}`, 1);
    }
  const bought = new Map((state.purchases || []).map((p) => [p.id, p.date]));
  const free = new Map();
  for (const u of state.units || []) if (u.status === 'in_stock' && !byUnit.has(u.id) && u.item) (free.get(u.item) || free.set(u.item, []).get(u.item)).push(u);
  for (const list of free.values()) list.sort((a, b) => String(bought.get(a.pb) || '').localeCompare(String(bought.get(b.pb) || '')) || byNo(a.id, b.id));
  for (const p of open)
    for (const l of p.lines || []) {
      if (l.unit) continue;
      const need = openQty(p, l);
      const got = (free.get(l.item) || []).splice(0, need);
      got.forEach((u) => byUnit.set(u.id, p.id));
      if (got.length) soft.set(l.item, (soft.get(l.item) || 0) + got.length);
      if (got.length < need) short.set(`${p.id}|${l.key}`, need - got.length);
    }
  return { byUnit, exact, soft, short };
}

/**
 * May these units go out now? '' or what is wrong. `own`: the proforma that is being billed, its hold does not count.
 */
export function holdProblem(state, unitIds, own = '', today = TODAY) {
  const others = { ...state, proformas: (state.proformas || []).filter((p) => p.id !== own) };
  const h = holds(others, today);
  if (!h.byUnit.size) return '';
  const name = (u) => [itemNo(state, u), u.noSerial ? '' : u.serial].filter(Boolean).join(' · ') || u.id;
  const who = (pf) => `${pf} (${byId(state.contacts, byId(state.proformas, pf)?.contact)?.name || 'customer'})`;
  const going = unitIds.map((id) => byId(state.units, id)).filter(Boolean);
  const named = going.find((u) => h.exact.has(u.id));
  if (named) return `${name(named)} is on hold for ${who(h.byUnit.get(named.id))}. Release the hold first`;
  // by SKU only: another unit may be taken as long as enough stay for the proformas
  for (const [item, held] of h.soft) {
    const taken = going.filter((u) => u.item === item && u.status === 'in_stock').length;
    if (!taken) continue;
    const left = (state.units || []).filter((u) => u.item === item && u.status === 'in_stock' && !h.exact.has(u.id)).length - taken;
    if (left < held) {
      const u = going.find((x) => x.item === item);
      return `${u.brand} ${u.model}: ${held} on hold for ${who([...h.byUnit].find(([id]) => byId(state.units, id)?.item === item && !h.exact.has(id))[1])}, only ${left} would be left. Release the hold first`;
    }
  }
  return '';
}
