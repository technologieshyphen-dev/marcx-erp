// Settings → WhatsApp: connect the owner's WhatsApp Business account, change the texts, switch them on, see what was sent.
import { CheckCircle2Icon, CopyIcon, MessageCircleIcon, PencilIcon, PlugIcon, RefreshCwIcon, SendIcon, UnplugIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fmtDateTime } from '../lib/format.js';
import { WA_EXAMPLE, WA_KEYS, WA_STATUS, WA_TEMPLATES, waFill, waProblem } from '../lib/whatsapp.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { Badge, Button, Callout, Card, DataTable, Field, Hint, Input, Sheet, Textarea, Toggle } from './ui.jsx';

const TEXT_STATE = { '': ['Not sent for approval', 'muted'], PENDING: ['WhatsApp is checking it', 'warn'], APPROVED: ['Approved', 'ok'], REJECTED: ['Refused by WhatsApp', 'neg'], PAUSED: ['Paused by WhatsApp', 'neg'], DISABLED: ['Stopped by WhatsApp', 'neg'] };

function CopyLine({ label, value }) {
  const { toast } = useStore();
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <Input readOnly value={value} className="font-mono !text-[12px]" onFocus={(e) => e.target.select()} />
        <Button variant="secondary" icon={CopyIcon} aria-label={`Copy ${label}`} onClick={() => navigator.clipboard.writeText(value).then(() => toast('Copied'))} />
      </div>
    </Field>
  );
}

function ConnectSheet({ onClose, onDone }) {
  const { toast } = useStore();
  const [f, setF] = useState({ phoneId: '', wabaId: '', token: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(await api.whatsappDo({ do: 'connect', ...f }));
      toast('WhatsApp Business is connected');
      onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Connect WhatsApp Business"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={PlugIcon} disabled={busy || !f.phoneId || !f.wabaId || !f.token} onClick={save}>
            {busy ? 'Checking…' : 'Connect'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px]">
          <li>
            Open <a className="font-semibold text-brand underline" href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">developers.facebook.com</a>, make an app of the type Business and add WhatsApp to it.
          </li>
          <li>Add the shop’s phone number there. The number must not be in use in the normal WhatsApp app.</li>
          <li>Business settings, System users: make a user, give it the app and the WhatsApp account, and make a token that never expires with whatsapp_business_messaging and whatsapp_business_management.</li>
          <li>Copy the two IDs from “API setup” and the token into the boxes here.</li>
        </ol>
        <Field label="Phone number ID" required>
          <Input inputMode="numeric" value={f.phoneId} onChange={(e) => setF({ ...f, phoneId: e.target.value.trim() })} autoComplete="off" />
        </Field>
        <Field label="WhatsApp Business account ID" required>
          <Input inputMode="numeric" value={f.wabaId} onChange={(e) => setF({ ...f, wabaId: e.target.value.trim() })} autoComplete="off" />
        </Field>
        <Field label="Access token" required hint="Kept encrypted on the server. It is never shown again">
          <Input type="password" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} autoComplete="off" />
        </Field>
      </div>
    </Sheet>
  );
}

function TextSheet({ k, now, run, busy, connected, onClose }) {
  const spec = WA_TEMPLATES[k];
  const [text, setText] = useState(now.text || spec.text);
  const wrong = waProblem(k, text);
  const changed = text.trim() !== (now.text || spec.text);
  const save = async (submit) => {
    if (changed && !(await run({ do: 'save', key: k, text }))) return;
    if (submit && !(await run({ do: 'submit', key: k }, 'Sent to WhatsApp. It answers in a few minutes, sometimes in a day'))) return;
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={spec.label}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {connected && (
            <Button variant={changed ? 'secondary' : 'primary'} icon={SendIcon} disabled={!!wrong || busy} onClick={() => save(true)}>
              {busy ? 'Sending…' : 'Save and send for approval'}
            </Button>
          )}
          {(changed || !connected) && (
            <Button disabled={!!wrong || busy || !changed} onClick={() => save(false)}>
              Save
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Text" error={wrong}>
          <Textarea className="min-h-[150px]" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(spec.vars).map(([v, label]) => (
            <button key={v} type="button" className="min-h-9 rounded-full border border-line px-3 text-[12.5px] font-semibold text-brand" onClick={() => setText(`${text.trimEnd()} {${v}} `)}>
              {label} <span className="font-mono font-normal text-muted">{`{${v}}`}</span>
            </button>
          ))}
        </div>
        <div className="rounded-2xl bg-ok-soft p-3 text-[13.5px]">
          {spec.pdf && <b className="mb-1 block text-[12px] text-muted">{spec.pdf}.pdf</b>}
          {waFill(text, WA_EXAMPLE)}
        </div>
        <Hint>WhatsApp approves every text once. A changed text is approved again before it is sent.</Hint>
        {now.reason && now.status === 'REJECTED' && <Callout tone="neg">WhatsApp says: {now.reason}</Callout>}
        {text.trim() !== spec.text && (
          <Button size="sm" variant="ghost" onClick={() => setText(spec.text)}>
            Back to the first text
          </Button>
        )}
      </div>
    </Sheet>
  );
}

export function WhatsAppCard() {
  const { S, user, mode, toast, syncNow, saveNow, confirm } = useStore();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState('');
  const [phone, setPhone] = useState('');
  const w = S.settings.whatsapp || {};
  const [rule, setRule] = useState({ every: w.reminder?.every ?? 7, after: w.reminder?.after ?? 0, reportTo: w.reportTo || '' });
  const owner = user.role === 'owner';
  useEffect(() => {
    if (owner && mode === 'server') api.whatsapp().then(setInfo).catch((e) => setInfo({ error: e.message, texts: w.texts || {} }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!owner) return null;
  const on = !!info?.connected;
  const run = async (payload, ok) => {
    setBusy(true);
    try {
      await saveNow();
      const r = await api.whatsappDo(payload);
      setInfo(r);
      await syncNow();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(e.message, 'neg');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const log = S.waLog || [];
  return (
    <Card
      title="Automatic WhatsApp"
      icon={MessageCircleIcon}
      sub={on ? `Connected: ${info.connected.name || ''} ${info.connected.phone || ''}`.trim() : 'Not connected. The WhatsApp button on bills works as before'}
      actions={
        on ? (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={RefreshCwIcon} disabled={busy} onClick={() => run({ do: 'refresh' }, 'Up to date')}>
              Refresh
            </Button>
            <Button size="sm" variant="ghost" className="text-neg" icon={UnplugIcon} disabled={busy} onClick={() => confirm({ title: 'Disconnect WhatsApp Business?', text: 'No message goes out by itself any more. The WhatsApp button on the bills works as before.', money: false, word: 'DISCONNECT', tone: 'danger', yes: 'Yes, disconnect', run: () => run({ do: 'disconnect' }, 'WhatsApp Business is disconnected') })}>
              Disconnect
            </Button>
          </span>
        ) : (
          <Button size="sm" icon={PlugIcon} disabled={!info || info.ready === false} onClick={() => setOpen('connect')}>
            Connect
          </Button>
        )
      }
    >
      <div className="grid gap-4">
        {info?.error && <Callout tone="neg">{info.error}</Callout>}
        {!on && <Callout tone="info">You make the WhatsApp Business account yourself at Meta (Facebook), with a phone number of the shop. After “Connect”, the messages below go out by themselves.</Callout>}
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {WA_KEYS.map((k) => {
            const t = { on: false, status: '', ...(info?.texts?.[k] || w.texts?.[k] || {}) };
            const [label, tone] = TEXT_STATE[t.status] || [t.status, 'muted'];
            return (
              <li key={k} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                <div className="min-w-[210px] flex-1">
                  <Toggle checked={!!t.on} disabled={busy} onChange={(v) => confirm({ title: `${WA_TEMPLATES[k].label}: switch it ${v ? 'on' : 'off'}?`, text: v ? `Goes out by itself, ${WA_TEMPLATES[k].when}.` : 'Nobody gets this message any more.', money: false, yes: `Yes, switch it ${v ? 'on' : 'off'}`, run: () => run({ do: 'save', key: k, on: v }) })} label={WA_TEMPLATES[k].label} hint={`Sent ${WA_TEMPLATES[k].when}`} />
                </div>
                <Badge tone={tone}>{label}</Badge>
                <Button size="sm" variant="secondary" icon={PencilIcon} onClick={() => setOpen(k)}>
                  Text
                </Button>
              </li>
            );
          })}
        </ul>
        {on && WA_KEYS.some((k) => info.texts?.[k]?.on && info.texts[k].status !== 'APPROVED') && <Hint>A message that is on goes out as soon as WhatsApp has approved its text.</Hint>}
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
          <Field label="Reminder every … days">
            <Input type="number" min="2" max="60" value={rule.every} onChange={(e) => setRule({ ...rule, every: e.target.value })} />
          </Field>
          <Field label="Extra days before it">
            <Input type="number" min="0" max="120" value={rule.after} onChange={(e) => setRule({ ...rule, after: e.target.value })} />
          </Field>
          <Field label="Report message goes to">
            <Input inputMode="tel" value={rule.reportTo} onChange={(e) => setRule({ ...rule, reportTo: e.target.value })} placeholder="Your own mobile" />
          </Field>
          <Button variant="secondary" disabled={busy} onClick={() => confirm({ title: 'Save the reminder rule?', lines: [['Every', `${rule.every} days`], ['Extra days', String(rule.after)], rule.reportTo && ['Report goes to', rule.reportTo]], money: false, yes: 'Yes, save', run: () => run({ do: 'save', reminder: { every: rule.every, after: rule.after }, reportTo: rule.reportTo }, 'Saved') })}>
            Save
          </Button>
        </div>
        <Hint>A dealer is reminded when a bill is older than the credit days in Contacts (15 if empty) plus the extra days.</Hint>
        {on && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Send a test message to" className="w-56">
                <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" />
              </Field>
              <Button variant="secondary" icon={SendIcon} disabled={busy || !phone} onClick={() => confirm({ title: `Send a test message to ${phone}?`, money: false, yes: 'Yes, send it', run: () => run({ do: 'test', phone }, 'Test sent') })}>
                Send test
              </Button>
            </div>
            <details className="rounded-2xl border border-line px-3.5 py-2.5 text-[13px]">
              <summary className="cursor-pointer font-semibold text-brand">See “delivered” in the log: one step in your Meta app</summary>
              <p className="my-2">WhatsApp, Configuration, Webhook: paste these two lines, press Verify, then subscribe to “messages” and “message_template_status_update”.</p>
              <div className="grid gap-2">
                <CopyLine label="Callback URL" value={info.webhook || ''} />
                <CopyLine label="Verify token" value={info.verify || ''} />
              </div>
            </details>
          </>
        )}
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-[13.5px] font-bold">
            <CheckCircle2Icon className="h-4 w-4 text-ok" /> Messages sent
          </h3>
          <DataTable
            dense
            exportName="whatsapp-log"
            rows={log.slice(0, 200)}
            empty="Nothing sent yet"
            columns={[
              { key: 'n', label: 'To', mobile: 'title', render: (x) => (<span><b>{x.name || '—'}</b> <span className="text-muted">{x.to}</span></span>) },
              { key: 'k', label: 'Message', mobile: 'sub', render: (x) => [WA_TEMPLATES[x.key]?.label || 'Test', x.ref].filter(Boolean).join(' · ') },
              { key: 'a', label: 'When', render: (x) => <span className="whitespace-nowrap">{fmtDateTime(x.at)}</span> },
              { key: 's', label: 'Status', mobile: 'badge', render: (x) => <Badge tone={WA_STATUS[x.status]?.[1]}>{WA_STATUS[x.status]?.[0] || x.status}</Badge> },
              { key: 'e', label: '', render: (x) => (x.error ? <span className="text-[12px] text-neg">{x.error}</span> : null) },
            ]}
          />
        </div>
      </div>
      {open === 'connect' && <ConnectSheet onClose={() => setOpen('')} onDone={(r) => (setInfo(r), syncNow())} />}
      {WA_TEMPLATES[open] && <TextSheet k={open} now={info?.texts?.[open] || w.texts?.[open] || {}} run={run} busy={busy} connected={on} onClose={() => setOpen('')} />}
    </Card>
  );
}
