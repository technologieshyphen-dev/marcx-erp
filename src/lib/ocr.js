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
      .map((x) => ({ text: x.text, conf: x.confidence, x0: x.bbox.x0 / scale, y0: x.bbox.y0 / scale, x1: x.bbox.x1 / scale, y1: x.bbox.y1 / scale }));
    return { text: data.text || '', words };
  });
}

/** Reads a payment screenshot. A second try looks at each small area by itself: it finds text on coloured headers. */
export async function readPayment(canvas, info) {
  const { mergeReads, parsePayment } = await import('./payread.js');
  const first = await readText(canvas);
  let out = parsePayment(first.text, info);
  let text = first.text;
  if (out.missing.length || !out.amountSure) {
    const second = await readText(canvas, { local: true });
    text += `\n---\n${second.text}`;
    out = mergeReads(out, parsePayment(second.text, info));
  }
  return { ...out, text };
}
