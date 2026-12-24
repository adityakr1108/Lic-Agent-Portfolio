import { mkdir, copyFile } from 'node:fs/promises';
const assets = new URL('./assets/', import.meta.url);
await mkdir(assets, { recursive: true });
for (const name of ['index.html', 'app.js', 'styles.css', 'privacy.html']) {
  await copyFile(new URL('../public/' + name, import.meta.url), new URL(name, assets));
}
await copyFile(new URL('./public/_headers', import.meta.url), new URL('_headers', assets));
