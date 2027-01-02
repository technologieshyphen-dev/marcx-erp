// Every text of every page is made here. An old number in it (PR/26-27/0026, TMP-26-0068) is written as people see it today
// (R-26, "No serial yet · MX-450"), so no page can show a year code by mistake. See lib/names.js; asIs() is the way around it.
import { Fragment, jsx as make, jsxs as makeMany } from 'react/jsx-runtime';
import { Link, NavLink } from 'react-router';
import { shown } from '../lib/names.js';

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'label'];
const text = (v) => (typeof v === 'string' ? shown(v) : v);
/** The same props when nothing has to change, which is nearly always. */
export function clean(type, props) {
  if ((typeof type !== 'string' && type !== Fragment && type !== Link && type !== NavLink) || !props) return props; // a link writes its text itself
  let out = props;
  const c = props.children;
  if (typeof c === 'string') {
    const s = shown(c);
    if (s !== c) out = { ...out, children: s };
  } else if (Array.isArray(c) && c.some((x) => typeof x === 'string' && shown(x) !== x)) out = { ...out, children: c.map(text) };
  for (const k of ATTRS)
    if (typeof props[k] === 'string') {
      const s = shown(props[k]);
      if (s !== props[k]) out = { ...out, [k]: s };
    }
  return out;
}
export { Fragment };
export const jsx = (type, props, key) => make(type, clean(type, props), key);
export const jsxs = (type, props, key) => makeMany(type, clean(type, props), key);
