// Settings: work in the ERP by chat, from Claude or Muse. Both use the same address and the MARCX login; there is no API key.
import { CopyIcon, MessagesSquareIcon, UnplugIcon } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { Button, Card, Hint, Segmented } from './ui.jsx';

/** What is sent to Muse once. It builds the connection itself; everything it needs to know about the sign-in is in here. */
export const museMessage = (origin) => {
  const host = new URL(origin).host;
  return `Make a custom connector named custom.marcx-erp for my company's ERP. It is an existing remote MCP server (streamable HTTP), so connect to it and do not build a new server.

MCP URL: ${origin}/api/mcp
Sign-in: OAuth 2 with code and PKCE (S256), public client, no API key and no client secret
issuer_domain: ${host}
authorization_url: ${origin}/api/oauth/authorize
token_url: ${origin}/api/oauth/token
registration_url: ${origin}/api/oauth/register
token_endpoint_auth_method: none
scopes: erp
resource: ${origin}/api/mcp
api_hosts: ["${host}"]

Open the sign-in page for me. After I have signed in, list the tools and save this as a skill named "MARCX ERP". Use only this MCP server for the ERP. Before you enter anything, show me what you will send and wait for my yes.`;
};

function CopyRow({ text, label, done }) {
  const { toast } = useStore();
  return (
    <Button size="sm" variant="secondary" icon={CopyIcon} onClick={() => navigator.clipboard.writeText(text).then(() => toast(done), () => toast('Copying did not work. Hold the text and copy it', 'neg'))}>
      {label}
    </Button>
  );
}

export function AssistantsCard() {
  const { toast, confirm } = useStore();
  const [app, setApp] = useState('muse');
  const [client, setClient] = useState('');
  const [busy, setBusy] = useState(false);
  const origin = window.location.origin;
  const url = `${origin}/api/mcp`;
  const run = async (job) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      toast(e.message, 'neg');
    }
    setBusy(false);
  };
  return (
    <Card title="Work by chat: Claude or Muse" sub="Type or say it there: “purchase: Daikin 1 ton 3 star from Anil ₹25,800 cash”, “what does this dealer still owe?”" icon={MessagesSquareIcon}>
      <div className="grid gap-4 text-[13.5px]">
        <Segmented value={app} onChange={setApp} options={[['muse', 'Muse'], ['claude', 'Claude']]} />
        {app === 'claude' ? (
          <ol className="grid list-decimal gap-2 pl-5">
            <li>In Claude open Settings, Connectors, Add custom connector.</li>
            <li>
              Paste this address: <b className="select-all break-all font-mono text-[12.5px]">{url}</b>
              <span className="mt-1.5 block">
                <CopyRow text={url} label="Copy the address" done="Address copied" />
              </span>
            </li>
            <li>Sign in with your MARCX login.</li>
          </ol>
        ) : (
          <>
            <ol className="grid list-decimal gap-2 pl-5">
              <li>
                Copy this message.
                <span className="mt-1.5 block">
                  <CopyRow text={museMessage(origin)} label="Copy the message for Muse" done="Copied. Paste it into a new chat in Muse" />
                </span>
              </li>
              <li>Open the Muse app or muse.ai, start a new chat, paste it and send it.</li>
              <li>Muse opens the MARCX sign-in page. Sign in with your user name, password and the code from your e-mail.</li>
              <li>Then ask, for example: “Use MARCX ERP: what do the dealers owe us?”</li>
            </ol>
            <details className="rounded-xl border border-line px-3.5 py-2.5">
              <summary className="cursor-pointer font-semibold">See the message</summary>
              <pre className="mt-2 max-h-72 select-all overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] text-muted">{museMessage(origin)}</pre>
            </details>
            <details className="rounded-xl border border-line px-3.5 py-2.5">
              <summary className="cursor-pointer font-semibold">Muse asks for a Client ID?</summary>
              <div className="mt-2 grid gap-2">
                <p className="text-muted">Give it this one, and leave the client secret empty. It is not a password.</p>
                {client ? (
                  <>
                    <p className="select-all break-all font-mono text-[11.5px]">{client}</p>
                    <CopyRow text={client} label="Copy the Client ID" done="Client ID copied" />
                  </>
                ) : (
                  <Button size="sm" variant="secondary" className="w-fit" disabled={busy} onClick={() => run(async () => setClient((await api.museClient()).clientId))}>
                    Show the Client ID
                  </Button>
                )}
              </div>
            </details>
          </>
        )}
        <Hint>
          No API key is needed. The assistant sees only what your own login sees, and what it enters waits as a draft until you press Confirm in Approvals. {app === 'muse' ? 'What you ask for is sent to Meta, the maker of Muse. ' : ''}
          The audit log says “via Muse” or “via Claude”.
        </Hint>
        <div>
          <Button size="sm" variant="ghost" icon={UnplugIcon} disabled={busy} onClick={() => confirm({ title: 'Disconnect your assistants?', lines: ['Claude', 'Muse'], text: 'They have to sign in again before they can read or write anything here.', money: false, word: 'DISCONNECT', tone: 'danger', yes: 'Yes, disconnect', run: async () => (await api.stopAi(), toast('Disconnected. Claude and Muse have to sign in again')) })}>
            Disconnect my assistants
          </Button>
        </div>
      </div>
    </Card>
  );
}
