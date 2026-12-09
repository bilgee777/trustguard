// Copies everything text recognition needs into public/ocr, so it is served from this site's own origin.
//
// tesseract.js downloads its worker, WebAssembly core and language data from a public CDN unless told otherwise.
// That would send requests to a third party on every first use and break the Content-Security-Policy
// (connect-src 'self'), so the files are bundled with the app instead. They come from npm packages, so versions
// are pinned by package-lock.json and nothing binary is committed. public/ocr is git-ignored.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modules = join(root, 'node_modules');
const out = join(root, 'public', 'ocr');

// The browser picks one core variant at runtime depending on WebAssembly features (SIMD, relaxed SIMD).
const files = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
  ['@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz', 'lang/tur.traineddata.gz'],
];

let copied = 0;
for (const [from, to] of files) {
  const source = join(modules, from);
  const target = join(out, to);
  if (!existsSync(source)) {
    console.error(`Missing ${from}. Run \`npm ci\` in web/ first.`);
    process.exit(1);
  }
  if (existsSync(target) && statSync(target).size === statSync(source).size) continue;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  copied += 1;
}
console.log(copied === 0 ? 'OCR assets are up to date.' : `Copied ${copied} OCR asset file(s) to public/ocr.`);
