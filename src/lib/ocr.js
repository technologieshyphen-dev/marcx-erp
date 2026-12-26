// Reads text from a photo inside the browser (Tesseract, files in /ocr). Loaded only when needed.
let ready = null;

function engine() {
  ready ||= (async () => {
    const { createWorker } = await import('tesseract.js');
    const w = await createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false, gzip: true });
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    return w;
  })().catch((e) => {
    ready = null;
    throw new Error(`The text reader could not start (${e?.message || e}). Type the details by hand.`);
  });
  return ready;
}
// One picture at a time: the reader is a single worker.
let line = Promise.resolve();
const next = (fn) => {
  const run = line.then(fn, fn);
  line = run.catch(() => null);
  return run;
};

/**
 * Every text dark on white, whatever is behind it: each pixel is compared with the usual tone of its own small
 * area. This finds white text on a coloured header above a white or black page.
 */
function flatten(d, w, h, tile = 56) {
  const cols = Math.ceil(w / tile);
  const rows = Math.ceil(h / tile);
  const tone = new Float32Array(cols * rows);
  const hist = new Uint32Array(256);
  for (let ty = 0; ty < rows; ty++)
    for (let tx = 0; tx < cols; tx++) {
      hist.fill(0);
      let n = 0;
      for (let y = ty * tile; y < Math.min(h, (ty + 1) * tile); y += 2) for (let x = tx * tile; x < Math.min(w, (tx + 1) * tile); x += 2) (hist[d[(y * w + x) * 4]]++, n++);
      let v = 0;
      for (let sum = hist[0]; sum < n / 2 && v < 255; ) sum += hist[++v];
      tone[ty * cols + tx] = v;
    }
  for (let y = 0; y < h; y++) {
    const ty = Math.min(rows - 1, (y / tile) | 0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = 255 - Math.min(255, Math.abs(d[i] - tone[ty * cols + Math.min(cols - 1, (x / tile) | 0)]) * 2.2);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
}

/** Grey, sharp, dark-on-light copy: screenshots are often white text on dark or coloured cards. */
function clean(canvas, { width = 1500, local = false } = {}) {
  const scale = Math.min(2.6, Math.max(0.6, width / canvas.width));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * scale);
  c.height = Math.round(canvas.height * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    d[i] = d[i + 1] = d[i + 2] = v;
    sum += v;
  }
  // light text on dark: turn it round
  if (local) flatten(d, c.width, c.height);
  else if (sum / (d.length / 4) < 110) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  g.putImageData(img, 0, 0);
  return { canvas: c, scale };
}

/** → { text, words: [{ text, x0, y0, x1, y1, conf }] } in the canvas' own pixels. */
export function readText(canvas, opts = {}) {
  return next(async () => {
    const w = await engine();
    const { canvas: c, scale } = clean(canvas, opts);
    await w.setParameters({ tessedit_pageseg_mode: opts.sparse ? '11' : '6' });
    const { data } = await w.recognize(c, {}, { text: true, blocks: true });
    const words = (data.blocks || [])
      .flatMap((b) => b.paragraphs || [])
      .flatMap((p) => p.lines || [])
      .flatMap((l) => l.words || [])
      .map((x) => ({ text: x.text, conf: x.confidence, x0: x.bbox.x0 / scale, y0: x.bbox.y0 / scale, x1: x.bbox.x1 / scale, y1: x.bbox.y1 / scale, first: x.symbols?.[0]?.bbox }));
    return { text: data.text || '', words, picture: c };
  });
}

/**
 * Is the first character of a number a ₹? ₹ has two bars across its upper half; 2 has none there and 7 has one.
 * `box` is in the pixels of `picture` (dark text on light). → 'rupee' | 'digit' | ''
 */
export function firstSign(picture, box) {
  if (!box) return '';
  const pad = 2;
  const x = Math.max(0, box.x0 - pad);
  const y = Math.max(0, box.y0 - pad);
  const w = Math.min(picture.width - x, box.x1 - box.x0 + pad * 2);
  const h = Math.min(picture.height - y, box.y1 - box.y0 + pad * 2);
  if (w < 8 || h < 14) return '';
  const d = picture.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h).data;
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < d.length; i += 4) (d[i] < lo && (lo = d[i]), d[i] > hi && (hi = d[i]));
  if (hi - lo < 60) return '';
  const dark = (px, py) => d[(py * w + px) * 4] < (lo + hi) / 2;
  // tight box around the character
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) if (dark(px, py)) (x0 = Math.min(x0, px)), (x1 = Math.max(x1, px)), (y0 = Math.min(y0, py)), (y1 = Math.max(y1, py));
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  if (cw < 5 || ch < 12) return '';
  const bars = [];
  for (let py = y0; py <= y0 + ch * 0.52; py++) {
    // the longest dark run of this row
    let run = 0;
    let best = 0;
    for (let px = x0; px <= x1; px++) (run = dark(px, py) ? run + 1 : 0), (best = Math.max(best, run));
    const at = (py - y0) / ch;
    if (best / cw < 0.74) continue;
    const last = bars.at(-1);
    if (last && at - last.end < 1.6 / ch) last.end = at;
    else bars.push({ start: at, end: at });
  }
  if (bars.length >= 2 && bars[0].start < 0.12 && bars[1].start < 0.42 && bars[1].start - bars[0].end > 0.03) return 'rupee';
  return bars.length <= 1 ? 'digit' : '';
}

/**
 * Reads a payment screenshot. `second` (optional) is a promise of the text another reader found in the same picture;
 * `onFirst` gets the result of this reader at once, before the second one has answered.
 * The local reader tries again on each small area by itself when something is missing: that finds text on coloured headers.
 */
export async function readPayment(canvas, info, second = null, onFirst = null) {
  const { joinReads, parsePayment } = await import('./payread.js');
  const passes = [];
  const pass = async (opts) => {
    const r = await readText(canvas, opts);
    passes.push({ ...r, read: parsePayment(r.text, info) });
  };
  await pass({});
  if (passes[0].read.missing.length || !passes[0].read.amountSure) await pass({ local: true });
  // look at the picture itself: is there a ₹ or a digit in front of the big number?
  for (const p of passes) {
    for (const x of p.read.found.places) {
      const said = (w) => w.text.replace(/\s/g, '');
      const bare = p.words.find((w) => said(w) === x.raw) || p.words.find((w) => said(w).startsWith(x.raw.slice(0, 5)));
      const word = bare || p.words.find((w) => said(w).endsWith(x.raw));
      if (!word) continue;
      x.box = word;
      if (x.signed) continue;
      const look = firstSign(p.picture, word.first);
      if (bare) x.look = look;
      else if (look === 'rupee') x.signed = true; // another sign was read, but the picture shows ₹
    }
  }
  const reads = passes.map((p) => p.read);
  const result = (list, extra = '') => {
    const out = joinReads(list);
    delete out.found;
    // the part of the picture with the amount, shown beside the field
    const at = passes.flatMap((p) => p.read.found.places).filter((x) => x.box && (!out.amount || x.value === out.amount || x.alt === out.amount || x.look === 'rupee')).sort((a, b) => (b.kind === 'big') - (a.kind === 'big'))[0]?.box;
    if (at) out.amountBox = { x: at.x0, y: at.y0, w: at.x1 - at.x0, h: at.y1 - at.y0 };
    return { ...out, readers: extra ? 2 : 1, text: [...passes.map((p) => p.text), extra].filter(Boolean).join('\n---\n') };
  };
  const first = result(reads);
  if (!second) return first;
  onFirst?.(first);
  const other = await Promise.resolve(second).catch(() => null);
  return other?.text ? result([...reads, parsePayment(other.text, info)], other.text) : first;
}
