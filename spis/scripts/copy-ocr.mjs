// Copies the offline OCR engine (tesseract.js worker + LSTM core + Polish data) into public/ocr: no CDN at runtime (NF-1).
import { cpSync, mkdirSync } from 'node:fs';
const out = 'public/ocr/';
mkdirSync(out, { recursive: true });
const files = {
  'node_modules/tesseract.js/dist/worker.min.js': 'worker.min.js',
  'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js': 'tesseract-core-lstm.wasm.js',
  'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js': 'tesseract-core-simd-lstm.wasm.js',
  'node_modules/@tesseract.js-data/pol/4.0.0_best_int/pol.traineddata.gz': 'pol.traineddata.gz',
};
for (const [from, to] of Object.entries(files)) cpSync(from, out + to);
