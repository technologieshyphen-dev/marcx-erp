// Attendance the staff mark themselves (server time), holidays, leave types and requests, and what of it is taken off the salary.
//   attendance: { id: 'AT-<staff>-<date>', staff, date, in: '10:12', out: '18:05', auto, mark, history }
//   leaves:     { …, type, days, status: 'asked' | 'ok' | 'rejected' | 'withdrawn' }   (older records have no status: ok)
import { TODAY, indiaTime, uid } from './format.js';
import { DEFAULT_PERIOD_RULES, periodOf, periodRange } from './periods.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const OFF = { Sunday: 0, Monday: 1, Friday: 5, Saturday: 6 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Office times. `countFrom`: from this day on, absent days and late half days are taken off the salary (empty = not yet). */
export const ATTENDANCE_DEFAULTS = { start: '10:00', grace: '11:00', close: '18:00', countFrom: '' };
export const officeTimes = (settings) => ({ ...ATTENDANCE_DEFAULTS, ...(settings?.attendance || {}) });
/** days: how many a year (empty = no yearly count; then the monthly rule "paid leave days per month" is used). */
export const LEAVE_TYPE_DEFAULTS = [
  { id: 'Casual', name: 'Casual leave', paid: true, days: '' },
  { id: 'Sick', name: 'Sick leave', paid: true, days: '' },
  { id: 'Unpaid', name: 'Unpaid leave', paid: false, days: '' },
];
export const leaveTypes = (settings) => (settings?.leaveTypes?.length ? settings.leaveTypes : LEAVE_TYPE_DEFAULTS);
export const leaveOk = (l) => !l.status || l.status === 'ok';

/** Public holidays of Kerala, as notified by the Government of Kerala (G.O. (P) No. 22/2026/GAD, 1 October 2026). moon: can move by a day. */
export const KERALA_HOLIDAYS = {
  2027: [
    ['2027-01-02', 'Mannam Jayanthi'], ['2027-01-26', 'Republic Day'], ['2027-03-06', 'Maha Sivarathri'], ['2027-03-10', 'Id-ul-Fitr (Ramzan)', 'moon'], ['2027-03-25', 'Maundy Thursday'], ['2027-03-26', 'Good Friday'], ['2027-03-28', 'Easter'],
    ['2027-04-14', 'Dr. B.R. Ambedkar Jayanthi'], ['2027-04-15', 'Vishu'], ['2027-05-01', 'May Day'], ['2027-05-17', 'Id-ul-Ad’ha (Bakrid)', 'moon'], ['2027-06-15', 'Muharram', 'moon'], ['2027-08-02', 'Karkadaka Vavu'], ['2027-08-14', 'Milad-i-Sherif', 'moon'],
    ['2027-08-15', 'Independence Day'], ['2027-08-24', 'Sreekrishna Jayanthi'], ['2027-08-28', 'Ayyankali Jayanthi'], ['2027-09-11', 'First Onam'], ['2027-09-12', 'Thiruvonam'], ['2027-09-13', 'Third Onam'], ['2027-09-14', 'Fourth Onam'],
    ['2027-09-15', 'Sree Narayana Guru Jayanthi'], ['2027-09-22', 'Sree Narayana Guru Samadhi'], ['2027-10-02', 'Gandhi Jayanthi'], ['2027-10-09', 'Mahanavami'], ['2027-10-10', 'Vijayadasami'], ['2027-10-28', 'Deepavali'], ['2027-12-25', 'Christmas'],
  ],
};
/** Puts the public holidays of a year into the calendar. Days that are in it already stay as they are. */
export function loadHolidays(e, year) {
  const list = KERALA_HOLIDAYS[year];
  assert(list, `The list of ${year} is not in the app yet. Add the days by hand`);
  const have = new Set((e.settings.holidays || []).map((h) => h.date));
  const more = list.filter(([d]) => !have.has(d)).map(([date, name, moon]) => ({ date, name, kind: 'public', ...(moon ? { moon: true } : {}) }));
  assert(more.length, `The holidays of ${year} are in the calendar already`);
  e.settings.holidays = [...(e.settings.holidays || []), ...more].sort((a, b) => a.date.localeCompare(b.date));
  return more.length;
}
export function saveHoliday(e, { date, name, kind = 'office', was }) {
  assert(DATE_RE.test(date || ''), 'Choose the date');
  assert(String(name || '').trim(), 'Write the name of the holiday');
  const rest = (e.settings.holidays || []).filter((h) => h.date !== (was || date));
  assert(!rest.some((h) => h.date === date), 'There is a holiday on this day already');
  e.settings.holidays = [...rest, { date, name: String(name).trim(), kind }].sort((a, b) => a.date.localeCompare(b.date));
  return date;
}
export const removeHoliday = (e, date) => (e.settings.holidays = (e.settings.holidays || []).filter((h) => h.date !== date));

const isOff = (settings, date) => weekday(date) === OFF[settings?.weeklyOff ?? 'Sunday'];
export const holidayOn = (settings, date) => (settings?.holidays || []).find((h) => h.date === date) || null;
/** Working days from … to, without the weekly day off and holidays. */
export function workDays(settings, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isOff(settings, d) && !holidayOn(settings, d)) out.push(d);
  return out;
}

export const attendanceId = (staff, date) => `AT-${staff}-${date}`;
const recOf = (e, staff, date) => (e.attendance || []).find((a) => a.staff === staff && a.date === date) || null;
const approved = (e, staff, date) => {
  const p = periodOf(date, e.settings.periodRules || DEFAULT_PERIOD_RULES);
  return (e.salarySheets || []).some((s) => s.staff === staff && s.period === p && s.status === 'approved');
};

/** Runs on the server only: the time is the server's, not the phone's. */
export function markAttendance(e, { staff, action }, now = new Date()) {
  const st = (e.staff || []).find((s) => s.id === staff && !s.office);
  assert(st, 'This login is not linked to a staff member. Ask the owner');
  assert(!st.left || st.left >= TODAY, 'This staff member has left');
  const t = indiaTime(now);
  const o = officeTimes(e.settings);
  let a = recOf(e, staff, TODAY);
  if (action === 'in') {
    assert(!a?.in, `You checked in at ${a?.in} already`);
    assert(t < o.close, `The office closed at ${o.close}. Ask the owner to enter this day`);
    if (!a) (e.attendance ||= []).push((a = { id: attendanceId(staff, TODAY), staff, date: TODAY }));
    Object.assign(a, { in: t, inAt: now.toISOString(), out: '', auto: false });
  } else {
    assert(a?.in, 'Check in first');
    assert(!a.out, `You checked out at ${a.out} already`);
    Object.assign(a, { out: t, outAt: now.toISOString(), auto: false });
  }
  return a;
}
/** Night job: who forgot to check out is checked out at closing time. → how many */
export function closeAttendance(e) {
  const o = officeTimes(e.settings);
  let n = 0;
  for (const a of e.attendance || []) if (a.in && !a.out && a.date < TODAY) (Object.assign(a, { out: a.in > o.close ? a.in : o.close, auto: true }), n++);
  return n;
}
/** The owner or an admin corrects a day. mark: '' (from the times), present, half, absent. */
export function correctAttendance(e, { staff, date, in: inT = '', out = '', mark = '', reason }, user) {
  const st = (e.staff || []).find((s) => s.id === staff);
  assert(st, 'Choose the staff member');
  assert(DATE_RE.test(date || '') && date <= TODAY, 'Choose the day (not in the future)');
  assert(!inT || TIME_RE.test(inT), 'Check-in time looks wrong');
  assert(!out || (TIME_RE.test(out) && inT && out >= inT), 'Check-out must be after check-in');
  assert(['', 'present', 'half', 'absent'].includes(mark), 'Choose the mark');
  assert(String(reason || '').trim().length >= 4, 'Write a reason (at least 4 letters)');
  assert(!approved(e, staff, date), `${st.name}'s salary for this month is approved already`);
  let a = recOf(e, staff, date);
  if (!a) (e.attendance ||= []).push((a = { id: attendanceId(staff, date), staff, date }));
  a.history = [...(a.history || []), { at: new Date().toISOString(), by: user?.name || '', in: a.in || '', out: a.out || '', mark: a.mark || '', reason: String(reason).trim() }];
  Object.assign(a, { in: inT, out, mark, auto: false });
  return a.id;
}

/** One day of one person. mark: off · holiday · leave · half · present · absent · open (today, not in yet) · none (nothing known) */
export function dayOf(e, st, date, now = new Date()) {
  const o = officeTimes(e.settings);
  const a = recOf(e, st.id, date);
  const holiday = holidayOn(e.settings, date);
  const off = isOff(e.settings, date);
  const leaves = (e.leaves || []).filter((l) => l.staff === st.id && leaveOk(l) && l.date <= date && (l.to || addDays(l.date, Math.max(0, Math.ceil(+l.days || 0) - 1))) >= date);
  const leave = Math.min(1, leaves.reduce((s, l) => s + Math.min(1, +l.days || 0), 0));
  const base = { date, in: a?.in || '', out: a?.out || '', auto: !!a?.auto, holiday, off, leave, leaveType: leaves[0]?.type || '', by: a?.history?.at(-1)?.by || '', note: a?.history?.at(-1)?.reason || '' };
  if ((st.joined && date < st.joined) || (st.left && date > st.left)) return { ...base, mark: 'none', cut: 0 };
  if (base.in && !base.out && (date < TODAY || (date === TODAY && indiaTime(now) >= o.close))) Object.assign(base, { out: base.in > o.close ? base.in : o.close, auto: true });
  if (a?.mark) return { ...base, mark: a.mark, cut: a.mark === 'absent' ? 1 : a.mark === 'half' ? 0.5 : 0, byHand: true };
  if (date > TODAY) return { ...base, mark: off ? 'off' : holiday ? 'holiday' : leave ? 'leave' : 'none', cut: 0 };
  if (base.in) {
    const late = base.in > o.grace && !off && !holiday && !leave;
    return { ...base, mark: late ? 'half' : 'present', late: base.in > o.start, cut: late ? 0.5 : 0 };
  }
  if (off) return { ...base, mark: 'off', cut: 0 };
  if (holiday) return { ...base, mark: 'holiday', cut: 0 };
  if (leave >= 1) return { ...base, mark: 'leave', cut: 0 };
  if (date === TODAY && indiaTime(now) < o.close) return { ...base, mark: leave ? 'leave' : 'open', cut: 0 };
  if (!o.countFrom || date < o.countFrom) return { ...base, mark: leave ? 'leave' : 'none', cut: 0 };
  return { ...base, mark: 'absent', cut: 1 - leave };
}

/** The attendance sheet of one person for one month (6th → 5th). */
export function attendanceOf(e, st, period, now = new Date()) {
  const { start, end } = periodRange(period, e.settings.periodRules || DEFAULT_PERIOD_RULES);
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(dayOf(e, st, d, now));
  const n = (m) => days.filter((x) => x.mark === m).length;
  return { period, start, end, days, present: n('present'), half: n('half'), absent: n('absent'), holidays: n('holiday'), off: n('off'), leave: days.filter((x) => x.mark === 'leave').reduce((s, x) => s + (x.leave || 0), 0) };
}

/**
 * What a month's attendance and leave take off the salary, in days.
 * Paid leave: free up to the yearly count of its type; without a yearly count, `paidLeave` days a month are free.
 */
export function leaveCut(e, st, period, inPeriod) {
  const settings = e.settings;
  const o = officeTimes(settings);
  const types = leaveTypes(settings);
  const typeOf = (l) => types.find((t) => t.id === l.type || t.name === l.type);
  const mine = (e.leaves || []).filter((l) => l.staff === st.id && leaveOk(l));
  const now = mine.filter(inPeriod);
  const sum = (list) => list.reduce((s, l) => s + (+l.days || 0), 0);
  const total = sum(now);
  let unpaid = sum(now.filter((l) => typeOf(l)?.paid === false || l.type === 'Unpaid'));
  let monthly = 0;
  for (const type of new Set(now.map((l) => l.type))) {
    const t = typeOf({ type });
    if (t?.paid === false || type === 'Unpaid') continue;
    const days = sum(now.filter((l) => l.type === type));
    if (t && t.days !== '' && t.days != null) {
      const year = period.slice(0, 4);
      const before = sum(mine.filter((l) => l.type === type && l.date.slice(0, 4) === year && !inPeriod(l) && l.date < now[0].date));
      unpaid += Math.max(0, before + days - +t.days) - Math.max(0, before - +t.days);
    } else monthly += days;
  }
  unpaid += Math.max(0, monthly - (settings.paidLeave ?? 1));
  let absent = 0;
  let half = 0;
  if (o.countFrom) {
    const { days } = attendanceOf(e, st, period);
    for (const d of days) {
      if (d.date < o.countFrom || d.date > TODAY) continue;
      if (d.mark === 'half') half += d.cut;
      else absent += d.cut;
    }
  }
  return { total: total + absent + half, unpaid: unpaid + absent + half, absent, half, leave: total };
}

/** A staff member asks for leave, for one day, half a day or several days. Days off in between are not counted. */
export function askLeave(e, { staff, from, to, half, type, note }) {
  assert((e.staff || []).some((s) => s.id === staff), 'This login is not linked to a staff member');
  assert(leaveTypes(e.settings).some((t) => t.id === type), 'Choose the kind of leave');
  const last = half ? from : to || from;
  assert(DATE_RE.test(from || '') && last >= from, 'Choose the days');
  const days = workDays(e.settings, from, last);
  assert(days.length, 'These days are holidays already');
  assert(days.length <= 60, 'Not more than 60 days at once');
  const taken = (e.leaves || []).some((l) => l.staff === staff && ['asked', undefined, '', 'ok'].includes(l.status) && l.date <= last && (l.to || l.date) >= from);
  assert(!taken, 'There is leave on one of these days already');
  // one entry for each salary month, because leave counts in the month of its days
  const rules = e.settings.periodRules || DEFAULT_PERIOD_RULES;
  const group = `LQ${uid()}`;
  for (const p of new Set(days.map((d) => periodOf(d, rules)))) {
    const part = days.filter((d) => periodOf(d, rules) === p);
    (e.leaves ||= []).push({ id: `LV${uid()}`, group, staff, date: part[0], to: part.at(-1), type, days: half ? 0.5 : part.length, note: String(note || '').trim(), status: 'asked', askedAt: new Date().toISOString() });
  }
  return group;
}
/** Approve or reject every part of a request. */
export function decideLeave(e, { group, approve, comment }, user) {
  const list = (e.leaves || []).filter((l) => l.group === group && l.status === 'asked');
  assert(list.length, 'This request is not waiting any more');
  assert(approve || String(comment || '').trim().length >= 2, 'Write why it is not possible');
  list.forEach((l) => {
    assert(!approve || !approved(e, l.staff, l.date), 'The salary of this month is approved already');
    Object.assign(l, { status: approve ? 'ok' : 'rejected', decidedBy: user?.name || '', decidedAt: new Date().toISOString(), comment: String(comment || '').trim() });
  });
  return group;
}
export function withdrawLeave(e, group) {
  const list = (e.leaves || []).filter((l) => l.group === group && l.status === 'asked');
  assert(list.length, 'This request is not waiting any more');
  list.forEach((l) => (l.status = 'withdrawn'));
}
/** Leave taken and left this year, for each type. */
export function leaveBalance(e, staff, year = TODAY.slice(0, 4)) {
  return leaveTypes(e.settings).map((t) => {
    const used = (e.leaves || []).filter((l) => l.staff === staff && leaveOk(l) && l.type === t.id && l.date.slice(0, 4) === year).reduce((s, l) => s + (+l.days || 0), 0);
    return { ...t, used, left: t.days === '' || t.days == null ? null : Math.max(0, +t.days - used) };
  });
}
