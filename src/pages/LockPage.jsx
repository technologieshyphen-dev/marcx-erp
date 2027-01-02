// The app is locked: the PIN or the fingerprint opens it. The password is needed only after 5 wrong PINs, or when the owner ended the sign-in.
import { useState } from 'react';
import { PinPad } from '../components/appsetup.jsx';
import { api, unlockStore } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { AuthShell } from './LoginPage.jsx';

export function LockPage({ onPassword }) {
  const { unlock, take } = useStore();
  const [me] = useState(() => unlockStore.get() || {});
  const [error, setError] = useState('');
  const full = (why) => onPassword(me.username || '', why);
  return (
    <AuthShell>
      <div className="animate-fade-up">
        <h2 className="text-center text-[26px] font-bold">Hello, {me.name}</h2>
        <p className="mb-6 mt-1 text-center text-[14px] text-muted">Type your PIN{me.finger ? ', or use your fingerprint / face' : ''}</p>
        <PinPad
          onFull={async (pin) => {
            setError('');
            const r = await unlock(pin);
            if (r.status === 410) full(r.error);
            return r.error || '';
          }}
          finger={
            me.finger &&
            (async () => {
              setError('');
              const r = await take(() => api.passkeyLogin({ key: me.key }));
              if (r.status === 410) full(r.error);
              else if (r.error && !r.closed) setError(r.error);
            })
          }
        />
        {error && (
          <p className="mt-4 rounded-xl bg-neg-soft px-3.5 py-2.5 text-center text-[13px] font-semibold text-neg" role="alert">
            {error}
          </p>
        )}
        <button type="button" onClick={() => full('')} className="mx-auto mt-8 block min-h-11 px-3 text-[13.5px] font-semibold text-brand underline">
          Forgot the PIN, or not {me.name}? Use the password
        </button>
      </div>
    </AuthShell>
  );
}
