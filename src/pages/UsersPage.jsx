import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  KeyRoundIcon,
  MailIcon,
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
  PromptDialog,
  Select,
  Sheet,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { ADD_AREAS, AREAS, PERMISSIONS, ROLES, can, hashPassword, passwordProblem, roleAdds, teamsOf } from '../lib/access.js';
import { deleteRecord, makeStaffLogins, restoreRecord, saveUser, staffWithoutLogin, toggleUser } from '../lib/actions.js';
import { api } from '../sync/client.js';
import { fmtDateTime } from '../lib/format.js';
import { useStore } from '../store.jsx';
function UserForm({ user, onClose }) {
  let { S, act, user: i } = useStore();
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
              let n = s ? await hashPassword(s) : '';
              if (
                act(
                  (e) => saveUser(e, { ...a, ownPassword: !user && own }, n, i.id),
                  {
                    action: user ? 'Edited user' : 'Created user',
                    ref: a.username,
                    detail: ROLES[a.role].label,
                  },
                  user ? 'User updated' : own ? 'User created. Press “First login” to send the link' : 'User created — they can sign in now'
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
              {ADD_AREAS.filter(([k]) => PERMISSIONS[a.role]?.[k]).map(([k, label]) => {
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
          <Toggle checked={!!a.wholesale} onChange={(v) => d({ wholesale: v })} label="Can see wholesale price" hint="Off: only the retail price, everywhere. Prices are changed by Hawas only." />
        )}
        {!user && <Toggle checked={own} onChange={(v) => (setOwn(v), c(''))} label="They get a login link" hint="You send it by e-mail with the button “First login”. No password to think of." />}
        {(user || !own) && <Field
          label={user ? 'New password (leave empty to keep)' : 'Password'}
          required={!user}
          hint="At least 8 characters with letters and numbers"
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
const mailOf = (S, u) => u.email || S.staff.find((x) => x.id === u.staffId)?.email || '';
const goodMail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim());

/** First login for one or several people: the link goes to each e-mail address. For somebody beside you there is a QR code. */
function InviteSheet({ people, onClose }) {
  let { S, toast, saveNow, syncNow } = useStore();
  let [mails, setMails] = useState(() => Object.fromEntries(people.map((u) => [u.id, mailOf(S, u)])));
  let [state, setState] = useState({}); // id → 'busy' | 'sent' | error text
  let [qr, setQr] = useState(null); // { url, img } | 'busy'
  let one = people.length === 1 ? people[0] : null;
  let ready = people.filter((u) => goodMail(mails[u.id]) && state[u.id] !== 'sent');
  let working = Object.values(state).includes('busy');
  let send = async () => {
    let saved = await saveNow();
    if (saved.error) return toast(saved.error, 'neg');
    let sent = 0;
    for (let u of ready) {
      setState((x) => ({ ...x, [u.id]: 'busy' }));
      try {
        await api.invite(u.id, mails[u.id].trim());
        setState((x) => ({ ...x, [u.id]: 'sent' }));
        sent++;
      } catch (e) {
        setState((x) => ({ ...x, [u.id]: e.message }));
      }
    }
    if (sent) (toast(`${sent} e-mail${sent === 1 ? '' : 's'} sent`), syncNow());
  };
  let showQr = async () => {
    setQr('busy');
    try {
      let saved = await saveNow();
      if (saved.error) throw new Error(saved.error);
      let r = await api.invite(one.id);
      let QR = (await import('qrcode')).default;
      setQr({ url: r.url, img: await QR.toDataURL(r.url, { margin: 1, width: 440, errorCorrectionLevel: 'M' }) });
      syncNow();
    } catch (e) {
      setQr(null);
      toast(e.message, 'neg');
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={one ? `First login of ${one.name}` : 'Send the login links by e-mail'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button icon={MailIcon} disabled={!ready.length || working} onClick={send}>
            {working ? 'Sending…' : one ? 'Send the link' : `Send ${ready.length || ''} link${ready.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 text-[13.5px]">
        <p>{one ? one.name : 'Each person'} gets an e-mail with a button. One press and they are in, no password needed. The link works once, for 7 days.</p>
        {people.map((u) => (
          <Field key={u.id} label={`E-mail of ${u.name}`} error={state[u.id] && !['busy', 'sent'].includes(state[u.id]) ? state[u.id] : ''} hint={state[u.id] === 'sent' ? 'Sent ✓' : state[u.id] === 'busy' ? 'Sending…' : `User name: ${u.username}`}>
            <Input type="email" inputMode="email" autoComplete="off" autoCapitalize="none" placeholder="name@gmail.com" value={mails[u.id]} disabled={['busy', 'sent'].includes(state[u.id])} onChange={(e) => setMails({ ...mails, [u.id]: e.target.value })} />
          </Field>
        ))}
        {one && !qr && state[one.id] !== 'sent' && (
          <div className="border-t border-line pt-3">
            <p className="text-muted">
              Is {one.name} beside you, without e-mail? Show a QR code: a square picture. {one.name} points the phone camera at it, and the page to choose a password opens.
            </p>
            <Button size="sm" variant="ghost" icon={QrCodeIcon} className="mt-2" onClick={showQr}>
              Show the QR code
            </Button>
          </div>
        )}
        {qr === 'busy' && <Hint>Making the QR code…</Hint>}
        {qr?.img && (
          <div className="grid gap-3 border-t border-line pt-3">
            <img src={qr.img} alt={`QR code for the first login of ${one.name}`} className="mx-auto w-60 rounded-2xl border border-line" />
            <Button variant="secondary" icon={CopyIcon} onClick={() => navigator.clipboard.writeText(qr.url).then(() => toast('Link copied. Give it only to this person'))}>
              Copy the link
            </Button>
            <Hint>Whoever opens it first gets this login, so show it only to {one.name}. An older link of {one.name} stops working.</Hint>
          </div>
        )}
      </div>
    </Sheet>
  );
}

export function UsersPage() {
  let { S, act, user, mode } = useStore();
  let [r, i] = useState(undefined);
  let [a, o] = useState(null);
  let [removing, setRemoving] = useState(null);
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
            <Button size="sm" onClick={() => act((t) => makeStaffLogins(t, missing.map((x) => x.id), user.id), { action: 'Created user', ref: missing.map((x) => x.name).join(', '), detail: 'Staff, password by themselves' }, 'Logins made. Now send the links by e-mail')}>
              Make {missing.length === 1 ? 'the login' : `${missing.length} logins`}
            </Button>
          }
        >
          Role “Staff”. After that you send each one a login link by e-mail.
        </Callout>
      )}
      {s && mode === 'server' && waiting.length > 0 && (
        <Callout
          tone="info"
          title={`${waiting.map((x) => x.name).join(', ')}: not signed in yet`}
          action={
            <Button size="sm" icon={MailIcon} onClick={() => setInvite(waiting)}>
              Send the login {waiting.length === 1 ? 'link' : 'links'} by e-mail
            </Button>
          }
        >
          Each one gets an e-mail with a button and is in with one press.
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
              label: 'Wholesale price',
              render: (e) => (['owner', 'admin'].includes(e.role) ? 'sees it' : e.role === 'investor' ? '—' : e.wholesale ? <Badge tone="info">sees it</Badge> : <span className="text-muted">no</span>),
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
                      <Button size={e.firstLogin ? 'sm' : 'icon-sm'} variant={e.firstLogin ? 'primary' : 'ghost'} icon={MailIcon} aria-label={`First-login link of ${e.name}`} onClick={() => setInvite([e])}>
                        {e.firstLogin ? 'First login' : ''}
                      </Button>
                    )}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={KeyRoundIcon}
                      aria-label="Reset password"
                      onClick={() => o(e)}
                    />
                    {e.id !== user.id && (
                      <Button size="icon-sm" variant="ghost" icon={TrashIcon} aria-label="Delete login" className="text-neg" onClick={() => setRemoving(e)} />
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
                          act(
                            (t) => toggleUser(t, e.id, user.id),
                            {
                              action: e.active ? 'Switched off user' : 'Switched on user',
                              ref: e.username,
                            },
                            e.active ? 'User switched off' : 'User active again'
                          )
                        }
                      />
                    )}
                  </div>
                ),
            },
          ]}
        />
        <Hint className="mt-3">
          Owners, admins and the CA need an e-mail: with two-step sign-in on (Settings → Security), a 6-digit code is
          e-mailed after the password.
        </Hint>
      </Card>
      {s && gone.length > 0 && (
        <Card title="Deleted logins" sub="Kept only so that old entries still show who made them">
          <ul className="flex flex-col gap-2">
            {gone.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface2 px-3 py-2 text-[13px]">
                <b>{e.name}</b> <span className="text-muted">@{e.username} · {e.deletedReason}</span>
                <Button size="sm" variant="secondary" icon={Undo2Icon} className="ml-auto" onClick={() => act((t) => restoreRecord(t, { collection: 'users', id: e.id }), { action: 'Restored login', ref: e.username }, 'Login restored')}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <PromptDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete the login of ${removing?.name}?`}
        label="Reason"
        okText="Delete login"
        tone="danger"
        hint="They cannot sign in any more. Their old entries stay in the book. You can restore the login."
        onOk={(reason) => act((t) => deleteRecord(t, { collection: 'users', id: removing.id, reason }, user), { action: 'Deleted login', ref: removing.username, detail: reason }, 'Login deleted') && setRemoving(null)}
      />
      <Card
        title="Who can see what"
        sub="Edit = open + change · View = read only · Own = only their own records"
      >
        <RoleMatrix />
      </Card>
      {r !== undefined && <UserForm user={r} onClose={() => i(undefined)} />}
      {invite && <InviteSheet people={invite} onClose={() => setInvite(null)} />}
      <PromptDialog
        open={!!a}
        onClose={() => o(null)}
        title={`Reset password · ${a?.name}`}
        label="New password"
        hint="At least 8 characters with letters and numbers. Tell the user privately."
        okText="Set password"
        onOk={async (e) => {
          let n = passwordProblem(e);
          if (n) {
            act(() => {
              throw Error(n);
            });
            return;
          }
          let r = await hashPassword(e);
          act(
            (e) => {
              e.users.find((e) => e.id === a.id).pass = r;
            },
            {
              action: 'Reset password',
              ref: a.username,
            },
            'Password reset'
          );
          o(null);
        }}
      />
    </>
  );
}
