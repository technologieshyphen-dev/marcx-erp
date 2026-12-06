// First run: company details + owner login. Also the notice shown when no server storage is connected.
import { ArrowLeftIcon, ArrowRightIcon, BuildingIcon, CloudIcon, MailIcon, ShieldCheckIcon, UserIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Select } from '../components/ui.jsx';
import { passwordProblem } from '../lib/access.js';
import { GSTIN_RE, MOBILE_RE, STATE_CODES } from '../lib/format.js';
import { DEFAULT_COMPANY } from '../lib/setup.js';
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
    if (owner.phone && !MOBILE_RE.test(owner.phone)) return 'Mobile number must be 10 digits starting 6–9';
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
            <Field label="GSTIN" hint="Optional — prints on tax invoices">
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
            <Field label="Mobile">
              <Input inputMode="numeric" maxLength={10} value={owner.phone} onChange={(e) => o({ phone: e.target.value.replace(/\D/g, '') })} />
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

/** Shown when the server has no Google Drive storage configured. */
export function StorageMissingPage() {
  const { health, useThisBrowser } = useStore();
  return (
    <AuthShell>
      <div className="animate-fade-up">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
          <CloudIcon className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-[26px] font-bold">Connect Google Drive</h2>
        <p className="mt-1 text-[14px] text-muted">
          This site has no storage connected yet, so the ERP cannot save company data for your team.
        </p>
        <ol className="mt-5 list-decimal space-y-2 pl-5 text-[13px] text-ink/80">
          <li>Create a Google OAuth client and run <code className="rounded bg-surface2 px-1">npm run google:token</code> (see README).</li>
          <li>
            In Vercel → Project → Settings → Environment Variables add <b>GOOGLE_CLIENT_ID</b>, <b>GOOGLE_CLIENT_SECRET</b> and{' '}
            <b>GOOGLE_REFRESH_TOKEN</b>.
          </li>
          <li>Redeploy and open this page again — you will be asked to set up the company.</li>
        </ol>
        {health?.error && <p className="mt-4 rounded-xl bg-neg-soft px-3.5 py-2.5 text-[12.5px] font-semibold text-neg">{health.error}</p>}
        <div className="mt-6 flex flex-col gap-2">
          <Button size="lg" className="w-full" onClick={() => window.location.reload()}>
            Check again
          </Button>
          <Button variant="secondary" className="w-full" onClick={useThisBrowser}>
            Use this browser only (data stays on this device)
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}
