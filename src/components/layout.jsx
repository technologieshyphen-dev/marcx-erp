import {
  BadgeIndianRupeeIcon,
  BellIcon,
  HandCoinsIcon,
  ClipboardCheckIcon,
  Grid2x2Icon,
  KeyRoundIcon,
  LandmarkIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PiggyBankIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  ShoppingCartIcon,
  SirenIcon,
  SunIcon,
  UserPlusIcon,
  WalletIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { ROLES, can, canAdd, hashPassword, passwordProblem } from '../lib/access.js';
import { inr, inrShort } from '../lib/format.js';
import { NAV, alertPath, bottomLabel, bottomPages, navFor } from '../nav.js';
import { useStore } from '../store.jsx';
import { DriveSyncButton } from './DriveSync.jsx';
import { pendingChanges } from '../lib/approvals.js';
import {
  Avatar,
  Button,
  Field,
  Input,
  Logo,
  Modal,
  PeriodPicker,
  Sheet,
  TaxViewBanner,
  TaxViewSelect,
  cx,
} from './ui.jsx';
function ChangePasswordDialog({ open, onClose }) {
  let { user, act } = useStore();
  let [i, a] = useState({
    old: '',
    a: '',
    b: '',
  });
  let [o, s] = useState('');
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Change password"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={async () => {
              s('');
              // a login that uses e-mail links has no password yet
              if (user.pass && (await hashPassword(i.old)) !== user.pass) {
                return s('Current password is wrong');
              }
              let e = passwordProblem(i.a);
              if (e) {
                return s(e);
              }
              if (i.a !== i.b) {
                return s('New passwords do not match');
              }
              let o = await hashPassword(i.a);
              if (
                act(
                  (e) => {
                    e.users.find((e) => e.id === user.id).pass = o;
                  },
                  {
                    action: 'Changed own password',
                    ref: user.username,
                  },
                  'Password changed'
                )
              ) {
                a({
                  old: '',
                  a: '',
                  b: '',
                });
                onClose();
              }
            }}
          >
            Save password
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {user.pass && <Field label="Current password">
          <Input
            type="password"
            value={i.old}
            onChange={(e) =>
              a({
                ...i,
                old: e.target.value,
              })
            }
            autoComplete="current-password"
          />
        </Field>}
        <Field label="New password" hint="At least 8 characters, letters and numbers">
          <Input
            type="password"
            value={i.a}
            onChange={(e) =>
              a({
                ...i,
                a: e.target.value,
              })
            }
            autoComplete="new-password"
          />
        </Field>
        <Field label="Repeat new password" error={o}>
          <Input
            type="password"
            value={i.b}
            onChange={(e) =>
              a({
                ...i,
                b: e.target.value,
              })
            }
            autoComplete="new-password"
          />
        </Field>
      </div>
    </Sheet>
  );
}
function useNavBadges() {
  let { c, S, user, alerts } = useStore();
  return {
    approvals: pendingChanges(S, user).length,
    alerts: alerts.filter((e) => e.lvl !== 'info').length,
    purchases: c.purchases().filter((e) => e.status === 'ordered').length,
    hr: ['owner', 'admin'].includes(user.role) ? new Set((S.leaves || []).filter((l) => l.status === 'asked').map((l) => l.group)).size : 0,
  };
}
function SideNav({ onPick }) {
  let { user, S } = useStore();
  let r = useNavBadges();
  return (
    <nav className="nav-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
      {NAV.map((n, i) => {
        let a = n.items.filter((e) => can(user, e.area));
        return a.length ? (
          <div key={i} className="mt-4 first:mt-1">
            {n.group && (
              <div className="px-3 pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-nav-muted/80">
                {n.group}
              </div>
            )}
            <ul className="flex flex-col gap-0.5">
              {a.map((t) => (
                <li key={t.to}>
                  <NavLink
                    to={t.to}
                    end={t.to === '/'}
                    onClick={onPick}
                    className={({ isActive }) =>
                      cx(
                        'group relative flex min-h-12 items-center gap-3 rounded-xl px-3 py-1.5 text-[13.5px] font-semibold transition',
                        isActive
                          ? 'bg-white/[0.09] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]'
                          : 'text-nav-muted hover:bg-nav-hover hover:text-nav-ink'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span className="absolute -left-3 top-2 h-6 w-1 rounded-r-full bg-accent" />
                        )}
                        <t.icon
                          className={cx('h-[18px] w-[18px] shrink-0', isActive ? 'text-accent' : '')}
                          strokeWidth={2}
                        />
                        <span className="min-w-0 leading-tight">
                          <span className="block truncate">{t.label}</span>
                          {t.hint && <span className={cx('block truncate text-[11px] font-medium', isActive ? 'text-white/70' : 'text-nav-muted/70')}>{t.hint}</span>}
                        </span>
                        {r[t.area] > 0 && (
                          <span
                            className={cx(
                              'num ml-auto rounded-full px-2 py-px text-[11px] font-bold',
                              t.area === 'alerts' ? 'bg-neg text-white' : 'bg-white/10 text-nav-ink'
                            )}
                          >
                            {r[t.area]}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
      <div className="mt-6 rounded-2xl bg-gradient-to-br from-white/[0.07] to-white/[0.02] p-3.5 ring-1 ring-white/[0.06]">
        <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-nav-muted">
          One book · legal
        </div>
        <p className="mt-1 text-[11.5px] leading-relaxed text-nav-muted/90">
          Every sale stays in the books and GST returns. GST margin scheme used for used goods.
        </p>
        <div className="mt-2 text-[11px] font-semibold text-nav-ink/80">
          {S.settings.company}
          {' · '}
          {S.settings.state}
        </div>
      </div>
    </nav>
  );
}
function SideNavFooter({ onPass }) {
  let { user, logout } = useStore();
  return (
    <div className="border-t border-white/[0.06] p-3">
      <div className="flex items-center gap-3 rounded-2xl p-2">
        <Avatar name={user.name} tone="accent" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-bold text-white">{user.name}</div>
          <div className="truncate text-[11.5px] text-nav-muted">{ROLES[user.role]?.label}</div>
        </div>
        <button
          onClick={onPass}
          className="grid h-8 w-8 place-items-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-white"
          title="Change password"
          aria-label="Change password"
        >
          <KeyRoundIcon className="h-4 w-4" />
        </button>
        <button
          onClick={logout}
          className="grid h-8 w-8 place-items-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-white"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOutIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
function MobileNav({ open, onClose, onPass }) {
  return (
    <>
      <div className="hidden w-[256px] shrink-0 bg-nav lg:block">
        <aside
          className="sticky top-0 flex h-dvh flex-col"
          style={{
            backgroundImage: 'radial-gradient(120% 60% at 0% 0%, rgb(var(--brand) / .28), transparent 60%)',
          }}
        >
          <div className="px-5 pb-3 pt-5">
            <Logo dark />
          </div>
          <SideNav />
          <SideNavFooter onPass={onPass} />
        </aside>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={onClose} />
          <aside className="absolute inset-y-0 left-0 flex w-[82vw] max-w-[300px] animate-drawer flex-col bg-nav">
            <div className="flex items-center justify-between px-5 pb-2 pt-5">
              <Logo dark size="sm" />
              <button
                onClick={onClose}
                className="grid h-9 w-9 place-items-center rounded-lg text-nav-muted hover:bg-nav-hover"
                aria-label="Close menu"
              >
                <XIcon className="h-5 w-5" />
              </button>
            </div>
            <SideNav onPick={onClose} />
            <SideNavFooter onPass={onPass} />
          </aside>
        </div>
      )}
    </>
  );
}
function TopBar({ onMenu }) {
  let { c: t, theme, setTheme, user } = useStore();
  let a = useNavigate();
  let o = useLocation();
  let [s, c] = useState('');
  let [l, u] = useState(false);
  let d = navFor(o.pathname);
  let f = useNavBadges();
  let p = t.closing();
  let m = can(user, 'banking');
  let h = (e) => {
    e.preventDefault();
    if (s.trim()) {
      a(`/search?q=${encodeURIComponent(s.trim())}`);
      u(false);
    }
  };
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-bg/85 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <Button
          variant="ghost"
          size="icon"
          icon={MenuIcon}
          onClick={onMenu}
          className="-ml-2 lg:hidden"
          aria-label="Open menu"
        />
        <div className="min-w-0 shrink lg:hidden">
          {/* owners also have the balance chip in this bar: on a phone only the mark fits beside it */}
          {m ? (
            <>
              <Logo size="sm" mark className="sm:hidden" />
              <Logo size="sm" className="hidden sm:block" />
            </>
          ) : (
            <Logo size="sm" className="max-w-[118px] sm:max-w-none" />
          )}
        </div>
        <div className="hidden min-w-0 xl:block">
          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
            {d?.group || 'Marcx ERP'}
          </div>
          <div className="truncate font-display text-[16px] font-bold">{d?.label || 'Search'}</div>
        </div>
        <form onSubmit={h} className="ml-auto hidden max-w-[340px] flex-1 md:block">
          <label className="relative flex items-center">
            <SearchIcon className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
            <input
              value={s}
              onChange={(e) => c(e.target.value)}
              placeholder="Search IMEI, serial, phone, name, bill no…"
              aria-label="Global search"
              className="field h-10 rounded-full !py-0 pl-9 text-[13px]"
            />
          </label>
        </form>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 md:ml-0">
          <Button
            variant="ghost"
            size="icon"
            icon={SearchIcon}
            className="md:hidden"
            onClick={() => u(true)}
            aria-label="Search"
          />
          <DriveSyncButton />
          <TaxViewSelect className="hidden 2xl:block" />
          <PeriodPicker className="hidden sm:block" compact />
          <Button
            variant="ghost"
            size="icon"
            icon={theme === 'dark' ? SunIcon : MoonIcon}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Switch theme"
            className="hidden sm:inline-flex"
          />
          {can(user, 'approvals') && (
            <button
              onClick={() => a('/approvals')}
              className="relative grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-surface2 hover:text-ink"
              aria-label={`Pending approvals (${f.approvals})`}
              title="Pending approvals"
            >
              <ClipboardCheckIcon className="h-[18px] w-[18px]" />
              {f.approvals > 0 && (
                <span className="num absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-warn px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-bg">
                  {f.approvals}
                </span>
              )}
            </button>
          )}
          {can(user, 'alerts') && (
            <button
              onClick={() => a('/alerts')}
              className="relative grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-surface2 hover:text-ink"
              aria-label={`Alerts (${f.alerts})`}
            >
              <BellIcon className="h-[18px] w-[18px]" />
              {f.alerts > 0 && (
                <span className="num absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-neg px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-bg">
                  {f.alerts}
                </span>
              )}
            </button>
          )}
          {m && (
            <button
              onClick={() => a('/banking')}
              className="flex flex-col items-end rounded-xl bg-gradient-to-br from-brand to-[rgb(var(--nav))] px-3 py-1.5 text-white shadow-glow transition hover:brightness-110 sm:px-4"
            >
              <span className="whitespace-nowrap text-[9.5px] font-bold uppercase tracking-[0.12em] opacity-80">
                Money now
              </span>
              <b className="num font-display text-[14px] leading-tight sm:text-[17px]">
                <span className="sm:hidden">{inrShort(p)}</span>
                <span className="hidden sm:inline">{inr(p)}</span>
              </b>
            </button>
          )}
        </div>
      </div>
      <TaxViewBanner />
      <div className="border-t border-line/70 px-4 py-2 sm:hidden">
        <PeriodPicker className="[&_select]:w-full" />
      </div>
      {l && (
        <form onSubmit={h} className="flex items-center gap-2 border-t border-line px-4 py-2.5 md:hidden">
          <input
            autoFocus
            value={s}
            onChange={(e) => c(e.target.value)}
            placeholder="IMEI, serial, phone, name, bill no"
            className="field h-10 !py-0"
          />
          <Button type="submit" size="sm" onClick={h}>
            Go
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            icon={XIcon}
            onClick={() => u(false)}
            aria-label="Close search"
          />
        </form>
      )}
    </header>
  );
}
/** Home · Stock · + · Sales · Money · More. The four pages are chosen by the owner in Settings. */
function BottomBar({ onMore, onAdd, moreOpen }) {
  let { user, S } = useStore();
  let pages = bottomPages(user, S.settings);
  let mayAdd = quickAdds(user).length > 0;
  let half = Math.ceil(pages.length / 2); // left of the +; the right side has one page less, and More
  let items = [...pages.slice(0, half), ...(mayAdd ? [null] : []), ...pages.slice(half)];
  let { pathname } = useLocation();
  let here = navFor(pathname)?.to;
  // “Money” is Cash & Bank together with Today and who owes whom
  let money = ['/today', '/dues'].includes(here) && !pages.some((n) => n.to === here) && pages.some((n) => n.to === '/banking') ? '/banking' : '';
  let elsewhere = !money && !pages.some((n) => n.to === here);
  let look = (on) => cx('flex min-h-[52px] w-full flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl text-[9.5px] font-bold tracking-[-.02em] min-[390px]:text-[10.5px] min-[430px]:text-[11px] min-[430px]:tracking-normal', on ? 'text-brand' : 'text-muted');
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-0.5 pt-1 backdrop-blur-xl lg:hidden" aria-label="Quick">
      <ul className="mx-auto grid max-w-lg items-end" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0,1fr))` }}>
        {items.map((n) =>
          n === null ? (
            <li key="add" className="flex justify-center">
              <button
                onClick={onAdd}
                className="-mt-6 grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#FBB401] to-[#F58F00] text-white shadow-[0_10px_24px_-8px_rgb(var(--accent)/.7)] ring-4 ring-surface active:scale-95"
                aria-label="Add new"
              >
                <PlusIcon className="h-6 w-6" strokeWidth={2.6} />
              </button>
            </li>
          ) : (
            <li key={n.to}>
              <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) => look(isActive || money === n.to)}>
                <n.icon className="h-[22px] w-[22px]" strokeWidth={2.1} />
                <span>{bottomLabel(n)}</span>
              </NavLink>
            </li>
          )
        )}
        <li>
          <button onClick={onMore} aria-expanded={moreOpen} className={look(moreOpen || elsewhere)}>
            <Grid2x2Icon className="h-[22px] w-[22px]" strokeWidth={2.1} />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}
/** What this login may add with the big + button. */
function quickAdds(user) {
  return [
    ['purchases', '/purchases?new=1', 'Purchase', 'Buy from a seller', ShoppingCartIcon, 'bg-brand-soft text-brand'],
    ['sales', '/sales?new=1', 'Sale', 'Sell from stock', ReceiptIcon, 'bg-ok-soft text-ok'],
    ['receipts', '/receipts?new=1', 'Money from dealer', 'He paid us', HandCoinsIcon, 'bg-ok-soft text-ok'],
    ['expenses', '/expenses?new=1', 'Expense', 'Or a partner drawing', WalletIcon, 'bg-warn-soft text-warn'],
    ['credit', '/credit?new=1', 'Credit', 'Money lent (kadam)', BadgeIndianRupeeIcon, 'bg-warn-soft text-warn'],
    ['investors', '/investors?new=1', 'Investment', 'Money in or out', PiggyBankIcon, 'bg-accent-soft text-accent'],
    ['payroll', '/payroll?new=1', 'Salary advance', 'Taken off the salary', BadgeIndianRupeeIcon, 'bg-surface2 text-ink'],
    ['expenses', '/expenses?f=income&new=1', 'Other income', 'Interest from the bank', LandmarkIcon, 'bg-ok-soft text-ok'],
    ['contacts', '/contacts?new=1', 'Contact', 'Seller, dealer, buyer', UserPlusIcon, 'bg-surface2 text-ink'],
  ].filter(([area]) => (area === 'contacts' ? can(user, 'contacts', 'full') : canAdd(user, area)));
}
function QuickAddSheet({ open, onClose }) {
  let n = useNavigate();
  let { user } = useStore();
  let i = quickAdds(user);
  return (
    <Modal open={open} onClose={onClose} title="Add new" sub="What do you want to record?">
      <div className="grid grid-cols-2 gap-2.5">
        {i.map(([, e, r, i, A, o]) => (
          <button
            key={e}
            onClick={() => {
              onClose();
              n(e);
            }}
            className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface p-4 text-left shadow-card active:scale-[.98]"
          >
            <span className={cx('grid h-10 w-10 place-items-center rounded-xl', o)}>
              <A className="h-5 w-5" />
            </span>
            <span>
              <b className="block text-[14px]">
                {'+ '}
                {r}
              </b>
              <span className="text-[12px] text-muted">{i}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
function CriticalBanner() {
  let { alerts, S, act, user } = useStore();
  let i = useLocation();
  let nav = useNavigate();
  // Remembered for this alert only: a new urgent alert is shown again.
  let keyOf = (x) => x.t.replace(/[-−₹\d,.]+/g, '#');
  let a = alerts.find((e) => e.lvl === 'crit' && keyOf(e) !== S.ack);
  return !a || !can(user, 'alerts') ? null : (
    <div
      className={cx(
        'flex-wrap items-start gap-3 rounded-2xl border border-neg/40 bg-neg-soft px-4 py-3 animate-fade-up',
        i.pathname === '/' ? 'flex' : 'hidden md:flex'
      )}
      role="alert"
    >
      <SirenIcon className="mt-0.5 h-5 w-5 text-neg" />
      <div className="min-w-0 flex-1">
        <b className="text-neg">
          {'URGENT · '}
          {a.t}
        </b>
        <div className="text-[12.5px] text-ink/80">{a.d}</div>
      </div>
      {alertPath(user, a) && (
        <Button size="sm" variant="danger" onClick={() => nav(alertPath(user, a))}>
          Fix it
        </Button>
      )}
      <Button
        size="sm"
        variant="secondary"
        onClick={() =>
          act(
            (e) => {
              e.ack = keyOf(a);
            },
            {
              action: 'Acknowledged urgent alert',
              detail: a.t,
            }
          )
        }
      >
        Acknowledge
      </Button>
    </div>
  );
}
export function AppLayout({ children }) {
  let [t, n] = useState(false);
  let [r, i] = useState(false);
  let [a, o] = useState(false);
  let s = useLocation();
  useEffect(() => {
    n(false);
    window.scrollTo({
      top: 0,
    });
  }, [s.pathname]);
  return (
    <div className="flex min-h-dvh">
      <MobileNav open={t} onClose={() => n(false)} onPass={() => o(true)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => n(true)} />
        <main className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-5 px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
          <CriticalBanner />
          {children}
        </main>
      </div>
      <BottomBar onMore={() => n(!t)} moreOpen={t} onAdd={() => i(true)} />
      <QuickAddSheet open={r} onClose={() => i(false)} />
      <ChangePasswordDialog open={a} onClose={() => o(false)} />
    </div>
  );
}
