import { mkdir, copyFile } from 'node:fs/promises';
const assets = new URL('./assets/', import.meta.url);
await mkdir(assets, { recursive: true });
for (const name of ['index.html', 'workspace.html', 'landing.css', 'app.js', 'scanner.js', 'calculator.js', 'premium-calculator.js', 'premium-plan-rules.js', 'premium-tables.js', 'client-lookup.js', 'styles.css', 'theme.css', 'privacy.html', 'terms.html', 'robots.txt', 'sitemap.xml', 'brand-mark.svg']) {
  await copyFile(new URL('../public/' + name, import.meta.url), new URL(name, assets));
}
await copyFile(new URL('./public/_headers', import.meta.url), new URL('_headers', assets));
const ocr = new URL('ocr-assets/', assets);
await mkdir(ocr, { recursive: true });
for (const [source, name] of [
  ['tesseract.js/dist/tesseract.min.js', 'tesseract.min.js'],
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
  ['tesseract.js/dist/tesseract.min.js.LICENSE.txt', 'tesseract.LICENSE.txt'],
  ['tesseract.js-core/LICENSE', 'core.LICENSE.txt']
]) await copyFile(new URL('node_modules/' + source, import.meta.url), new URL(name, ocr));
