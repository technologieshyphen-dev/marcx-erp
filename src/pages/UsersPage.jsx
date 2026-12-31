import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  KeyRoundIcon,
  MailIcon,
  MessageCircleIcon,
  MinusIcon,
  PencilIcon,
  PowerIcon,
  QrCodeIcon,
  TrashIcon,
  Undo2Icon,
  UserPlusIcon,
} from 'lucide-react';
import { useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  Modal,
  PageHeader,
  Select,
  Sheet,
  Segmented,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { ADD_AREAS, AREAS, addAreasFor, PERMISSIONS, PRICE_SHOWN, ROLES, STRONG_ROLES, can, passwordProblem, priceShown, roleAdds, teamsOf } from '../lib/access.js';
import { saveUser, staffWithoutLogin } from '../lib/actions.js';
import { Sessions } from '../components/mylogin.jsx';
import { api } from '../sync/client.js';
import { fmtDateTime } from '../lib/format.js';
import { useRemove } from '../components/remove.jsx';
import { useStore } from '../store.jsx';
/** Everything here is confirmed with the code from the company mailbox, checked on the server. */
function useLogins() {
  const { confirm, saveNow, syncNow, toast, health, take } = useStore();
  const code = health?.mail ? 'users' : undefined;
  return {
    code,
    /** question: title, lines … · payload: see api.saveUser */
    save: async (question, payload, okMessage) => {
      const saved = await saveNow();
      if (saved.error) return toast(saved.error, 'neg'), false;
      return confirm({
        ...question,
        money: false,
        code,
        run: async (mail) => {
          const r = await api.saveUser({ ...payload, ...mail });
          if (r.again) await take(async () => r.again); // the own login changed: this phone goes on with a new session
          else await syncNow();
          toast(okMessage);
        },
      });
    },
    run: (question, job, okMessage) => confirm({ ...question, money: false, run: async (mail) => (await job(mail), await syncNow(), toast(okMessage)) }),
  };
}
const shownWord = (k) => PRICE_SHOWN.find(([x]) => x === k)?.[1] || '';
function UserForm({ user, onClose }) {
  let { S, user: i, toast, mode } = useStore();
  let logins = useLogins();
  let [signedOut, setSignedOut] = useState(0);
  let [a, o] = useState(() =>
    user
      ? {
          ...user,
        }
      : {
          name: '',
          username: '',
          email: '',
          phone: '',
          role: 'staff',
          staffId: S.staff.find((e) => !e.office)?.id || 'new',
          investorId: S.investors[0]?.id || '',
          team: teamsOf(S.settings)[1]?.id || '',
          active: true,
        }
  );
  let [s, c] = useState('');
  let [l, u] = useState('');
  let [own, setOwn] = useState(!user); // a new person chooses the password himself
  let d = (e) =>
    o((t) => ({
      ...t,
      ...e,
    }));
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? `Edit ${user.name}` : 'New user'}
      sub="The role decides which pages this person sees"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={async () => {
              u('');
              if ((!user && !own) || s) {
                let e = passwordProblem(s);
                if (e) {
                  return u(`Password: ${e}`);
                }
              }
              // tried on a copy first: what is missing is said before the code is sent
              try {
                saveUser(structuredClone(S), { ...a, ownPassword: !user && own }, s ? 'x' : '', i.id);
              } catch (e) {
                return toast(e.message, 'neg');
              }
              let was = user || {};
              let strong = STRONG_ROLES.includes(a.role);
              let ends = user && (s || was.role !== a.role || (was.email || '') !== (a.email || '').trim());
              if (
                await logins.save(
                  {
                    title: user ? `Change the login of ${user.name}?` : `Make a login for ${a.name.trim()}?`,
                    lines: [
                      ['User name', a.username],
                      ['Role', user && was.role !== a.role ? `${ROLES[was.role].label} → ${ROLES[a.role].label}` : ROLES[a.role].label, user && was.role !== a.role],
                      a.email && ['E-mail', a.email],
                      ['Password', s ? 'The one you typed. It must be changed at the first sign-in' : user ? 'Stays' : 'They choose it with the login link'],
                      !strong && a.role !== 'investor' && ['May add', (Array.isArray(a.adds) ? a.adds : roleAdds(a.role)).map((k) => ADD_AREAS.find(([x]) => x === k)?.[1].split(' (')[0]).join(', ') || 'Nothing'],
                    ],
                    warn: a.role === 'owner' && was.role !== 'owner' ? 'An owner sees and changes everything, and can delete.' : a.role === 'admin' && was.role !== 'admin' ? 'An admin sees all prices, buyers and the profit. Deleting, logins, security and “Live” stay with you.' : '',
                    text: ends ? 'All phones and computers with this login are signed out at once.' : undefined,
                    yes: user ? 'Yes, save' : 'Yes, make the login',
                  },
                  { user: { ...a, email: (a.email || '').trim(), ownPassword: !user && own }, password: s },
                  user ? 'Login updated' : own ? 'Login made. Now send the login link' : 'Login made. They choose their own password at the first sign-in'
                )
              ) {
                onClose();
              }
            }}
          >
            {user ? 'Save changes' : 'Create user'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required>
            <Input
              value={a.name}
              onChange={(e) =>
                d({
                  name: e.target.value,
                })
              }
            />
          </Field>
          <Field label="Username" required hint="Used to sign in">
            <Input
              value={a.username}
              onChange={(e) =>
                d({
                  username: e.target.value.toLowerCase().replace(/\s/g, ''),
                })
              }
              autoCapitalize="none"
            />
          </Field>
          <Field label="Mobile" hint="Indian 10 digits, or + country code (e.g. +966…)">
            <Input
              inputMode="tel"
              value={a.phone}
              onChange={(e) =>
                d({
                  phone: e.target.value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '').slice(0, 16),
                })
              }
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={a.email}
              onChange={(e) =>
                d({
                  email: e.target.value,
                })
              }
            />
          </Field>
        </div>
        <Field label="Role">
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(ROLES)
              .filter(([e]) => i.role === 'owner' || !['owner', 'admin', 'accountant'].includes(e) || user?.id === i.id)
              .map(([e, t]) => (
              <button
                key={e}
                type="button"
                onClick={() =>
                  d({
                    role: e,
                    adds: undefined, // the new role starts with its usual ticks
                    ...(e === 'staff' && !a.staffId ? { staffId: 'new' } : e !== 'staff' && a.staffId === 'new' ? { staffId: '' } : {}),
                  })
                }
                className={cx(
                  'flex items-start gap-3 rounded-xl border p-3 text-left transition',
                  a.role === e
                    ? 'border-brand bg-brand-soft/60 ring-4 ring-brand/10'
                    : 'border-line hover:border-brand/40'
                )}
              >
                <span
                  className={cx(
                    'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2',
                    a.role === e ? 'border-brand bg-brand text-brand-ink' : 'border-line'
                  )}
                >
                  {a.role === e && <CheckIcon className="h-3 w-3" strokeWidth={3} />}
                </span>
                <span>
                  <b className="block text-[13px]">{t.label}</b>
                  <span className="text-[12px] text-muted">{t.desc}</span>
                </span>
              </button>
            ))}
          </div>
        </Field>
        {['staff', 'ops', 'admin', 'owner'].includes(a.role) && (
          <Field label="Team" hint={a.role === 'staff' ? 'For reports by team' : 'Optional — for reports by team'}>
            <Select
              value={a.team || ''}
              onChange={(e) => d({ team: e.target.value })}
              options={[...(a.role === 'staff' ? [] : [['', 'No team']]), ...teamsOf(S.settings).map((t) => [t.id, t.name])]}
            />
          </Field>
        )}
        {a.role !== 'investor' && (
          <Field label="Staff name of this login" required={a.role === 'staff'} hint={a.role === 'staff' ? '“Bought by” and “Sold by” are filled from it. They see only their own work and salary.' : '“Bought by” and “Sold by” are filled from it'}>
            <Select
              value={a.staffId || ''}
              onChange={(e) => d({ staffId: e.target.value })}
              options={[...(a.role === 'staff' ? [['new', '+ New staff member with this name']] : [['', 'No staff name: chosen on each entry']]), ...S.staff.filter((e) => a.role !== 'staff' || !e.office).map((e) => [e.id, e.name])]}
            />
          </Field>
        )}
        {!['investor', 'owner', 'admin'].includes(a.role) && (
          <Field label="May add new entries in">
            <div className="grid gap-x-4 sm:grid-cols-2">
              {addAreasFor(a.role).map(([k, label]) => {
                let list = Array.isArray(a.adds) ? a.adds : roleAdds(a.role);
                return (
                  <label key={k} className="flex min-h-10 cursor-pointer items-center gap-3 text-[13.5px]">
                    <input type="checkbox" className="h-5 w-5" checked={list.includes(k)} onChange={(e) => d({ adds: e.target.checked ? [...list, k] : list.filter((x) => x !== k) })} /> {label}
                  </label>
                );
              })}
            </div>
          </Field>
        )}
        {a.role === 'investor' && (
          <Field label="Whose account" required hint="They see only this account, with everything that belongs to it. They cannot change anything.">
            <Select
              value={a.investorId}
              onChange={(e) =>
                d({
                  investorId: e.target.value,
                })
              }
              options={S.investors.filter((e) => !e.of).map((e) => [e.id, `${e.name} (${e.kind === 'partner' ? 'partner' : 'investor'})`])}
            />
          </Field>
        )}
        {!['investor', 'owner', 'admin'].includes(a.role) && i.role === 'owner' && (
          <Field label="Price shown" hint="The only selling price this login sees, on every page and in every export. A sale starts from it: retail, or wholesale if only that is shown.">
            <Segmented value={priceShown(a)} onChange={(v) => d({ priceShown: v })} options={PRICE_SHOWN} />
          </Field>
        )}
        {!user && <Toggle checked={own} onChange={(v) => (setOwn(v), c(''))} label="They get a login link" hint="You send it by WhatsApp or e-mail, or show a QR code. They choose the password themselves." />}
        {(user || !own) && <Field
          label={user ? 'New password (leave empty to keep)' : 'Password'}
          required={!user}
          hint={user?.id === i.id ? 'At least 8 characters with letters and numbers' : 'At least 8 characters with letters and numbers. They must change it at the first sign-in.'}
          error={l}
        >
          <Input
            type="text"
            value={s}
            onChange={(e) => c(e.target.value)}
            autoComplete="new-password"
            placeholder={user ? '••••••••' : 'At least 8, letters + numbers'}
          />
        </Field>}
        {user && mode === 'server' && (
          <Field label="Signed in on">
            <Sessions id={user.id} refresh={signedOut} />
            {user.id !== i.id && (
              <Button
                size="sm"
                variant="secondary"
                className="mt-2 w-fit"
                onClick={async () => (await logins.run({ title: `Sign ${user.name} out everywhere?`, text: 'Every phone and computer is signed out at once. The login itself stays: they can sign in again with the password.', yes: 'Yes, sign out' }, () => api.userSignOut(user.id), `${user.name} is signed out everywhere`)) && setSignedOut(signedOut + 1)}
              >
                Sign out everywhere
              </Button>
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}
function RoleMatrix() {
  let e = Object.keys(ROLES);
  let t = (e) =>
    e === 'full' ? (
      <Badge tone="ok">
        <CheckIcon className="h-3 w-3" />
        {' Edit'}
      </Badge>
    ) : e === 'view' ? (
      <Badge tone="info">
        <EyeIcon className="h-3 w-3" />
        {' View'}
      </Badge>
    ) : e === 'own' ? (
      <Badge tone="accent">Own</Badge>
    ) : (
      <MinusIcon className="mx-auto h-4 w-4 text-line" />
    );
  return (
    <div className="scroll-thin overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[640px] text-[12.5px]">
        <thead>
          <tr className="bg-surface2">
            <th className="px-3 py-2.5 text-left text-[11.5px] font-bold uppercase tracking-wide text-muted">
              Screen
            </th>
            {e.map((e) => (
              <th
                key={e}
                className="px-2 py-2.5 text-center text-[11.5px] font-bold uppercase tracking-wide text-muted"
              >
                {ROLES[e].short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {AREAS.map(([n, r]) => (
            <tr key={n} className="border-t border-line">
              <td className="px-3 py-2 font-semibold">{r}</td>
              {e.map((e) => (
                <td key={e} className="px-2 py-2 text-center">
                  {t(PERMISSIONS[e][n])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const PHONE = /^\+?\d{10,15}$/;
/** The number as WhatsApp wants it: with 91 for India, digits only. */
const waNumber = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : d;
};

/** A login link for one or several people: by WhatsApp, by e-mail, or as a QR code for somebody beside you. */
function InviteSheet({ people, onClose }) {
  let { S, toast, saveNow, syncNow, confirm, health } = useStore();
  let [state, setState] = useState({}); // id → { busy } | { mailed } | { url, img?, wa? } | { error }
  let one = people.length === 1 ? people[0] : null;
  let set = (id, v) => setState((x) => ({ ...x, [id]: v }));
  let phoneOf = (u) => u.phone || S.staff.find((x) => x.id === u.staffId)?.phone || '';
  let make = async (u, how) => {
    let saved = await saveNow();
    if (saved.error) return toast(saved.error, 'neg');
    let words = { mail: `by e-mail to ${u.email}`, whatsapp: `by WhatsApp to ${phoneOf(u)}`, qr: 'as a QR code' }[how];
    await confirm({
      title: `Make a login link for ${u.name}?`,
      text: `It goes ${words}, works once and for 24 hours.${u.firstLogin ? '' : ` ${u.name} is signed out everywhere and chooses a new password.`}`,
      money: false,
      yes: 'Yes, make the link',
      run: async () => {
        if (how === 'mail') {
          await api.invite(u.id, { mail: true });
          set(u.id, { mailed: true });
          toast(`E-mail sent to ${u.email}`);
        } else {
          let r = await api.invite(u.id, { how });
          let img = '';
          if (how === 'qr') img = await (await import('qrcode')).default.toDataURL(r.url, { margin: 1, width: 440, errorCorrectionLevel: 'M' });
          let text = `${u.name}, your login for MARCX ERP is ready. Open this link on your phone and choose your password. It works once, for 24 hours. Do not send it to anybody.\n${r.url}`;
          set(u.id, { url: r.url, img, wa: how === 'whatsapp' ? `https://wa.me/${waNumber(phoneOf(u))}?text=${encodeURIComponent(text)}` : '' });
        }
        syncNow();
      },
    });
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={one ? `Login link of ${one.name}` : 'Send the login links'}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="grid gap-5 text-[13.5px]">
        <p>{one ? one.name : 'Each person'} opens the link and chooses the password. The link works once, for 24 hours.</p>
        {people.map((u) => {
          let st = state[u.id] || {};
          let phone = phoneOf(u);
          return (
            <div key={u.id} className="grid gap-2.5 border-t border-line pt-4 first:border-0 first:pt-0">
              {!one && (
                <b className="text-[14px]">
                  {u.name} <span className="font-normal text-muted">· {u.username}</span>
                </b>
              )}
              {st.mailed ? (
                <Badge tone="ok">E-mail sent ✓</Badge>
              ) : st.wa ? (
                <a href={st.wa} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-ok px-4 text-[14px] font-bold text-white">
                  <MessageCircleIcon className="h-5 w-5" /> Open WhatsApp and send it to {u.name}
                </a>
              ) : st.img ? (
                <>
                  <img src={st.img} alt={`QR code for the login of ${u.name}`} className="mx-auto w-60 rounded-2xl border border-line" />
                  <Hint>{u.name} points the phone camera at it. Whoever opens it first gets this login, so show it only to {u.name}.</Hint>
                </>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" icon={MessageCircleIcon} disabled={!PHONE.test(String(phone).replace(/[\s-]/g, ''))} onClick={() => make(u, 'whatsapp')}>
                    WhatsApp
                  </Button>
                  <Button size="sm" variant="secondary" icon={MailIcon} disabled={!u.email || !health?.mail} onClick={() => make(u, 'mail')}>
                    E-mail
                  </Button>
                  <Button size="sm" variant="secondary" icon={QrCodeIcon} onClick={() => make(u, 'qr')}>
                    QR code
                  </Button>
                </div>
              )}
              {!st.mailed && !st.url && (!phone || !u.email) && <Hint>{[!phone && 'no mobile number', !u.email && 'no e-mail'].filter(Boolean).join(' and ').replace(/^./, (x) => x.toUpperCase())} saved for {u.name}. Add it with “Edit”.</Hint>}
              {st.url && (
                <Button size="sm" variant="ghost" icon={CopyIcon} className="w-fit" onClick={() => navigator.clipboard.writeText(st.url).then(() => toast('Link copied. Give it only to this person'))}>
                  Copy the link
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

export function UsersPage() {
  let { S, user, mode } = useStore();
  let logins = useLogins();
  let [r, i] = useState(undefined);
  let del = useRemove('users');
  let [invite, setInvite] = useState(null);
  let missing = staffWithoutLogin(S);
  let waiting = S.users.filter((u) => u.firstLogin && u.active && !u.deleted);
  let s = can(user, 'users', 'full');
  let gone = S.users.filter((e) => e.deleted);
  let live = S.users.filter((e) => !e.deleted);
  let c = live
    .slice()
    .sort(
      (e, t) =>
        Number(t.active) - Number(e.active) ||
        Object.keys(ROLES).indexOf(e.role) - Object.keys(ROLES).indexOf(t.role)
    );
  let l = Object.keys(ROLES).map((t) => [t, S.users.filter((e) => e.role === t && e.active).length]);
  return (
    <>
      <PageHeader
        title="Users"
        sub="Every person has their own login. The role decides what they see, the ticks what they may add."
        actions={
          s && (
            <Button icon={UserPlusIcon} onClick={() => i(null)}>
              New user
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {l.map(([e, t]) => (
          <div key={e} className="rounded-2xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-[12px] font-semibold text-muted">{ROLES[e].label}</div>
            <b className="num font-display text-[22px]">{t}</b>
          </div>
        ))}
      </div>
      {s && missing.length > 0 && (
        <Callout
          tone="warn"
          title={`${missing.map((x) => x.name).join(', ')} ${missing.length === 1 ? 'has' : 'have'} no login yet`}
          action={
            <Button size="sm" onClick={() => logins.save({ title: `Make ${missing.length} login${missing.length === 1 ? '' : 's'}?`, text: 'Role “Staff”. Each person chooses the password with a login link.', lines: missing.map((x) => x.name), yes: 'Yes, make them' }, { staff: missing.map((x) => x.id) }, 'Logins made. Now send the links')}>
              Make {missing.length === 1 ? 'the login' : `${missing.length} logins`}
            </Button>
          }
        >
          Role “Staff”. After that you send each one a login link by WhatsApp or e-mail.
        </Callout>
      )}
      {s && mode === 'server' && waiting.length > 0 && (
        <Callout
          tone="info"
          title={`${waiting.map((x) => x.name).join(', ')}: not signed in yet`}
          action={
            <Button size="sm" icon={MailIcon} onClick={() => setInvite(waiting)}>
              Send the login {waiting.length === 1 ? 'link' : 'links'}
            </Button>
          }
        >
          Each one opens the link and chooses a password. It works for 24 hours.
        </Callout>
      )}
      <Card title="Logins" sub={`${live.filter((e) => e.active).length} active of ${live.length}`}>
        <DataTable
            exportName="users"
          rows={c}
          onRow={s ? (e) => i(e) : undefined}
          columns={[
            {
              key: 'n',
              label: 'User',
              mobile: 'title',
              render: (e) => (
                <div className="flex items-center gap-3">
                  <Avatar
                    name={e.name}
                    tone={e.role === 'owner' ? 'brand' : e.role === 'investor' ? 'warn' : 'muted'}
                  />
                  <div className="min-w-0">
                    <b className="block truncate">
                      {e.name}
                      {e.id === user.id && (
                        <span className="ml-1.5 text-[11px] font-semibold text-accent">(you)</span>
                      )}
                    </b>
                    <span className="block truncate text-[12px] text-muted">@{e.username}</span>
                  </div>
                </div>
              ),
            },
            {
              key: 'r',
              label: 'Role',
              mobile: 'badge',
              render: (e) => (
                <Badge tone={ROLES[e.role].tone === 'muted' ? 'muted' : ROLES[e.role].tone}>
                  {ROLES[e.role].label}
                  {e.admin ? ' · Admin' : ''}
                </Badge>
              ),
            },
            {
              key: 'p',
              label: 'Mobile',
              render: (e) => <span className="num">{e.phone || '—'}</span>,
            },
            {
              key: 'l',
              label: 'Last sign-in',
              render: (e) => (
                <span className="text-[12px] text-muted">
                  {e.lastLogin ? fmtDateTime(e.lastLogin) : 'never'}
                </span>
              ),
            },
            {
              key: 'w',
              label: 'Price shown',
              render: (e) => (e.role === 'investor' ? '—' : priceShown(e) === 'retail' ? <span className="text-muted">Retail only</span> : <Badge tone="info">{shownWord(priceShown(e))}</Badge>),
            },
            {
              key: 's',
              label: 'Status',
              render: (e) =>
                e.active && e.firstLogin ? (
                  <Badge tone={e.firstLogin === 'sent' ? 'info' : 'warn'}>{e.firstLogin === 'sent' ? 'Link sent' : 'Not signed in yet'}</Badge>
                ) : e.active ? (
                  <Badge tone="ok" dot>
                    Active
                  </Badge>
                ) : (
                  <Badge tone="muted">Switched off</Badge>
                ),
            },
            {
              key: 'a',
              label: '',
              mobile: 'actions',
              render: (e) =>
                s && (
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={PencilIcon}
                      aria-label="Edit"
                      onClick={() => i(e)}
                    />
                    {mode === 'server' && e.id !== user.id && (
                      <Button size={e.firstLogin ? 'sm' : 'icon-sm'} variant={e.firstLogin ? 'primary' : 'ghost'} icon={KeyRoundIcon} aria-label={`Login link of ${e.name} (new password)`} onClick={() => setInvite([e])}>
                        {e.firstLogin ? 'Login link' : ''}
                      </Button>
                    )}
                    {e.id !== user.id && del.owner && (
                      <Button size="icon-sm" variant="ghost" icon={TrashIcon} aria-label="Delete login" className="text-neg" onClick={() => del.ask(e.id)} />
                    )}
                    {e.id === user.id && <span className="w-8" />}
                    {e.id !== user.id && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        icon={PowerIcon}
                        aria-label={e.active ? 'Switch off' : 'Switch on'}
                        className={e.active ? 'text-neg' : 'text-ok'}
                        onClick={() =>
                          e.active
                            ? logins.run({ title: `Switch off the login of ${e.name}?`, text: 'Every phone and computer with this login is signed out at once. Nothing of their work is lost, and you can switch it on again.', yes: 'Yes, switch it off', tone: 'danger' }, () => api.userOff(e.id), `${e.name} is switched off`)
                            : logins.run({ title: `Switch the login of ${e.name} on again?`, lines: [['Role', ROLES[e.role].label]], yes: 'Yes, switch it on', code: logins.code }, (mail) => api.userOn(e.id, mail), `${e.name} can sign in again`)
                        }
                      />
                    )}
                  </div>
                ),
            },
          ]}
        />
        <Hint className="mt-3">
          Owner, admin and CA need an e-mail: a 6-digit code is sent there after the password. Making, changing or deleting a login needs the code from the company mailbox; switching one off works at once.
        </Hint>
      </Card>
      {s && gone.length > 0 && (
        <Card title="Deleted logins" sub="Kept only so that old entries still show who made them">
          <ul className="flex flex-col gap-2">
            {gone.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface2 px-3 py-2 text-[13px]">
                <b>{e.name}</b> <span className="text-muted">@{e.username} · {e.deletedReason}</span>
                <Button size="sm" variant="secondary" icon={Undo2Icon} className="ml-auto" onClick={() => logins.save({ title: `Bring back the login of ${e.name}?`, lines: [['Role', ROLES[e.role].label]], yes: 'Yes, bring it back' }, { restore: e.id }, 'Login restored')}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {del.ui}
      <Card
        title="Who can see what"
        sub="Edit = open + change · View = read only · Own = only their own records"
      >
        <RoleMatrix />
      </Card>
      {r !== undefined && <UserForm user={r} onClose={() => i(undefined)} />}
      {invite && <InviteSheet people={invite} onClose={() => setInvite(null)} />}
    </>
  );
}
