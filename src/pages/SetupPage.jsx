// First run: company details + owner login. Also the notice shown when no server storage is connected.
import { ArrowLeftIcon, ArrowRightIcon, BuildingIcon, CloudIcon, MailIcon, ShieldCheckIcon, UserIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Select } from '../components/ui.jsx';
import { passwordProblem } from '../lib/access.js';
import { GSTIN_RE, LOGIN_PHONE_RE, STATE_CODES } from '../lib/format.js';
import { DEFAULT_COMPANY } from '../lib/setup.js';
import { api } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { AuthShell, PinInput } from './LoginPage.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Step({ n, title, icon: Icon, children }) {
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand-soft text-brand">
          <Icon className="h-4 w-4" />
        </span>
        <h3 className="text-[15px] font-bold">
          {n}. {title}
        </h3>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function VerifyEmail({ pending, onBack, onDone }) {
  const { setupCompany } = useStore();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const tried = useRef('');
  useEffect(() => {
    if (code.length !== 6 || busy || tried.current === code) return;
    tried.current = code;
    setBusy(true);
    setupCompany({ challenge: pending.challenge, code }).then((res) => {
      setBusy(false);
      if (res.user) onDone(res.user);
      else setError(res.error);
    });
  }, [code, busy, pending, setupCompany, onDone]);
  return (
    <div className="animate-fade-up">
      <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeftIcon className="h-4 w-4" /> Back
      </button>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
        <MailIcon className="h-7 w-7" />
      </span>
      <h2 className="mt-5 text-[26px] font-bold">Check your e-mail</h2>
      <p className="mt-1 text-[14px] text-muted">
        We sent a 6-digit code to <b className="text-ink">{pending.sentTo}</b>. Enter it to finish. Owners get a new code by e-mail
        each time they sign in.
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
      {busy && <p className="mt-3 text-[13px] font-semibold text-muted">Creating your company…</p>}
      {error && (
        <p className="mt-3 text-[13px] font-semibold text-neg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SetupPage() {
  const { setupCompany, startSession, mode } = useStore();
  const [company, setCompany] = useState({ ...DEFAULT_COMPANY, opening: '' });
  const [owner, setOwner] = useState({ name: '', username: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [mailFailed, setMailFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const c = (patch) => setCompany((x) => ({ ...x, ...patch }));
  const o = (patch) => setOwner((x) => ({ ...x, ...patch }));

  const problems = () => {
    if (!company.company.trim()) return 'Company name is required';
    if (company.gstin && !GSTIN_RE.test(company.gstin.toUpperCase())) return 'Company GSTIN format looks wrong (15 characters)';
    if (!owner.name.trim()) return 'Your name is required';
    if (!/^[a-z0-9._-]{3,20}$/.test(owner.username.trim().toLowerCase())) return 'Username: 3–20 letters/numbers, no spaces';
    if (!EMAIL_RE.test(owner.email.trim())) return 'Enter a valid e-mail — sign-in codes are sent there';
    if (owner.phone && !LOGIN_PHONE_RE.test(owner.phone)) return 'Mobile: 10 digits starting 6–9, or + country code (e.g. +966501234567)';
    const pw = passwordProblem(owner.password);
    if (pw) return `Password: ${pw.toLowerCase()}`;
    if (owner.password !== owner.confirm) return 'The two passwords do not match';
    return '';
  };

  const submit = async (skipTwoStep = false) => {
    const p = problems();
    setError(p);
    if (p) return;
    setBusy(true);
    const { confirm, ...ownerData } = owner;
    const res = await setupCompany({
      company: { ...company, gstin: company.gstin.toUpperCase(), opening: Number(company.opening) || 0 },
      owner: { ...ownerData, username: ownerData.username.trim().toLowerCase(), email: ownerData.email.trim() },
      skipTwoStep,
    });
    setBusy(false);
    if (res.verify) setPending(res.verify);
    else if (res.user) startSession(res.user);
    else {
      setError(res.error);
      setMailFailed(!!res.mailFailed);
    }
  };

  return (
    <AuthShell wide>
      {pending ? (
        <VerifyEmail pending={pending} onBack={() => setPending(null)} onDone={startSession} />
      ) : (
        <form
          className="animate-fade-up"
          onSubmit={(e) => {
            e.preventDefault();
            submit(false);
          }}
        >
          <h2 className="text-[28px] font-bold">Set up your company</h2>
          <p className="mt-1 text-[14px] text-muted">
            A fresh, empty book. You become the owner and can add staff, accountants and investors later in Users &amp; roles.
            {mode === 'local' && ' Data stays in this browser only.'}
          </p>

          <Step n={1} title="Company" icon={BuildingIcon}>
            <Field label="Company name" required className="sm:col-span-2">
              <Input value={company.company} onChange={(e) => c({ company: e.target.value })} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input value={company.address} onChange={(e) => c({ address: e.target.value })} />
            </Field>
            <Field label="State">
              <Select value={company.state} onChange={(e) => c({ state: e.target.value })} options={STATE_CODES.map(([, name]) => name)} />
            </Field>
            <Field label="GST number" hint="Needed before the first GST bill">
              <Input value={company.gstin} maxLength={15} onChange={(e) => c({ gstin: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="Office phone">
              <Input inputMode="numeric" maxLength={10} value={company.phone} onChange={(e) => c({ phone: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field label="Accounts e-mail">
              <Input type="email" value={company.email} onChange={(e) => c({ email: e.target.value })} />
            </Field>
            <Field label="Opening cash + bank (₹)" hint="Money in hand on day one. You can change it in Settings." className="sm:col-span-2">
              <Input inputMode="numeric" value={company.opening} onChange={(e) => c({ opening: e.target.value.replace(/[^\d]/g, '') })} />
            </Field>
          </Step>

          <Step n={2} title="Owner login" icon={UserIcon}>
            <Field label="Your name" required>
              <Input value={owner.name} onChange={(e) => o({ name: e.target.value })} autoComplete="name" />
            </Field>
            <Field label="Username" required hint="3–20 letters or numbers">
              <Input value={owner.username} onChange={(e) => o({ username: e.target.value.toLowerCase().replace(/\s/g, '') })} autoComplete="username" />
            </Field>
            <Field label="E-mail" required hint="Sign-in codes are sent here">
              <Input type="email" value={owner.email} onChange={(e) => o({ email: e.target.value })} autoComplete="email" />
            </Field>
            <Field label="Mobile" hint="Indian 10 digits, or + country code">
              <Input inputMode="tel" maxLength={16} value={owner.phone} onChange={(e) => o({ phone: e.target.value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '') })} />
            </Field>
            <Field label="Password" required hint="At least 8 characters, letters and numbers">
              <Input type="password" value={owner.password} onChange={(e) => o({ password: e.target.value })} autoComplete="new-password" />
            </Field>
            <Field label="Repeat password" required>
              <Input type="password" value={owner.confirm} onChange={(e) => o({ confirm: e.target.value })} autoComplete="new-password" />
            </Field>
          </Step>

          {error && (
            <p className="mt-5 rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
              {error}
            </p>
          )}
          {mailFailed && (
            <div className="mt-3 rounded-xl border border-line bg-surface2 p-3.5 text-[12.5px] text-muted">
              The sign-in code e-mail could not be sent. You can finish now with two-step sign-in switched off, and turn it on later
              in Settings → Security once e-mail works.
              <div className="mt-3">
                <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => submit(true)}>
                  Finish without two-step sign-in
                </Button>
              </div>
            </div>
          )}
          <Button type="submit" size="lg" iconRight={ArrowRightIcon} disabled={busy} className="mt-6 w-full">
            {busy ? 'Setting up…' : 'Create company'}
          </Button>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[12px] text-muted">
            <ShieldCheckIcon className="h-3.5 w-3.5" /> Passwords are stored only as a secure hash.
          </p>
        </form>
      )}
    </AuthShell>
  );
}

/** Shown until Google Drive is connected: walks the owner through Google Cloud and the in-app sign-in. */
export function StorageMissingPage() {
  const { health } = useStore();
  const params = new URLSearchParams(window.location.search);
  const [setupKey, setSetupKey] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [error, setError] = useState(params.get('google') === 'error' ? params.get('message') || 'Google sign-in failed' : health?.error || '');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const redirectUri = `${window.location.origin}/api/google/callback`;
  const reconnect = health?.googleSource === 'app';

  useEffect(() => {
    if (params.get('google')) window.history.replaceState({}, '', '/');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.googleConnect({ setupKey, clientId, clientSecret });
      window.location.href = res.authUrl;
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const link = (href, text) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline">
      {text}
    </a>
  );

  return (
    <AuthShell wide>
      <form className="animate-fade-up" onSubmit={connect}>
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
          <CloudIcon className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-[26px] font-bold">{reconnect ? 'Reconnect Google Drive' : 'Connect Google Drive'}</h2>
        <p className="mt-1 text-[14px] text-muted">
          Every record of the ERP is saved in your Google Drive. Connect the company Google account once — after that the
          company setup opens.
        </p>

        {!reconnect && (
          <section className="mt-6 rounded-2xl border border-line bg-surface2/60 p-4 text-[13px]">
            <h3 className="mb-2 font-bold">1. In Google Cloud (one time, about 5 minutes)</h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-ink/80">
              <li>{link('https://console.cloud.google.com/projectcreate', 'Create a project')} (any name, e.g. MARCX ERP).</li>
              <li>
                Enable {link('https://console.cloud.google.com/apis/library/drive.googleapis.com', 'Google Drive API')} and{' '}
                {link('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Gmail API')}.
              </li>
              <li>
                {link('https://console.cloud.google.com/auth/overview', 'Google Auth Platform')} → Get started: app name “MARCX ERP”,
                audience <b>External</b>, your e-mail. Then <b>Audience → Publish app</b> (otherwise Google stops the connection
                after 7 days).
              </li>
              <li>
                {link('https://console.cloud.google.com/auth/clients/create', 'Create OAuth client')} → type <b>Web application</b> →
                Authorised redirect URI:
                <span className="mt-1.5 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-2 py-1.5 ring-1 ring-line">{redirectUri}</code>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      navigator.clipboard?.writeText(redirectUri);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </span>
              </li>
              <li>Copy the <b>Client ID</b> and <b>Client secret</b> into the boxes below.</li>
            </ol>
          </section>
        )}

        <section className="mt-5">
          <h3 className="mb-3 text-[13px] font-bold">{reconnect ? 'Sign in to Google again' : '2. Connect'}</h3>
          <div className="grid gap-3">
            <Field label="Setup key" hint="One-time key from the site owner (Vercel → Settings → Environment Variables → SETUP_KEY)">
              <Input value={setupKey} onChange={(e) => setSetupKey(e.target.value.trim())} autoComplete="off" />
            </Field>
            <Field label="Client ID" hint={reconnect ? 'Leave empty to use the same OAuth client' : ''}>
              <Input value={clientId} onChange={(e) => setClientId(e.target.value.trim())} placeholder="….apps.googleusercontent.com" autoComplete="off" />
            </Field>
            <Field label="Client secret" hint={reconnect ? 'Leave empty to use the same OAuth client' : ''}>
              <Input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value.trim())} autoComplete="off" />
            </Field>
          </div>
        </section>

        {error && (
          <p className="mt-4 rounded-xl bg-neg-soft px-3.5 py-2.5 text-[12.5px] font-semibold text-neg" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" iconRight={ArrowRightIcon} disabled={busy || !setupKey} className="mt-5 w-full">
          {busy ? 'Opening Google…' : 'Connect with Google'}
        </Button>
        <p className="mt-3 text-center text-[12px] text-muted">
          Google will ask to allow <b>Drive files created by this app</b> and <b>sending e-mail</b> (for sign-in codes). Tick both.
          {health?.canConnect === false && ' This deployment has no Vercel Blob store to keep the connection — ask the site admin.'}
        </p>
      </form>
    </AuthShell>
  );
}
