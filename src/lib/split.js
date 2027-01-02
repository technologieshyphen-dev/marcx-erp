// "He paid": how the money of a dealer is shared over his open bills and the items on them, and the rest that is given as a
// discount. The form shows it while typing, and the same numbers are saved.
const r2 = (v) => Math.round((+v || 0) * 100) / 100;
/** The lines ticked by hand come first, in the order they were ticked; the rest stays as it is (oldest first). */
const rank = (l, first) => (first.includes(l.key) ? first.indexOf(l.key) : first.length);
export const NEW_SPLIT = { how: 'auto', one: '', first: [], off: [], own: {} };
const typed = (own, key) => own[key] !== undefined && own[key] !== '';
const billOf = (l) => l.group || l.key;

/**
 * lines: open items of the dealer, the oldest bill first, in the order of the bill (engine.payLines).
 *        `group`: the bill a line belongs to (without it the line is a whole bill)
 * how:   'auto' = oldest first · 'one' = one bill only · 'item' = one item only; `one` is that bill or line
 * first: these lines are filled before the others (ticked by hand)
 * off:   lines taken out by hand · own: { line: amount } typed by hand · the other lines take what is left
 * close: the rest is a discount and the bill is closed · closeOn: the item that gets it (empty: the last one of the split)
 * zero:  a bill may be closed without any money ("Discount / short paid")
 * → { parts: [{ key, line, amount, after }], manual, advance, over, wrong: { line: text }, rest, choices, discount }
 */
export function shareOut(lines, money, { how = 'auto', one = '', first = [], off = [], own = {}, close = false, closeOn = '', zero = false } = {}) {
  const amount = Math.max(0, r2(money));
  const wrong = {};
  const only = how === 'one' ? lines.filter((l) => billOf(l) === one || l.key === one) : how === 'item' ? lines.filter((l) => l.key === one) : null;
  const on = only || lines.filter((l) => (l.due > 0.5 || typed(own, l.key)) && !off.includes(l.key)).sort((a, b) => rank(a, first) - rank(b, first));
  const byHand = !only && on.some((l) => typed(own, l.key));
  const parts = on.map((line) => ({ key: line.key, line, amount: byHand && typed(own, line.key) ? r2(own[line.key]) : 0 }));
  for (const p of parts) if (p.amount > p.line.due + 0.5) wrong[p.key] = 'More than what is due on it';
  let left = r2(amount - parts.reduce((a, p) => a + p.amount, 0));
  const free = parts.filter((p) => !byHand || !typed(own, p.key));
  // a part that is on hold (the dealer disputes it) is filled last
  for (const room of [(p) => p.line.due - (p.line.hold || 0), (p) => p.line.due])
    for (const p of free) {
      const take = r2(Math.min(left, Math.max(0, room(p) - p.amount)));
      if (take <= 0) continue;
      p.amount = r2(p.amount + take);
      left = r2(left - take);
    }
  const given = r2(parts.reduce((a, p) => a + p.amount, 0));
  const over = r2(Math.max(0, given - amount));

  // Closing with a discount: nothing stays open on the bills the money went to (with "one item": on that item).
  const open = (p) => r2(p.line.due - p.amount);
  const closes = (l) => (how === 'item' ? l.key : billOf(l));
  const inside = parts.filter((p) => p.amount > 0 || (zero && (only || !amount)));
  const touched = new Set(inside.map((p) => closes(p.line)));
  const all = lines.filter((l) => touched.has(closes(l)) && (l.due > 0.5 || typed(own, l.key))).map((line) => parts.find((p) => p.key === line.key) || { key: line.key, line, amount: 0 });
  const short = all.filter((p) => open(p) > 0.5);
  const rest = r2(short.reduce((a, p) => a + open(p), 0));
  const choice = (p, cut, whole) => ({ key: whole ? `bill:${billOf(p.line)}` : p.key, group: billOf(p.line), doc: p.line.doc, unit: whole ? '' : p.line.unit || '', bill: p.line.bill, name: whole ? p.line.bill : p.line.name || p.line.bill, amount: cut });
  let choices = [];
  if (!over && !Object.keys(wrong).length && short.length && short.every((p) => p.line.kind === 'bill')) {
    const bills = [...new Set(short.map((p) => closes(p.line)))];
    if (byHand)
      // the amounts stay as they were typed; each bill is closed for itself
      choices = bills.map((b) => short.filter((p) => closes(p.line) === b)).map((list) => choice(list[0], r2(list.reduce((a, p) => a + open(p), 0)), list.length > 1));
    else {
      choices = all.filter((p) => p.line.kind === 'bill' && p.line.due >= rest - 0.5 && (p.line.total ?? p.line.due) > rest + 0.5).map((p) => choice(p, rest));
      // no single item can carry it: the price of the whole bill is cut
      if (!choices.length && bills.length === 1) choices = [choice(short[0], rest, short.length > 1)];
    }
  }
  const pick = choices.find((x) => x.key === closeOn) || choices.at(-1) || null;
  if (pick && close) {
    const p = all.find((x) => x.key === pick.key);
    if (p && !byHand && !(short.length === 1 && short[0] === p)) {
      // the discount goes to another item: the money moves, the sum stays
      for (const x of all) if (x !== p) x.amount = x.line.due;
      p.amount = r2(p.line.due - rest);
      for (const x of all) if (!parts.includes(x)) parts.push(x);
    }
  }
  const closed = (p) => close && pick && (pick.key === p.key || (pick.key.startsWith('bill:') && pick.group === billOf(p.line)));
  return {
    parts: parts.map((p) => ({ ...p, after: closed(p) ? 0 : r2(Math.max(0, p.line.due - p.amount)) })),
    manual: Object.fromEntries(parts.filter((p) => p.amount > 0).map((p) => [p.key, p.amount])),
    advance: r2(Math.max(0, amount - given)),
    over,
    wrong,
    rest,
    choices: choices.map(({ key, bill, name }) => ({ key, bill, name })),
    discount: pick && { key: pick.key, doc: pick.doc, ...(pick.unit ? { item: pick.unit } : {}), bill: pick.bill, name: pick.name, amount: pick.amount },
  };
}
