import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('repository-root and Worker configurations target the same resources', () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const root = read('../../wrangler.jsonc');
  const worker = read('../wrangler.jsonc');
  assert.equal(root.main, 'cloudflare/' + worker.main);
  assert.equal(root.assets.directory, './cloudflare/assets');
  assert.equal(root.d1_databases[0].migrations_dir, 'cloudflare/migrations');
  assert.deepEqual(root.previews, {});
  assert.deepEqual(worker.previews, {});
  const normalized = structuredClone(root);
  normalized.main = worker.main;
  normalized.assets.directory = worker.assets.directory;
  normalized.d1_databases[0].migrations_dir = worker.d1_databases[0].migrations_dir;
  delete worker.$schema;
  assert.deepEqual(normalized, worker);
});
