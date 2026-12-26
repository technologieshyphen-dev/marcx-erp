import { HandshakeIcon, LockIcon, LockOpenIcon, PencilIcon, PlusIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { CapitalEntryForm, CapitalStatement, printTable } from '../components/capital.jsx';
import { Badge, Button, Callout, Card, DataTable, DefList, Field, Hint, Input, Money, PageHeader, PeriodChip, PromptDialog, Select, Sheet, Stat, cx } from '../components/ui.jsx';
import { isAdmin } from '../lib/access.js';
import { closeMonth, setProfitSplit } from '../lib/actions.js';
import { inr } from '../lib/format.js';
import { periodShort, periodSpan } from '../lib/periods.js';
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
  return (
    <Sheet
      open
      onClose={onClose}
      title="Partners' profit split"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={Math.abs(total - 100) > 0.01} onClick={() => act((s) => setProfitSplit(s, { from, shares }, user.name), { action: 'Changed profit split', detail: `${from}: ${c.partners().map((p) => `${p.name} ${shares[p.id]}%`).join(' · ')}` }, 'Split saved') && onClose()}>
            Save split
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Effective from period" hint="Months already closed keep the split they were closed with">
          <Select value={from} onChange={(e) => setFrom(e.target.value)} options={periods.map((p) => [p, `${periodShort(p)} (${periodSpan(p, c.RULES)})`])} />
        </Field>
        {c.partners().map((p) => (
          <Field key={p.id} label={p.name}>
            <Input type="number" value={shares[p.id]} onChange={(e) => setShares({ ...shares, [p.id]: e.target.value })} />
          </Field>
        ))}
        <div className={cx('rounded-xl px-3 py-2 text-[13px] font-bold', Math.abs(total - 100) > 0.01 ? 'bg-neg-soft text-neg' : 'bg-ok-soft text-ok')}>Total {total}% {Math.abs(total - 100) > 0.01 ? '— must be 100%' : ''}</div>
        <Hint>Losses are shared in the same ratio.</Hint>
      </div>
    </Sheet>
  );
}

/** One month's profit and how it is shared. */
export function MonthProfitCard({ period }) {
  const { c, act, user, mode, saveNow, toast } = useStore();
  const change = useChange();
  const admin = isAdmin(user);
  const m = c.monthProfit(period);
  const [reopen, setReopen] = useState(false);
  const ended = period < c.curPeriod();
  const row = (label, v, strong, minus) => [label, <span className={cx('num', strong && 'font-bold')}>{minus && v ? '− ' : ''}{inr(Math.abs(v))}</span>, strong];
  const [closing, setClosing] = useState(false);
  // Close month = shares credited, saved, then the month's full backup and Excel go to its Drive folder.
  const close = async () => {
    if (!act((s) => closeMonth(s, { period, allowGaps: true }, user.name), { action: 'Closed month', ref: period, detail: `Net ${inr(m.net)}` }, 'Month closed · shares credited to capital accounts')) return;
    if (mode !== 'server') return;
    setClosing(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw Error(saved.error);
      await api.backupNow({ kind: 'monthly', period });
      toast('Backup of the month saved in Google Drive');
    } catch (e) {
      toast(`Month is closed, but its backup failed: ${e.message} Try again in Settings → Storage & backup.`, 'neg');
    } finally {
      setClosing(false);
    }
  };
  const print = () =>
    printTable(
      `Profit for ${periodShort(period)}`,
      `${periodSpan(period, c.RULES)} · ${m.closed ? 'closed' : 'open'}`,
      ['Line', 'Amount'],
      [
        ['Sales turnover (after credit/debit notes)', inr(m.turnover)],
        ['− Cost of goods sold', inr(m.cogs)],
        ['− Sale expenses & commission', inr(m.saleExp)],
        ...m.expensesByCat.map(([k, v]) => [`− ${k}`, inr(v)]),
        ['− Salaries', inr(m.salaries)],
        ...(m.otherIncome ? [['+ Other income (bank interest …)', inr(m.otherIncome)]] : []),
        ['Net profit', inr(m.net)],
        ['  of this, GST on margin (to pay)', inr(m.marginGst)],
        ['  Profit after GST', inr(m.afterGst)],
        ...m.investors.map((r) => [`− ${r.p.name} (investor)`, inr(r.share)]),
        ["Partners' profit", inr(m.partnersProfit)],
        ...m.partners.map((r) => [`${r.p.name} ${r.pct}%`, inr(r.share)]),
      ]
    );
  return (
    <Card
      title={`Profit · ${periodShort(period)}`}
      sub={periodSpan(period, c.RULES)}
      icon={HandshakeIcon}
      actions={
        <span className="flex flex-wrap gap-1.5">
          {m.closed ? (
            <Badge tone="ok">
              <LockIcon className="h-3 w-3" /> Closed by {m.closed.by}
            </Badge>
          ) : (
            <Badge tone="warn">Open{period === c.curPeriod() ? ' · so far' : ''}</Badge>
          )}
          <Button size="sm" variant="ghost" icon={PrinterIcon} onClick={print}>
            Print
          </Button>
          {admin && !m.closed && ended && (
            <Button size="sm" icon={LockIcon} disabled={closing} onClick={close}>
              {closing ? 'Closing…' : 'Close month'}
            </Button>
          )}
          {m.closed && admin && (
            <Button size="sm" variant="secondary" icon={LockOpenIcon} onClick={() => setReopen(true)}>
              Re-open
            </Button>
          )}
        </span>
      }
    >
      <div className="grid gap-5 lg:grid-cols-2">
        <DefList
          rows={[
            row('Sales turnover (after notes)', m.turnover),
            row('Cost of goods sold', m.cogs, false, true),
            row('Sale expenses & commission', m.saleExp, false, true),
            ...m.expensesByCat.map(([k, v]) => row(k, v, false, true)),
            row('Salaries', m.salaries, false, true),
            ...(m.otherIncome ? [row('Other income (bank interest …)', m.otherIncome)] : []),
            ['Net profit', <Money v={m.net} />, true],
            row('GST on margin, still to pay from it', m.marginGst, false, true),
            ['Profit after GST', <Money v={m.afterGst} />],
          ]}
        />
        <div className="flex flex-col gap-3">
          {m.investors.length > 0 && (
            <div className="rounded-xl bg-surface2 p-3 text-[12.5px]">
              <b className="block text-[13px]">Outside investors</b>
              {m.investors.map((r) => (
                <div key={r.p.id} className="mt-1.5 flex items-start justify-between gap-3">
                  <span>
                    <b>{r.p.name}</b>
                    <span className="block text-muted">{r.how}</span>
                  </span>
                  <b className="num">{inr(r.share)}</b>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-xl bg-brand-soft/50 p-3">
            <div className="flex justify-between text-[13px] font-bold">
              <span>Partners&apos; profit</span>
              <Money v={m.partnersProfit} />
            </div>
            <table className="mt-2 w-full text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] uppercase text-muted">
                  <th>Partner</th>
                  <th className="text-right">Share</th>
                  <th className="text-right">Drawings</th>
                  <th className="text-right">Account</th>
                </tr>
              </thead>
              <tbody>
                {m.partners.map((r) => (
                  <tr key={r.p.id} className="border-t border-line">
                    <td className="py-1.5">
                      <b>{r.p.name}</b> <span className="text-muted">{r.pct}%</span>
                    </td>
                    <td className="num text-right">
                      <Money v={r.share} />
                    </td>
                    <td className="num text-right">{inr(r.drawings)}</td>
                    <td className="num text-right font-semibold">{inr(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!m.closed && <Hint className="mt-2">Shares are credited to the capital accounts when the month is closed.</Hint>}
          </div>
        </div>
      </div>
      <PromptDialog
        open={reopen}
        onClose={() => setReopen(false)}
        title={`Re-open ${periodShort(period)}?`}
        label="Reason (needs approval)"
        okText="Re-open"
        tone="danger"
        hint="Profit postings of this month are reversed; close it again after fixing."
        onOk={(reason) => change('reopenMonth', { period, reason }, { ref: period, okMessage: 'Month re-opened' }) && setReopen(false)}
      />
    </Card>
  );
}

export function PartnersPage() {
  const { c, S, user, month, setMonth } = useStore();
  const admin = isAdmin(user);
  const [split, setSplit] = useState(false);
  const [entry, setEntry] = useState(null);
  const [stmt, setStmt] = useState(null);
  const year = c.months().map((p) => ({ p, m: c.monthProfit(p) }));
  const partners = c.partners();
  const nowSplit = c.splitAt(c.curPeriod());
  return (
    <>
      <PageHeader
        title="Partners & profit"
        sub="Monthly profit for every 6th → 5th period, outside investors' shares, then the partners' split. Closing a month credits the shares to each capital account."
        actions={
          admin && (
            <>
              <Button variant="secondary" icon={PencilIcon} onClick={() => setSplit(true)}>
                Profit split
              </Button>
              <Button icon={PlusIcon} onClick={() => setEntry(partners[0]?.id || '')}>
                Capital / drawings
              </Button>
            </>
          )
        }
      >
        <PeriodChip />
      </PageHeader>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {partners.map((p) => (
          <Stat key={p.id} label={`${p.name} · ${nowSplit[p.id] ?? 0}%`} value={inr(c.capBalance(p.id))} sub="capital account" onClick={() => setStmt(p.id)} />
        ))}
        <Stat label="Retained profit (not yet shared)" value={inr(c.balanceCheck().retained)} tone="warn" />
      </div>
      <MonthProfitCard period={month} />
      <Card title="Month by month" sub="Every period since go-live" className="mt-4">
        <DataTable
          exportName="partner-profit"
          rows={year}
          rowKey={(r) => r.p}
          onRow={(r) => (setMonth(r.p), window.scrollTo({ top: 0, behavior: 'smooth' }))}
          columns={[
            { key: 'p', label: 'Period', mobile: 'title', render: (r) => <b>{periodShort(r.p)}</b> },
            { key: 't', label: 'Turnover', num: true, render: (r) => inr(r.m.turnover) },
            { key: 'n', label: 'Net profit', num: true, mobile: 'amount', render: (r) => <Money v={r.m.net} /> },
            { key: 'i', label: 'Investors', num: true, render: (r) => inr(r.m.investorTotal) },
            { key: 'pp', label: 'Partners', num: true, render: (r) => <Money v={r.m.partnersProfit} /> },
            ...partners.map((p) => ({ key: p.id, label: p.name, num: true, render: (r) => inr(r.m.partners.find((x) => x.p.id === p.id)?.share || 0) })),
            { key: 'st', label: 'Status', mobile: 'badge', render: (r) => (r.m.closed ? <Badge tone="ok">Closed</Badge> : <Badge tone="warn">Open</Badge>) },
          ]}
          foot={[
            'Total',
            inr(year.reduce((a, r) => a + r.m.turnover, 0)),
            inr(year.reduce((a, r) => a + r.m.net, 0)),
            inr(year.reduce((a, r) => a + r.m.investorTotal, 0)),
            inr(year.reduce((a, r) => a + r.m.partnersProfit, 0)),
            ...partners.map((p) => inr(year.reduce((a, r) => a + (r.m.partners.find((x) => x.p.id === p.id)?.share || 0), 0))),
            '',
          ]}
        />
      </Card>
      <div className="mt-4">
        <Callout>
          Drawings and capital withdrawn are not expenses — they reduce the partner&apos;s capital account. Credit given (Kadam) is money to come back, never profit. Split now:{' '}
          {partners.map((p) => `${p.name} ${nowSplit[p.id] ?? 0}%`).join(' · ')}
          {(S.settings.profitSplits || []).length > 1 && ` (changed ${S.settings.profitSplits.length - 1} time${S.settings.profitSplits.length > 2 ? 's' : ''})`}.
        </Callout>
      </div>
      {split && <SplitForm onClose={() => setSplit(false)} />}
      {entry !== null && <CapitalEntryForm who={entry} kinds={['introduced', 'drawings', 'withdrawn', 'profit_paid']} onClose={() => setEntry(null)} />}
      {stmt && <CapitalStatement who={stmt} onClose={() => setStmt(null)} />}
    </>
  );
}
