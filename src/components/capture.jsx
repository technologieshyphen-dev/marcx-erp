// Taking photos and choosing files: camera / upload buttons, the Aadhaar number cover, and the list of
// files waiting to be saved with a new purchase.
import { CameraIcon, FileTextIcon, PlusIcon, RotateCwIcon, ShieldCheckIcon, TrashIcon, UploadIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DOC_TYPES } from '../lib/actions.js';
import { AADHAAR_TYPES } from '../lib/kyc.js';
import { photoCanvas, prepareFile, shrinkCanvas } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Hint, Modal, cx } from './ui.jsx';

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

const QUICK = ['bill', 'warranty', 'aadhaar_front', 'aadhaar_back', 'pan', 'photo', 'box', 'other_id', 'other'];

/**
 * Files collected before the purchase is saved. value: [{ key, type, file }]
 * Aadhaar photos pass through the cover editor first.
 */
export function StagedFiles({ value, onChange, max = 15, kycOnFile }) {
  const { toast } = useStore();
  const [type, setType] = useState('bill');
  const [busy, setBusy] = useState(false);
  const [mask, setMask] = useState(null);
  const add = async (files) => {
    if (value.length + files.length > max) return toast(`${max} files at most`, 'neg');
    if (AADHAAR_TYPES.includes(type)) {
      if (files[0].type === 'application/pdf') return toast('Take a photo or screenshot of the Aadhaar — a PDF cannot be covered', 'neg');
      return setMask({ file: files[0], type });
    }
    setBusy(true);
    const ready = [];
    for (const f of files) {
      try {
        ready.push({ key: Math.random().toString(36).slice(2), type, file: await prepareFile(f) });
      } catch (e) {
        toast(e.message, 'neg');
      }
    }
    setBusy(false);
    if (ready.length) onChange([...value, ...ready]);
  };
  const count = (t) => value.filter((f) => f.type === t).length;
  return (
    <div className="flex flex-col gap-3">
      {kycOnFile && (
        <div className="inline-flex items-center gap-2 self-start rounded-xl bg-ok-soft px-3 py-2 text-[13px] font-bold text-ok">
          <ShieldCheckIcon className="h-4 w-4" /> KYC on file ✓ — no need to take the ID again
        </div>
      )}
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What is in the photo?">
        {QUICK.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={type === t}
            onClick={() => setType(t)}
            className={cx('min-h-9 rounded-xl border px-3 py-1.5 text-[12.5px] font-semibold', type === t ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted')}
          >
            {DOC_TYPES[t]}
            {count(t) > 0 && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-[11px] text-brand-ink">{count(t)}</span>}
          </button>
        ))}
      </div>
      <FileButtons onFiles={add} busy={busy} multiple={!AADHAAR_TYPES.includes(type)} accept={AADHAAR_TYPES.includes(type) ? 'image/*' : undefined} />
      {busy && <Hint>Preparing photos…</Hint>}
      {value.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {value.map((f) => (
            <li key={f.key} className="flex items-center gap-3 rounded-xl border border-line p-2">
              <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface2">{f.file.url ? <img src={f.file.url} alt="" className="h-full w-full object-cover" /> : <FileTextIcon className="h-6 w-6 text-muted" />}</span>
              <span className="min-w-0 flex-1 text-[12.5px]">
                <b className="block">{DOC_TYPES[f.type]}</b>
                <span className="text-muted">{Math.max(1, Math.round(f.file.blob.size / 1024))} KB</span> {f.file.masked && <Badge tone="ok">Number covered</Badge>}
              </span>
              <Button size="icon-sm" variant="ghost" icon={TrashIcon} aria-label="Remove" onClick={() => onChange(value.filter((x) => x.key !== f.key))} />
            </li>
          ))}
        </ul>
      )}
      <Hint>
        {value.length} of {max} files · photos are shrunk to about 300–500 KB, PDF up to 5 MB. Files can also be added later.
      </Hint>
      {mask && (
        <MaskEditor
          file={mask.file}
          title={`${DOC_TYPES[mask.type]} · cover the number`}
          onCancel={() => setMask(null)}
          onDone={(file) => {
            onChange([...value, { key: Math.random().toString(36).slice(2), type: mask.type, file }]);
            setMask(null);
          }}
        />
      )}
    </div>
  );
}
