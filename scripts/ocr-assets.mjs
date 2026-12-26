// Copies the text-reading engine (Tesseract, Apache-2.0) into public/ocr, so payment screenshots and
// Aadhaar photos are read inside the browser. (A payment screenshot is also read by the company's own Google Drive.)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'public', 'ocr');
fs.mkdirSync(out, { recursive: true });
const from = (...p) => path.join(root, 'node_modules', ...p);
// tesseract.js brings its own version of the core: always take that one
const core = path.dirname(createRequire(from('tesseract.js', 'package.json')).resolve('tesseract.js-core/package.json'));
const files = [
  [from('tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  [path.join(core, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [path.join(core, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [path.join(core, 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  [from('@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), 'eng.traineddata.gz'],
];
for (const [src, name] of files) if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, name));
console.log(`ocr: ${fs.readdirSync(out).join(', ')}`);
