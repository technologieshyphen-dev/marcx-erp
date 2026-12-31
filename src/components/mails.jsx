// Settings → E-mails: the account they come from, where the codes go, a switch for each kind, and the log of every e-mail.
import { MailCheckIcon, MailIcon, MailXIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fmtDateTime } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { ALWAYS_ON, MAIL_TYPES, mailLabel, mailOn } from '../lib/mails.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Input, SearchInput, Select, Toggle } from './ui.jsx';

export function MailsCard() {
  const { S, act, user, confirm, syncNow, toast, health } = useStore();
  const [info, setInfo] = useState(null);
  const [codes, setCodes] = useState(S.settings.codeMails || '');
  useEffect(() => {
    api.mailInfo().then(setInfo, () => setInfo({ on: false, from: '', codes: [], deletes: [] }));
  }, [S.settings.codeMails]);
  const groups = [...new Set(MAIL_TYPES.map((t) => t[3]))];
  /** Security settings go over their own page of the server, with the code from the company mailbox. */
  const secure = (patch, ask, done) =>
    confirm({
      money: false,
      code: health?.mail ? 'security' : undefined,
      ...ask,
      run: async (mail) => {
        await api.security({ patch, ...mail });
        await syncNow();
        toast(done);
      },
    });
  const flip = (id, label, on) =>
    id === 'login'
      ? secure({ twoStep: on }, { title: `${label}: switch them ${on ? 'on' : 'off'}?`, warn: on ? '' : 'Without the code, a stolen password is enough to open the whole book.', yes: `Yes, switch ${on ? 'on' : 'off'}` }, `${label}: ${on ? 'on' : 'off'}`)
      : act(
      (s) => void (s.settings.mails = { ...(s.settings.mails || {}), [id]: on }),
      { action: `${on ? 'Switched on' : 'Switched off'} an e-mail`, ref: label },
      `${label}: ${on ? 'on' : 'off'}`, { ask: { title: `${label}: switch it ${on ? 'on' : 'off'}?`, text: on ? '' : 'Nobody gets this e-mail any more.', yes: `Yes, switch it ${on ? 'on' : 'off'}` } }
    );
  const words = codes.trim();
  const wrong = words && words.split(/[,;\s]+/).filter(Boolean).some((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  return (
    <Card title="E-mails" icon={MailIcon} sub={info ? (info.on ? `Every e-mail is sent from ${info.from || 'the connected Google account'}` : 'E-mail is off: connect the Google account with Gmail permission') : 'Looking…'} actions={info && <Badge tone={info.on ? 'ok' : 'neg'}>{info.on ? 'On' : 'Off'}</Badge>}>
      <div className="grid gap-5">
        {info && !info.on && (
          <Callout tone="warn" action={<a href="#drive"><Button size="sm">Google account</Button></a>}>
            Sign in with the company’s Google account under “Google Drive”, and tick the Gmail permission there.
          </Callout>
        )}
        <div className="grid items-start gap-3 md:grid-cols-2">
          <div className="rounded-2xl bg-surface2 px-4 py-3 text-[13.5px]">
            <b className="block">Codes to delete, for logins and security</b>
            <span className="[overflow-wrap:anywhere]">{info?.deletes?.join(', ') || '—'}</span>
            <span className="mt-0.5 block text-[12px] text-muted">Only to the company mailbox, never to another address</span>
          </div>
          <div className="rounded-2xl bg-surface2 px-4 py-3 text-[13.5px]">
            <b className="block">Login codes of the owner</b>
            <span className="[overflow-wrap:anywhere]">{info?.codes?.join(', ') || '—'}</span>
            <span className="mt-0.5 block text-[12px] text-muted">The code after the password. Other people get their own login code at their own address</span>
          </div>
          <Field label="Codes also go to" hint={wrong ? 'An address looks wrong' : `Besides the company mailbox. Empty: ${user.email || 'no address'}. Several with a comma`}>
            <div className="flex gap-2">
              <Input type="text" inputMode="email" autoCapitalize="none" value={codes} onChange={(e) => setCodes(e.target.value)} placeholder={user.email || 'name@gmail.com'} />
              <Button variant="secondary" disabled={wrong || words === (S.settings.codeMails || '')} onClick={() => secure({ codeMails: words }, { title: 'Send the login codes also to these addresses?', lines: words ? words.split(/[,;\s]+/).filter(Boolean) : [user.email || 'Only the company mailbox'], text: 'Codes for deleting, logins and security go only to the company mailbox, always.', yes: 'Yes, save' }, 'Saved')}>
                Save
              </Button>
            </div>
          </Field>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          {groups.map((g) => (
            <section key={g} aria-label={g}>
              <h3 className="mb-1 text-[13.5px] font-bold">{g}</h3>
              <div className="grid">
                {MAIL_TYPES.filter((t) => t[3] === g).map(([id, label, hint]) => (
                  <Toggle key={id} checked={mailOn(S.settings, id)} disabled={ALWAYS_ON.includes(id)} onChange={(v) => flip(id, label, v)} label={label} hint={hint} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Every e-mail: to whom, what, when, sent or not. */
export function MailLogCard() {
  const { S } = useStore();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const all = S.mails || [];
  const kinds = [...new Set(all.map((m) => mailLabel(m.kind)))].sort();
  const bad = all.filter((m) => !m.ok).length;
  const rows = all.filter((m) => (!kind || (kind === '!' ? !m.ok : mailLabel(m.kind) === kind)) && textMatch(q, [m.to, m.name, m.subject, m.error, mailLabel(m.kind)]));
  return (
    <Card title="E-mails that were sent" sub={all.length ? `${all.length} in the list${bad ? `, ${bad} not sent` : ', all sent'}` : ''}>
      <div className="grid gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, address, subject…" className="flex-1" />
          <Select aria-label="Kind of e-mail" value={kind} onChange={(e) => setKind(e.target.value)} options={[['', 'All kinds'], ...(bad ? [['!', 'Not sent']] : []), ...kinds.map((k) => [k, k])]} className="sm:w-56" />
        </div>
        {rows.length ? (
          <DataTable
            dense
            exportName="e-mails"
            rows={rows}
            columns={[
              { key: 'at', label: 'When', mobile: 'sub', render: (m) => <span className="whitespace-nowrap">{fmtDateTime(m.at)}</span> },
              { key: 'to', label: 'To', mobile: 'title', render: (m) => (<span><b className="font-semibold">{m.name || m.to}</b>{m.name && <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{m.to}</span>}</span>) },
              { key: 'k', label: 'Kind', render: (m) => mailLabel(m.kind) },
              { key: 's', label: 'Subject', render: (m) => m.subject },
              { key: 'ok', label: '', mobile: 'badge', render: (m) => (<Badge tone={m.ok ? 'ok' : 'neg'}>{m.ok ? <MailCheckIcon className="h-3.5 w-3.5" /> : <MailXIcon className="h-3.5 w-3.5" />} {m.ok ? 'Sent' : `Not sent${m.error ? `: ${m.error}` : ''}`}</Badge>) },
            ]}
          />
        ) : (
          <Empty icon={MailIcon} text={all.length ? 'Nothing found' : 'No e-mail was sent yet'} />
        )}
      </div>
    </Card>
  );
}
