import { AlertTriangleIcon, CheckCircle2Icon, LockIcon, LockOpenIcon, PencilIcon, PrinterIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CapitalStatement, printTable } from '../components/capital.jsx';
import { Behind, Info, MoneyLines } from '../components/entry.jsx';
import { PayProfitSheet, behindMonth, behindTotal } from '../components/profit.jsx';
import { Badge, Button, Callout, Card, DataTable, Field, Hint, Input, Money, PageHeader, PeriodChip, PromptDialog, Select, Sheet, Tabs, cx } from '../components/ui.jsx';
import { seesInvestors } from '../lib/access.js';
import { closeMonth, payPartner, setProfitSplit } from '../lib/actions.js';
import { stateOn } from '../lib/asof.js';
import { createEngine } from '../lib/engine.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';

function SplitForm({ onClose }) {
  const { c, act, user, month } = useStore();
  const now = c.splitAt(c.curPeriod());
  const [from, setFrom] = useState(c.curPeriod());
  const [shares, setShares] = useState(() => Object.fromEntries(c.partners().map((p) => [p.id, now[p.id] ?? 0])));
  const total = Object.values(shares).reduce((a, v) => a + (+v || 0), 0);
  const periods = [...new Set([...c.months(), c.curPeriod(), month])].sort();
  const bad = Math.abs(total - 100) > 0.01;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Partners’ share of the profit"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={bad} onClick={async () => await act((s) => setProfitSplit(s, { from, shares }, user.name), { action: 'Changed profit split', detail: `${from}: ${c.partners().map((p) => `${p.name} ${shares[p.id]}%`).join(' · ')}` }, 'Shares saved', { ask: { title: 'Change the profit split?', lines: [['From', periodName(from)], ...c.partners().map((p) => [p.name, `${shares[p.id]}%`])], yes: 'Yes, change it' } }) && onClose()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="From month" hint="Months that are closed keep the shares they were closed with">
          <Select value={from} onChange={(e) => setFrom(e.target.value)} options={periods.map((p) => [p, `${periodShort(p)} (${periodSpan(p, c.RULES)})`])} />
        </Field>
        {c.partners().map((p) => (
          <Field key={p.id} label={`${p.name}, %`}>
            <Input type="number" inputMode="decimal" value={shares[p.id]} onChange={(e) => setShares({ ...shares, [p.id]: e.target.value })} />
          </Field>
        ))}
        <div className={cx('rounded-xl px-3 py-2.5 text-[13.5px] font-bold', bad ? 'bg-neg-soft text-neg' : 'bg-ok-soft text-ok')}>
          Total {total}%{bad ? '. It must be 100%' : ''}
        </div>
        <Hint>A loss is shared in the same way.</Hint>
      </div>
    </Sheet>
  );
}

/** The number at the top of both tabs. */
function BigNumber({ label, ml, value, sub, children }) {
  return (
    <div className={cx('rounded-2xl px-5 py-5 text-white shadow-card', value < 0 ? 'bg-gradient-to-br from-neg to-[#7a0f1c]' : 'bg-gradient-to-br from-brand to-[rgb(var(--nav))]')}>
      <p className="text-[14px] font-bold">
        {label}
        {ml && <span className="block text-[12.5px] font-medium opacity-85">{ml}</span>}
      </p>
      <p className="num mt-2 font-display text-[38px] font-extrabold leading-none sm:text-[46px]">
        {value < 0 ? '−' : ''}
        {inr(Math.abs(value))}
      </p>
      {sub && <p className="mt-2 text-[13px] opacity-90">{sub}</p>}
      {children}
    </div>
  );
}

function ThisMonth() {
  const { c, S, act, user, month, setMonth, mode, saveNow, toast } = useStore();
  const nav = useNavigate();
  const change = useChange();
  // sharing the profit, closing the month and the names of partners and investors: only the owner
  const owner = seesInvestors(user);
  const m = c.monthProfit(month);
  const pl = m.pl;
  const [list, setList] = useState(null);
  const [split, setSplit] = useState(false);
  const [reopen, setReopen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [stmt, setStmt] = useState(null);
  const [pay, setPay] = useState(null);
  const ended = month < c.curPeriod();
  const see = (id) => () => setList(behindMonth(c, S, month, id));
  const after = m.gross - m.expenses;
  const years = c.months().map((p) => ({ p, m: c.monthProfit(p) })).reverse();
  const close = async () => {
    if (!(await act((s) => closeMonth(s, { period: month, allowGaps: true }, user.name), { action: 'Closed month', ref: month, detail: `Profit ${inr(m.net)}` }, 'Month closed. The shares are written to the accounts', { ask: { title: `Close ${periodName(month)}?`, lines: [['Profit', inr(m.net), true]], text: 'The shares are written to the partners’ accounts. A closed month is opened again only by the owner, with a reason.', backup: `Close ${periodName(month)}`, yes: 'Yes, close the month' } }))) return;
    if (mode !== 'server') return;
    setClosing(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw Error(saved.error);
      await api.saveReport(month);
      toast('The month report and a full backup are saved in Google Drive');
    } catch (e) {
      toast(`The month is closed, but its report was not saved: ${e.message} Try again under Reports → Saved reports.`, 'neg');
    } finally {
      setClosing(false);
    }
  };
  const print = () =>
    printTable(`Profit of ${periodName(month)}`, `${periodSpan(month, c.RULES)} · ${m.closed ? 'closed' : 'open'}`, ['Line', 'Amount'], [
      ['Profit from sales', inr(m.gross)],
      ...(pl.discounts ? [['Discounts given (already taken off above)', inr(pl.discounts)]] : []),
      ...(pl.sexp ? [['− Delivery and commission on the bills', inr(pl.sexp)]] : []),
      ...m.expensesByCat.map(([k, v]) => [`− ${k}`, inr(v)]),
      ...(pl.sal ? [['− Salaries and advances paid', inr(pl.sal)]] : []),
      ...(pl.oinc ? [['+ Other income', inr(pl.oinc)]] : []),
      ...m.investors.filter((r) => r.share).map((r) => [`− ${r.p.name} (outside investor)`, inr(r.share)]),
      ...(owner ? [['Profit for partners', inr(m.partnersProfit)]] : []),
      ...m.partners.map((r) => [`${r.p.name} ${r.pct}%`, inr(r.share)]),
      ['GST on this profit, still to pay', inr(m.marginGst)],
    ]);
  return (
    <div className="flex flex-col gap-5">
      <PeriodChip />
      <div className="grid items-start gap-5 xl:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col gap-4">
          <BigNumber label={`Profit of ${periodName(month)}${ended ? '' : ' so far'}`} ml="Ee maasathe laabham" value={after} sub={`${pl.invoices} bills · ${pl.count} items sold for ${inr(pl.turnover)}. Buying stock is not an expense: it counts when the item is sold.`} />
          <MoneyLines
            rows={[
              { label: 'Profit from sales', sub: `Sold ${inr(pl.turnover)} − bought ${inr(pl.costs)}`, amount: m.gross, onClick: see('gross'), strong: true, tone: m.gross < 0 ? 'neg' : '' },
              pl.discounts > 0 && { label: 'Discounts given', sub: 'Dealers paid less. Already taken off above', amount: -pl.discounts, onClick: see('discounts'), indent: true },
              { label: 'Expenses', sub: 'Every cost of the month', amount: -m.expenses, onClick: see('all'), strong: true },
              pl.sexp > 0 && { label: 'Delivery and commission on the bills', amount: -pl.sexp, onClick: see('sexp'), indent: true },
              ...m.expensesByCat.map(([k, v]) => ({ key: k, label: k, amount: -v, onClick: see(`cat:${k}`), indent: true })),
              pl.sal > 0 && { label: 'Salaries', sub: 'Salary and advances paid in this month', amount: -pl.sal, onClick: see('sal'), indent: true },
              pl.oinc > 0 && { label: 'Other income', sub: 'Bank interest, cashback …', amount: pl.oinc, onClick: see('oinc'), indent: true },
              owner && m.investorTotal !== 0 && { label: 'Outside investors’ profit share', sub: m.investors.filter((r) => r.share).map((r) => r.p.name).join(', '), amount: -m.investorTotal, onClick: () => nav('/investors?t=investor'), strong: true },
              ...m.investors.filter((r) => r.share).map((r) => ({ key: r.p.id, label: r.p.name, sub: r.how, amount: -r.share, onClick: () => nav(`/investors?open=${encodeURIComponent(r.p.id)}&m=${month}`), indent: true })),
              owner && { label: 'Profit for partners', amount: m.partnersProfit, onClick: () => setSplit(true), strong: true, tone: m.partnersProfit < 0 ? 'neg' : 'pos' },
              ...m.partners.map((r) => ({ key: r.p.id, label: `${r.p.name} · ${r.pct}%`, sub: m.closed ? (r.share > 0 ? (r.toPay > 0.5 ? `Paid ${inr(r.paid)}, ${inr(r.toPay)} open` : 'Paid') : '') : r.drawings ? `Took out ${inr(r.drawings)} this month` : '', amount: r.share, onClick: () => setStmt(r.p.id), indent: true, tone: r.share < 0 ? 'neg' : '' })),
            ]}
          />
          <MoneyLines rows={[{ label: 'GST to pay on this month’s profit', sub: 'Not taken off above, because it is not paid yet', amount: -m.marginGst, onClick: () => nav('/gst'), info: 'GST (government tax) on used goods is only on your profit: 18 ÷ 118 of sale price − purchase price.' }, { label: 'Profit after GST', amount: after - m.marginGst, strong: true, tone: after - m.marginGst < 0 ? 'neg' : '' }]} />
        </div>
        <div className="flex flex-col gap-4">
          <Card
            title={m.closed ? 'This month is closed' : ended ? 'Close this month' : 'This month is running'}
            sub={m.closed ? `By ${m.closed.by}` : ended ? (owner ? 'Closing writes each share to its account. The numbers above are right also without it.' : 'The owner closes the month. The numbers above are right also without it.') : `It ends on ${fmtDate(c.pRange(month).end)}, the salary day`}
            icon={m.closed ? LockIcon : LockOpenIcon}
          >
            <div className="flex flex-wrap gap-2">
              {owner && !m.closed && ended && (
                <Button icon={LockIcon} disabled={closing} onClick={close}>
                  {closing ? 'Saving the report…' : 'Close month'}
                </Button>
              )}
              {owner && m.closed && (
                <Button variant="secondary" icon={LockOpenIcon} onClick={() => setReopen(true)}>
                  Open again
                </Button>
              )}
              {owner && (
                <Button variant="secondary" icon={PencilIcon} onClick={() => setSplit(true)}>
                  Partners’ shares
                </Button>
              )}
              <Button variant="secondary" icon={PrinterIcon} onClick={print}>
                Print
              </Button>
            </div>
            {m.closed && owner && (
              <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
                {m.partners.map((r) => (
                  <li key={r.p.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                    <span className="min-w-0 flex-1 text-[13.5px]">
                      <b>{r.p.name}</b>
                      <span className="block text-[12px] text-muted">
                        {inr(r.share)}
                        {r.paid ? ` · paid ${inr(r.paid)}` : ''}
                      </span>
                    </span>
                    {r.toPay > 0.5 && owner ? (
                      <Button size="sm" onClick={() => setPay(r)}>
                        Mark paid
                      </Button>
                    ) : (
                      <Badge tone={r.share > 0 ? 'ok' : 'muted'}>{r.share > 0 ? 'Paid' : 'Nothing to pay'}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Month by month" sub="Tap a month to see it">
            <DataTable
              exportName="profit-by-month"
              rows={years}
              rowKey={(r) => r.p}
              onRow={(r) => (setMonth(r.p), window.scrollTo({ top: 0, behavior: 'smooth' }))}
              columns={[
                { key: 'p', label: 'Month', mobile: 'title', render: (r) => <b>{periodShort(r.p)}</b> },
                { key: 'g', label: 'From sales', num: true, render: (r) => inr(r.m.gross) },
                { key: 'n', label: 'Profit', num: true, mobile: 'amount', render: (r) => <Money v={r.m.net} /> },
                { key: 'st', label: '', mobile: 'badge', render: (r) => (r.m.closed ? <Badge tone="ok">Closed</Badge> : <Badge>Open</Badge>) },
              ]}
            />
          </Card>
        </div>
      </div>
      {split && <SplitForm onClose={() => setSplit(false)} />}
      {stmt && <CapitalStatement who={stmt} onClose={() => setStmt(null)} />}
      {pay && <PayProfitSheet name={pay.p.name} who={pay.p.id} kind="share" what={`Profit of ${periodName(month)}`} open={pay.toPay} run={(s, f) => payPartner(s, { ...f, who: pay.p.id, period: month })} onClose={() => setPay(null)} />}
      <Behind list={list} onClose={() => setList(null)} />
      <PromptDialog
        open={reopen}
        onClose={() => setReopen(false)}
        title={`Open ${periodShort(month)} again?`}
        label="Reason"
        okText="Open again"
        tone="danger"
        hint="The shares of this month are taken out of the accounts. Close it again after the correction."
        onOk={async (reason) => await change('reopenMonth', { period: month, reason }, { ask: { backup: `Open ${periodName(month)} again` }, ref: month, okMessage: 'Month is open again' }) && setReopen(false)}
      />
    </div>
  );
}

function TillToday() {
  const { c: live, S, setMonth } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const start = S.settings.openingDate;
  const date = params.get('d') && params.get('d') >= start && params.get('d') <= TODAY ? params.get('d') : TODAY;
  const setDate = (d) => {
    const p = new URLSearchParams(params);
    if (d && d !== TODAY) p.set('d', d);
    else p.delete('d');
    setParams(p, { replace: true });
  };
  const book = useMemo(() => stateOn(S, date), [S, date]);
  const c = useMemo(() => (book === S ? live : createEngine(book)), [book, S, live]);
  const t = useMemo(() => c.totalProfit(), [c]);
  const [list, setList] = useState(null);
  const see = (id) => () => setList(behindTotal(c, book, id));
  const seeGroup = (g) => () =>
    setList({
      title: g.label,
      sub: g.hint,
      rows: g.rows.map((r) => ({ key: r.p.id, label: r.p.name, sub: r.parts.length ? [`own account ${inr(r.putIn - r.parts.reduce((a, x) => a + x.putIn, 0))}`, ...r.parts.map((x) => `${x.p.name} ${inr(x.putIn)}`)].join(' · ') : '', amount: r.putIn, go: `/investors?open=${encodeURIComponent(r.p.id)}` })),
      page: ['/investors', 'Partners & investors'],
    });
  const ok = Math.abs(t.difference) <= 1;
  const cur = c.curPeriod();
  const past = t.months.filter((x) => x.m < cur);
  const seeMonth = (m) => () => (setMonth(m), setParams({}, { replace: true }));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Total profit as on" className="w-[190px]">
          <Input type="date" min={start} max={TODAY} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {date !== TODAY && (
          <Button variant="secondary" onClick={() => setDate(TODAY)}>
            Back to today
          </Button>
        )}
      </div>
      {!ok && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border-2 border-neg bg-neg-soft px-4 py-3.5">
          <AlertTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-neg" />
          <div className="text-[13.5px]">
            <b className="text-neg">The two ways differ by {inr(Math.abs(t.difference))}</b>
            <p>An entry is wrong or missing. Pick earlier dates above until the difference is gone: the wrong entry is from the day after.</p>
          </div>
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <BigNumber label={date === TODAY ? 'Total profit till today' : `Total profit till ${fmtDate(date)}`} ml="Ithuvare ulla laabham" value={t.profit} sub={`What the company has ${inr(t.B)} − money put in ${inr(t.A)}`}>
          <p className="mt-3 flex items-center gap-2 text-[13px] font-semibold">
            {ok ? <CheckCircle2Icon className="h-[18px] w-[18px]" /> : <AlertTriangleIcon className="h-[18px] w-[18px]" />}
            {ok ? 'Checked both ways: same number' : 'The two ways do not agree'}
          </p>
        </BigNumber>
        <Card title="The same number, month by month" sub="Opening + the profit of every month">
          <MoneyLines
            rows={[
              { label: `Profit till ${fmtDate(dayBefore(start))} (opening)`, sub: S.settings.openingFinal ? 'Final. Only the owner can change it, with the code from the e-mail' : '“Left after all this” in Sheet & opening', amount: t.opening, onClick: () => nav('/sheet?t=opening'), tone: t.opening < 0 ? 'neg' : '' },
              ...past.map((x) => ({ key: x.m, label: `+ ${periodName(x.m)}`, sub: x.closed ? 'Closed' : 'Not closed yet', amount: x.final, onClick: seeMonth(x.m), tone: x.final < 0 ? 'neg' : '' })),
              past.length > 0 && { label: 'Profit before this month', amount: t.before, strong: true, tone: t.before < 0 ? 'neg' : '' },
              { label: `+ ${periodName(cur)} so far`, sub: 'This month', amount: t.thisMonth, onClick: seeMonth(cur), tone: t.thisMonth < 0 ? 'neg' : '' },
              Math.abs(t.later) > 0.5 && { label: '+ Entries put into a later month', amount: t.later },
              { label: 'Total', amount: t.byMonths, strong: true, tone: t.byMonths < 0 ? 'neg' : 'pos' },
            ]}
          />
        </Card>
        <Card title="A · Money put in now" sub="Partners and investors, after withdrawals">
          <MoneyLines rows={[...t.groups.list.filter((g) => g.rows.length).map((g) => ({ key: g.id, label: g.label, sub: g.rows.map((r) => r.p.name).slice(0, 4).join(', ') + (g.rows.length > 4 ? ` +${g.rows.length - 4}` : ''), amount: g.putIn, onClick: seeGroup(g) })), Math.abs(t.groups.noName) > 0.5 && { label: 'Partners and investors', amount: t.groups.noName }, { label: 'Total A', amount: t.A, strong: true }]} />
        </Card>
        <Card title="B · What the company has now">
          <MoneyLines rows={[...t.has.map((x, i) => ({ key: x.id, label: x.label, amount: x.amount, onClick: see(x.id), plus: i > 0 })), ...t.more.map((x) => ({ key: x.id, label: x.label, amount: x.amount, onClick: see(x.id), plus: true })), { label: 'Total B', amount: t.B, strong: true }]} />
        </Card>
        <Card title="After GST" sub="GST is the government’s tax on your profit from sales">
          <MoneyLines rows={[{ label: 'Total profit', amount: t.profit, tone: t.profit < 0 ? 'neg' : '' }, { label: 'GST on margin still to pay', sub: 'GST to pay on the profit of the sales', amount: -t.gstDue, onClick: see('gst') }, { label: 'Total profit after GST', amount: t.afterGst, strong: true, tone: t.afterGst < 0 ? 'neg' : 'pos' }]} />
        </Card>
        <Card title="Taken out by partners and investors" sub="Already inside the numbers above. These do not change the total profit.">
          <MoneyLines rows={[{ label: 'Partner drawings', amount: t.drawings, onClick: see('drawings') }, { label: 'Profit paid out', amount: t.profitPaid, onClick: see('profitPaid') }, { label: 'Capital taken back', amount: t.withdrawn, onClick: see('withdrawn') }]} />
        </Card>
      </div>
      <Behind list={list} onClose={() => setList(null)} />
    </div>
  );
}
const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);

export function ProfitPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('t') === 'total' ? 'total' : 'month';
  return (
    <>
      <PageHeader title="Profit" sub={tab === 'total' ? 'What the company has now, less the money put in. Every entry changes it at once.' : 'Sale price − purchase price of what was sold − expenses, from the 6th to the 5th.'} />
      <Tabs value={tab} onChange={(t) => setParams(t === 'total' ? { t } : {}, { replace: true })} items={[['month', 'This month'], ['total', 'Total profit till today']]} />
      {tab === 'total' ? <TillToday /> : <ThisMonth />}
      {tab === 'month' && (
        <Callout>
          Partner drawings and credit given are not expenses. Drawings go off the partner’s own account; credit is money that comes back.
          <Info label="Why?">A drawing takes the same amount out of the cash and out of the money put in, so the profit stays the same.</Info>
        </Callout>
      )}
    </>
  );
}
