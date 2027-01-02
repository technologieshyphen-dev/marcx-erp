// MARCX like an app on the phone: the PIN that opens it, fingerprint / face, and the icon on the Home screen.
import { DeleteIcon, FingerprintIcon, HouseIcon, KeyRoundIcon, ShareIcon, SmartphoneIcon, SquarePlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { pinProblem } from '../lib/access.js';
import { useStore } from '../store.jsx';
import { unlockStore } from '../sync/client.js';
import { Button, Field, Hint, Input, Sheet, cx } from './ui.jsx';

// ---- the icon on the Home screen --------------------------------------------------------------------------------------
// Chrome and Samsung Internet offer it once, when the page is opened: the offer is kept until somebody presses the button.
let offer = null;
const heard = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e;
    heard.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    heard.forEach((f) => f());
  });
}
/** Opened from its icon, without the bar of the browser. */
export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isApple = () => /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

const Step = ({ n, children }) => (
  <li className="flex items-start gap-3 py-2">
    <b className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] text-brand">{n}</b>
    <span className="pt-0.5 text-[14px] leading-relaxed">{children}</span>
  </li>
);
const key = 'mx-1 inline h-[18px] w-[18px] align-[-4px] text-brand';

export function InstallHelp() {
  const { toast } = useStore();
  const [, again] = useState(0);
  useEffect(() => {
    const f = () => again((n) => n + 1);
    heard.add(f);
    return () => heard.delete(f);
  }, []);
  if (isInstalled()) return <Hint>Done. You opened MARCX from its icon.</Hint>;
  if (offer)
    return (
      <Button
        icon={HouseIcon}
        className="w-full"
        onClick={async () => {
          const o = offer;
          o.prompt();
          if ((await o.userChoice)?.outcome === 'accepted') toast('MARCX is on your Home screen now');
          offer = null;
          again((n) => n + 1);
        }}
      >
        Add MARCX to Home screen
      </Button>
    );
  return isApple() ? (
    <ol>
      <Step n={1}>
        Open this page in Safari and tap Share <ShareIcon className={key} />
      </Step>
      <Step n={2}>
        Scroll down and tap “Add to Home Screen” <SquarePlusIcon className={key} />, then “Add”
      </Step>
      <Step n={3}>Open MARCX from the new icon and sign in there once. After that only the PIN or Face ID is asked.</Step>
    </ol>
  ) : (
    <ol>
      <Step n={1}>Open this page in Chrome and tap the three dots ⋮ at the top right</Step>
      <Step n={2}>Tap “Add to Home screen” or “Install app”, then “Install”</Step>
      <Step n={3}>From now on open MARCX from its icon</Step>
    </ol>
  );
}

// ---- the PIN ------------------------------------------------------------------------------------------------------------
/** Four dots and a number pad, like in a bank app. onFull(pin) → '' or what is wrong. */
export function PinPad({ onFull, finger, label = 'PIN' }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const press = (d) => {
    if (busy || pin.length > 3) return;
    setError('');
    setPin(pin + d);
  };
  useEffect(() => {
    if (pin.length !== 4 || busy) return;
    let gone = false;
    setBusy(true);
    Promise.resolve(onFull(pin)).then((wrong) => {
      if (gone) return;
      setBusy(false);
      setPin('');
      setError(wrong || '');
    });
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);
  useEffect(() => {
    const type = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => (busy ? p : p.slice(0, -1)));
    };
    window.addEventListener('keydown', type);
    return () => window.removeEventListener('keydown', type);
  });
  const look = 'grid h-16 place-items-center rounded-2xl font-display text-[24px] font-bold transition active:scale-95 disabled:opacity-40';
  return (
    <div>
      <div className="flex justify-center gap-4" role="status" aria-label={`${label}: ${pin.length} of 4 digits typed`}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} aria-hidden className={cx('h-4 w-4 rounded-full border-2 transition', i < pin.length ? 'border-brand bg-brand' : error ? 'border-neg' : 'border-line')} />
        ))}
      </div>
      <p className="mt-4 min-h-10 text-center text-[13.5px] font-semibold text-neg" role="alert">
        {error}
      </p>
      <div className="mx-auto grid max-w-[300px] grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" disabled={busy} onClick={() => press(d)} className={cx(look, 'bg-surface2 hover:bg-brand-soft')}>
            {d}
          </button>
        ))}
        {finger ? (
          <button type="button" disabled={busy} onClick={finger} aria-label="Use fingerprint or face" className={cx(look, 'text-brand hover:bg-brand-soft')}>
            <FingerprintIcon className="h-8 w-8" />
          </button>
        ) : (
          <span />
        )}
        <button type="button" disabled={busy} onClick={() => press('0')} className={cx(look, 'bg-surface2 hover:bg-brand-soft')}>
          0
        </button>
        <button type="button" disabled={busy || !pin} onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete the last digit" className={cx(look, 'text-muted hover:bg-surface2')}>
          <DeleteIcon className="h-7 w-7" />
        </button>
      </div>
    </div>
  );
}

/** Choose or change the PIN of this phone. */
export function PinForm({ onDone, okText = 'Save PIN' }) {
  const { setPin, toast } = useStore();
  const [f, setF] = useState({ a: '', b: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const box = (k, label) => (
    <Field label={label}>
      <Input type="password" inputMode="numeric" autoComplete="off" maxLength={4} className="!h-12 text-center !text-[22px] tracking-[.5em]" value={f[k]} onChange={(e) => (setError(''), setF({ ...f, [k]: e.target.value.replace(/\D/g, '').slice(0, 4) }))} />
    </Field>
  );
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const wrong = pinProblem(f.a) || (f.a !== f.b ? 'The two PINs are not the same' : '');
        if (wrong) return setError(wrong);
        setBusy(true);
        try {
          await setPin({ pin: f.a });
          toast('PIN saved. It opens MARCX on this phone');
          onDone();
        } catch (x) {
          setError(x.message);
        }
        setBusy(false);
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        {box('a', 'New PIN, 4 digits')}
        {box('b', 'The same again')}
      </div>
      {error && (
        <p className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" icon={KeyRoundIcon} disabled={busy || f.a.length < 4 || f.b.length < 4}>
        {busy ? 'Saving…' : okText}
      </Button>
    </form>
  );
}

// ---- after the sign-in ----------------------------------------------------------------------------------------------------
const SETUP_KEY = 'marcx-app-setup';
/** Called at a sign-in with “Remember this phone”: the next page asks for a PIN, if this phone has none. */
export const askForPin = () => {
  try {
    const later = +localStorage.getItem(SETUP_KEY) || 0;
    if (!unlockStore.get() && Date.now() > later) localStorage.setItem(SETUP_KEY, 'ask');
  } catch {}
};
const wanted = () => {
  try {
    return localStorage.getItem(SETUP_KEY) === 'ask' && !unlockStore.get();
  } catch {
    return false;
  }
};
const keep = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};
/** “Not now”: asked again after some days. With a PIN nothing is asked, until the phone loses it (5 wrong PINs). */
const settle = (days) => keep(SETUP_KEY, days ? String(Date.now() + days * 864e5) : 'done');
const HOME_KEY = 'marcx-home-shown';
const homeShown = () => {
  try {
    return !!localStorage.getItem(HOME_KEY);
  } catch {
    return true;
  }
};

export function AppSetup() {
  const { mode, user } = useStore();
  const [step, setStep] = useState(() => (wanted() ? 'pin' : ''));
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  if (!step || mode !== 'server' || !user) return null;
  const end = (days = 0) => (settle(days), setStep(''));
  const next = () => (settle(0), phone && !isInstalled() && !homeShown() ? (keep(HOME_KEY, '1'), setStep('home')) : setStep(''));
  return step === 'pin' ? (
    <Sheet open onClose={() => end(7)} title={phone ? 'Choose a PIN for this phone' : 'Choose a PIN for this computer'} footer={<Button variant="secondary" onClick={() => end(7)}>Not now</Button>}>
      <div className="grid gap-4">
        <p className="text-[14px] leading-relaxed">
          You stay signed in on this {phone ? 'phone' : 'computer'}. When you open MARCX again, you type only these 4 digits, not the long password.
        </p>
        <PinForm onDone={next} />
        <Hint>After 5 wrong PINs the password is needed. Fingerprint or face: under “My account”.</Hint>
      </div>
    </Sheet>
  ) : (
    <Sheet open onClose={() => end()} title="Add MARCX to your Home screen" footer={<Button variant="secondary" onClick={() => end()}>Close</Button>}>
      <div className="grid gap-4">
        <p className="flex items-start gap-3 text-[14px] leading-relaxed">
          <SmartphoneIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand" /> Then MARCX opens from its own icon, full screen like an app.
        </p>
        <InstallHelp />
      </div>
    </Sheet>
  );
}
