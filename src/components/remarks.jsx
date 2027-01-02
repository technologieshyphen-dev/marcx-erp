// Remarks on a bill, voucher, challan or receipt: printed above the signature, or kept inside only.
import { useState } from 'react';
import { MAX_REMARK, setRemark } from '../lib/actions.js';
import { TODAY, fmtDate } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Field, Input, Sheet, cx } from './ui.jsx';

const QUICK = ['Without box', 'No remote', 'Installation not included'];
const add = (text, x) => (text.includes(x) ? text : `${text.trim()}${text.trim() ? '\n' : ''}${x}`.slice(0, MAX_REMARK));

/** value: { remark, remarkPrint } · onChange({ remark?, remarkPrint? }) · quick: the usual words for goods, not for payments */
export function RemarksField({ remark = '', remarkPrint = true, onChange, label = 'Remarks', className, quick = true, placeholder = 'e.g. Without remote' }) {
  const [till, setTill] = useState(false);
  const print = remarkPrint !== false;
  return (
    <Field label={label} hint={`${remark.length} of ${MAX_REMARK} letters`} className={className}>
      <div className="flex flex-col gap-2">
        <textarea className="field min-h-[76px] py-2" maxLength={MAX_REMARK} value={remark} onChange={(e) => onChange({ remark: e.target.value })} placeholder={placeholder} aria-label={label} />
        {quick && <div className="flex flex-wrap items-center gap-1.5">
          {QUICK.map((x) => (
            <button key={x} type="button" className="min-h-9 rounded-full border border-line px-3 text-[12.5px] font-semibold text-muted hover:border-brand hover:text-brand" onClick={() => onChange({ remark: add(remark, x) })}>
              + {x}
            </button>
          ))}
          <button type="button" aria-expanded={till} className="min-h-9 rounded-full border border-line px-3 text-[12.5px] font-semibold text-muted hover:border-brand hover:text-brand" onClick={() => setTill(!till)}>
            + Warranty till …
          </button>
          {till && (
            <Input type="date" min={TODAY} aria-label="Warranty till" className="h-9 w-[150px] !py-0" onChange={(e) => e.target.value && (onChange({ remark: add(remark, `Warranty till ${fmtDate(e.target.value)}`) }), setTill(false))} />
          )}
        </div>}
        <label className={cx('flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px] font-semibold', !print && 'text-muted')}>
          <input type="checkbox" className="h-5 w-5" checked={print} onChange={(e) => onChange({ remarkPrint: e.target.checked })} />
          Print on bill {!print && <span className="font-normal">— only we can see it</span>}
        </label>
      </div>
    </Field>
  );
}

/** The saved remark on a detail screen, with a way to change it. */
export function RemarkLine({ rec, field = 'remark', onEdit, label = 'Remarks' }) {
  const text = rec?.[field];
  if (!text && !onEdit) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl bg-surface2 px-3.5 py-2.5 text-[13px]">
      <div className="min-w-0 flex-1">
        <b className="block text-[11.5px] uppercase tracking-wide text-muted">
          {label} {text && rec[`${field}Print`] === false && <Badge>Not printed</Badge>}
        </b>
        <span className="whitespace-pre-line">{text || <span className="text-muted">None</span>}</span>
      </div>
      {onEdit && (
        <Button size="sm" variant="ghost" onClick={onEdit}>
          {text ? 'Change' : 'Add'}
        </Button>
      )}
    </div>
  );
}

/** Add or change the remark of a saved bill, challan or receipt (logged, no approval: it changes no money). */
export function RemarkSheet({ collection, rec, field = 'remark', title = 'Remarks', onClose }) {
  const { act } = useStore();
  const [f, setF] = useState({ remark: rec[field] || '', remarkPrint: rec[`${field}Print`] !== false });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${title} · ${rec.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => setRemark(s, { collection, id: rec.id, field, remark: f.remark, print: f.remarkPrint }), { action: 'Changed remarks', ref: rec.id, detail: `${f.remark || 'removed'}${f.remarkPrint ? '' : ' (not printed)'}` }, 'Remarks saved') && onClose()}>Save remarks</Button>
        </>
      }
    >
      <RemarksField {...f} onChange={(x) => setF({ ...f, ...x })} />
    </Sheet>
  );
}
