// "He paid": how the money of a dealer is shared over his open bills, and the rest that is given as a discount.
// The form shows it while typing, and the same numbers are saved.
const r2 = (v) => Math.round((+v || 0) * 100) / 100;
/** The lines ticked by hand come first, in the order they were ticked; the rest stays as it is (oldest first). */
const rank = (l, first) => (first.includes(l.key) ? first.indexOf(l.key) : first.length);
export const NEW_SPLIT = { how: 'auto', one: '', first: [], off: [], own: {} };
const typed = (own, key) => own[key] !== undefined && own[key] !== '';

/**
 * lines: open lines of the dealer, the oldest first (engine.dealerLines)
 * how:   'auto' = oldest first · 'one' = everything on the line `one`
 * first: these lines are filled before the others (ticked by hand, or the bill the form was opened from)
 * off:   lines taken out by hand · own: { line: amount } typed by hand · the other lines take what is left
 * close: the rest of one bill is a discount · closeOn: which bill (empty: the newest one in the split)
 * zero:  a bill may be closed without any money ("Discount / short paid")
 * → { parts: [{ key, line, amount, after }], manual, advance, over, wrong: { line: text }, rest, choices, discount }
 */
export function shareOut(lines, money, { how = 'auto', one = '', first = [], off = [], own = {}, close = false, closeOn = '', zero = false } = {}) {
  const amount = Math.max(0, r2(money));
  const wrong = {};
  let parts;
  if (how === 'one') {
    const line = lines.find((l) => l.key === one);
    parts = line ? [{ key: line.key, line, amount: r2(Math.min(amount, line.due)) }] : [];
  } else {
    const on = lines.filter((l) => (l.due > 0.5 || typed(own, l.key)) && !off.includes(l.key)).sort((a, b) => rank(a, first) - rank(b, first));
    parts = on.map((line) => ({ key: line.key, line, amount: typed(own, line.key) ? r2(own[line.key]) : 0 }));
    for (const p of parts) if (p.amount > p.line.due + 0.5) wrong[p.key] = 'More than what is due on it';
    let left = r2(amount - parts.reduce((a, p) => a + p.amount, 0));
    const free = parts.filter((p) => !typed(own, p.key));
    // a part that is on hold (the dealer disputes it) is filled last
    for (const room of [(p) => p.line.due - (p.line.hold || 0), (p) => p.line.due])
      for (const p of free) {
        const take = r2(Math.min(left, Math.max(0, room(p) - p.amount)));
        if (take <= 0) continue;
        p.amount = r2(p.amount + take);
        left = r2(left - take);
      }
  }
  const given = r2(parts.reduce((a, p) => a + p.amount, 0));
  const over = r2(Math.max(0, given - amount));

  // What is still open on the lines that got money, and who of them may be closed with a discount.
  const open = (p) => r2(p.line.due - p.amount);
  const inside = parts.filter((p) => p.amount > 0 || (how === 'one' && zero));
  const short = inside.filter((p) => open(p) > 0.5);
  const byHand = how !== 'one' && parts.some((p) => typed(own, p.key));
  const rest = r2(short.reduce((a, p) => a + open(p), 0));
  let choices = [];
  if (!over && !Object.keys(wrong).length && short.length && short.every((p) => p.line.kind === 'bill'))
    choices = byHand || how === 'one' ? short : inside.filter((p) => p.line.kind === 'bill' && p.line.due > rest + 0.5);
  const pick = choices.find((p) => p.key === closeOn) || [...choices].sort((a, b) => String(a.line.date).localeCompare(String(b.line.date))).at(-1);
  let discount = null;
  if (pick) {
    const cut = byHand || how === 'one' ? open(pick) : rest;
    if (close && !short.includes(pick)) {
      // another bill of the split is closed: the money moves, the sum stays
      short.forEach((p) => (p.amount = p.line.due));
      pick.amount = r2(pick.line.due - cut);
    }
    discount = { key: pick.key, doc: pick.line.doc, bill: pick.line.bill, amount: cut };
  }
  return {
    parts: parts.map((p) => ({ ...p, after: r2(Math.max(0, p.line.due - p.amount - (close && discount?.key === p.key ? discount.amount : 0))) })),
    manual: Object.fromEntries(parts.filter((p) => p.amount > 0).map((p) => [p.key, p.amount])),
    advance: r2(Math.max(0, amount - given)),
    over,
    wrong,
    rest,
    choices: choices.map((p) => ({ key: p.key, bill: p.line.bill })),
    discount,
  };
}
