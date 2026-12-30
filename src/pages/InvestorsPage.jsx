import { ArrowLeftRightIcon, LockIcon, LockOpenIcon, MailCheckIcon, MailXIcon, PencilIcon, PiggyBankIcon, PlusIcon, Trash2Icon, UserPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { CapitalEntryForm, MoveCapitalForm, StatementBody } from '../components/capital.jsx';
import { Info, MoneyLines } from '../components/entry.jsx';
import { InvestorProfit } from '../components/investorprofit.jsx';
import { PayProfitSheet } from '../components/profit.jsx';
import { useRemove } from '../components/remove.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, Modal, PageHeader, PromptDialog, Segmented, Select, Sheet, Stat, Tabs, cx } from '../components/ui.jsx';
import { canAdd, isAdmin } from '../lib/access.js';
import { closeShare, payShare, savePerson, setInvestorTerms, setShare } from '../lib/actions.js';
import { GROUPS, INVESTOR_RATES } from '../lib/capital.js';
import { fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { INVESTOR_MAILS } from '../lib/mails.js';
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
        <Field label="E-mail" hint="They get an e-mail when money comes in or goes out, and when a commission, a profit or a profit share is paid">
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
  const [f, setF] = useState({ id: person.id, from: c.curPeriod(), method: cur?.method || 'hand', pct: cur?.pct || '', every: cur?.every || 'month', note: '' });
  const periods = [...new Set([...c.months(), c.curPeriod(), month])].sort();
  const hand = f.method === 'hand';
  const words = (t) => (t.method === 'hand' ? 'By hand' : `${t.pct}%, ${METHOD[t.method]}`);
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
          <Button onClick={() => act((s) => setInvestorTerms(s, f, user.name), { action: 'Set investor profit share', ref: person.name, detail: `${words(f)} · every ${f.every} · from ${f.from}` }, 'Saved') && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="How is the share decided?">
          <Segmented value={hand ? 'hand' : 'rate'} onChange={(v) => setF({ ...f, method: v === 'hand' ? 'hand' : 'items' })} options={[['hand', 'By hand'], ['rate', 'Fixed %']]} />
        </Field>
        <Hint>{hand ? 'You type the amount or the % for each month. The app shows the profit made with their money, and works out the other one.' : 'The app works the share out by itself with this %.'}</Hint>
        {!hand && (
          <Field label="Rate" required>
            <PercentPick value={f.pct} onChange={(pct) => setF({ ...f, pct })} />
          </Field>
        )}
        <Field label="Decided">
          <Segmented value={f.every} onChange={(every) => setF({ ...f, every })} options={[['month', 'Every month'], ['week', 'Every week']]} />
        </Field>
        <Field label="From month">
          <Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} options={periods.map((p) => [p, periodShort(p)])} />
        </Field>
        {!hand && (
          <>
            <Field label="Of which profit">
              <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={[['items', 'Items bought with their money (usual)'], ['capital_days', 'Whole profit, by capital × days'], ['pct_profit', 'Whole profit of the month']]} />
            </Field>
            <Hint>{f.method === 'items' ? 'Mark a purchase with “Paid from investor money”. When that item is sold, their share is: (sale − purchase − its part of the expenses) × rate. If nothing is marked, it is worked out by capital × days.' : f.method === 'capital_days' ? 'Their part of the profit = their capital × days ÷ all capital × days. They get the rate of that part.' : 'They get the rate of the whole month’s profit, nothing in a month with a loss.'}</Hint>
          </>
        )}
        {person.terms?.length > 0 && (
          <div className="rounded-xl bg-surface2 p-3 text-[12.5px]">
            <b>Till now</b>
            {person.terms.map((t) => (
              <div key={t.from}>
                From {periodShort(t.from)}: {words(t)}{t.every === 'week' ? ', every week' : ''}
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** The usual rates to tap, and a box for any other %. */
function PercentPick({ value, onChange, disabled, rates = INVESTOR_RATES }) {
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Input type="number" inputMode="decimal" min="0" max="100" step="0.01" aria-label="Percent" className="!h-12 pr-9 text-[17px] font-bold" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-muted">%</span>
      </div>
      <div className={cx('flex flex-wrap gap-1.5', !rates.length && 'hidden')}>
        {rates.map((r) => (
          <button key={r} type="button" disabled={disabled} aria-pressed={value !== '' && +value === r} onClick={() => onChange(r)} className={cx('h-10 min-w-[50px] rounded-xl border px-2 text-[13.5px] font-bold disabled:opacity-40', value !== '' && +value === r ? 'border-brand bg-brand text-brand-ink' : 'border-line bg-surface')}>
            {r}%
          </button>
        ))}
      </div>
    </div>
  );
}

const two = (n) => Math.round(n * 100) / 100;

/** The owner types the amount or the %. The other one, and the % of the money put in, show at once. */
function WriteShareSheet({ x, name, agreed, onClose }) {
  const { act } = useStore();
  const byPct = x.rec?.handPct != null && x.rec.handPct !== '';
  const [f, setF] = useState({ from: byPct ? 'pct' : 'amount', amount: x.rec?.fixed ?? '', pct: byPct ? x.rec.handPct : '', expenses: x.rec?.expenses ?? '', note: x.rec?.note || '' });
  const items = x.items?.length > 0;
  const profit = items ? Math.round(x.gross - (f.expenses === '' ? x.autoExpenses || 0 : +f.expenses || 0)) : x.profit || 0;
  // the % is of the profit, or of the money they put in (the only one possible in a month with a loss)
  const [of, setOf] = useState(byPct ? x.rec.pctOf || 'profit' : profit > 0 ? 'profit' : 'money');
  const base = of === 'money' ? x.money || 0 : profit;
  const amount = f.from === 'amount' ? f.amount : f.pct === '' ? '' : Math.max(0, Math.round((base * +f.pct) / 100));
  const pct = f.from === 'pct' ? f.pct : f.amount === '' || base <= 0 ? '' : two((+f.amount / base) * 100);
  const both = [profit > 0 && [profit, 'profit from their money'], x.money > 0 && [x.money, `${inr(x.money)} they put in`]].filter(Boolean);
  const empty = amount === '';
  const save = () =>
    act((s) => setShare(s, { who: x.who, key: x.key, expenses: f.expenses, fixed: f.from === 'amount' ? f.amount : '', pct: f.from === 'pct' ? f.pct : '', pctOf: of, note: f.note }), { action: 'Wrote investor share', ref: name, detail: `${shareName(x)} · ${empty ? 'empty' : `${inr(+amount)}${pct === '' ? '' : ` (${pct}% of the ${of === 'money' ? 'money put in' : 'profit'})`}`}${f.expenses === '' ? '' : ` · expenses ${f.expenses}`}${f.note ? ` · ${f.note}` : ''}` }, 'Saved') && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Share of ${name}, ${shareName(x)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <MoneyLines
          rows={[
            { label: 'Money they put in', sub: 'on average in these days', amount: x.money || 0 },
            { label: 'Profit from their money', sub: items ? `${x.items.filter((i) => i.type === 'sale').length} item(s) sold, after expenses` : 'No item is marked with their money. Their part of the whole profit, by money and days', amount: profit, strong: true, tone: profit < 0 ? 'neg' : 'pos' },
          ]}
        />
        <div className="grid items-start gap-3">
          <Field label="Amount ₹">
            <Input type="number" inputMode="decimal" min="0" className="!h-12 text-[17px] font-bold" value={amount} onChange={(e) => setF({ ...f, from: 'amount', amount: e.target.value })} />
          </Field>
          <Field label="Or percent %">
            <div className="grid gap-2">
              <Segmented value={of} onChange={setOf} options={[['profit', 'of the profit'], ['money', 'of their money']]} />
              <PercentPick value={pct} rates={of === 'profit' ? INVESTOR_RATES : []} disabled={base <= 0} onChange={(v) => setF({ ...f, from: 'pct', pct: v })} />
              {base <= 0 && <Hint>{of === 'profit' ? 'There was no profit from their money in these days. Choose “of their money”, or type the amount.' : 'They had no money in the company in these days.'}</Hint>}
            </div>
          </Field>
        </div>
        {!empty && (
          <div role="status" className="rounded-xl bg-brand-soft px-3.5 py-3 text-[14px]">
            <b>{inr(+amount)}</b>
            {both.map(([b, words], i) => (
              <span key={words}>{i ? ', and ' : ' is '}<b>{two((+amount / b) * 100)}%</b> of the {words}</span>
            ))}
            .{profit <= 0 && ' There was no profit from their money in these days.'}
          </div>
        )}
        {items && (
          <Field label="Expenses of these items" hint={`Empty = worked out (${inr(x.autoExpenses || 0)})`}>
            <Input type="number" inputMode="decimal" value={f.expenses} onChange={(e) => setF({ ...f, expenses: e.target.value })} />
          </Field>
        )}
        <Field label="Note" required={!!agreed && !empty}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={agreed ? 'Why it is not the agreed %' : 'If you want'} />
        </Field>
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
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(false);
  const [again, setAgain] = useState(false);
  const agreed = !own && !!x.terms && x.terms.method !== 'hand';
  const percents = [x.pct != null && x.pct !== 0 && `${x.pct}% of the profit`, x.share > 0 && x.ofMoney != null && `${x.ofMoney}% of their money`].filter(Boolean).join(' · ');
  const state = x.waiting ? [x.ended && !own ? 'warn' : 'muted', x.ended && !own ? 'To write' : 'Not written yet'] : x.closed ? (x.toPay > 0.5 ? ['warn', `${inr(x.toPay)} to pay`] : x.share > 0 ? ['ok', 'Paid'] : ['muted', 'Closed']) : own ? ['muted', 'Not final yet'] : x.ended ? ['warn', 'Ready to close'] : ['muted', 'Running'];
  return (
    <li className="rounded-2xl border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1">
          <b className="block text-[14px]">{shareName(x)}</b>
          <span className="block text-[12px] text-muted">{span(x)}</span>
          {percents && <span className="block text-[12.5px] font-semibold text-brand">{percents}</span>}
        </span>
        <Badge tone={state[0]}>{state[1]}</Badge>
        {!x.waiting && <b className="num text-[16px]">{inr(x.share)}</b>}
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
              !x.waiting && { label: `Share${x.pct ? ` · ${x.pct}%` : ''}`, sub: x.how, amount: x.share, strong: true, tone: 'pos' },
              x.paid > 0 && { label: 'Paid', amount: -x.paid },
            ]}
          />
          {admin && (
            <div className="flex flex-wrap gap-2">
              {!x.closed && (
                <Button variant={x.waiting ? 'primary' : 'secondary'} icon={PencilIcon} onClick={() => setEdit(true)}>
                  {x.waiting ? 'Write the share' : 'Change the share'}
                </Button>
              )}
              {!x.closed && !x.waiting && x.ended && (x.pct > 0 || x.method === 'hand') && (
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
      {edit && <WriteShareSheet x={x} name={name} agreed={agreed} onClose={() => setEdit(false)} />}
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
  const [tab, setTab] = useState(params.get('m') && outside ? 'share' : group === 'company' ? 'account' : 'profit');
  const del = useRemove('investors', { onDone: onClose });
  const [terms, setTerms] = useState(false);
  const t = c.termsAt(p, c.curPeriod());
  const mails = (S.mails || []).filter((m) => INVESTOR_MAILS.includes(m.kind) && (m.who === id || c.withParts(id).includes(m.who)));
  const shares = outside ? c.shareHistory(id) : [];
  const stock = c.fundedBy(id).flatMap((pb) => pb.lines.map((u) => ({ u: c.U(u), pb }))).filter((x) => x.u && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(x.u.status));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={p.name}
      sub={`${GROUPS[group].one}${p.kind === 'partner' ? ` · ${c.splitAt(c.curPeriod())[p.id] ?? 0}% of the final profit` : outside && t ? ` · ${t.method === 'hand' ? 'share by hand' : `${t.pct}%`}, ${t.every === 'week' ? 'every week' : 'every month'}` : ''}`}
      footer={
        <>
          {!(S.capital || []).some((x) => x.who === id) && !c.paidTo(id).length && (
            <Button variant="ghost" icon={Trash2Icon} className="mr-auto text-neg" onClick={() => del.ask(id)}>
              {del.word}
            </Button>
          )}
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
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[...(group === 'company' ? [] : [['profit', 'Profit']]), ['account', 'History'], ...(outside ? [['share', 'Share by month']] : []), ['mails', 'E-mails sent', mails.length]]} />
      {tab === 'profit' && <InvestorProfit id={id} />}
      {tab === 'account' && <StatementBody who={id} />}
      {tab === 'share' && (
        <div className="grid gap-4">
          <Callout tone="info" title={!t || t.method === 'hand' ? 'The share is written by hand' : `${t.pct}% of the ${METHOD[t.method]}`} action={admin && <Button size="sm" variant="secondary" onClick={() => setTerms(true)}>Change</Button>}>
            {!t || t.method === 'hand' ? `Open the ${t?.every === 'week' ? 'week' : 'month'} below and type the amount or the %.` : `Worked out ${t.every === 'week' ? 'every week' : 'every month'}, since ${periodShort(t.from)}.`}
          </Callout>
          {stock.length > 0 && <Hint>{stock.length} item{stock.length === 1 ? '' : 's'} bought with their money {stock.length === 1 ? 'is' : 'are'} not sold yet ({inr(stock.reduce((a, x) => a + (+x.u.price || 0) * c.fundPart(x.pb, id), 0))}).</Hint>}
          {shares.length ? (
            <ul className="grid gap-3">
              {shares.map((x) => (
                <ShareCard key={x.key} x={{ ...x, terms: c.termsAt(p, x.period) }} name={p.name} start={params.get('m') === x.period} />
              ))}
            </ul>
          ) : (
            <Empty text="The months show here after they put money in" />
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
      {del.ui}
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
        sub="Who put how much money into the company, in separate groups. Only you see this page"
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
                  const last = c.shareHistory(r.p.id).find((y) => !y.waiting);
                  const every = t?.every === 'week' ? 'every week' : 'every month';
                  if (t && t.method !== 'hand') return `${t.pct}%, ${every}`;
                  return (
                    <span>
                      By hand, {every}
                      {last && <span className="block text-[12px] text-muted">Last {inr(last.share)}{last.pct != null ? `, ${last.pct}% of the profit` : last.ofMoney != null ? `, ${last.ofMoney}% of their money` : ''}</span>}
                    </span>
                  );
                },
              },
              { key: 'cap', label: 'Money put in now', num: true, mobile: 'amount', render: (r) => <b className={r.putIn < 0 ? 'text-neg' : ''}>{inr(r.putIn)}</b> },
              { key: 'cr', label: 'Profit written', num: true, render: (r) => inr(paidOut(r).credited - paidOut(r).debited) },
              { key: 'pd', label: 'Profit paid', num: true, render: (r) => inr(paidOut(r).paid + c.paidTo(r.ids).filter((x) => x.cat === 'Investor profit').reduce((a, x) => a + x.amount, 0)) },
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
