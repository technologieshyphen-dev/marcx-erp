import { saveExportCopy } from '../sync/client.js';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { shown } from './names.js';
import { tempName } from './series.js';
export function useFilterParam(e) {
  let [t, n] = useSearchParams();
  return [
    t.get('f') || e,
    useCallback(
      (e) => {
        let r = new URLSearchParams(t);
        r.set('f', e);
        n(r, {
          replace: true,
        });
      },
      [t, n]
    ),
  ];
}
export function useOpenParams() {
  let [e, t] = useSearchParams();
  let [n, r] = useState(e.get('new') === '1');
  let [i, a] = useState(e.get('open') || '');
  let [o, s] = useState(e.get('unit') || '');
  useEffect(() => {
    if (e.get('new') === '1') {
      r(true);
      a('');
      s(e.get('unit') || '');
    }
    if (e.get('open')) {
      a(e.get('open'));
      r(false);
    }
    if (e.get('new') || e.get('open') || e.get('unit')) {
      let n = new URLSearchParams(e);
      n.delete('new');
      n.delete('open');
      n.delete('unit');
      t(n, {
        replace: true,
      });
    }
  }, [e, t]);
  return {
    isNew: n,
    setNew: r,
    openId: i,
    setOpenId: a,
    preset: o,
    setPreset: s,
  };
}
export const textMatch = (e, t) => {
  e = tempName((e || '').trim().toUpperCase()).toLowerCase(); // MX-26-0046 is TMP-26-0046 now
  if (!e) return true;
  // every record is found by the number of today and by the one it was saved with
  const text = t.filter(Boolean).join(' ');
  return text.toLowerCase().includes(e) || shown(text).toLowerCase().includes(e);
};
export function downloadCsv(e, t) {
  let n = (e) => {
    let t = shown(String(e ?? ''));
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  let r = `${t.map((e) => e.map(n).join(',')).join('\n')}`;
  let i = document.createElement('a');
  i.href = URL.createObjectURL(
    new Blob([r], {
      type: 'text/csv;charset=utf-8',
    })
  );
  i.download = e.endsWith('.csv') ? e : `${e}.csv`;
  document.body.appendChild(i);
  i.click();
  i.remove();
  saveExportCopy(i.download, r);
  setTimeout(() => URL.revokeObjectURL(i.href), 1000);
}
