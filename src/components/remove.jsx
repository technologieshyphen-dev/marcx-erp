// Delete and cancel: tick boxes on the lists, the summary before it happens, the e-mailed code, the recycle bin.
import { BanIcon, MailIcon, SendIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isOwner } from '../lib/access.js';
import { requestChange } from '../lib/approvals.js';
import { inr } from '../lib/format.js';
import { BIN_DAYS, CANCEL_ONLY, GST_NUMBERS, REMOVABLE, planRemoval, removeMany } from '../lib/remove.js';
import { api } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { EffectBlock } from './effect.jsx';
import { MailLine } from './mails.jsx';
import { Button, Callout, Field, Input, Modal, Sheet, cx } from './ui.jsx';

/** Asks for a 6-digit code by e-mail and gives { challenge, code } back when it is typed. */
export function EmailCode({ purpose, value, onChange, disabled }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.sendCode(purpose);
      onChange({ challenge: r.challenge, sentTo: r.sentTo, code: '' });
      toast(`Code sent to ${r.sentTo}`);
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  if (!value.challenge)
    return (
      <Button icon={MailIcon} disabled={disabled || busy} onClick={send} className="w-full sm:w-auto">
        {busy ? 'Sending the code…' : 'Send me the code by e-mail'}
      </Button>
    );
  return (
    <Field label={`6-digit code sent to ${value.sentTo}`} required hint="Works for 10 minutes. Look in the spam folder too.">
      <div className="flex gap-2">
        <Input inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} aria-label="6-digit code" className="!w-40 text-center font-mono !text-[20px] tracking-[.3em]" value={value.code} onChange={(e) => onChange({ ...value, code: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
        <Button variant="ghost" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : 'Send again'}
        </Button>
      </div>
    </Field>
  );
}

const Part = ({ title, tone, list, children }) =>
  list.length > 0 && (
    <section>
      <h3 className={cx('mb-1.5 text-[13px] font-bold', tone)}>{title}</h3>
      <ul className="scroll-thin flex max-h-[34dvh] flex-col divide-y divide-line overflow-y-auto rounded-xl border border-line text-[13px]">
        {list.map((r) => (
          <li key={`${r.collection}:${r.id}`} className="flex items-start gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <b>{r.ref}</b> <span className="text-muted">{r.party}</span>
              <span className="block text-[12px] text-muted">{r.why || [REMOVABLE[r.collection], ...r.links].join(' · ')}</span>
            </span>
            {r.how !== 'blocked' && r.amount > 0 && <b className="num shrink-0">{inr(r.amount)}</b>}
          </li>
        ))}
      </ul>
      {children}
    </section>
  );

/** items: [{ collection, id }]. Only the owner deletes, with the code from the company mailbox; everyone else asks him. */
export function RemoveDialog({ items, onClose, onDone }) {
  const { S, act, user, toast, saveNow, syncNow, preview } = useStore();
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState('');
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const [busy, setBusy] = useState(false);
  const quiet = useRef(false); // "Do not send this time": the correction to a partner or investor
  const plan = useMemo(() => planRemoval(S, items), [S, items]);
  const owner = isOwner(user);
  // entries the person was told about by e-mail: he gets a short correction
  const about = plan.rows.filter((r) => ['capital', 'expenses'].includes(r.collection) && r.how !== 'blocked' && (S.mails || []).some((m) => m.ref === r.id && m.ok)).map((r) => (S[r.collection] || []).find((x) => x.id === r.id)).filter((x) => x?.who);
  const go = [...plan.del, ...plan.cancel];
  const chosen = go.map((r) => ({ collection: r.collection, id: r.id }));
  const word = !plan.del.length ? 'Cancel' : !plan.cancel.length ? 'Delete' : 'Delete / cancel';
  // tried on a copy: what goes back when these are gone
  const effect = useMemo(() => (go.length ? preview((s) => removeMany(s, { items: chosen, reason: 'Shown before it is deleted' }, user)) : undefined), [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = go.length > 0 && reason.trim().length >= 4;
  const finish = () => (onDone?.(), onClose());
  const remove = async () => {
    setBusy(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw new Error(saved.error);
      const r = await api.remove({ items: chosen, reason, ...(quiet.current ? { quiet: about.map((x) => x.id) } : {}), challenge: mail.challenge, code: mail.code });
      await syncNow();
      const del = r.done.filter((d) => d.how === 'delete').length;
      const can = r.done.length - del;
      toast([del && `${del} deleted — in the recycle bin for ${BIN_DAYS} days`, can && `${can} cancelled, number kept`].filter(Boolean).join(' · '));
      finish();
    } catch (e) {
      if (/expired|Too many|works once|Google Sheet/i.test(e.message)) setMail({ challenge: '', code: '' });
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const ask = () => {
    const names = go.slice(0, 3).map((r) => r.ref).join(', ');
    const ok = act(
      (s) => requestChange(s, { action: 'deleteMany', args: { items: chosen, reason }, ref: go.length === 1 ? go[0].ref : `${go.length} records`, summary: `${names}${go.length > 3 ? ` and ${go.length - 3} more` : ''} · ${inr(plan.total)}` }, user),
      { action: 'Asked to delete', ref: names, detail: `${reason} · ${go.length} record(s) · ${inr(plan.total)}` },
      'Sent to the owner for approval'
    );
    if (ok) finish();
  };
  // First the plain question, then the reason and the code from the e-mail.
  if (go.length > 0 && !sure) {
    const first = go[0];
    const what = go.length === 1 ? `${first.how === 'cancel' ? REMOVABLE[first.collection] : ''} ${first.ref}${first.party ? `, ${first.party}` : ''}`.trim() : `${go.length} entries`;
    return (
      <Sheet
        open
        onClose={onClose}
        title={owner ? `${word} ${what}?` : `Ask the owner to ${word.toLowerCase()} ${what}?`}
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              {plan.del.length ? 'Cancel' : 'No, keep it'}
            </Button>
            <Button variant={owner ? 'danger' : 'primary'} className="flex-1" icon={owner ? Trash2Icon : SendIcon} onClick={() => setSure(true)}>
              {owner ? word : 'Next'}
            </Button>
          </>
        }
      >
        {plan.total > 0 && <p className="num font-display text-[28px] font-bold leading-none">{inr(plan.total)}</p>}
        <p className="mt-3 text-[14px]">{plan.del.length ? `This cannot be undone here. It can be brought back from the recycle bin for ${BIN_DAYS} days.` : 'It keeps its number and shows “Cancelled”.'}</p>
        {go.length === 1 && first.links.length > 0 && <p className="mt-2 text-[13px] text-muted">{first.links.join(' · ')}</p>}
        <EffectBlock effect={effect} className="mt-3" />
        <p className="mt-2 text-[13px] text-muted">{owner ? 'Next: the reason, and the code from the company mailbox. A copy with all details goes into the Google Sheet “MARCX deleted records” first.' : 'Next: the reason. Then the owner decides. Nothing is deleted before that.'}</p>
      </Sheet>
    );
  }
  return (
    <Modal
      open
      onTop
      onClose={onClose}
      title={go.length ? `${owner ? word : `Ask to ${word.toLowerCase()}`} ${go.length} record${go.length === 1 ? '' : 's'}${plan.total > 0 ? ` · ${inr(plan.total)}` : ''}` : 'This cannot be deleted'}
      sub={owner ? 'Check the list, write the reason, type the code from the company mailbox' : 'Only the owner can delete. He decides about the whole group at once'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {go.length > 0 &&
            (owner ? (
              <Button variant="danger" icon={Trash2Icon} disabled={!ready || busy || mail.code.length !== 6} onClick={remove}>
                {busy ? 'Working…' : `${word} now`}
              </Button>
            ) : (
              <Button icon={SendIcon} disabled={!ready} onClick={ask}>
                Ask the owner to delete
              </Button>
            ))}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Part title={`Deleted, kept in the recycle bin for ${BIN_DAYS} days (${plan.del.length})`} list={plan.del} />
        <Part title={`Cancelled, the number stays in the book (${plan.cancel.length})`} list={plan.cancel}>
          <p className="mt-1 text-[12px] text-muted">{plan.cancel.some((x) => GST_NUMBERS.includes(x.collection)) ? 'GST rules do not allow an issued bill number to disappear.' : 'It stays in its list, marked “Cancelled”, and counts nowhere.'}</p>
        </Part>
        <Part title={`Not possible — these stay as they are (${plan.blocked.length})`} tone="text-neg" list={plan.blocked} />
        <EffectBlock effect={effect} />
        {owner && about.length > 0 && <MailLine who={about[0].who} kind="account" skip={quiet} />}
        {go.length > 0 && (
          <Field label="Reason" required hint="Kept in the audit log">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice / test entry" />
          </Field>
        )}
        {go.length > 0 && owner && <EmailCode purpose="remove" value={mail} onChange={setMail} disabled={!ready} />}
        {go.length > 0 && owner && !ready && <p className="text-[12.5px] text-muted">Write the reason first, then the code can be sent.</p>}
      </div>
    </Modal>
  );
}

/**
 * Tick boxes for a list.
 *   const del = useRemove('purchases');
 *   <DataTable pick={del.pick} … /> {del.ui}
 * `del.ask(ids)` opens the same dialog for one record (a button on the detail screen).
 */
export function useRemove(collection, { toItem, onDone } = {}) {
  const { user } = useStore();
  const [ids, setIds] = useState([]);
  const [items, setItems] = useState(null);
  const allowed = !!user && !['investor', 'partner'].includes(user.role); // view only: no delete, and nothing to ask for
  const item = (id) => toItem?.(id) || { collection, id };
  const cancels = CANCEL_ONLY.includes(collection);
  const owner = isOwner(user);
  const label = owner ? (cancels ? 'Cancel selected' : 'Delete selected') : 'Ask to delete';
  return {
    allowed,
    /** Words for a button that removes one record. */
    owner,
    word: owner ? (cancels ? 'Cancel' : 'Delete') : cancels ? 'Ask to cancel' : 'Ask to delete',
    pick: allowed ? { ids, onChange: setIds } : undefined,
    ask: (...list) => setItems(list.map((x) => (typeof x === 'string' ? item(x) : x))),
    ui: (
      <>
        {ids.length > 0 &&
          !items &&
          createPortal(
            <div role="region" aria-label="Selected records" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl items-center gap-2 rounded-2xl bg-ink px-3 py-2.5 text-surface shadow-lift lg:bottom-6">
              <button type="button" aria-label="Clear the selection" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl hover:bg-white/10" onClick={() => setIds([])}>
                <XIcon className="h-5 w-5" />
              </button>
              <b className="min-w-0 flex-1 truncate text-[14px]">{ids.length} selected</b>
              <Button variant="danger" icon={cancels ? BanIcon : Trash2Icon} onClick={() => setItems(ids.map(item))}>
                {label}
              </Button>
            </div>,
            document.body
          )}
        {items && <RemoveDialog items={items} onClose={() => setItems(null)} onDone={() => (setIds([]), onDone?.())} />}
      </>
    ),
  };
}

/** Settings → "Reset all demo data" (super admin only). */
export function ResetDemoCard({ Card }) {
  const { S, user, toast, saveNow, syncNow } = useStore();
  const [open, setOpen] = useState(false);
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const [word, setWord] = useState('');
  const [keep, setKeep] = useState({ staff: true, contacts: false });
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  if (user?.role !== 'owner') return null;
  const n = (c) => (S[c] || []).length;
  const closed = (S.closings || []).some((c) => c.status === 'closed');
  const gst = S.sales.filter((s) => s.tax !== 'bos' && s.status !== 'cancelled').length;
  const list = [['purchases', 'purchase bills'], ['sales', 'sales'], ['units', 'stock units'], ['pay', 'payments'], ['receipts', 'receipts'], ['expenses', 'expenses'], ['income', 'other income'], ['capital', 'partner entries'], ['contacts', 'contacts']].filter(([c]) => n(c) && !(c === 'contacts' && keep.contacts));
  const run = async () => {
    setBusy(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw new Error(saved.error);
      for (let i = 0; ; i++) {
        try {
          await api.reset({ confirm: word, challenge: mail.challenge, code: mail.code, keep: Object.keys(keep).filter((k) => keep[k]) });
          break;
        } catch (e) {
          if (e.status !== 503) throw e;
          throw new Error(`${e.message} The code is used up — send a new one.`);
        }
      }
      await syncNow();
      toast('All demo entries are cleared. Numbers start again at 0001.');
      setOpen(false);
    } catch (e) {
      if (e.status !== 401) setMail({ challenge: '', code: '' });
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Reset all demo data" sub="Clears every entry before the real start. Logins, settings, items and price lists stay." icon={Trash2Icon}>
      {closed ? (
        <Callout tone="info">A month is closed, so this is a real book now. Delete or cancel single records from their list instead.</Callout>
      ) : (
        <Button variant="secondary" className="text-neg" icon={Trash2Icon} onClick={() => setOpen(true)}>
          Reset all demo data…
        </Button>
      )}
      {open && (
        <Modal
          open
          onClose={() => !busy && setOpen(false)}
          title="Reset all demo data"
          sub="A backup is made and checked first. If that fails, nothing is cleared."
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button variant="danger" disabled={busy || word !== 'RESET' || mail.code.length !== 6 || (gst > 0 && !sure)} onClick={run}>
                {busy ? 'Making the backup and clearing…' : 'Clear all entries'}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 text-[13.5px]">
            <Callout tone="warn" title="This clears">
              {list.length ? list.map(([c, t]) => `${n(c)} ${t}`).join(', ') : 'Nothing — the book is already empty'}, with documents and the audit log. The backup and all files stay in Google Drive › Backups. Opening balances must be entered again.
            </Callout>
            <div className="grid gap-2">
              {[['staff', `Keep the ${S.staff.filter((x) => !x.office).length} staff profiles`], ['contacts', `Keep the ${n('contacts')} contacts`]].map(([k, t]) => (
                <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-surface2 px-3 font-semibold">
                  <input type="checkbox" className="h-5 w-5" checked={keep[k]} onChange={(e) => setKeep({ ...keep, [k]: e.target.checked })} /> {t}
                </label>
              ))}
              {gst > 0 && (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-neg/40 bg-neg-soft px-3 font-semibold">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                  The {gst} GST bill{gst === 1 ? '' : 's'} in the book {gst === 1 ? 'is a test' : 'are tests'}. No customer has a real one.
                </label>
              )}
            </div>
            <Field label="Type RESET to confirm" required>
              <Input value={word} autoComplete="off" onChange={(e) => setWord(e.target.value.toUpperCase())} placeholder="RESET" className="!w-48 font-mono" />
            </Field>
            <EmailCode purpose="reset" value={mail} onChange={setMail} disabled={word !== 'RESET'} />
          </div>
        </Modal>
      )}
    </Card>
  );
}
