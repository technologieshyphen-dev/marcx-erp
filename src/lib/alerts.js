// Alerts that come from the log and not from the figures.
import { fmtDateTime } from './format.js';

const DAYS = 2;
/** For the owner: a login was used on a phone or computer for the first time. Shown for two days. */
export function newPhones(S, now = Date.now()) {
  return (S.audit || [])
    .filter((l) => l.action === 'Signed in' && /new device/.test(l.detail || '') && now - Date.parse(l.at) < DAYS * 864e5)
    .slice(0, 10)
    .map((l) => ({ lvl: 'warn', t: `${l.user} signed in on a new phone or computer`, d: `${String(l.detail).split(' · ')[0]}, ${fmtDateTime(l.at)}. If it was not ${l.user}, open the login and sign it out`, go: '/users' }));
}
