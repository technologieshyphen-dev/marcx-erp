import { CheckIcon, ClipboardCheckIcon, Undo2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Callout, Card, DataTable, Empty, Modal, PageHeader, PromptDialog, Tabs } from '../components/ui.jsx';
import { decideChange, isApprover, withdrawChange } from '../lib/approvals.js';
import { CANCEL_ONLY, REMOVABLE, planRemoval } from '../lib/remove.js';
import { api } from '../sync/client.js';
import { fmtDateTime, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';

const TONE = { pending: 'warn', approved: 'ok', rejected: 'neg', withdrawn: 'muted' };
const SKIP = new Set(['history', 'id']);
const show = (v) => {
  if (v == null || v === '') return '—';
  if (typeof v === 'number') return Math.abs(v) >= 100 ? inr(v) : String(v);
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 160);
  return String(v);
};

/** Field-by-field before → after of the record the request changes. */
export function ChangeDiff({ before, after }) {
  if (!before && !after) return <p className="text-[12.5px] text-muted">New entry — confirming creates it.</p>;
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter(
    (k) => !SKIP.has(k) && JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)
  );
  if (!keys.length) return <p className="text-[12.5px] text-muted">No field changes on the record itself.</p>;
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
          <th className="py-1 pr-3">Field</th>
          <th className="py-1 pr-3">Before</th>
          <th className="py-1">After</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k} className="border-t border-line align-top">
            <td className="py-1.5 pr-3 font-semibold">{k}</td>
            <td className="py-1.5 pr-3 text-neg line-through decoration-neg/40">{show(before?.[k])}</td>
            <td className="py-1.5 font-semibold text-ok">{show(after?.[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What a draft made through Claude will post. */
function DraftView({ r }) {
  const a = r.args?.args || {};
  const rows = Object.entries(a).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length));
  return (
    <div className="text-[12.5px]">
      <b className="block text-[13px]">Draft from Claude · {r.args?.draft}</b>
      <p className="text-muted">{r.summary}</p>
      <dl className="mt-2 grid grid-cols-[140px_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="break-words font-mono text-[11.5px]">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The group of records somebody wants to delete, as it would happen now. */
function DeleteView({ r }) {
  const { S } = useStore();
  if (r.status !== 'pending') return <p className="text-[12.5px] text-muted">{r.summary}</p>;
  const plan = planRemoval(S, r.args?.items || []);
  return (
    <div className="text-[13px]">
      <b>
        {plan.rows.length} record{plan.rows.length === 1 ? '' : 's'} · {inr(plan.total)}
      </b>
      <ul className="scroll-thin mt-1.5 flex max-h-72 flex-col divide-y divide-line overflow-y-auto">
        {plan.rows.map((x) => (
          <li key={`${x.collection}:${x.id}`} className="flex items-start gap-3 py-1.5">
            <span className="min-w-0 flex-1">
              <b>{x.ref}</b> <span className="text-muted">{[x.party, REMOVABLE[x.collection], ...x.links].filter(Boolean).join(' · ')}</span>
              {x.why && <span className="block font-semibold text-neg">{x.why}</span>}
            </span>
            <Badge tone={x.how === 'blocked' ? 'neg' : CANCEL_ONLY.includes(x.collection) ? 'warn' : 'muted'}>{x.how === 'blocked' ? 'not possible' : x.how === 'cancel' ? 'cancel, number kept' : 'delete'}</Badge>
            <b className="num">{inr(x.amount)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ApprovalsPage() {
  const { S, user, act, toast, saveNow, syncNow } = useStore();
  const [busy, setBusy] = useState(false);
  const [allOf, setAllOf] = useState(null);
  const admin = isApprover(user);
  const [tab, setTab] = useFilterParam('pending');
  const [open, setOpen] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const mine = (S.changes || []).filter((r) => admin || r.by === user.id);
  const rows = mine.filter((r) => tab === 'all' || r.status === tab);
  const count = (st) => mine.filter((r) => r.status === st).length;
  /** Admins decide on the server, one or many at once. */
  const onServer = async (list, approve, comment = '') => {
    setBusy(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw new Error(saved.error);
      const { results } = await api.decide({ ids: list.map((r) => r.id), approve, comment });
      await syncNow();
      const bad = results.filter((x) => !x.ok);
      const good = results.length - bad.length;
      if (good) toast(`${good === 1 ? list.find((r) => r.id === results.find((x) => x.ok).id)?.label : `${good} requests`}: ${approve ? 'approved and done' : 'rejected'}`);
      bad.forEach((x) => toast(`${x.id}: ${x.error}`, 'neg'));
      return !bad.length;
    } catch (e) {
      toast(e.message, 'neg');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const decide = (r, approve, comment = '') => {
    if (admin) return onServer([r], approve, comment);
    return act(
      (s) => decideChange(s, { id: r.id, approve, comment }, user),
      { action: approve ? `Approved · ${r.label}` : `Rejected · ${r.label}`, ref: r.ref, detail: `${r.id} by ${r.byName}${comment ? ` · ${comment}` : ''}` },
      approve ? 'Approved and applied' : 'Rejected'
    );
  };
  const waiting = mine.filter((r) => r.status === 'pending');
  return (
    <>
      <PageHeader
        title="Approvals"
        sub={
          admin
            ? 'Edits and voids of money records by office, staff and billing wait here. Approve applies the change now; both steps stay in the audit log.'
            : 'Your requests to edit or void money records. Hawas or Rifan approves them.'
        }
      />
      {admin && count('pending') > 0 && (
        <Callout
          tone="warn"
          icon={ClipboardCheckIcon}
          action={
            waiting.length > 1 && (
              <Button size="sm" variant="ok" icon={CheckIcon} disabled={busy} onClick={() => setAllOf(waiting)}>
                {busy ? 'Working…' : `Approve all ${waiting.length}`}
              </Button>
            )
          }
        >
          {count('pending')} request{count('pending') === 1 ? '' : 's'} waiting for you. Tap one to see what it changes.
        </Callout>
      )}
      <Card className="mt-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ['pending', 'Pending', count('pending'), 'neg'],
            ['approved', 'Approved', count('approved')],
            ['rejected', 'Rejected', count('rejected')],
            ['withdrawn', 'Withdrawn', count('withdrawn')],
            ['all', 'All', mine.length],
          ]}
        />
        {rows.length ? (
          <DataTable
            exportName="approvals"
            rows={rows}
            onRow={(r) => setOpen(open === r.id ? null : r.id)}
            expanded={(r) =>
              open === r.id && (
                <div className="grid gap-3 rounded-xl bg-surface2 p-3 md:grid-cols-[1fr_auto]">
                  {r.action === 'confirmDraft' ? <DraftView r={r} /> : r.action === 'deleteMany' ? <DeleteView r={r} /> : <ChangeDiff before={r.before} after={r.after} />}
                  <div className="flex flex-wrap items-start gap-2 md:flex-col">
                    {r.status === 'pending' && (admin || (r.action === 'confirmDraft' && r.by === user.id)) && (
                      <>
                        <Button variant="ok" icon={CheckIcon} disabled={busy} onClick={(e) => (e.stopPropagation(), decide(r, true))}>
                          {busy ? 'Working…' : r.action === 'confirmDraft' ? 'Confirm & post' : 'Approve'}
                        </Button>
                        <Button
                          variant="secondary"
                          icon={XIcon}
                          className="text-neg"
                          onClick={(e) => (e.stopPropagation(), r.action === 'confirmDraft' && r.by === user.id ? decide(r, false, 'Discarded') : setRejecting(r))}
                        >
                          {r.action === 'confirmDraft' ? 'Discard' : 'Reject'}
                        </Button>
                      </>
                    )}
                    {r.status === 'pending' && r.by === user.id && r.action !== 'confirmDraft' && (
                      <Button
                        variant="ghost"
                        icon={Undo2Icon}
                        onClick={(e) => {
                          e.stopPropagation();
                          act((s) => withdrawChange(s, { id: r.id }, user), { action: 'Withdrew request', ref: r.id }, 'Request withdrawn');
                        }}
                      >
                        Withdraw
                      </Button>
                    )}
                    {r.comment && <p className="max-w-[220px] text-[12px] text-muted">“{r.comment}”</p>}
                  </div>
                </div>
              )
            }
            columns={[
              { key: 'id', label: 'Request', mobile: 'sub', render: (r) => <b className="text-brand">{r.id}</b> },
              { key: 'at', label: 'Asked', render: (r) => <span className="whitespace-nowrap text-[12px]">{fmtDateTime(r.at)}</span> },
              { key: 'by', label: 'By', render: (r) => `${r.byName}${r.via ? ` · via ${r.via}` : ''}` },
              {
                key: 'what',
                label: 'What',
                mobile: 'title',
                render: (r) => (
                  <div>
                    <b>{r.label}</b> · {r.ref}
                    {r.summary && <div className="text-[12px] text-muted">{r.summary}</div>}
                  </div>
                ),
              },
              { key: 'reason', label: 'Reason', render: (r) => <span className="text-muted">{r.reason}</span> },
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (r) => (
                  <Badge tone={TONE[r.status]}>
                    {r.status}
                    {r.decidedBy ? ` · ${r.decidedBy}` : ''}
                  </Badge>
                ),
              },
              {
                key: 'x',
                label: '',
                render: (r) =>
                  r.status === 'pending' && (
                    <span className="flex justify-end">
                      <Button
                        size="sm"
                        variant={open === r.id ? 'ghost' : admin ? undefined : 'secondary'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(open === r.id ? null : r.id);
                        }}
                      >
                        {open === r.id ? 'Close' : admin ? 'Check & decide' : 'See details'}
                      </Button>
                    </span>
                  ),
              },
            ]}
          />
        ) : (
          <Empty icon={ClipboardCheckIcon} text={tab === 'pending' ? 'Nothing waiting for approval' : 'No requests here'} />
        )}
      </Card>
      <PromptDialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={`Reject ${rejecting?.id}?`}
        label="Why (the requester sees this)"
        okText="Reject"
        tone="danger"
        onOk={async (c) => (await decide(rejecting, false, c)) && setRejecting(null)}
      />
      {allOf && (
        <Modal
          open
          onClose={() => setAllOf(null)}
          title={`Approve all ${allOf.length} requests?`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setAllOf(null)}>
                Close
              </Button>
              <Button variant="ok" icon={CheckIcon} disabled={busy} onClick={async () => (await onServer(allOf, true), setAllOf(null))}>
                {busy ? 'Working…' : 'Approve all'}
              </Button>
            </>
          }
        >
          <ul className="flex flex-col divide-y divide-line text-[13px]">
            {allOf.map((r) => (
              <li key={r.id} className="py-2">
                <b>{r.label}</b> · {r.ref}
                <span className="block text-muted">{[r.byName, r.summary, `“${r.reason}”`].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
