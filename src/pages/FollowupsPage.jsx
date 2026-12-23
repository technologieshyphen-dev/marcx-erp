import { CalendarClockIcon, CheckIcon, PhoneIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, DataTable, Field, Input, PageHeader, PromptDialog, Select, Sheet, Tabs } from '../components/ui.jsx';
import { FOLLOWUP_KINDS, addFollowup, alive, closeFollowup, snoozeFollowup } from '../lib/actions.js';
import { TODAY, fmtDate, waLink } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';

export function FollowupForm({ party, kind = 'payment', onClose }) {
  const { S, act, user } = useStore();
  const [f, setF] = useState({ party: party || '', kind, note: '', due: TODAY, assignee: user.id });
  return (
    <Sheet
      open
      onClose={onClose}
      title="New follow-up"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => addFollowup(s, f, user), { action: 'Added follow-up', ref: S.contacts.find((k) => k.id === f.party)?.name, detail: f.note }, 'Follow-up added') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        {!party && (
          <Field label="Party">
            <Select value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} options={[['', 'Choose…'], ...alive(S.contacts).map((k) => [k.id, `${k.name} · ${k.phone}`])]} />
          </Field>
        )}
        <Field label="What">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={Object.entries(FOLLOWUP_KINDS)} />
        </Field>
        <Field label="Note">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Call back about the AC bill" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due">
            <Input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
          </Field>
          <Field label="Who">
            <Select value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })} options={S.users.filter((u) => u.active && u.role !== 'investor').map((u) => [u.id, u.name])} />
          </Field>
        </div>
      </div>
    </Sheet>
  );
}

export function FollowupsTable({ rows }) {
  const { c, S, act, user } = useStore();
  const nav = useNavigate();
  const [done, setDone] = useState(null);
  const [snooze, setSnooze] = useState(null);
  const who = (id) => S.users.find((u) => u.id === id)?.name || '';
  return (
    <>
      <DataTable
        exportName="followups"
        rows={rows}
        empty="No follow-ups"
        onRow={(f) => nav(`/party/${f.party}`)}
        columns={[
          { key: 'due', label: 'Due', mobile: 'sub', render: (f) => <span className={f.status === 'open' && f.due < TODAY ? 'font-bold text-neg' : f.due === TODAY ? 'font-bold text-warn' : ''}>{fmtDate(f.due)}</span> },
          { key: 'p', label: 'Party', mobile: 'title', render: (f) => <b>{c.C(f.party).name}</b> },
          { key: 'k', label: 'What', render: (f) => <Badge tone={f.kind === 'bill' ? 'warn' : f.kind === 'payment' ? 'neg' : 'muted'}>{FOLLOWUP_KINDS[f.kind]}</Badge> },
          { key: 'n', label: 'Note', render: (f) => <span className="text-muted">{f.note}{f.result ? ` → ${f.result}` : ''}</span> },
          { key: 'a', label: 'Who', render: (f) => who(f.assignee) },
          { key: 's', label: 'Status', mobile: 'badge', render: (f) => <Badge tone={f.status === 'open' ? 'warn' : 'ok'}>{f.status === 'open' ? 'Open' : `Done · ${f.doneBy}`}</Badge> },
          {
            key: 'x',
            label: '',
            render: (f) =>
              f.status === 'open' && (
                <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <a href={`tel:${c.C(f.party).phone}`}>
                    <Button size="icon-sm" variant="ghost" icon={PhoneIcon} aria-label="Call" />
                  </a>
                  <a href={waLink(c.C(f.party).phone, f.kind === 'bill' ? `Hello ${c.C(f.party).name}, please send the original purchase bill / warranty card of the item you sold us. Thank you — ${S.settings.brand}` : `Hello ${c.C(f.party).name}, a gentle reminder from ${S.settings.brand}: ${f.note}`)} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="ghost">WhatsApp</Button>
                  </a>
                  <Button size="icon-sm" variant="ghost" icon={CalendarClockIcon} aria-label="Later" onClick={() => setSnooze(f)} />
                  <Button size="sm" variant="ok" icon={CheckIcon} onClick={() => setDone(f)}>
                    Done
                  </Button>
                </span>
              ),
          },
        ]}
      />
      <PromptDialog open={!!done} onClose={() => setDone(null)} title="Mark done" label="Result" okText="Done" onOk={(result) => act((s) => closeFollowup(s, { id: done.id, result }, user), { action: 'Follow-up done', ref: c.C(done.party).name, detail: result }) && setDone(null)} />
      <PromptDialog open={!!snooze} onClose={() => setSnooze(null)} title="Move to a later date" label="New due date" type="date" okText="Save" onOk={(due) => act((s) => snoozeFollowup(s, { id: snooze.id, due }), { action: 'Follow-up moved', ref: c.C(snooze.party).name, detail: due }) && setSnooze(null)} />
    </>
  );
}

export function FollowupsPage() {
  const { S, user } = useStore();
  const [tab, setTab] = useFilterParam('mine');
  const [add, setAdd] = useState(false);
  const all = (S.followups || []).slice().sort((a, b) => a.due.localeCompare(b.due));
  const open = all.filter((f) => f.status === 'open');
  const rows = tab === 'mine' ? open.filter((f) => f.assignee === user.id) : tab === 'due' ? open.filter((f) => f.due <= TODAY) : tab === 'open' ? open : all.filter((f) => f.status === 'done');
  return (
    <>
      <PageHeader
        title="Follow-ups"
        sub="Call back a seller for the bill, remind a dealer for payment — with due dates."
        actions={
          <Button icon={PlusIcon} onClick={() => setAdd(true)}>
            Follow-up
          </Button>
        }
      />
      <Card>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ['mine', 'Mine', open.filter((f) => f.assignee === user.id).length],
            ['due', 'Due today / late', open.filter((f) => f.due <= TODAY).length, 'neg'],
            ['open', 'All open', open.length],
            ['done', 'Done', all.length - open.length],
          ]}
        />
        <FollowupsTable rows={rows} />
      </Card>
      {add && <FollowupForm onClose={() => setAdd(false)} />}
    </>
  );
}
