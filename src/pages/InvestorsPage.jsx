import { CalculatorIcon, PencilIcon, PiggyBankIcon, PlusIcon, UserPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { CapitalEntryForm, CapitalStatement } from '../components/capital.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, PageHeader, Segmented, Select, Sheet, Stat } from '../components/ui.jsx';
import { can, isAdmin } from '../lib/access.js';
import { savePerson, setInvestorTerms } from '../lib/actions.js';
import { fmtDate, inr } from '../lib/format.js';
import { periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';

const METHOD = {
  pct_profit: 'X% of monthly net profit',
  capital_days: 'X% of the profit earned on their capital (capital × days)',
};

function PersonForm({ person, kind, onClose }) {
  const { act } = useStore();
  const [f, setF] = useState(person || { name: '', phone: '', kind, note: '' });
  return (
    <Sheet
      open
      onClose={onClose}
      title={person ? `Edit ${person.name}` : kind === 'partner' ? 'New partner' : 'New investor'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => savePerson(s, f), { action: person ? 'Edited investor' : `Added ${f.kind}`, ref: f.name }, 'Saved') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Name">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Mobile (for WhatsApp statements)">
          <Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d]/g, '').slice(-10) })} />
        </Field>
        <Field label="Note">
          <Input value={f.note || ''} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}

function TermsForm({ person, onClose }) {
  const { c, act, user, month } = useStore();
  const cur = c.termsAt(person, c.curPeriod());
  const [f, setF] = useState({ id: person.id, from: c.curPeriod(), method: cur?.method || 'capital_days', pct: cur?.pct || '', note: '' });
  const periods = [...new Set([...c.months(), c.curPeriod(), month])].sort();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Profit share · ${person.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => setInvestorTerms(s, f, user.name), { action: 'Set investor profit share', ref: person.name, detail: `${f.pct}% · ${METHOD[f.method]} from ${f.from}` }, 'Saved') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="How the share is worked out">
          <Segmented
            value={f.method}
            onChange={(v) => setF({ ...f, method: v })}
            options={[
              ['capital_days', 'Capital × days'],
              ['pct_profit', '% of net profit'],
            ]}
          />
        </Field>
        <Hint>{f.method === 'capital_days' ? 'Money is pooled, so their part of the profit = their capital-days ÷ all capital-days (partners + investors). They get X% of that part. A withdrawal lowers their capital from that day.' : 'They get X% of the whole month’s net profit (nothing in a loss month).'}</Hint>
        <div className="grid grid-cols-2 gap-3">
          <Field label="X %">
            <Input type="number" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} />
          </Field>
          <Field label="From period">
            <Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} options={periods.map((p) => [p, periodShort(p)])} />
          </Field>
        </div>
        <Field label="Note">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="As agreed on …" />
        </Field>
        {person.terms?.length > 0 && (
          <div className="rounded-xl bg-surface2 p-3 text-[12.5px]">
            <b>Earlier terms</b>
            {person.terms.map((t) => (
              <div key={t.from}>
                From {periodShort(t.from)}: {t.pct}% · {METHOD[t.method]} {t.by ? `· set by ${t.by}` : ''}
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Capital-days working for one investor in a period. */
function CapDaysCard({ who, period }) {
  const { c } = useStore();
  const d = c.capitalDays(who, period);
  const m = c.monthProfit(period);
  const r = m.investors.find((x) => x.p.id === who);
  return (
    <Card title={`Working · ${periodShort(period)}`} sub={periodSpan(period, c.RULES)} icon={CalculatorIcon}>
      <DataTable
            exportName={`capital-days-${period}`}
        dense
        rows={d.steps}
        rowKey={(s) => s.from}
        empty="No capital in this period"
        columns={[
          { key: 'f', label: 'From', render: (s) => fmtDate(s.from) },
          { key: 't', label: 'To', render: (s) => fmtDate(s.to) },
          { key: 'd', label: 'Days', num: true, render: (s) => s.days },
          { key: 'c', label: 'Capital', num: true, render: (s) => inr(s.capital) },
          { key: 'cd', label: 'Capital-days', num: true, mobile: 'amount', render: (s) => Math.round(s.capDays).toLocaleString('en-IN') },
        ]}
        foot={['Total', '', d.steps.reduce((a, s) => a + s.days, 0), '', Math.round(d.total).toLocaleString('en-IN')]}
      />
      <p className="mt-3 text-[12.5px]">
        Net profit {inr(m.net)} · all capital-days {Math.round(m.poolCapDays).toLocaleString('en-IN')} · <b>{r ? `${r.how} = ${inr(r.share)}` : 'no profit share agreed'}</b>
      </p>
    </Card>
  );
}

export function InvestorsPage() {
  const { c, user, month } = useStore();
  const admin = isAdmin(user) || user.role === 'accountant';
  const own = user.role === 'investor';
  const list = own ? c.investors().filter((p) => p.id === user.investorId) : c.investors();
  const [form, setForm] = useState(null);
  const [terms, setTerms] = useState(null);
  const [entry, setEntry] = useState(null);
  const [stmt, setStmt] = useState(null);
  const [work, setWork] = useState(own ? user.investorId : '');
  const total = list.reduce((a, p) => a + c.capBalance(p.id), 0);
  if (own && !list.length) return <Empty icon={PiggyBankIcon} text="Your login is not linked to an investor account yet. Ask the office." />;
  return (
    <>
      <PageHeader
        title={own ? 'My investment' : 'Investors'}
        sub="Outside investors: invest, withdraw, profit share credited, profit paid — with a running balance. Partners are on Partners & profit."
        actions={
          admin &&
          !own && (
            <>
              <Button variant="secondary" icon={UserPlusIcon} onClick={() => setForm({ kind: 'investor' })}>
                New investor
              </Button>
              <Button icon={PlusIcon} onClick={() => setEntry(list[0]?.id || '')} disabled={!list.length}>
                Invest / withdraw
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={own ? 'My balance' : 'Investors’ capital'} value={inr(total)} icon={PiggyBankIcon} />
        <Stat label="Profit credited (all time)" value={inr(list.reduce((a, p) => a + c.capLedger(p.id).credited, 0))} tone="ok" />
        <Stat label="Profit paid out" value={inr(list.reduce((a, p) => a + c.capLedger(p.id).paid, 0))} tone="warn" />
      </div>
      <Card>
        <DataTable
          exportName="investors"
          rows={list}
          onRow={(p) => setStmt(p.id)}
          empty="No outside investors yet"
          columns={[
            { key: 'n', label: 'Investor', mobile: 'title', render: (p) => <b>{p.name}</b> },
            {
              key: 't',
              label: 'Profit share now',
              mobile: 'sub',
              render: (p) => {
                const t = c.termsAt(p, c.curPeriod());
                return t ? `${t.pct}% · ${t.method === 'capital_days' ? 'capital × days' : 'of net profit'}` : <Badge tone="warn">Not set</Badge>;
              },
            },
            { key: 'cap', label: 'Capital now', num: true, render: (p) => inr(c.capitalOn(p.id, '9999-12-31')) },
            { key: 'cr', label: 'Profit credited', num: true, render: (p) => inr(c.capLedger(p.id).credited) },
            { key: 'pd', label: 'Paid out', num: true, render: (p) => inr(c.capLedger(p.id).paid) },
            { key: 'b', label: 'Balance', num: true, mobile: 'amount', render: (p) => <b>{inr(c.capBalance(p.id))}</b> },
            {
              key: 'x',
              label: '',
              render: (p) => (
                <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="ghost" icon={CalculatorIcon} onClick={() => setWork(p.id)}>
                    Working
                  </Button>
                  {admin && !own && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setTerms(p)}>
                        Share %
                      </Button>
                      <Button size="icon-sm" variant="ghost" icon={PencilIcon} aria-label="Edit" onClick={() => setForm(p)} />
                    </>
                  )}
                </span>
              ),
            },
          ]}
        />
      </Card>
      {work && (
        <div className="mt-4">
          <CapDaysCard who={work} period={month} />
        </div>
      )}
      <div className="mt-4">
        <Callout>Withdrawals reduce an investor&apos;s capital from that date, so the next capital-days count drops. Profit shares are credited when a month is closed on Partners &amp; profit.</Callout>
      </div>
      {form && <PersonForm person={form.id ? form : null} kind={form.kind || 'investor'} onClose={() => setForm(null)} />}
      {terms && <TermsForm person={terms} onClose={() => setTerms(null)} />}
      {entry !== null && <CapitalEntryForm who={entry} kinds={['introduced', 'withdrawn', 'profit_paid']} onClose={() => setEntry(null)} />}
      {stmt && <CapitalStatement who={stmt} onClose={() => setStmt(null)} />}
    </>
  );
}
