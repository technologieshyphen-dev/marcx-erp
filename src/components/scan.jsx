// Scan a serial / IMEI with the phone camera. Barcodes and QR codes are read live; where the browser cannot
// read barcodes (iPhone), a photo of the sticker is read as text and the person taps the right number.
import { CameraIcon, ScanLineIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { photoCanvas } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { Button, Callout, Hint, Sheet } from './ui.jsx';

/** Words of a sticker that can be a serial number or IMEI, the likely ones first. */
export function serialsIn(text) {
  const seen = new Set();
  const out = [];
  const push = (v, w) => {
    const s = v.toUpperCase().replace(/[^A-Z0-9/-]/g, '').replace(/^[-/]+|[-/]+$/g, '');
    if (s.length < 6 || s.length > 25 || !/\d{3}/.test(s) || seen.has(s)) return;
    seen.add(s);
    out.push({ s, w });
  };
  for (const line of String(text || '').split('\n')) {
    const label = /\b(imei\s*\d?|s\/?n|serial(?:\s*(?:no|number))?|mfg\.?\s*sr\.?\s*no|sr\.?\s*no)\b[\s.:#-]*(.*)$/i.exec(line);
    if (label) push(label[2].split(/\s{2,}|\s(?=[A-Za-z]{3,}\b)/)[0], 3);
    for (const m of line.replace(/(\d)\s(?=\d)/g, '$1').matchAll(/(?<!\d)\d{15}(?!\d)/g)) push(m[0], 2.5);
    for (const w of line.split(/[\s,;|]+/)) push(w, /[A-Za-z]/.test(w) ? 1.5 : 1);
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 8).map((x) => x.s);
}

/** Our own labels hold a link that ends in the stock number. */
const plain = (raw) => decodeURIComponent(String(raw || '').trim().split(/[?&]unit=/).pop()).trim();

const FORMATS = ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'itf', 'qr_code', 'data_matrix', 'codabar'];

function ScanSheet({ onClose, onRead, title }) {
  const { toast } = useStore();
  const video = useRef(null);
  const file = useRef(null);
  const [state, setState] = useState('starting'); // starting | live | off
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const live = 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  const pick = (v) => {
    navigator.vibrate?.(60);
    onRead(v);
    onClose();
  };
  useEffect(() => {
    if (!live) return setState('off');
    let stop = false;
    let stream;
    let timer;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        setState('live');
        const ok = await window.BarcodeDetector.getSupportedFormats();
        const det = new window.BarcodeDetector({ formats: FORMATS.filter((f) => ok.includes(f)) });
        const tick = async () => {
          if (stop) return;
          const codes = await det.detect(video.current).catch(() => []);
          // our own labels hold a link that ends in the serial or stock number
          const values = [...new Set(codes.map((x) => plain(x.rawValue)).filter((v) => v.length >= 4 && v.length <= 40))];
          if (values.length === 1) return !stop && pick(values[0]);
          if (values.length > 1) setFound(values);
          timer = setTimeout(tick, 220);
        };
        tick();
      } catch {
        if (!stop) setState('off');
      }
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const photo = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const canvas = await photoCanvas(f, 2000);
      if ('BarcodeDetector' in window) {
        const codes = await new window.BarcodeDetector().detect(canvas).catch(() => []);
        if (codes.length === 1) return pick(plain(codes[0].rawValue));
      }
      const { readText } = await import('../lib/ocr.js');
      const list = serialsIn((await readText(canvas, { width: 1800 })).text);
      setFound(list);
      if (!list.length) toast('No number found. Take the photo closer, with good light.', 'neg');
    } catch (err) {
      toast(err.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title={title || 'Scan serial / IMEI'}>
      <div className="flex flex-col gap-3">
        {state !== 'off' && (
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={video} playsInline muted className="block aspect-[4/3] w-full object-cover" />
            <span aria-hidden className="absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-warn" />
          </div>
        )}
        {state === 'live' && <Hint>Hold the barcode on the line.</Hint>}
        {state === 'off' && <Callout tone="info">Take a clear photo of the sticker. The numbers on it are listed, and you tap the right one.</Callout>}
        {found.length > 0 && (
          <div className="flex flex-col gap-2">
            <b className="text-[13px]">Which one is the serial / IMEI?</b>
            {found.map((v) => (
              <button key={v} type="button" onClick={() => pick(v)} className="min-h-11 rounded-xl border border-line px-3 text-left font-mono text-[14px] font-semibold hover:border-brand">
                {v}
              </button>
            ))}
          </div>
        )}
        <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo of the sticker" onChange={photo} />
        <Button variant={state === 'off' ? undefined : 'secondary'} icon={CameraIcon} disabled={busy} onClick={() => file.current.click()}>
          {busy ? 'Reading…' : 'Take a photo of the sticker'}
        </Button>
      </div>
    </Sheet>
  );
}

export function ScanButton({ onRead, label = 'Scan', className }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" icon={ScanLineIcon} className={className} onClick={() => setOpen(true)} aria-label="Scan serial or IMEI">
        <span className="hidden min-[420px]:inline">{label}</span>
      </Button>
      {open && <ScanSheet onClose={() => setOpen(false)} onRead={onRead} />}
    </>
  );
}
