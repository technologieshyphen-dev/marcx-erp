import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BadgeCheckIcon,
  BoxesIcon,
  EyeIcon,
  EyeOffIcon,
  LandmarkIcon,
  LockIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  SmartphoneIcon,
  UserIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Logo, cx } from '../components/ui.jsx';
import { ROLES } from '../lib/access.js';
import { useStore } from '../store.jsx';
const DEMO_LOGINS = [
  {
    u: 'hawaz',
    p: 'Marcx@2026',
    name: 'Hawaz',
    role: 'Admin · Owner',
  },
  {
    u: 'rifan',
    p: 'Marcx@2026',
    name: 'Rifan',
    role: 'Admin · Owner',
  },
  {
    u: 'accounts',
    p: 'Staff@2026',
    name: 'Anjali',
    role: 'Accountant / CA',
  },
  {
    u: 'office',
    p: 'Staff@2026',
    name: 'Office',
    role: 'Office manager',
  },
  {
    u: 'nimisha',
    p: 'Staff@2026',
    name: 'Nimisha',
    role: 'Staff',
  },
  {
    u: 'investor',
    p: 'Invest@2026',
    name: 'Momi new',
    role: 'Investor',
  },
];
function PinInput({ value, onChange }) {
  let n = useRef([]);
  let r = (r, i) => {
    let a = value.split('');
    a[r] = i;
    onChange(a.join('').slice(0, 6));
    if (i && r < 5) {
      n.current[r + 1]?.focus();
    }
  };
  return (
    <div
      className="grid grid-cols-6 gap-2"
      onPaste={(e) => {
        let r = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        if (r) {
          e.preventDefault();
          onChange(r);
          n.current[Math.min(5, r.length)]?.focus();
        }
      }}
    >
      {Array.from({
        length: 6,
      }).map((t, i) => (
        <input
          key={i}
          ref={(e) => (n.current[i] = e)}
          inputMode="numeric"
          maxLength={1}
          aria-label={`Digit ${i + 1}`}
          value={value[i] || ''}
          autoFocus={i === 0}
          onChange={(e) => r(i, e.target.value.replace(/\D/g, '').slice(-1))}
          onKeyDown={(t) => {
            if (t.key === 'Backspace' && !value[i] && i > 0) {
              n.current[i - 1]?.focus();
            }
          }}
          className="field h-14 text-center font-display text-[22px] font-bold"
        />
      ))}
    </div>
  );
}
export function LoginPage() {
  let { login, startSession, S } = useStore();
  let [r, i] = useState('');
  let [a, o] = useState('');
  let [s, c] = useState(false);
  let [l, u] = useState('');
  let [d, f] = useState(false);
  let [p, m] = useState(null);
  let [h, g] = useState('');
  useEffect(() => {
    if (p && h.length === 6) {
      if (h === p.code) {
        startSession(p.user);
      } else {
        u('Code does not match. Try again.');
      }
    }
  }, [h, p, startSession]);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-nav p-12 text-white lg:flex lg:flex-col">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(70% 55% at 10% 0%, rgb(var(--brand)/.55), transparent 70%), radial-gradient(50% 45% at 100% 100%, rgb(var(--accent)/.35), transparent 70%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(rgb(255 255 255) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
        <div className="relative">
          <Logo dark size="lg" />
        </div>
        <div className="relative mt-auto max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold ring-1 ring-white/15">
            <BadgeCheckIcon className="h-4 w-4 text-accent" />
            {' GST margin scheme · Shariah-compliant investors'}
          </span>
          <h1 className="mt-5 font-display text-[44px] font-extrabold leading-[1.05] tracking-tight">
            Buy. Stock. Sell.
            <br />
            <span className="text-accent">One honest book.</span>
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-nav-muted">
            Used ACs, TVs, fridges, washing machines, phones and laptops — from seller to dealer, with every
            rupee, IMEI and invoice tracked automatically.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3">
            {[
              [BoxesIcon, 'Stock room', 'IMEI-wise'],
              [ReceiptIcon, 'GST invoices', 'Margin scheme'],
              [LandmarkIcon, 'Cash & bank', 'Auto closing'],
            ].map(([E, t, n]) => (
              <div key={t} className="rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10 backdrop-blur">
                <E className="h-5 w-5 text-accent" />
                <div className="mt-3 text-[13.5px] font-bold">{t}</div>
                <div className="text-[12px] text-nav-muted">{n}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative mt-10 text-[12px] text-nav-muted">
          {'© '}
          {new Date().getFullYear()}
          {' INMARKX DIGI HUB PRIVATE LIMITED · Kozhikode, Kerala'}
        </p>
      </aside>
      <main className="relative flex flex-col justify-center px-5 py-10 sm:px-10">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-64 lg:hidden"
          style={{
            background: 'radial-gradient(80% 100% at 50% 0%, rgb(var(--brand)/.16), transparent 70%)',
          }}
        />
        <div className="relative mx-auto w-full max-w-[420px]">
          <div className="mb-8 lg:hidden">
            <Logo size="lg" />
          </div>
          {p ? (
            <div className="animate-fade-up">
              <button
                onClick={() => {
                  m(null);
                  u('');
                }}
                className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
              >
                <ArrowLeftIcon className="h-4 w-4" />
                {' Back'}
              </button>
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
                <ShieldCheckIcon className="h-7 w-7" />
              </span>
              <h2 className="mt-5 text-[26px] font-bold">Two-step check</h2>
              <p className="mt-1 text-[14px] text-muted">
                {ROLES[p.user.role].label}
                {' logins need a 6-digit code sent to '}
                <b className="text-ink">••••••{(p.user.phone || '').slice(-4)}</b>.
              </p>
              <div className="mt-6">
                <PinInput
                  value={h}
                  onChange={(e) => {
                    g(e);
                    u('');
                  }}
                />
              </div>
              {l && (
                <p className="mt-3 text-[13px] font-semibold text-neg" role="alert">
                  {l}
                </p>
              )}
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-dashed border-accent/50 bg-accent-soft/60 px-3.5 py-3 text-[12.5px]">
                <SmartphoneIcon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <span>
                  {'Demo only — no SMS is sent here. Your code is '}
                  <button
                    className="font-mono text-[14px] font-bold tracking-widest text-accent underline decoration-dotted"
                    onClick={() => g(p.code)}
                  >
                    {p.code}
                  </button>
                  {' (tap to fill).'}
                </span>
              </div>
            </div>
          ) : (
            <form
              onSubmit={async (i) => {
                i?.preventDefault();
                u('');
                if (!r.trim() || !a) {
                  u('Enter your username and password');
                  return;
                }
                f(true);
                let o = await login(r, a);
                f(false);
                if (o.error) {
                  u(o.error);
                } else if (S.settings.twoStep && ['owner', 'accountant'].includes(o.user.role)) {
                  m({
                    user: o.user,
                    code: String(Math.floor(100000 /* 1e5 */ + Math.random() * 900000 /* 9e5 */)),
                  });
                  g('');
                } else {
                  startSession(o.user);
                }
              }}
              className="animate-fade-up"
            >
              <h2 className="text-[28px] font-bold">Welcome back</h2>
              <p className="mt-1 text-[14px] text-muted">
                Sign in to Marcx ERP with your username, email or mobile.
              </p>
              <div className="mt-7 flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12.5px] font-semibold">Username / email / mobile</span>
                  <span className="relative flex items-center">
                    <UserIcon className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-muted" />
                    <input
                      className="field h-12 pl-11"
                      autoComplete="username"
                      value={r}
                      onChange={(e) => i(e.target.value)}
                      placeholder="e.g. hawaz"
                      autoFocus
                    />
                  </span>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12.5px] font-semibold">Password</span>
                  <span className="relative flex items-center">
                    <LockIcon className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-muted" />
                    <input
                      className="field h-12 pl-11 pr-11"
                      type={s ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={a}
                      onChange={(e) => o(e.target.value)}
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => c(!s)}
                      className="absolute right-2 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface2"
                      aria-label={s ? 'Hide password' : 'Show password'}
                    >
                      {s ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                    </button>
                  </span>
                </label>
                {l && (
                  <p
                    className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg"
                    role="alert"
                  >
                    {l}
                  </p>
                )}
                <Button
                  type="submit"
                  size="lg"
                  iconRight={ArrowRightIcon}
                  disabled={d}
                  className="mt-1 w-full"
                >
                  {d ? 'Checking…' : 'Sign in'}
                </Button>
              </div>
              <div className="mt-9">
                <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                  <span className="h-px flex-1 bg-line" />
                  Demo logins — tap to fill
                  <span className="h-px flex-1 bg-line" />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {DEMO_LOGINS.map((e, t) => (
                    <button
                      key={e.u}
                      type="button"
                      onClick={() => {
                        i(e.u);
                        o(e.p);
                        u('');
                      }}
                      className={cx(
                        'flex items-center gap-2.5 rounded-xl border bg-surface px-3 py-2.5 text-left transition hover:border-brand/50 hover:shadow-card',
                        r === e.u ? 'border-brand ring-4 ring-brand/10' : 'border-line',
                        t < 2 && 'bg-brand-soft/40'
                      )}
                    >
                      <span
                        className={cx(
                          'grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[12px] font-bold',
                          t < 2 ? 'bg-brand text-brand-ink' : 'bg-surface2 text-muted ring-1 ring-line'
                        )}
                      >
                        {e.name[0]}
                      </span>
                      <span className="min-w-0">
                        <b className="block truncate text-[13px]">{e.name}</b>
                        <span className="block truncate text-[11.5px] text-muted">{e.role}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-center text-[11.5px] text-muted">
                  {'Admin password: '}
                  <b className="font-mono text-ink">Marcx@2026</b>
                  {' · others: Staff@2026 / Invest@2026'}
                </p>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
