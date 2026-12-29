import { ArrowLeftRightIcon, LockIcon, LockOpenIcon, MailCheckIcon, MailXIcon, PencilIcon, PiggyBankIcon, PlusIcon, UserPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { CapitalEntryForm, MoveCapitalForm, StatementBody } from '../components/capital.jsx';
import { Info, MoneyLines } from '../components/entry.jsx';
import { PayProfitSheet } from '../components/profit.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, Modal, PageHeader, PromptDialog, Segmented, Select, Sheet, Stat, Tabs, cx } from '../components/ui.jsx';
import { canAdd, isAdmin } from '../lib/access.js';
import { closeShare, payShare, savePerson, setInvestorTerms, setShare } from '../lib/actions.js';
import { GROUPS, INVESTOR_RATES } from '../lib/capital.js';
import { fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { useOpenParams } from '../lib/hooks.js';
import { periodName, periodShort } from '../lib/periods.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';

const METHOD = { items: 'profit of the items bought with their money', pct_profit: 'whole profit of the month', capital_days: 'profit by capital × days' };

function PersonForm({ person, onClose }) {
  const { act, c } = useStore();
  const [f, setF] = useState(() => (person ? { ...person, group: c.groupOf(person), of: c.ownerOf(person) } : { name: '', phone: '', email: '', kind: 'investor', group: 'investor', of: '', note: '' }));
  const partner = person?.kind === 'partner';
  const save = () => act((s) => savePerson(s, { ...f, ...(partner ? {} : { kind: f.group === 'partner' && !f.of ? 'partner' : 'investor', of: f.group === 'partner' ? f.of : '' }) }), { action: person ? 'Edited partner / investor' : 'Added partner / investor', ref: f.name }, 'Saved') && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={person ? person.name : 'New person or account'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Name" required>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        {!partner && (
          <Field label="Group" hint={GROUPS[f.group].hint}>
            <Select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} options={Object.entries(GROUPS).map(([id, g]) => [id, g.label])} />
          </Field>
        )}
        {!partner && f.group === 'partner' && (
          <Field label="Which partner" hint="This account is added to his own account, like “Momi card” to Momi">
            <Select value={f.of} onChange={(e) => setF({ ...f, of: e.target.value })} options={[['', 'A new partner of his own'], ...c.partners().filter((p) => p.id !== person?.id).map((p) => [p.id, `Part of ${p.name}`])]} />
          </Field>
        )}
        <Field label="E-mail" hint="Proof with the entry number is sent here: money in, money back, profit share, profit paid">
          <Input type="email" inputMode="email" autoCapitalize="none" value={f.email || ''} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@gmail.com" />
        </Field>
        <Field label="Mobile (for WhatsApp)">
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
  const [f, setF] = useState({ id: person.id, from: c.curPeriod(), method: cur?.method || 'items', pct: cur?.pct || 12, every: cur?.every || 'month', note: '' });
  const periods = [...new Set([...c.months(), c.curPeriod(), month])].sort();
  const usual = INVESTOR_RATES.includes(+f.pct);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Profit share of ${person.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => setInvestorTerms(s, f, user.name), { action: 'Set investor profit share', ref: person.name, detail: `${f.pct}% · ${METHOD[f.method]} · every ${f.every} · from ${f.from}` }, 'Saved') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Rate" required>
          <div className="flex flex-wrap gap-2">
            {INVESTOR_RATES.map((r) => (
              <button key={r} type="button" aria-pressed={+f.pct === r} onClick={() => setF({ ...f, pct: r })} className={cx('h-12 min-w-[58px] rounded-xl border px-3 text-[15px] font-bold', +f.pct === r ? 'border-brand bg-brand text-brand-ink' : 'border-line bg-surface')}>
                {r}%
              </button>
            ))}
            {!usual && <Input type="number" aria-label="Other rate" className="!w-24" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} />}
          </div>
        </Field>
        <Field label="Worked out">
          <Segmented value={f.every} onChange={(every) => setF({ ...f, every })} options={[['month', 'Every month'], ['week', 'Every week']]} />
        </Field>
        <Field label="From month">
          <Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} options={periods.map((p) => [p, periodShort(p)])} />
        </Field>
        <Field label="Of which profit">
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={[['items', 'Items bought with their money (usual)'], ['capital_days', 'Whole profit, by capital × days'], ['pct_profit', 'Whole profit of the month']]} />
        </Field>
        <Hint>{f.method === 'items' ? 'Mark a purchase with “Paid from investor money”. When that item is sold, their share is: (sale − purchase − its part of the expenses) × rate. If nothing is marked, it is worked out by capital × days.' : f.method === 'capital_days' ? 'Their part of the profit = their capital × days ÷ all capital × days. They get the rate of that part.' : 'They get the rate of the whole month’s profit, nothing in a month with a loss.'}</Hint>
        {person.terms?.length > 0 && (
          <div className="rounded-xl bg-surface2 p-3 text-[12.5px]">
            <b>Till now</b>
            {person.terms.map((t) => (
              <div key={t.from}>
                From {periodShort(t.from)}: {t.pct}%, {METHOD[t.method]}{t.every === 'week' ? ', every week' : ''}
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

const span = (x) => `${fmtDate(x.from)} to ${fmtDate(x.to)}`;
const shareName = (x) => (/-W\d$/.test(x.key) ? `Week ${x.key.slice(-1)} of ${periodName(x.period)}` : periodName(x.period));

/** One period of an investor: every item, the expenses, the rate, and closing or paying it. x comes from the engine or, for his own login, from the server. */
function ShareCard({ x, name, own, start }) {
  const { act, user } = useStore();
  const change = useChange();
  const admin = !own && isAdmin(user);
  const [open, setOpen] = useState(!!start);
  const [edit, setEdit] = useState(null);
  const [pay, setPay] = useState(false);
  const [again, setAgain] = useState(false);
  const state = x.closed ? (x.toPay > 0.5 ? ['warn', `${inr(x.toPay)} to pay`] : x.share > 0 ? ['ok', 'Paid'] : ['muted', 'Closed']) : x.ended ? ['warn', 'Ready to close'] : ['muted', 'Running'];
  return (
    <li className="rounded-2xl border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <b className="block text-[14px]">{shareName(x)}</b>
          <span className="block text-[12px] text-muted">{span(x)}</span>
        </span>
        <Badge tone={state[0]}>{state[1]}</Badge>
        <b className="num text-[16px]">{inr(x.share)}</b>
      </button>
      {open && (
        <div className="grid gap-3 border-t border-line px-4 py-4">
          {x.items?.length > 0 && (
            <DataTable
              dense
              rows={x.items.map((i, n) => ({ ...i, id: n }))}
              columns={[
                { key: 'n', label: 'Item', mobile: 'title', render: (i) => <span><b>{i.name}</b>{i.type === 'return' && <Badge tone="neg" className="ml-1.5">came back</Badge>}<span className="block text-[12px] text-muted">{i.bill ? `${i.bill} · ` : ''}{fmtDate(i.date)}{i.part < 0.999 ? ` · ${Math.round(i.part * 100)}% their money` : ''}</span></span> },
                { key: 's', label: 'Sold', num: true, render: (i) => inr(i.price) },
                { key: 'c', label: 'Bought', num: true, render: (i) => inr(i.cost) },
                { key: 'e', label: 'Expenses', num: true, render: (i) => inr(i.own + i.fair) },
                { key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (i) => <span className={i.profit < 0 ? 'text-neg' : ''}>{inr(i.profit)}</span> },
              ]}
            />
          )}
          <MoneyLines
            rows={[
              x.items?.length > 0 && { label: 'Sale − purchase of these items', amount: x.items.reduce((a, i) => a + i.price - i.cost, 0) },
              x.expenses != null && { label: 'Expenses of these items', sub: x.rec?.expenses != null && !x.closed ? `Corrected by hand (worked out: ${inr(x.autoExpenses || 0)})` : 'Delivery, commission and a fair part of the other costs, by sale price', amount: -x.expenses },
              x.profit != null && { label: 'Profit from their money', amount: x.profit, strong: true, tone: x.profit < 0 ? 'neg' : '' },
              { label: `Share${x.pct ? ` · ${x.pct}%` : ''}`, sub: x.how, amount: x.share, strong: true, tone: 'pos' },
              x.paid > 0 && { label: 'Paid', amount: -x.paid },
            ]}
          />
          {admin && (
            <div className="flex flex-wrap gap-2">
              {!x.closed && (
                <Button variant="secondary" icon={PencilIcon} onClick={() => setEdit({ expenses: x.rec?.expenses ?? '', fixed: x.rec?.fixed ?? '', note: x.rec?.note || '' })}>
                  Correct
                </Button>
              )}
              {!x.closed && x.ended && (x.pct > 0 || x.method === 'hand') && (
                <Button icon={LockIcon} onClick={() => act((s) => closeShare(s, { who: x.who, key: x.key }, user.name), { action: 'Closed an investor’s share', ref: name, detail: `${shareName(x)} · ${inr(x.share)}` }, 'Closed. The share is written to the account')}>
                  Close and write the share
                </Button>
              )}
              {x.closed && x.toPay > 0.5 && <Button onClick={() => setPay(true)}>Mark paid</Button>}
              {x.closed && !x.paid && !x.rec?.closing && (
                <Button variant="ghost" icon={LockOpenIcon} onClick={() => setAgain(true)}>
                  Open again
                </Button>
              )}
              {!x.ended && !x.closed && <Hint className="self-center">It can be closed after {fmtDate(x.to)}.</Hint>}
            </div>
          )}
        </div>
      )}
      {edit && (
        <Sheet
          open
          onClose={() => setEdit(null)}
          title={`Correct ${shareName(x)}`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button onClick={() => act((s) => setShare(s, { who: x.who, key: x.key, ...edit }), { action: 'Corrected investor share', ref: name, detail: `${shareName(x)} · expenses ${edit.expenses || 'worked out'} · share ${edit.fixed || 'worked out'} · ${edit.note}` }, 'Saved') && setEdit(null)}>Save</Button>
            </>
          }
        >
          <div className="grid gap-3">
            <Field label="Expenses of these items" hint={`Empty = worked out (${inr(x.autoExpenses || 0)})`}>
              <Input type="number" inputMode="decimal" value={edit.expenses} onChange={(e) => setEdit({ ...edit, expenses: e.target.value })} />
            </Field>
            <Field label="Or enter the share itself" hint="Empty = worked out from the items">
              <Input type="number" inputMode="decimal" value={edit.fixed} onChange={(e) => setEdit({ ...edit, fixed: e.target.value })} />
            </Field>
            <Field label="Note" required={edit.fixed !== ''}>
              <Input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="Why it is entered by hand" />
            </Field>
          </div>
        </Sheet>
      )}
      {pay && <PayProfitSheet name={name} what={`Profit share, ${shareName(x)}`} open={x.toPay} run={(s, f) => payShare(s, { ...f, id: x.rec.id })} onClose={() => setPay(false)} />}
      <PromptDialog open={again} onClose={() => setAgain(false)} title={`Open ${shareName(x)} again?`} label="Reason" okText="Open again" tone="danger" onOk={(reason) => change('reopenShare', { id: x.rec.id, reason }, { ref: `${name} · ${shareName(x)}`, okMessage: 'Open again' }) && setAgain(false)} />
    </li>
  );
}

/** One person: the account, the profit share with its working, the e-mails that were sent. */
function PersonDetail({ id, onClose, onEdit, onEntry, onMove }) {
  const { c, S, user } = useStore();
  const admin = isAdmin(user);
  const p = c.person(id);
  const group = c.groupOf(p);
  const [params] = useSearchParams();
  const outside = group === 'investor';
  const [tab, setTab] = useState(params.get('m') && outside ? 'share' : 'account');
  const [terms, setTerms] = useState(false);
  const t = c.termsAt(p, c.curPeriod());
  const mails = (S.mails || []).filter((m) => m.kind === 'proof' && (m.who === id || c.withParts(id).includes(m.who)));
  const shares = outside ? c.shareHistory(id) : [];
  const stock = c.fundedBy(id).flatMap((pb) => pb.lines.map((u) => ({ u: c.U(u), pb }))).filter((x) => x.u && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(x.u.status));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={p.name}
      sub={`${GROUPS[group].one}${p.kind === 'partner' ? ` · ${c.splitAt(c.curPeriod())[p.id] ?? 0}% of the final profit` : outside && t ? ` · ${t.pct}%, ${t.every === 'week' ? 'every week' : 'every month'}` : ''}`}
      footer={
        <>
          {admin && (
            <Button variant="secondary" icon={PencilIcon} onClick={() => onEdit(p)}>
              Edit
            </Button>
          )}
          {canAdd(user, 'investors') && (
            <>
              <Button variant="secondary" icon={ArrowLeftRightIcon} onClick={() => onMove(id)}>
                Move
              </Button>
              <Button icon={PlusIcon} onClick={() => onEntry(id)}>
                Money in or out
              </Button>
            </>
          )}
        </>
      }
    >
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[['account', 'Account'], ...(outside ? [['share', 'Profit share']] : []), ['mails', 'E-mails sent', mails.length]]} />
      {tab === 'account' && <StatementBody who={id} />}
      {tab === 'share' && (
        <div className="grid gap-4">
          <Callout tone={t ? 'info' : 'warn'} title={t ? `${t.pct}% of the ${METHOD[t.method]}` : 'No profit share is set yet'} action={admin && <Button size="sm" onClick={() => setTerms(true)}>{t ? 'Change' : 'Set the rate'}</Button>}>
            {t ? `Worked out ${t.every === 'week' ? 'every week' : 'every month'}, since ${periodShort(t.from)}.` : 'Set the rate first: 12, 13, 14, 16 or 18%.'}
          </Callout>
          {stock.length > 0 && <Hint>{stock.length} item{stock.length === 1 ? '' : 's'} bought with their money {stock.length === 1 ? 'is' : 'are'} not sold yet ({inr(stock.reduce((a, x) => a + (+x.u.price || 0) * c.fundPart(x.pb, id), 0))}).</Hint>}
          {shares.length ? (
            <ul className="grid gap-3">
              {shares.map((x) => (
                <ShareCard key={x.key} x={x} name={p.name} start={params.get('m') === x.period} />
              ))}
            </ul>
          ) : (
            <Empty text="The first share shows here when a rate is set" />
          )}
        </div>
      )}
      {tab === 'mails' &&
        (mails.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {mails.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-3.5 py-2.5 text-[13px]">
                {m.ok ? <MailCheckIcon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-ok" /> : <MailXIcon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-neg" />}
                <span className="min-w-0 flex-1">
                  <b className="block">{m.subject}</b>
                  <span className="text-muted">{fmtDateTime(m.at)} · {m.to}{m.ok ? '' : ` · not sent: ${m.error}`}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={p.email ? 'No e-mail was sent yet. The next entry sends one.' : 'No e-mail address is entered. Press Edit and add it; then every entry sends a proof.'} />
        ))}
      {terms && <TermsForm person={p} onClose={() => setTerms(false)} />}
    </Modal>
  );
}

/** The login of a partner or outside investor: only this one account, to read. */
export function MyAccount() {
  const { S, c, user } = useStore();
  const p = c.byId(S.investors, user.investorId);
  if (!p) return <Empty icon={PiggyBankIcon} text="Your login is not linked to an account yet. Ask the office." />;
  const m = S.mine || {};
  return (
    <>
      <PageHeader title="My account" ml="Ente nikshepam" sub={`${p.name} · ${S.settings.company}. You can read here; nothing can be changed.`} />
      <Card title="Money in, money back, profit">
        <StatementBody who={p.id} />
      </Card>
      {m.kind === 'investor' && (
        <Card title="Profit worked out from my money" sub={m.stock?.length ? `${m.stock.length} item${m.stock.length === 1 ? '' : 's'} bought with your money still to sell` : ''}>
          {m.shares?.length ? (
            <ul className="grid gap-3">
              {m.shares.map((x) => (
                <ShareCard key={x.key} own x={{ ...x, who: p.id, ended: true }} name={p.name} />
              ))}
            </ul>
          ) : (
            <Empty text="Nothing yet" />
          )}
          {m.stock?.length > 0 && <MoneyLines className="mt-4" rows={m.stock.map((u, i) => ({ key: i, label: u.name, sub: `bought ${fmtDate(u.date)}, not sold yet`, amount: u.price }))} />}
        </Card>
      )}
      {m.kind === 'partner' && (
        <Card title="My share of the profit" sub="It is written to your account when a month is closed">
          <DataTable
            rows={m.months || []}
            rowKey={(r) => r.period}
            empty="Nothing yet"
            columns={[
              { key: 'p', label: 'Month', mobile: 'title', render: (r) => <b>{periodName(r.period)}</b> },
              { key: 'pc', label: 'Share', mobile: 'sub', render: (r) => `${r.pct}%${r.closed ? '' : ' · so far, month not closed'}` },
              { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (r) => <span className={r.share < 0 ? 'text-neg' : ''}>{inr(r.share)}</span> },
              { key: 'd', label: 'Paid', num: true, render: (r) => inr(r.paid) },
              { key: 's', label: '', mobile: 'badge', render: (r) => <Badge tone={!r.closed ? 'muted' : r.toPay > 0.5 ? 'warn' : 'ok'}>{!r.closed ? 'Open' : r.toPay > 0.5 ? `${inr(r.toPay)} to come` : 'Settled'}</Badge> },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export function InvestorsPage() {
  const { user } = useStore();
  return user.role === 'investor' ? <MyAccount /> : <AllPeople />;
}

function AllPeople() {
  const { c, user } = useStore();
  const admin = isAdmin(user);
  const mayAdd = canAdd(user, 'investors');
  const { isNew, setNew, openId, setOpenId } = useOpenParams();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(null);
  const [entry, setEntry] = useState(null);
  const [move, setMove] = useState(null);
  const g = c.capitalGroups();
  const tab = params.get('t') || 'all';
  const shown = g.list.filter((x) => (tab === 'all' ? x.rows.length : x.id === tab));
  const paidOut = (r) => c.capLedger(r.ids);
  return (
    <>
      <PageHeader
        title="Partners & investors"
        sub="Who put how much money into the company, in separate groups"
        actions={
          <>
            {admin && (
              <Button variant="secondary" icon={UserPlusIcon} onClick={() => setForm({})}>
                New person
              </Button>
            )}
            {mayAdd && (
              <>
                <Button variant="secondary" icon={ArrowLeftRightIcon} onClick={() => setMove('')}>
                  Move between accounts
                </Button>
                <Button icon={PlusIcon} onClick={() => setEntry('')}>
                  Money in or out
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-5">
        <Stat label="All money put in now" value={inr(g.putIn)} sub="after withdrawals" icon={PiggyBankIcon} onClick={() => setParams({}, { replace: true })} className="col-span-2 lg:col-span-1" />
        {g.list.map((x) => (
          <Stat key={x.id} label={x.label} value={inr(x.putIn)} sub={x.rows.length === 1 ? '1 account' : `${x.rows.length} accounts`} tone={x.id === 'partner' ? 'brand' : x.id === 'investor' ? 'accent' : 'muted'} onClick={() => setParams({ t: x.id }, { replace: true })} />
        ))}
      </div>
      <Tabs value={tab} onChange={(t) => setParams(t === 'all' ? {} : { t }, { replace: true })} items={[['all', 'All'], ...g.list.map((x) => [x.id, x.label, x.rows.length])]} />
      {shown.map((x) => (
        <Card key={x.id} title={x.label} sub={x.hint}>
          <DataTable
            exportName={`accounts-${x.id}`}
            rows={x.rows}
            rowKey={(r) => r.p.id}
            onRow={(r) => setOpenId(r.p.id)}
            empty="Nobody in this group"
            columns={[
              {
                key: 'n',
                label: 'Name',
                mobile: 'title',
                render: (r) => (
                  <span className="block md:min-w-[120px]">
                    <b>{r.p.name}</b>
                    {r.parts.length > 0 && <span className="block text-[12px] text-muted">with {r.parts.map((q) => `${q.p.name} ${inr(q.putIn)}`).join(', ')}</span>}
                  </span>
                ),
              },
              {
                key: 't',
                label: 'Profit share',
                mobile: 'sub',
                render: (r) => {
                  if (x.id === 'partner') return `${c.splitAt(c.curPeriod())[r.p.id] ?? 0}% of the final profit`;
                  if (x.id !== 'investor') return 'No share';
                  const t = c.termsAt(r.p, c.curPeriod());
                  return t ? `${t.pct}%, ${t.every === 'week' ? 'every week' : 'every month'}` : 'Rate not set';
                },
              },
              { key: 'cap', label: 'Money put in now', num: true, mobile: 'amount', render: (r) => <b className={r.putIn < 0 ? 'text-neg' : ''}>{inr(r.putIn)}</b> },
              { key: 'cr', label: 'Profit written', num: true, render: (r) => inr(paidOut(r).credited - paidOut(r).debited) },
              { key: 'pd', label: 'Profit paid', num: true, render: (r) => inr(paidOut(r).paid) },
              { key: 'b', label: 'Balance', num: true, render: (r) => inr(r.balance) },
              { key: 'm', label: 'E-mail', render: (r) => (r.p.email ? <span className="text-[12.5px]">{r.p.email}</span> : x.id === 'company' ? '' : <span className="text-[12.5px] text-muted">not entered</span>) },
            ]}
            foot={['Total', '', inr(x.putIn), '', '', inr(x.balance), '']}
            footMobile={`Total ${inr(x.putIn)}`}
          />
        </Card>
      ))}
      <Callout>
        Grand total {inr(g.putIn)}. It is the “A · Money put in now” of the total profit.
        <Info label="Which group?">An account called “&lt;partner&gt; card” is counted with that partner. Names with “Company” or “Kuri” are company money, “Extra …” is a separate account. Open a person and press Edit to change the group.</Info>
      </Callout>
      {form && <PersonForm person={form.id ? form : null} onClose={() => setForm(null)} />}
      {(entry !== null || isNew) && <CapitalEntryForm who={entry || ''} onClose={() => (setEntry(null), setNew(false))} />}
      {move !== null && <MoveCapitalForm from={move} onClose={() => setMove(null)} />}
      {openId && c.person(openId).name !== '—' && <PersonDetail id={c.ownerOf(c.person(openId)) || openId} onClose={() => setOpenId('')} onEdit={setForm} onEntry={setEntry} onMove={setMove} />}
    </>
  );
}
