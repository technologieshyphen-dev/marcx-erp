import { CheckIcon, ClipboardCheckIcon, Undo2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Callout, Card, DataTable, Empty, PageHeader, PromptDialog, Tabs } from '../components/ui.jsx';
import { changeLines, decideChange, isApprover, isDelete, withdrawChange, mayDecide } from '../lib/approvals.js';
import { approvalMails, isLive } from '../lib/live.js';
import { CANCEL_ONLY, REMOVABLE, planRemoval } from '../lib/remove.js';
import { api } from '../sync/client.js';
import { fmtDateTime, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';

const TONE = { pending: 'warn', approved: 'ok', rejected: 'neg', withdrawn: 'muted' };

/** Old value → new value of every field the request changes, in plain words. */
export function ChangeDiff({ r }) {
  const { S } = useStore();
  const lines = changeLines(r, S);
  if (!lines.length) return <p className="text-[13px] text-muted">{r.summary || r.label}</p>;
  return (
    <ul className="divide-y divide-line text-[13.5px]">
      {lines.map((l, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
          <span className="w-40 shrink-0 text-muted">{l.field}</span>
          <span className="min-w-0 flex-1">
            <span className="text-neg line-through decoration-neg/40">{l.was}</span> <span aria-hidden>→</span> <b className="text-ok">{l.now}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What a draft made through an AI assistant will post. */
function DraftView({ r }) {
  const a = r.args?.args || {};
  const rows = Object.entries(a).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length));
  return (
    <div className="text-[12.5px]">
      <b className="block text-[13px]">Draft from {r.args?.via || 'Claude'} · {r.args?.draft}</b>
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
  const { S, c, user, act, toast, saveNow, syncNow, confirm, preview } = useStore();
  const [busy, setBusy] = useState(false);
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
  /** The popup says what the request changes; "Approve all" needs the typed word. */
  const sure = (list, approve, comment) => {
    const one = list.length === 1 ? list[0] : null;
    return confirm({
      title: one ? `${approve ? 'Approve' : 'Reject'}: ${one.label}?` : `${approve ? 'Approve' : 'Reject'} ${list.length} requests?`,
      lines: one ? [one.ref && ['For', one.ref], ['Asked by', one.byName], one.summary && ['What', one.summary], one.reason && ['Reason', one.reason], comment && ['Your remark', comment]] : list.map((r) => [r.label, `${r.ref || ''} · ${r.byName}`]),
      warn: approve && list.some((r) => isDelete(r.action)) ? 'Something is deleted or cancelled. A copy goes into the Google Sheet first.' : '',
      text: approve ? 'It is changed at once.' : 'Nothing changes.',
      word: list.length > 1 ? (approve ? 'APPROVE' : 'REJECT') : undefined,
      backup: approve && list.length > 1 ? 'Approve all requests' : undefined,
      yes: approve ? (one ? 'Yes, approve' : `Yes, approve ${list.length}`) : 'Yes, reject',
      ...(approve ? { effect: preview((s) => list.forEach((r) => decideChange(s, { id: r.id, approve: true }, user))) } : {}),
      run: () => onServer(list, approve, comment),
    });
  };
  const decide = async (r, approve, comment = '') => {
    if (admin) return sure([r], approve, comment);
    return act(
      (s) => decideChange(s, { id: r.id, approve, comment }, user),
      { action: approve ? `Approved · ${r.label}` : `Rejected · ${r.label}`, ref: r.ref, detail: `${r.id} by ${r.byName}${comment ? ` · ${comment}` : ''}` },
      approve ? 'Approved and applied' : 'Rejected',
      { ask: { title: `${approve ? 'Confirm' : 'Discard'}: ${r.label}?`, lines: [r.ref && ['For', r.ref], r.summary && ['What', r.summary]].filter(Boolean), yes: approve ? 'Yes, save it' : 'Yes, discard it', ...(approve ? {} : { effect: false }) } }
    );
  };
  // In "Live" nobody approves his own change in the app: that is what the e-mail is for.
  const live = isLive(S.settings);
  const byMail = (r) => live && r.by === user.id && r.action !== 'confirmDraft';
  /** Deletes, and what touches partners and investors, are for the owner alone. */
  const hawas = (r) => admin && !mayDecide(user, r);
  const waiting = mine.filter((r) => r.status === 'pending' && !byMail(r) && !hawas(r));
  return (
    <>
      <PageHeader
        title="Approvals"
        sub={
          admin
            ? live
              ? 'Every change of a saved entry waits for “Approve” in the e-mail. Requests of others can also be decided here.'
              : 'Changes and deletions asked for by others wait here. “Approve” makes the change now; both steps stay in the audit log.'
            : 'What you asked to change. Nothing changes before it is approved.'
        }
      />
      {admin && count('pending') > 0 && (
        <Callout
          tone="warn"
          icon={ClipboardCheckIcon}
          action={
            waiting.length > 1 && (
              <Button size="sm" variant="ok" icon={CheckIcon} disabled={busy} onClick={() => sure(waiting, true)}>
                {busy ? 'Working…' : `Approve all ${waiting.length}`}
              </Button>
            )
          }
        >
          {count('pending')} request{count('pending') === 1 ? '' : 's'} waiting. Tap one to see the old and the new value.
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
                  {r.action === 'confirmDraft' ? <DraftView r={r} /> : r.action === 'deleteMany' ? <DeleteView r={r} /> : <ChangeDiff r={r} />}
                  <div className="flex flex-wrap items-start gap-2 md:flex-col">
                    {r.status === 'pending' && byMail(r) && (
                      <p className="max-w-[260px] text-[13px]">
                        <b className="block">Approve it in the e-mail</b>
                        <span className="text-muted">It went to {approvalMails(S).join(', ')}. Open it and press “Approve”.</span>
                      </p>
                    )}
                    {r.status === 'pending' && hawas(r) && (
                      <p className="max-w-[260px] text-[13px]">
                        <b className="block">The owner decides this</b>
                        <span className="text-muted">Only he can delete.</span>
                      </p>
                    )}
                    {r.status === 'pending' && !byMail(r) && !hawas(r) && (admin || (r.action === 'confirmDraft' && r.by === user.id)) && (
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
                    <b>{r.label}</b> · {c.billNo(r.ref)}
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
                        {open === r.id ? 'Close' : admin && !byMail(r) && !hawas(r) ? 'Look and decide' : 'See details'}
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
        onOk={async (why) => (await decide(rejecting, false, why)) && setRejecting(null)}
      />
    </>
  );
}
