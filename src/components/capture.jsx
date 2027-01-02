// Taking photos and choosing files: camera / upload buttons, the Aadhaar number cover, and the list of
// files waiting to be saved with a new purchase.
import { CameraIcon, FileTextIcon, PlusIcon, RotateCwIcon, ShieldCheckIcon, TrashIcon, TriangleAlertIcon, UploadIcon, XIcon, ZoomInIcon } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { isAdmin } from '../lib/access.js';
import { DOC_TYPES } from '../lib/actions.js';
import { AADHAAR_TYPES } from '../lib/kyc.js';
import { UNCLEAR, photoCanvas, prepareFile, shrinkCanvas } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Field, Hint, Input, Modal, Select, cx } from './ui.jsx';

/** Two big buttons: camera (phone) and upload. onFiles(File[]) */
export function FileButtons({ onFiles, accept = 'image/*,application/pdf', multiple = true, busy, compact, cameraLabel = 'Take photo', uploadLabel = 'Upload' }) {
  const cam = useRef(null);
  const up = useRef(null);
  const take = (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    if (list.length) onFiles(list);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={take} aria-label={cameraLabel} />
      <input ref={up} type="file" accept={accept} multiple={multiple} className="hidden" onChange={take} aria-label={uploadLabel} />
      <Button size={compact ? 'sm' : undefined} variant="soft" icon={CameraIcon} disabled={busy} onClick={() => cam.current.click()}>
        {cameraLabel}
      </Button>
      <Button size={compact ? 'sm' : undefined} variant="secondary" icon={UploadIcon} disabled={busy} onClick={() => up.current.click()}>
        {uploadLabel}
      </Button>
    </div>
  );
}

/** A photo that opens in full size on a tap, so the small print can be read before saving. */
export function PhotoViewer({ src, title = 'Photo', className, compact, children }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    if (!open) return;
    const key = (e) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false));
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
  if (!src) return null;
  return (
    <>
      <button type="button" aria-label={`${title} — open big`} onClick={() => (setZoom(false), setOpen(true))} className={cx('relative block shrink-0', !compact && 'mx-auto')}>
        <img src={src} alt={title} className={cx('rounded-xl bg-surface2 object-contain ring-1 ring-line', className)} />
        {!compact && (
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/65 px-2 py-1 text-[11.5px] font-semibold text-white">
            <ZoomInIcon className="h-3.5 w-3.5" /> Tap to see it big
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[120] flex flex-col bg-black/90">
            <div className="flex items-center gap-3 px-4 py-3 text-white">
              <b className="min-w-0 flex-1 truncate text-[14px]">{title}</b>
              <button type="button" className="min-h-11 rounded-xl bg-white/15 px-4 text-[13px] font-bold" onClick={() => setZoom(!zoom)}>
                {zoom ? 'Whole photo' : 'Zoom in'}
              </button>
              <button type="button" aria-label="Close photo" className="grid h-11 w-11 place-items-center rounded-xl bg-white/15" onClick={() => setOpen(false)}>
                <XIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 text-center" onClick={() => setZoom(!zoom)}>
              <img src={src} alt={title} className={cx('mx-auto', zoom ? 'w-[230%] max-w-none sm:w-[150%]' : 'h-full max-h-full w-full object-contain')} />
            </div>
            {children && <div className="bg-black px-4 py-3">{children}</div>}
          </div>,
          document.body
        )}
    </>
  );
}

const pad = (b, p) => ({ x: b.x - p, y: b.y - p, w: b.w + p * 2, h: b.h + p * 2 });

/** Finds the first 8 digits of the Aadhaar number, a VID number and the QR code. → boxes in canvas pixels */
async function findPrivateParts(canvas) {
  const boxes = [];
  let number = false;
  try {
    const { readText } = await import('../lib/ocr.js');
    for (const opts of [{ width: 1800 }, { width: 1800, sparse: true }]) {
      const { words } = await readText(canvas, opts);
      const isGroup = (w) => /^\W*[\dOolISB]{4}\W*$/.test(w.text) && /\d{2}/.test(w.text);
      const box = (list) => pad({ x: Math.min(...list.map((w) => w.x0)), y: Math.min(...list.map((w) => w.y0)), w: Math.max(...list.map((w) => w.x1)) - Math.min(...list.map((w) => w.x0)), h: Math.max(...list.map((w) => w.y1)) - Math.min(...list.map((w) => w.y0)) }, 5);
      const sameLine = (a, b) => Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < (a.y1 - a.y0) * 0.7 && b.x0 - a.x1 < (a.y1 - a.y0) * 3.2 && b.x0 >= a.x0;
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const run = [w];
        while (words[i + run.length] && isGroup(run.at(-1)) && isGroup(words[i + run.length]) && sameLine(run.at(-1), words[i + run.length])) run.push(words[i + run.length]);
        if (isGroup(w) && run.length === 3) {
          boxes.push(box(run.slice(0, 2)));
          number = true;
          i += 2;
        } else if (isGroup(w) && run.length >= 4) {
          boxes.push(box(run)); // VID (16 digits): cover all of it
          i += run.length - 1;
        } else if (/^\D*\d{12}\D*$/.test(w.text)) {
          boxes.push(pad({ x: w.x0, y: w.y0, w: (w.x1 - w.x0) * (8.2 / 12), h: w.y1 - w.y0 }, 5));
          number = true;
        } else if (/^\D*\d{16}\D*$/.test(w.text)) boxes.push(pad({ x: w.x0, y: w.y0, w: w.x1 - w.x0, h: w.y1 - w.y0 }, 5));
      }
      if (number) break;
    }
  } catch {
    // no text reader: the person places the bar by hand
  }
  let qr = false;
  try {
    if ('BarcodeDetector' in window) {
      const found = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(canvas);
      for (const f of found) {
        boxes.push(pad({ x: f.boundingBox.x, y: f.boundingBox.y, w: f.boundingBox.width, h: f.boundingBox.height }, 10));
        qr = true;
      }
    }
    if (!qr) {
      const { default: jsQR } = await import('jsqr');
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (hit) {
        const c = [hit.location.topLeftCorner, hit.location.topRightCorner, hit.location.bottomLeftCorner, hit.location.bottomRightCorner];
        const x = Math.min(...c.map((q) => q.x));
        const y = Math.min(...c.map((q) => q.y));
        boxes.push(pad({ x, y, w: Math.max(...c.map((q) => q.x)) - x, h: Math.max(...c.map((q) => q.y)) - y }, 12));
        qr = true;
      }
    }
  } catch {}
  return { boxes, number, qr };
}

function rotated(canvas) {
  const c = document.createElement('canvas');
  c.width = canvas.height;
  c.height = canvas.width;
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(canvas, 0, 0);
  return c;
}

/**
 * Covers the first 8 digits of an Aadhaar number and the QR code with black bars. The bars are found
 * automatically and can be moved, resized, added or removed. Only the covered picture is kept.
 */
export function MaskEditor({ file, title, onDone, onCancel }) {
  const { toast } = useStore();
  const [canvas, setCanvas] = useState(null);
  const [src, setSrc] = useState('');
  const [boxes, setBoxes] = useState([]);
  const [state, setState] = useState('loading'); // loading | reading | ready | saving
  const [found, setFound] = useState({});
  const [sure, setSure] = useState(false);
  const stage = useRef(null);
  const drag = useRef(null);

  const read = async (c) => {
    setCanvas(c);
    setSrc(c.toDataURL('image/jpeg', 0.85));
    setState('reading');
    setSure(false);
    const r = await findPrivateParts(c);
    setFound(r);
    setBoxes(r.boxes.length ? r.boxes : [{ x: c.width * 0.28, y: c.height * 0.72, w: c.width * 0.3, h: c.height * 0.09 }]);
    setState('ready');
  };
  useEffect(() => {
    let alive = true;
    photoCanvas(file, 2000)
      .then((c) => alive && read(c))
      .catch((e) => {
        toast(e.message, 'neg');
        onCancel();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const start = (e, i, mode) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { i, mode, x: e.clientX, y: e.clientY, box: boxes[i] };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || !canvas) return;
    const k = canvas.width / stage.current.getBoundingClientRect().width;
    const dx = (e.clientX - d.x) * k;
    const dy = (e.clientY - d.y) * k;
    const b = d.box;
    const next =
      d.mode === 'move'
        ? { ...b, x: Math.min(Math.max(b.x + dx, -b.w / 2), canvas.width - b.w / 2), y: Math.min(Math.max(b.y + dy, -b.h / 2), canvas.height - b.h / 2) }
        : { ...b, w: Math.max(24, b.w + dx), h: Math.max(16, b.h + dy) };
    setBoxes((list) => list.map((x, i) => (i === d.i ? next : x)));
    setSure(false);
  };
  const save = async () => {
    setState('saving');
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const g = c.getContext('2d');
    g.drawImage(canvas, 0, 0);
    g.fillStyle = '#000';
    boxes.forEach((b) => g.fillRect(b.x, b.y, b.w, b.h));
    const blob = await shrinkCanvas(c);
    onDone({ blob, mime: 'image/jpeg', name: file.name || 'aadhaar.jpg', url: URL.createObjectURL(blob), masked: true });
  };
  return (
    <Modal
      open
      onTop
      onClose={onCancel}
      title={title || 'Cover the Aadhaar number'}
      sub="Only the covered picture is saved. Name, photo, address and the last 4 digits stay visible."
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button icon={ShieldCheckIcon} disabled={state !== 'ready' || !sure || !boxes.length} onClick={save}>
            {state === 'saving' ? 'Saving…' : 'Save covered photo'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {state === 'reading' && <Callout tone="info">Looking for the number and the QR code…</Callout>}
        {state === 'ready' && (
          <Callout tone={found.number ? 'ok' : 'warn'}>
            {found.number
              ? `Number found and covered${found.qr ? ', QR code too' : ''}. Check it, and move a bar if needed.`
              : 'The number was not found automatically. Drag the black bar over the first 8 digits, and add one more for the QR code if there is one.'}
          </Callout>
        )}
        <div ref={stage} className="relative mx-auto w-full max-w-[560px] touch-none select-none overflow-hidden rounded-xl ring-1 ring-line" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
          {src && <img src={src} alt="Aadhaar" className="block w-full" draggable={false} />}
          {canvas &&
            state !== 'reading' &&
            boxes.map((b, i) => (
              <div
                key={i}
                data-mask
                className="absolute cursor-move bg-black outline outline-2 outline-white/80"
                style={{ left: `${(b.x / canvas.width) * 100}%`, top: `${(b.y / canvas.height) * 100}%`, width: `${(b.w / canvas.width) * 100}%`, height: `${(b.h / canvas.height) * 100}%` }}
                onPointerDown={(e) => start(e, i, 'move')}
              >
                <button type="button" aria-label="Remove this bar" className="absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-neg text-[12px] font-bold text-white" onPointerDown={(e) => e.stopPropagation()} onClick={() => setBoxes(boxes.filter((_, n) => n !== i))}>
                  ×
                </button>
                <span aria-hidden className="absolute -bottom-2 -right-2 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-white bg-brand" onPointerDown={(e) => start(e, i, 'size')} />
              </div>
            ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={PlusIcon} disabled={state !== 'ready'} onClick={() => setBoxes([...boxes, { x: canvas.width * 0.35, y: canvas.height * 0.4, w: canvas.width * 0.25, h: canvas.height * 0.12 }])}>
            Add a bar
          </Button>
          <Button size="sm" variant="secondary" icon={RotateCwIcon} disabled={state !== 'ready'} onClick={() => read(rotated(canvas))}>
            Turn photo
          </Button>
        </div>
        <label className="flex items-start gap-2.5 rounded-xl bg-surface2 p-3 text-[13px] font-semibold">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={sure} disabled={state !== 'ready'} onChange={(e) => setSure(e.target.checked)} />
          The first 8 digits and the QR code are covered
        </label>
      </div>
    </Modal>
  );
}

const newKey = () => Math.random().toString(36).slice(2);
/** Types offered in "What is this?". The payment screenshot has its own place on a receipt but may be kept here too. */
export const typeChoices = (only) => Object.entries(DOC_TYPES).filter(([k]) => !only || only.includes(k));
/** What stops these files from being saved: '' when every file has a type and is readable. */
export const filesProblem = (files) => {
  if (files.some((f) => f.busy)) return 'Wait until the photos are ready';
  if (files.some((f) => !f.type)) return 'Choose “What is this?” for every file';
  if (files.some((f) => f.type === 'other' && !String(f.typeName || '').trim())) return 'Type a name for the file marked “Other”';
  if (files.some((f) => f.unclear && !f.anyway)) return `${UNCLEAR} or remove it`;
  return '';
};

/**
 * Files waiting to be saved. value: [{ key, type, typeName, file, unclear }]
 * Every file gets its own "What is this?"; an Aadhaar photo goes through the cover editor when that type is chosen.
 */
export function StagedFiles({ value, onChange, max = 15, kycOnFile, only, suggest, first = '', hint, onRead }) {
  const { toast, user } = useStore();
  const [busy, setBusy] = useState(false);
  const [mask, setMask] = useState(null); // { key, type, source }
  const choices = typeChoices(only);
  const latest = useRef(value);
  latest.current = value;
  const update = (list) => {
    latest.current = list;
    onChange(list);
  };
  const patch = (key, x) => update(latest.current.map((f) => (f.key === key ? { ...f, ...x } : f)));
  const add = async (files) => {
    if (latest.current.length + files.length > max) return toast(`${max} files at most`, 'neg');
    setBusy(true);
    for (const f of files) {
      const base = { key: newKey(), type: only?.length === 1 ? only[0] : latest.current.some((x) => x.type === first) ? '' : first, typeName: '', source: f };
      try {
        update([...latest.current, { ...base, file: await prepareFile(f, { strict: true }) }]);
      } catch (e) {
        if (!e.unclear) toast(e.message, 'neg');
        else {
          const file = await prepareFile(f).catch(() => null);
          if (file) update([...latest.current, { ...base, file, unclear: e.message }]);
        }
      }
    }
    setBusy(false);
  };
  const choose = (f, type) => {
    if (AADHAAR_TYPES.includes(type) && !f.file.masked) {
      if (f.file.mime === 'application/pdf') return toast('Take a photo or screenshot of the Aadhaar — a PDF cannot be covered', 'neg');
      return setMask({ key: f.key, type, source: f.source });
    }
    // A covered photo that turns out to be something else stays covered: the open one is never brought back by itself.
    patch(f.key, { type });
  };
  const admin = isAdmin(user);
  const [reading, setReading] = useState('');
  const read = async (f) => {
    setReading(f.key);
    await onRead(f);
    setReading('');
  };
  return (
    <div className="flex flex-col gap-3">
      {kycOnFile && (
        <div className="inline-flex items-center gap-2 self-start rounded-xl bg-ok-soft px-3 py-2 text-[13px] font-bold text-ok">
          <ShieldCheckIcon className="h-4 w-4" /> Seller ID already on file ✓ No new photo needed
        </div>
      )}
      <FileButtons onFiles={add} busy={busy} />
      {busy && <Hint>Preparing photos…</Hint>}
      {value.length > 0 && (
        <ul className="grid gap-2.5 lg:grid-cols-2">
          {value.map((f, i) => {
            const bad = f.unclear && !f.anyway;
            return (
              <li key={f.key} className={cx('flex gap-3 rounded-2xl border p-2.5', bad ? 'border-neg/50 bg-neg-soft' : !f.type ? 'border-warn/60 bg-warn-soft/60' : 'border-line')}>
                {f.file.url ? (
                  <PhotoViewer src={f.file.url} title={f.type ? DOC_TYPES[f.type] : `Photo ${i + 1}`} className="h-24 w-20 !object-cover" compact />
                ) : (
                  <span className="grid h-24 w-20 shrink-0 place-items-center rounded-xl bg-surface2">
                    <FileTextIcon className="h-7 w-7 text-muted" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <Field label="What is this?" required className="min-w-0 flex-1">
                      <Select aria-label="What is this?" value={f.type} onChange={(e) => choose(f, e.target.value)} options={[...(f.type ? [] : [['', 'Choose…']]), ...choices]} />
                    </Field>
                    <Button size="icon-sm" variant="ghost" className="mt-6" icon={TrashIcon} aria-label="Remove" onClick={() => update(latest.current.filter((x) => x.key !== f.key))} />
                  </div>
                  {f.type === 'other' && <Input className="mt-1.5" placeholder="Type a name, e.g. Courier slip" aria-label="Name of this file" value={f.typeName} maxLength={40} onChange={(e) => patch(f.key, { typeName: e.target.value })} />}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                    {Math.max(1, Math.round(f.file.blob.size / 1024))} KB
                    {f.file.masked && <Badge tone="ok">Number covered</Badge>}
                    {!f.type && suggest?.(f)}
                    {onRead && !bad && f.type && !f.read && !['photo', 'payment', 'other'].includes(f.type) && (
                      <button type="button" className="min-h-8 font-semibold text-brand underline disabled:opacity-50" disabled={!!reading} onClick={() => read(f)}>
                        {reading === f.key ? 'Reading…' : 'Read with AI'}
                      </button>
                    )}
                  </div>
                  {bad && (
                    <div role="alert" className="mt-1.5 text-[12.5px] font-semibold text-neg">
                      <span className="flex items-start gap-1.5">
                        <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0" /> {f.unclear}
                      </span>
                      {admin && (
                        <button type="button" className="mt-1 min-h-8 text-ink underline" onClick={() => patch(f.key, { anyway: true })}>
                          I can read it — keep it
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Hint>
        {value.length} of {max} files · tap a photo to see it big and check that the text can be read. {hint || 'Files can also be added later.'}
      </Hint>
      {mask && (
        <MaskEditor
          file={mask.source}
          title={`${DOC_TYPES[mask.type]} · cover the number`}
          onCancel={() => setMask(null)}
          onDone={(file) => {
            patch(mask.key, { type: mask.type, file, unclear: '', source: null });
            setMask(null);
          }}
        />
      )}
    </div>
  );
}
