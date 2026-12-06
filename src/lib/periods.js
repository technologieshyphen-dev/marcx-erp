export const DEFAULT_PERIOD_RULES = [
  {
    from: '2026-12-06',
    startDay: 6,
  },
];
const pad2 = (e) => String(e).padStart(2, '0');
const ymOf = (e) => e.slice(0, 7);
const dayOf = (e) => +e.slice(8, 10);
export const shiftPeriod = (e, t) => {
  let n = +e.slice(0, 4);
  let r = e.slice(5, 7) - 1 + t;
  n += Math.floor(r / 12);
  r = ((r % 12) + 12) % 12;
  return `${n}-${pad2(r + 1)}`;
};
const addDaysUTC = (e, t) =>
  new Date(Date.UTC(+e.slice(0, 4), e.slice(5, 7) - 1, +e.slice(8, 10) + t)).toISOString().slice(0, 10);
export function validPeriodRules(e = DEFAULT_PERIOD_RULES) {
  return (e || [])
    .filter(
      (e) =>
        e &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.from) &&
        Number.isInteger(+e.startDay) &&
        +e.startDay >= 1 &&
        +e.startDay <= 28
    )
    .map((e) => ({
      from: e.from,
      startDay: +e.startDay,
    }))
    .sort((e, t) => e.from.localeCompare(t.from));
}
const ruleFirstPeriod = (e) => (dayOf(e.from) >= e.startDay ? ymOf(e.from) : shiftPeriod(ymOf(e.from), -1));
export function periodOf(e, t = DEFAULT_PERIOD_RULES) {
  if (!e || !/^\d{4}-\d{2}-\d{2}/.test(e)) {
    return '';
  }
  e = e.slice(0, 10);
  let n = validPeriodRules(t);
  let r = -1;
  for (let t = 0; t < n.length; t++) {
    if (n[t].from <= e) {
      r = t;
    }
  }
  let i =
    r >= 0
      ? n[r]
      : {
          startDay: 1,
        };
  let a = dayOf(e) >= i.startDay ? ymOf(e) : shiftPeriod(ymOf(e), -1);
  let o = n[r + 1];
  if (o) {
    let e = ruleFirstPeriod(o);
    if (a >= e) {
      a = shiftPeriod(e, -1);
    }
  }
  return a;
}
export const periodOfRecord = (e, t, n = 'date') =>
  e?.periodOverride ? e.periodOverride : periodOf(e?.[n], t);
function periodStart(e, t = DEFAULT_PERIOD_RULES) {
  let n = validPeriodRules(t);
  let r = null;
  for (let t of n) {
    if (ruleFirstPeriod(t) <= e) {
      r = t;
    }
  }
  if (!r) {
    return `${e}-01`;
  }
  let i = `${e}-${pad2(r.startDay)}`;
  return i < r.from ? r.from : i;
}
const periodEnd = (e, t = DEFAULT_PERIOD_RULES) => addDaysUTC(periodStart(shiftPeriod(e, 1), t), -1);
export const periodRange = (e, t) => ({
  key: e,
  start: periodStart(e, t),
  end: periodEnd(e, t),
});
export const periodDays = (e, t) => {
  let { start, end } = periodRange(e, t);
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000 /* 864e5 */) + 1;
};
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTHS_SHORT = MONTHS.map((e) => e.slice(0, 3));
export const periodName = (e) => (e ? `${MONTHS[e.slice(5, 7) - 1]} ${e.slice(0, 4)}` : '');
export const periodShort = (e) => (e ? `${MONTHS_SHORT[e.slice(5, 7) - 1]} ${e.slice(0, 4)}` : '');
export const monthShort = (e) => (e ? MONTHS_SHORT[e.slice(5, 7) - 1] : '');
const dayMonth = (e) =>
  `${+e.slice(8, 10)} ${MONTHS_SHORT[e.slice(5, 7) - 1]}${e.slice(0, 4) === '' ? '' : ` ${e.slice(0, 4)}`}`;
export const periodLabelLong = (e, t) => {
  let n = periodRange(e, t);
  return `${periodName(e)} · ${dayMonth(n.start)} – ${dayMonth(n.end)}`;
};
export const periodSpan = (e, t) => {
  let n = periodRange(e, t);
  return `${dayMonth(n.start)} – ${dayMonth(n.end)}`;
};
export function periodsBetween(e, t, n = DEFAULT_PERIOD_RULES) {
  let r = [];
  let i = periodOf(e, n);
  let a = periodOf(t, n);
  while (i && i <= a) {
    r.push(i);
    i = shiftPeriod(i, 1);
  }
  return r;
}
export function validatePeriodRule(e, t, n) {
  return /^\d{4}-\d{2}-\d{2}$/.test(e.from || '')
    ? Number.isInteger(+e.startDay) && +e.startDay >= 1 && +e.startDay <= 28
      ? e.from < n
        ? 'A new rule can start today or later — past periods are never re-grouped'
        : validPeriodRules(t).some((t) => t.from >= e.from)
          ? 'A later rule already exists'
          : ''
      : 'Start day must be between 1 and 28'
    : 'Choose the date the new rule starts';
}
