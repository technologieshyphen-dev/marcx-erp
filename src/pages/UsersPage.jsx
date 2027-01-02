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
import { ADD_AREAS, AREAS, PARTNER_ACTIONS, addAreasFor, PERMISSIONS, PRICE_SHOWN, ROLES, STRONG_ROLES, can, passwordProblem, priceShown, roleAdds, teamsOf } from '../lib/access.js';
import { saveUser, staffWithoutLogin } from '../lib/actions.js';
import { Sessions } from '../components/mylogin.jsx';
import { api } from '../sync/client.js';
import { fmtDateTime, waNumber } from '../lib/format.js';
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
                      a.role === 'partner' && ['May do', (Array.isArray(a.adds) ? a.adds : []).map((k) => PARTNER_ACTIONS.find(([x]) => x === k)?.[1].replace('May ', '')).filter(Boolean).join(', ') || 'Nothing, only look'],
                      !strong && a.role !== 'investor' && ['May add', (Array.isArray(a.adds) ? a.adds : roleAdds(a.role)).map((k) => ADD_AREAS.find(([x]) => x === k)?.[1].split(' (')[0]).join(', ') || 'Nothing'],
                    ],
                    warn: a.role === 'partner' && was.role !== 'partner' ? 'A partner sees all prices, buyers, the profit and who invested. No staff salaries, no ID photos, no logins.' : a.role === 'owner' && was.role !== 'owner' ? 'An owner sees and changes everything, and can delete.' : a.role === 'admin' && was.role !== 'admin' ? 'An admin sees all prices, buyers and the profit. Deleting, logins, security and “Live” stay with you.' : '',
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
              .filter(([e]) => i.role === 'owner' || !STRONG_ROLES.includes(e) || user?.id === i.id)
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
        {!['investor', 'partner'].includes(a.role) && (
          <Field label="Staff name of this login" required={a.role === 'staff'} hint={a.role === 'staff' ? '“Bought by” and “Sold by” are filled from it. They see only their own work and salary.' : '“Bought by” and “Sold by” are filled from it'}>
            <Select
              value={a.staffId || ''}
              onChange={(e) => d({ staffId: e.target.value })}
              options={[...(a.role === 'staff' ? [['new', '+ New staff member with this name']] : [['', 'No staff name: chosen on each entry']]), ...S.staff.filter((e) => a.role !== 'staff' || !e.office).map((e) => [e.id, e.name])]}
            />
          </Field>
        )}
        {!['investor', 'owner', 'admin'].includes(a.role) && (
          <Field label={a.role === 'partner' ? 'What this partner may do' : 'May add new entries in'} hint={a.role === 'partner' ? 'Nothing ticked: the login only looks. A ticked action goes through the check window like yours, and nothing saved can be changed' : undefined}>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {addAreasFor(a.role).map(([k, label]) => {
                let list = Array.isArray(a.adds) ? a.adds : a.role === 'partner' ? [] : roleAdds(a.role);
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
          <Field label="Whose account" required hint="They see only this account: money put in and taken out, profit share, payments. They cannot change anything.">
            <Select
              value={a.investorId}
              onChange={(e) =>
                d({
                  investorId: e.target.value,
                })
              }
              options={S.investors.filter((e) => !e.of).map((e) => [e.id, `${e.name}${e.kind === 'partner' ? ' (partner)' : ''}`])}
            />
          </Field>
        )}
        {!['investor', 'owner', 'admin', 'partner'].includes(a.role) && i.role === 'owner' && (
          <Field label="Price shown" hint="The only selling price this login sees, on every page and in every export. A sale starts from it: retail, or wholesale if only that is shown.">
            <Segmented value={priceShown(a)} onChange={(v) => d({ priceShown: v })} options={PRICE_SHOWN} />
          </Field>
        )}
        {!user && <Toggle checked={own} onChange={(v) => (setOwn(v), c(''))} label="They get a login link" hint="You send it by WhatsApp. They choose the password themselves." />}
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
            <Sessions id={user.id} name={user.name} refresh={signedOut} />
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
const phoneOf = (S, u) => u.phone || S.staff.find((x) => x.id === u.staffId)?.phone || '';
const canWa = (v) => /^\d{10,15}$/.test(waNumber(v));
/** What the person reads in WhatsApp, in Malayalam and English. */
const inviteText = (u, url) =>
  [
    `Hi ${u.name}, your MARCX login is ready.`,
    `${u.name}, നിങ്ങളുടെ MARCX ലോഗിൻ റെഡിയാണ്.`,
    '',
    `User name: ${u.username}`,
    url,
    '',
    'The link works once, for 24 hours.',
    'ലിങ്ക് ഒരു തവണ മാത്രം, 24 മണിക്കൂർ വരെ.',
    '',
    '1. Open the link / ലിങ്ക് തുറക്കുക',
    '2. Choose a password / ഒരു പാസ്‌വേഡ് ഉണ്ടാക്കുക',
    `3. Next time sign in with ${u.username} and your password / പിന്നെ ${u.username}, നിങ്ങളുടെ പാസ്‌വേഡ് എന്നിവ ഉപയോഗിച്ച് കയറുക`,
    '',
    'Do not send this link to anybody / ഈ ലിങ്ക് മറ്റാർക്കും അയക്കരുത്',
  ].join('\n');
const waOf = (S, u, url) => `https://wa.me/${waNumber(phoneOf(S, u))}?text=${encodeURIComponent(inviteText(u, url))}`;
const WaButton = ({ href, onClick, children }) => (
  <a href={href} target="_blank" rel="noreferrer" onClick={onClick} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-ok px-4 text-[14px] font-bold text-white">
    <MessageCircleIcon className="h-5 w-5" /> {children}
  </a>
);

/** A login link for one person: by WhatsApp, to copy, by e-mail, or as a QR code for somebody beside you. */
function InviteSheet({ u, onClose }) {
  let { S, toast, saveNow, syncNow, confirm, health } = useStore();
  let [st, set] = useState({}); // { mailed } | { url, img?, wa? }
  let phone = phoneOf(S, u);
  let copy = (url) => navigator.clipboard.writeText(url).then(() => toast(`Link copied. Give it only to ${u.name}`), () => toast('Press and hold the link to copy it', 'neg'));
  let make = async (how) => {
    let saved = await saveNow();
    if (saved.error) return toast(saved.error, 'neg');
    await confirm({
      title: `Make a login link for ${u.name}?`,
      lines: [['User name', u.username], how === 'whatsapp' && ['WhatsApp', phone], how === 'mail' && ['E-mail', u.email]].filter(Boolean),
      text: `It works once and for 24 hours.${u.firstLogin ? '' : ` ${u.name} is signed out everywhere and chooses a new password.`}${how === 'whatsapp' ? ' WhatsApp opens with the message. It goes out when you press send there.' : ''}`,
      money: false,
      yes: 'Yes, make the link',
      run: async () => {
        if (how === 'mail') {
          await api.invite(u.id, { mail: true });
          set({ mailed: true });
          toast(`E-mail sent to ${u.email}`);
        } else {
          let r = await api.invite(u.id, { how });
          let img = how === 'qr' ? await (await import('qrcode')).default.toDataURL(r.url, { margin: 1, width: 440, errorCorrectionLevel: 'M' }) : '';
          let wa = canWa(phone) ? waOf(S, u, r.url) : '';
          set({ url: r.url, img, wa, how });
          if (how === 'copy') copy(r.url);
          if (how === 'whatsapp') window.open(wa, '_blank', 'noopener'); // when the browser does not allow it, the green button does it
        }
        syncNow();
      },
    });
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Login link of ${u.name}`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="grid gap-4 text-[13.5px]">
        <p>{u.name} opens the link and chooses the password. It works once, for 24 hours.</p>
        {st.mailed ? (
          <Badge tone="ok">E-mail sent ✓</Badge>
        ) : st.url ? (
          <>
            {st.img && (
              <>
                <img src={st.img} alt={`QR code for the login of ${u.name}`} className="mx-auto w-60 rounded-2xl border border-line" />
                <Hint>{u.name} points the phone camera at it. Whoever opens it first gets this login, so show it only to {u.name}.</Hint>
              </>
            )}
            {st.wa && <WaButton href={st.wa}>Open WhatsApp and send it to {u.name}</WaButton>}
            <p className="break-all rounded-xl bg-surface2 px-3.5 py-3 font-mono text-[12.5px]">{st.url}</p>
            <Button variant="secondary" icon={CopyIcon} onClick={() => copy(st.url)}>
              Copy link
            </Button>
          </>
        ) : (
          <div className="grid gap-2.5">
            <Button size="lg" variant="ok" icon={MessageCircleIcon} disabled={!canWa(phone)} onClick={() => make('whatsapp')}>
              WhatsApp{phone ? ` to ${phone}` : ''}
            </Button>
            {!canWa(phone) && <Hint>No mobile number saved for {u.name}. Add it with “Edit”, or copy the link.</Hint>}
            <Button size="lg" variant="secondary" icon={CopyIcon} onClick={() => make('copy')}>
              Copy link
            </Button>
            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="ghost" icon={MailIcon} disabled={!u.email || !health?.mail} onClick={() => make('mail')}>
                E-mail
              </Button>
              <Button variant="ghost" icon={QrCodeIcon} onClick={() => make('qr')}>
                QR code
              </Button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Everybody who has not signed in yet: one WhatsApp chat after another, each with its own link. */
function InviteAll({ people, onClose }) {
  let { S, toast, saveNow, syncNow, confirm } = useStore();
  let [links, setLinks] = useState({}); // id → url
  let [sent, setSent] = useState({});
  let [busy, setBusy] = useState('');
  let ready = people.filter((u) => canWa(phoneOf(S, u)));
  let without = people.filter((u) => !ready.includes(u));
  let made = Object.keys(links).length > 0;
  let next = ready.find((u) => links[u.id] && !sent[u.id]);
  let make = async () => {
    let saved = await saveNow();
    if (saved.error) return toast(saved.error, 'neg');
    await confirm({
      title: `Make ${ready.length} login link${ready.length === 1 ? '' : 's'}?`,
      lines: ready.map((u) => [u.name, phoneOf(S, u)]),
      text: 'Each link works once and for 24 hours. Nothing is sent before you press send in WhatsApp.',
      money: false,
      yes: 'Yes, make them',
      run: async () => {
        for (let [i, u] of ready.entries()) {
          setBusy(`${i + 1} of ${ready.length}`);
          let r = await api.invite(u.id, { how: 'whatsapp' });
          setLinks((x) => ({ ...x, [u.id]: r.url }));
        }
        setBusy('');
        syncNow();
      },
    });
    setBusy('');
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Send the login links on WhatsApp"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="grid gap-4 text-[13.5px]">
        {!made ? (
          <>
            <p>One chat opens after the other, each with its own link and the message. You press send in WhatsApp every time.</p>
            <Button size="lg" variant="ok" icon={MessageCircleIcon} disabled={!ready.length || !!busy} onClick={make}>
              {busy ? `Making link ${busy}…` : `Start with ${ready.length} ${ready.length === 1 ? 'person' : 'people'}`}
            </Button>
          </>
        ) : (
          <p className="font-semibold">{next ? `Next: ${next.name}. Send it in WhatsApp, then come back here.` : 'All chats were opened.'}</p>
        )}
        <ul className="divide-y divide-line rounded-xl border border-line">
          {ready.map((u) => (
            <li key={u.id} className="flex items-center gap-3 px-3.5 py-3">
              <span className="min-w-0 flex-1">
                <b className="block truncate">{u.name}</b>
                <span className="text-[12.5px] text-muted">{phoneOf(S, u)}</span>
              </span>
              {links[u.id] &&
                (u === next ? (
                  <WaButton href={waOf(S, u, links[u.id])} onClick={() => setSent((x) => ({ ...x, [u.id]: true }))}>
                    Open chat
                  </WaButton>
                ) : sent[u.id] ? (
                  <a href={waOf(S, u, links[u.id])} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 px-2 font-semibold text-ok">
                    <CheckIcon className="h-4 w-4" /> Opened
                  </a>
                ) : (
                  <span className="text-muted">Waiting</span>
                ))}
            </li>
          ))}
        </ul>
        {without.length > 0 && <Callout tone="warn">No mobile number: {without.map((u) => u.name).join(', ')}. Add it with “Edit”.</Callout>}
      </div>
    </Sheet>
  );
}

/** Not signed in yet → Link sent (how and when) → Active */
const LinkState = ({ u }) => (
  <span className="inline-flex flex-col items-start gap-0.5 max-md:items-end">
    <Badge tone={u.firstLogin === 'sent' ? 'info' : 'warn'}>{u.firstLogin === 'sent' ? 'Link sent' : 'Not signed in yet'}</Badge>
    {u.firstLogin === 'sent' && u.linkSent && (
      <span className="text-[12px] text-muted">
        {u.linkSent.how}, {fmtDateTime(u.linkSent.at)}
      </span>
    )}
  </span>
);

export function UsersPage() {
  let { S, user, mode } = useStore();
  let logins = useLogins();
  let [r, i] = useState(undefined);
  let del = useRemove('users');
  let [invite, setInvite] = useState(null); // one login, or 'all'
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
        sub="Every person has their own login. The role decides what they see."
        actions={
          s && (
            <Button icon={UserPlusIcon} onClick={() => i(null)}>
              New user
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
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
            <Button size="sm" variant="ok" icon={MessageCircleIcon} onClick={() => setInvite('all')}>
              Send to all not signed in on WhatsApp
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
                  {ROLES[e.role].short}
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
                  <LinkState u={e} />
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
                      <Button size={e.firstLogin ? 'sm' : 'icon-sm'} variant={e.firstLogin ? 'primary' : 'ghost'} icon={KeyRoundIcon} aria-label={`Login link of ${e.name} (new password)`} onClick={() => setInvite(e)}>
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
          Owner, admin, partner and CA need an e-mail: on a new phone or computer a 6-digit code is sent there after the password. Making, changing or deleting a login needs the code from the company mailbox; switching one off works at once.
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
      {invite === 'all' ? <InviteAll people={waiting} onClose={() => setInvite(null)} /> : invite && <InviteSheet u={invite} onClose={() => setInvite(null)} />}
    </>
  );
}
