// "My login": password, fingerprint / face, the phones that are signed in, and "Sign out everywhere".
import { FingerprintIcon, KeyRoundIcon, LogOutIcon, MonitorSmartphoneIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { passwordProblem } from '../lib/access.js';
import { fmtDateTime } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { Badge, Button, Field, Hint, Input, Modal } from './ui.jsx';

/** The open sessions of a login (own, or any for the owner). */
export function Sessions({ id, refresh = 0 }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.sessions(id).then((r) => setList(r.sessions), (e) => setError(e.message));
  }, [id, refresh]);
  if (error) return <Hint>{error}</Hint>;
  if (!list) return <Hint>Looking…</Hint>;
  if (!list.length) return <Hint>Not signed in anywhere</Hint>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line text-[13.5px]">
      {list.map((s) => (
        <li key={s.id} className="flex items-center gap-3 px-3.5 py-2.5">
          <MonitorSmartphoneIcon className="h-5 w-5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <b className="block truncate">{s.name}</b>
            <span className="text-[12px] text-muted">Last used {fmtDateTime(s.last)}</span>
          </span>
          {s.here && <Badge tone="ok">This one</Badge>}
        </li>
      ))}
    </ul>
  );
}

const Part = ({ icon: Icon, title, text, children }) => (
  <section className="grid gap-3 border-b border-line pb-5 last:border-0 last:pb-0">
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
      <div>
        <h3 className="text-[15px] font-bold">{title}</h3>
        {text && <p className="mt-0.5 text-[13px] text-muted">{text}</p>}
      </div>
    </div>
    {children}
  </section>
);

function Password({ onDone }) {
  const { user, take, toast } = useStore();
  const [f, setF] = useState({ old: '', a: '', b: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const box = (k, label, hint, auto) => (
    <Field label={label} hint={hint}>
      <Input type="password" value={f[k]} autoComplete={auto} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const wrong = passwordProblem(f.a) || (f.a !== f.b ? 'The two passwords are not the same' : '');
        if (wrong) return setError(wrong);
        setBusy(true);
        const r = await take(() => api.changePassword({ old: f.old, password: f.a, stay: true }));
        setBusy(false);
        if (r.error) return setError(r.error);
        toast('Password changed. Your other phones and computers are signed out');
        onDone();
      }}
    >
      {user.hasPass && box('old', 'Current password', '', 'current-password')}
      {box('a', 'New password', 'At least 8 characters, letters and numbers', 'new-password')}
      {box('b', 'New password again', '', 'new-password')}
      {error && (
        <p className="rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy || !f.a}>
        {busy ? 'Saving…' : 'Save password'}
      </Button>
    </form>
  );
}

function Finger() {
  const { user, toast, syncNow, confirm } = useStore();
  const [can, setCan] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const p = window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.();
    if (p) p.then(setCan, () => setCan(false));
    else setCan(false);
  }, []);
  const add = async () => {
    setBusy(true);
    try {
      const r = await api.passkeyAdd();
      toast(`Fingerprint / face works on this ${r.name.split(' on ')[1] || 'device'} now`);
      await syncNow();
    } catch (e) {
      if (e.name === 'InvalidStateError') toast('It is turned on for this phone already');
      else if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {(user.keys || []).map((k) => (
        <div key={k.id} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-[13.5px]">
          <span className="min-w-0 flex-1">
            <b className="block truncate">{k.name}</b>
            <span className="text-[12px] text-muted">Since {fmtDateTime(k.at)}</span>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              confirm({ title: `Turn off fingerprint sign-in for ${k.name}?`, text: 'The password still works.', yes: 'Yes, turn it off', run: () => api.passkeyRemove(k.id).then(() => syncNow()) })
            }
          >
            Turn off
          </Button>
        </div>
      ))}
      {can === false ? (
        <Hint>This device or browser cannot do it. Open the app on your phone.</Hint>
      ) : (
        <Button variant="secondary" icon={FingerprintIcon} disabled={busy || can === null} onClick={add}>
          {busy ? 'Touch the sensor…' : 'Use fingerprint / face on this phone'}
        </Button>
      )}
    </>
  );
}

/** Asks first; used by the side menu and by "My login". */
export function useSignOut() {
  const { confirm, logout, user } = useStore();
  return useCallback(
    ({ everywhere = false } = {}) =>
      confirm({
        title: everywhere ? 'Sign out everywhere?' : 'Sign out from this phone?',
        text: everywhere ? 'Every phone and computer with your login is signed out at once, this one too. The next sign-in asks for the code again.' : `${user?.name}, your saved work stays. You need your password or fingerprint to come back.`,
        yes: everywhere ? 'Yes, sign out everywhere' : 'Sign out',
        run: () => logout({ everywhere }),
      }),
    [confirm, logout, user]
  );
}

export function MyLogin({ open, onClose }) {
  const { user } = useStore();
  const [pass, setPass] = useState(false);
  const signOut = useSignOut();
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="My login" sub={`${user.name} · ${user.username}${user.email ? ` · ${user.email}` : ''}`}>
      <div className="grid gap-5">
        <Part icon={KeyRoundIcon} title="Password">
          {pass ? (
            <Password onDone={onClose} />
          ) : (
            <Button variant="secondary" onClick={() => setPass(true)}>
              {user.hasPass ? 'Change password' : 'Choose a password'}
            </Button>
          )}
        </Part>
        <Part icon={FingerprintIcon} title="Fingerprint / face" text="Next time you only touch the sensor, no password to type. The password still works.">
          <Finger />
        </Part>
        <Part icon={MonitorSmartphoneIcon} title="Where you are signed in">
          <Sessions id={user.id} />
          <Button variant="secondary" icon={LogOutIcon} onClick={() => signOut({ everywhere: true })}>
            Sign out everywhere
          </Button>
        </Part>
      </div>
    </Modal>
  );
}
