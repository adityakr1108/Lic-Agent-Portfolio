import { readFile } from 'node:fs/promises';
const config = await readFile(new URL('./wrangler.jsonc', import.meta.url), 'utf8');
const id = config.match(/"database_id"\s*:\s*"([^"]+)"/)?.[1];
if (!id || id === '00000000-0000-0000-0000-000000000000' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
  console.error('Set the real Cloudflare D1 database_id in wrangler.jsonc before deploying.');
  process.exitCode = 1;
}
