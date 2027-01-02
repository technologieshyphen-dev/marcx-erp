// Sign-in screens: password, the e-mailed two-step code, and the shared branded layout.
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BadgeCheckIcon,
  BoxesIcon,
  EyeIcon,
  EyeOffIcon,
  FingerprintIcon,
  LandmarkIcon,
  LockIcon,
  MailIcon,
  MessageCircleIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  UserIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Logo, cx } from '../components/ui.jsx';
import { ROLES, passwordProblem } from '../lib/access.js';
import { askForPin } from '../components/appsetup.jsx';
import { api } from '../sync/client.js';
import { useStore } from '../store.jsx';

export function PinInput({ value, onChange }) {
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

/** Branded two-column layout shared by sign-in, setup and the storage notice. */
export function AuthShell({ children, wide = false }) {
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
            {' GST margin scheme · partners & investors'}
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
          {' INMARKX DIGI HUB PRIVATE LIMITED · Kerala, India'}
        </p>
      </aside>
      <main className="relative flex flex-col justify-center px-5 py-10 sm:px-10">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-64 lg:hidden"
          style={{
            background: 'radial-gradient(80% 100% at 50% 0%, rgb(var(--brand)/.16), transparent 70%)',
          }}
        />
        <div className={wide ? 'relative mx-auto w-full max-w-[560px]' : 'relative mx-auto w-full max-w-[420px]'}>
          <div className="mb-8 lg:hidden">
            <Logo size="lg" />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

function TwoStep({ pending, onBack, onNewPassword }) {
  const { verifyCode } = useStore();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sent = useRef('');

  useEffect(() => {
    if (code.length !== 6 || busy || sent.current === code) return;
    sent.current = code;
    setBusy(true);
    verifyCode(pending.challenge, code, pending.stay).then((res) => {
      setBusy(false);
      if (res.newPassword) onNewPassword(res.newPassword);
      else if (res.user) entered(res.user, pending.stay);
      else if (res.error) {
        setError(res.error);
        if (res.expired) setTimeout(onBack, 1800);
      }
    });
  }, [code, busy, pending, verifyCode, onBack, onNewPassword]);

  return (
    <div className="animate-fade-up">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink"
      >
        <ArrowLeftIcon className="h-4 w-4" /> Back
      </button>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
        <ShieldCheckIcon className="h-7 w-7" />
      </span>
      <h2 className="mt-5 text-[26px] font-bold">Two-step check</h2>
      <p className="mt-1 text-[14px] text-muted">
        {ROLES[pending.role]?.label || 'This'} logins need a 6-digit code. We e-mailed it to{' '}
        <b className="text-ink">{pending.sentTo}</b>.
      </p>
      <div className="mt-6">
        <PinInput
          value={code}
          onChange={(v) => {
            setCode(v);
            setError('');
          }}
        />
      </div>
      {busy && <p className="mt-3 text-[13px] font-semibold text-muted">Checking…</p>}
      {error && (
        <p className="mt-3 text-[13px] font-semibold text-neg" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-surface2 px-3.5 py-3 text-[12.5px] text-muted">
        <MailIcon className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
        <span>The code works once, for 10 minutes. Not in your inbox? Look in Spam, or go back and sign in again for a new code (3 times in 15 minutes).{pending.stay ? ' On this phone no code is needed again while you use it.' : ''}</span>
      </div>
    </div>
  );
}

function Recover({ onBack }) {
  const [setupKey, setSetupKey] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (done) {
    return (
      <div className="animate-fade-up">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-ok-soft text-ok">
          <ShieldCheckIcon className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-[26px] font-bold">Password changed</h2>
        <p className="mt-2 text-[14px] text-muted">
          {done.name}, your username is <b className="text-ink">{done.username}</b>
          {done.email ? (
            <>
              {' '}(e-mail <b className="text-ink">{done.email}</b>)
            </>
          ) : null}
          . Sign in with the new password.
        </p>
        <Button size="lg" className="mt-6 w-full" onClick={() => onBack(done.username)}>
          Go to sign in
        </Button>
      </div>
    );
  }
  return (
    <form
      className="animate-fade-up"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (password !== confirm) return setError('The two passwords do not match');
        setBusy(true);
        try {
          setDone(await api.recover({ setupKey, login, password }));
        } catch (err) {
          setError(err.message);
        }
        setBusy(false);
      }}
    >
      <button type="button" onClick={() => onBack('')} className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeftIcon className="h-4 w-4" /> Back
      </button>
      <h2 className="text-[26px] font-bold">Reset owner password</h2>
      <p className="mt-1 text-[14px] text-muted">
        For owners only. You need the site&apos;s setup key (Vercel → Settings → Environment Variables → SETUP_KEY). Staff:
        ask an owner to reset your password in Users &amp; roles.
      </p>
      <div className="mt-6 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">Setup key</span>
          <input className="field h-11" value={setupKey} onChange={(e) => setSetupKey(e.target.value.trim())} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">Username, e-mail or mobile (leave empty if you forgot it)</span>
          <input className="field h-11" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">New password</span>
          <input className="field h-11" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">Repeat new password</span>
          <input className="field h-11" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </label>
        <p className="text-[11.5px] text-muted">At least 8 characters with letters and numbers.</p>
        {error && (
          <p className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={busy || !setupKey || !password} className="w-full">
          {busy ? 'Saving…' : 'Set new password'}
        </Button>
      </div>
    </form>
  );
}

/** Two boxes for a new password. onSave(password) → '' or what is wrong. */
function ChoosePassword({ name, username, text, stay, setStay, onSave, onBack }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="animate-fade-up"
      onSubmit={async (e) => {
        e.preventDefault();
        const wrong = passwordProblem(password) || (password !== again ? 'The two passwords are not the same' : '');
        if (wrong) return setError(wrong);
        setBusy(true);
        setError((await onSave(password)) || '');
        setBusy(false);
      }}
    >
      {onBack && (
        <button type="button" onClick={onBack} className="mb-6 inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
          <ArrowLeftIcon className="h-4 w-4" /> Back
        </button>
      )}
      <h2 className="text-[28px] font-bold">Welcome, {name}</h2>
      <p className="mt-1 text-[14px] text-muted">
        Your user name is <b className="text-ink">{username}</b>. {text}
      </p>
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <div className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">New password</span>
          <input className="field h-12" type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="text-[12px] text-muted">At least 8 characters, letters and numbers</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold">The same password again</span>
          <input className="field h-12" type={show ? 'text' : 'password'} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </label>
        <label className="flex min-h-10 items-center gap-2.5 text-[13px] font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show the password
        </label>
        {setStay && <Stay on={stay} set={setStay} />}
        <Wrong text={error} />
        <Button type="submit" size="lg" disabled={busy || !password} className="w-full">
          {busy ? 'Saving…' : 'Save my password and go in'}
        </Button>
      </div>
    </form>
  );
}

/** WhatsApp to the owner, for somebody who cannot get in. The number comes from the server: it is the one on every bill. */
function AskOwner({ text, children }) {
  const [phone, setPhone] = useState('');
  useEffect(() => {
    api.help().then((r) => setPhone(r.phone || ''), () => {});
  }, []);
  return (
    <a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-ok px-4 text-[14.5px] font-bold text-white">
      <MessageCircleIcon className="h-5 w-5" /> {children}
    </a>
  );
}

/** "Forgot password?": staff ask the owner on WhatsApp; whoever has an e-mail address gets a code there. */
function Forgot({ name, mail, onBack, onSetupKey }) {
  const { take } = useStore();
  const [login, setLogin] = useState(name);
  const [sent, setSent] = useState(null); // { challenge }
  const [f, setF] = useState({ code: '', a: '', b: '' });
  const [stay, setStay] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setError('');
    if (!login.trim()) return setError('Type your user name, e-mail or mobile first');
    setBusy(true);
    try {
      setSent(await api.forgot(login.trim()));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };
  const save = async (e) => {
    e.preventDefault();
    const wrong = passwordProblem(f.a) || (f.a !== f.b ? 'The two passwords are not the same' : '');
    if (wrong) return setError(wrong);
    setBusy(true);
    const r = await take(() => api.newPassword({ challenge: sent.challenge, code: f.code, password: f.a, stay }));
    setBusy(false);
    if (r.user) entered(r.user, stay);
    else setError(r.error);
  };
  return (
    <div className="animate-fade-up">
      <button type="button" onClick={sent ? () => (setSent(null), setError('')) : onBack} className="mb-6 inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeftIcon className="h-4 w-4" /> Back
      </button>
      <h2 className="text-[26px] font-bold">{sent ? 'Choose a new password' : 'Forgot your password?'}</h2>
      {sent ? (
        <form onSubmit={save} className="mt-3 flex flex-col gap-4">
          <p className="text-[14px] text-muted">
            If <b className="break-all text-ink">{login}</b> has an e-mail address with us, a 6-digit code is on its way. It works for 10 minutes. Look in Spam too.
          </p>
          <PinInput value={f.code} onChange={(code) => (setError(''), setF({ ...f, code }))} />
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold">New password</span>
            <input className="field h-12" type="password" autoComplete="new-password" value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} />
            <span className="text-[12px] text-muted">At least 8 characters, letters and numbers</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold">The same password again</span>
            <input className="field h-12" type="password" autoComplete="new-password" value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })} />
          </label>
          <Stay on={stay} set={setStay} />
          <Wrong text={error} />
          <Button type="submit" size="lg" className="w-full" disabled={busy || f.code.length !== 6 || !f.a}>
            {busy ? 'Saving…' : 'Save my password and go in'}
          </Button>
        </form>
      ) : (
        <div className="mt-5 grid gap-7">
          <section className="grid gap-3">
            <h3 className="text-[15px] font-bold">Staff</h3>
            <p className="text-[13.5px] text-muted">The owner sends you a new login link. Nothing of your work is lost.</p>
            <AskOwner text={`Please send me a new MARCX login link.${login.trim() ? ` My user name: ${login.trim()}` : ''}`}>Ask the owner on WhatsApp</AskOwner>
          </section>
          {mail && (
            <section className="grid gap-3 border-t border-line pt-6">
              <h3 className="text-[15px] font-bold">Owner, Admin, Partner, Accountant</h3>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-semibold">Username / email / mobile</span>
                <input className="field h-12" autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} />
              </label>
              <Wrong text={error} />
              <Button size="lg" variant="secondary" icon={MailIcon} className="w-full" disabled={busy} onClick={send}>
                {busy ? 'Sending…' : 'Send a code to my e-mail'}
              </Button>
              <button type="button" className="min-h-10 text-[12.5px] font-semibold text-muted underline" onClick={onSetupKey}>
                Owner without e-mail: reset with the setup key
              </button>
            </section>
          )}
          {!mail && (
            <button type="button" className="min-h-10 text-[12.5px] font-semibold text-muted underline" onClick={onSetupKey}>
              Owner: reset with the setup key
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The secret of a link stands behind the # of the address, so it is never sent to a server log. */
const linkIn = (kind) => (window.location.hash.match(new RegExp(`^#${kind}=([\\w.-]+)$`)) || [])[1] || '';
export const isWelcome = () => !!(linkIn('welcome') || linkIn('enter'));

const Stay = ({ on, set }) => (
  <label className="flex min-h-10 items-center gap-2.5 text-[13px] font-semibold">
    <input type="checkbox" className="h-5 w-5" checked={on} onChange={(e) => set(e.target.checked)} /> Remember this phone for 30 days
  </label>
);
const Wrong = ({ text }) =>
  text ? (
    <p className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
      {text}
    </p>
  ) : null;

/** Opened from a link (e-mail, WhatsApp or QR code): the first login, or a sign-in link. */
export function WelcomePage({ onDone }) {
  const { take } = useStore();
  const [first] = useState(() => linkIn('welcome'));
  const [key] = useState(() => linkIn('enter'));
  const [who, setWho] = useState(null);
  const [fresh, setFresh] = useState(null); // the owner typed a password: the own one comes first
  const [stay, setStay] = useState(true);
  const [error, setError] = useState('');
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (first ? api.welcome(first) : api.useLink(key)).then(setWho, (e) => setBad(e.message));
  }, [first, key]);
  const leave = (name = '') => {
    window.history.replaceState(null, '', '/');
    onDone(name);
  };
  const go = async (job) => {
    setBusy(true);
    setError('');
    const r = await take(job);
    setBusy(false);
    if (r.error) return setError(r.error), r.error;
    if (r.newPassword) return setFresh(r.newPassword), '';
    if (r.user) entered(r.user, stay);
    leave(r.user ? '' : r.username);
    return '';
  };
  if (bad)
    return (
      <AuthShell>
        <h2 className="text-[26px] font-bold">{/switched off/.test(bad) ? 'This login is switched off' : 'This link is old'}</h2>
        <p className="mt-2 text-[15px] text-muted">{/switched off/.test(bad) ? 'Ask the owner.' : 'Ask the owner for a new one. Each link works once, for a short time.'}</p>
        <div className="mt-6 grid gap-3">
          <AskOwner text="Please send me a new MARCX login link">Ask for a new link on WhatsApp</AskOwner>
          <Button size="lg" variant="secondary" className="w-full" onClick={() => leave()}>
            I have a password: sign in
          </Button>
        </div>
      </AuthShell>
    );
  if (!who) return <AuthShell>{<p className="text-[14px] text-muted">Opening…</p>}</AuthShell>;
  if (fresh || first)
    return (
      <AuthShell>
        <ChoosePassword
          name={(fresh || who).name}
          username={(fresh || who).username}
          text="Choose your own password. Nobody else sees it."
          stay={stay}
          setStay={setStay}
          onSave={(password) => go(() => (fresh ? api.newPass(fresh.ticket, password, { stay }) : api.welcome(first, { password, stay })))}
        />
      </AuthShell>
    );
  return (
    <AuthShell>
      <div className="animate-fade-up">
        <h2 className="text-[28px] font-bold">Hello, {who.name}</h2>
        <p className="mt-1 text-[14px] text-muted">Press the button to go in.</p>
        <div className="mt-6 grid gap-4">
          <Stay on={stay} set={setStay} />
          <Wrong text={error} />
          <Button size="lg" iconRight={ArrowRightIcon} disabled={busy} className="w-full" onClick={() => go(() => api.useLink(key, { go: true, stay }))}>
            {busy ? 'Opening…' : 'Go in'}
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}

/** After "Get a sign-in link by e-mail". It never says whether the login exists. */
function LinkSent({ login, onBack }) {
  const [wait, setWait] = useState(60);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  return (
    <div className="animate-fade-up">
      <button type="button" onClick={onBack} className="mb-6 inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeftIcon className="h-4 w-4" /> Back
      </button>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
        <MailIcon className="h-7 w-7" />
      </span>
      <h2 className="mt-5 text-[26px] font-bold">Look in your e-mail</h2>
      <p className="mt-2 text-[14px] text-muted">
        If <b className="break-all text-ink">{login}</b> has an e-mail address with us, a link is on its way. Open it on this phone and press the button. It works for 15 minutes.
      </p>
      <p className="mt-3 text-[14px] text-muted">Nothing there after two minutes? Look in Spam. If it is not there either, ask the owner to add your e-mail address. Owner, admin and CA sign in with the password.</p>
      <div className="mt-6 grid gap-3">
        <Wrong text={error} />
        <Button
          size="lg"
          variant="secondary"
          className="w-full"
          disabled={wait > 0}
          onClick={() => {
            setWait(60);
            setError('');
            api.mailLink(login).catch((e) => setError(e.message));
          }}
        >
          {wait > 0 ? `Send again in ${wait} s` : 'Send again'}
        </Button>
      </div>
    </div>
  );
}

const NAME_KEY = 'marcx-login';
/** The user name of the last sign-in on this phone, so that only the password or fingerprint is left. */
const rememberedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
};
const keepName = (v) => {
  try {
    localStorage.setItem(NAME_KEY, v);
  } catch {}
};

/** Somebody is in. On a remembered phone the next page offers the PIN. */
function entered(user, stay) {
  keepName(user.username);
  if (stay) askForPin();
}

/** saved: the password was chosen just now · why: what the lock page says */
export function LoginPage({ name = '', why = '', saved = false }) {
  const { login, take, S, health } = useStore();
  const [username, setUsername] = useState(name || rememberedName());
  const [stay, setStay] = useState(true);
  const [fresh, setFresh] = useState(null);
  const [finger, setFinger] = useState(false);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState(why);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [forgot, setForgot] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [mailed, setMailed] = useState('');
  const { mode } = useStore();
  const [people, setPeople] = useState([]);
  useEffect(() => {
    if (mode === 'server') api.people().then((r) => setPeople(r.people || []), () => setPeople([]));
  }, [mode]);
  // the button is shown on phones and computers that can do it
  useEffect(() => {
    window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().then(setFinger, () => {});
  }, []);
  /** What comes after the password or the fingerprint. */
  const after = (res) => {
    if (res.twoStep) setPending({ ...res.twoStep, stay });
    else if (res.newPassword) setFresh(res.newPassword);
    else if (res.user) entered(res.user, stay);
    else if (res.error && !res.closed) setError(res.error);
  };

  return (
    <AuthShell>
      {fresh ? (
        <ChoosePassword
          name={fresh.name}
          username={fresh.username}
          text="The owner gave you a password for the first time. Now choose your own; nobody else sees it."
          onBack={() => setFresh(null)}
          onSave={async (password) => {
            const r = await take(() => api.newPass(fresh.ticket, password, { stay }));
            if (r.user) entered(r.user, stay);
            return r.error;
          }}
        />
      ) : recovering ? (
        <Recover
          onBack={(name) => {
            setRecovering(false);
            if (name) setUsername(name);
            setPassword('');
            setError('');
          }}
        />
      ) : forgot ? (
        <Forgot name={username} mail={mode === 'server' && !!health?.mail} onBack={() => setForgot(false)} onSetupKey={() => (setForgot(false), setRecovering(true))} />
      ) : mailed ? (
        <LinkSent login={mailed} onBack={() => setMailed('')} />
      ) : pending ? (
        <TwoStep pending={pending} onBack={() => setPending(null)} onNewPassword={(x) => (setPending(null), setFresh(x))} />
      ) : (
        <form
          onSubmit={async (e) => {
            e?.preventDefault();
            setError('');
            if (!username.trim() || !password) {
              setError('Enter your username and password');
              return;
            }
            setBusy(true);
            const res = await login(username, password, stay);
            setBusy(false);
            after(res);
          }}
          className="animate-fade-up"
        >
          <h2 className="text-[28px] font-bold">Welcome back</h2>
          <p className="mt-1 text-[14px] text-muted">
            {saved ? 'Your password is saved. Sign in with it now.' : `Sign in to ${S.settings.brand || 'Marcx'} ERP with your username, email or mobile.`}
          </p>
          <div className="mt-7 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-semibold">Username / email / mobile</span>
              <span className="relative flex items-center">
                <UserIcon className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-muted" />
                <input
                  className="field h-12 pl-11"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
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
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  className="absolute right-2 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface2"
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
                </button>
              </span>
            </label>
            <Stay on={stay} set={setStay} />
            {error && (
              <p className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" iconRight={ArrowRightIcon} disabled={busy} className="mt-1 w-full">
              {busy ? 'Checking…' : 'Sign in'}
            </Button>
            {mode === 'server' && finger && (
              <Button
                type="button"
                size="lg"
                variant="secondary"
                icon={FingerprintIcon}
                disabled={busy}
                className="w-full"
                onClick={async () => {
                  setError('');
                  setBusy(true);
                  const res = await take(() => api.passkeyLogin({ stay }));
                  setBusy(false);
                  after(res);
                }}
              >
                Use fingerprint / face
              </Button>
            )}
            {mode === 'server' && health?.mail && (
              <>
                <div className="flex items-center gap-3 text-[12px] font-semibold text-muted">
                  <span className="h-px flex-1 bg-line" /> or without a password <span className="h-px flex-1 bg-line" />
                </div>
                <Button
                  type="button"
                  size="lg"
                  variant="secondary"
                  icon={MailIcon}
                  disabled={busy}
                  className="w-full"
                  onClick={async () => {
                    setError('');
                    if (!username.trim()) return setError('Type your e-mail address above first');
                    setBusy(true);
                    try {
                      await api.mailLink(username.trim());
                      setMailed(username.trim());
                    } catch (e) {
                      setError(e.message);
                    }
                    setBusy(false);
                  }}
                >
                  Get a sign-in link by e-mail
                </Button>
              </>
            )}
          </div>
          {people.length > 0 && (
            <div className="mt-9">
              <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                <span className="h-px flex-1 bg-line" />
                Logins — tap to fill
                <span className="h-px flex-1 bg-line" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {people.map((x) => {
                  const lead = x.role === 'owner';
                  return (
                    <button
                      key={x.username}
                      type="button"
                      onClick={() => {
                        setUsername(x.username);
                        setPassword('');
                        setError('');
                        setTimeout(() => document.querySelector('input[autocomplete="current-password"]')?.focus(), 0);
                      }}
                      className={cx(
                        'flex items-center gap-2.5 rounded-xl border bg-surface px-3 py-2.5 text-left transition hover:border-brand/50 hover:shadow-card',
                        username === x.username ? 'border-brand ring-4 ring-brand/10' : 'border-line',
                        lead && 'bg-brand-soft/40'
                      )}
                    >
                      <span
                        className={cx(
                          'grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[12px] font-bold',
                          lead ? 'bg-brand text-brand-ink' : 'bg-surface2 text-muted ring-1 ring-line'
                        )}
                      >
                        {(x.name || x.username)[0]}
                      </span>
                      <span className="min-w-0">
                        <b className="block truncate text-[13px]">{x.name}</b>
                        <span className="block truncate text-[11.5px] text-muted">{ROLES[x.role]?.label || x.role}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <p className="mt-7 text-center">
            <button type="button" className="min-h-11 px-3 text-[14px] font-semibold text-brand underline" onClick={() => setForgot(true)}>
              Forgot password?
            </button>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
