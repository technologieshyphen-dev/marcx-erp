// "Read with AI": a photo of a bill, invoice, sticker or ID fills the form. The person checks it and saves; nothing is saved by itself.
import { ExternalLinkIcon, SparklesIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isAdmin } from '../lib/access.js';
import { saveSettings } from '../lib/actions.js';
import { AADHAAR_TYPES } from '../lib/kyc.js';
import { api, prepareFile } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { FileButtons, MaskEditor } from './capture.jsx';
import { Badge, Button, Callout, Card, Hint, Sheet, Toggle } from './ui.jsx';

export const aiOn = (settings, mode) => mode === 'server' && !settings?.ai?.off;
/** Small mark on a field that was filled from a photo. */
export const AiMark = ({ on }) =>
  on ? (
    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-brand-soft px-1.5 py-px align-middle text-[10.5px] font-bold text-brand">
      <SparklesIcon className="h-3 w-3" /> AI
    </span>
  ) : null;

/** The first page of a PDF as a picture. */
async function pdfPicture(file) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await doc.getPage(1);
  const view = page.getViewport({ scale: 1600 / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas');
  canvas.width = view.width;
  canvas.height = Math.min(view.height, 4000);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: view }).promise;
  return new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
}

/** Reads a prepared file ({ blob, mime, masked }). type: the answer to "What is this?". → { by, fields } */
export async function readFile(kind, file, type = '') {
  const blob = file.mime === 'application/pdf' ? await pdfPicture(file.blob) : file.blob;
  return api.readPhoto({ kind, mime: blob.type || file.mime, masked: !!file.masked, aadhaar: AADHAAR_TYPES.includes(type) }, blob);
}

const CHOICES = {
  bill: ['bill', 'Bill, warranty card or sticker', 'Brand, model, serial number, date and amount'],
  id: ['id', 'Seller ID', 'Name and the last 4 digits'],
  sale: ['sale', 'Invoice, visiting card or sticker', 'Buyer, serial number, date and amount'],
};
const ID_TYPES = [['aadhaar_front', 'Aadhaar'], ['pan', 'PAN card'], ['other_id', 'Other ID']];
/**
 * The button at the top of a form. kinds: which photos make sense here.
 * onRead({ kind, type, fields, by }, file): fills the form; the caller also keeps the file when it belongs to the bill.
 */
export function ReadWithAi({ kinds, onRead }) {
  const { S, mode, toast } = useStore();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(kinds[0]);
  const [idType, setIdType] = useState('aadhaar_front');
  const [busy, setBusy] = useState(false);
  const [mask, setMask] = useState(null);
  if (!aiOn(S.settings, mode)) return null;
  const read = async (file, type) => {
    setBusy(true);
    try {
      const r = await readFile(kind, file, type);
      setOpen(false);
      onRead({ kind, type, ...r }, file);
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const take = async ([f]) => {
    if (!f) return;
    const type = kind === 'id' ? idType : kind === 'bill' ? 'bill' : '';
    if (AADHAAR_TYPES.includes(type)) {
      if (f.type === 'application/pdf') return toast('Take a photo of the Aadhaar. A PDF cannot be covered', 'neg');
      return setMask(f);
    }
    setBusy(true);
    try {
      await read(await prepareFile(f), type);
    } catch (e) {
      toast(e.message, 'neg');
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-2xl border border-brand/30 bg-brand-soft/50 px-4 py-3 text-left transition hover:border-brand">
        <SparklesIcon className="h-5 w-5 shrink-0 text-brand" />
        <span>
          <b className="block text-[14px] text-brand">Read with AI</b>
          <span className="block text-[12.5px] text-muted">Take a photo, the form fills itself. You check it and save.</span>
        </span>
      </button>
      {open && (
        <Sheet open onClose={() => !busy && setOpen(false)} title="Read with AI">
          <div className="grid gap-4">
            {kinds.length > 1 && (
              <div className="grid gap-2">
                {kinds.map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-xl border-2 px-3.5 py-2.5 text-left ${kind === k ? 'border-brand bg-brand-soft/50' : 'border-line'}`}>
                    <b className="block text-[13.5px]">{CHOICES[k][1]}</b>
                    <span className="text-[12.5px] text-muted">{CHOICES[k][2]}</span>
                  </button>
                ))}
              </div>
            )}
            {kind === 'id' && (
              <div className="flex flex-wrap gap-2">
                {ID_TYPES.map(([t, label]) => (
                  <button key={t} type="button" aria-pressed={idType === t} onClick={() => setIdType(t)} className={`min-h-10 rounded-full border px-4 text-[13px] font-semibold ${idType === t ? 'border-brand bg-brand text-brand-ink' : 'border-line'}`}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {busy ? <Callout tone="info">Reading the photo… this takes a few seconds.</Callout> : <FileButtons multiple={false} onFiles={take} />}
            <Hint>{kind === 'id' ? 'An Aadhaar number is covered first. Only the covered photo is read.' : 'The photo is read by an AI service. Check every field it fills.'}</Hint>
          </div>
        </Sheet>
      )}
      {mask && (
        <MaskEditor
          file={mask}
          title="Aadhaar · cover the number"
          onCancel={() => setMask(null)}
          onDone={(file) => {
            setMask(null);
            read(file, idType);
          }}
        />
      )}
    </>
  );
}

/** Settings: the switch, and whether the AI answers. */
export function AiCard() {
  const { S, act, user, mode } = useStore();
  const [st, setSt] = useState(null);
  const on = !S.settings.ai?.off;
  useEffect(() => {
    if (on && isAdmin(user) && mode === 'server') api.aiStatus().then(setSt).catch(() => setSt({ ok: false, why: 'error' }));
  }, [on, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card title="Read with AI" icon={SparklesIcon} sub="A photo of a bill, invoice or ID fills the purchase or sale form" actions={on && st && <Badge tone={st.ok ? 'ok' : 'warn'}>{st.ok ? 'AI is ready' : 'Simple reader'}</Badge>}>
      <div className="grid gap-3">
        <Toggle checked={on} onChange={(v) => act((s) => saveSettings(s, { ai: { off: !v } }), { action: v ? 'Switched “Read with AI” on' : 'Switched “Read with AI” off' }, v ? 'Read with AI is on' : 'Read with AI is off', { ask: { title: v ? 'Switch “Read with AI” on?' : 'Switch “Read with AI” off?', money: false, effect: false, yes: 'Yes' } })} label="Read with AI" hint="It only fills the form. Nothing is saved until somebody presses Save." />
        {on && st && !st.ok && (
          <Callout
            tone="warn"
            title={st.why === 'card' ? 'One step for the real AI: a card at Vercel' : 'The AI does not answer now'}
            action={
              st.why === 'card' && (
                <a href="https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway&title=AI+Gateway" target="_blank" rel="noreferrer">
                  <Button size="sm" icon={ExternalLinkIcon}>
                    Open Vercel
                  </Button>
                </a>
              )
            }
          >
            {st.why === 'card' ? 'Vercel gives free AI credit, but wants a card on the account first. Until then Google’s text reader is used. It finds serial numbers, dates and amounts, less well than the AI.' : 'Until it answers, Google’s text reader is used. It is simpler.'}
          </Callout>
        )}
        <Hint>An Aadhaar photo is read only after its number is covered. Bills and covered ID photos are sent to the AI service for reading.</Hint>
      </div>
    </Card>
  );
}
