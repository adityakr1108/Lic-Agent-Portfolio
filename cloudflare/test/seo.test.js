import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readPublic = name => readFileSync(new URL('../../public/' + name, import.meta.url), 'utf8');
const origin = 'https://policymitra.adityakr1108.tech';

test('sitemap lists canonical public pages and robots advertises it', () => {
  const sitemap = readPublic('sitemap.xml'), robots = readPublic('robots.txt');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.deepEqual(urls, [origin + '/', origin + '/privacy', origin + '/terms']);
  assert.ok(sitemap.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'));
  assert.ok(robots.includes('Sitemap: ' + origin + '/sitemap.xml'));
  for (const [file, path] of [['index.html', '/'], ['privacy.html', '/privacy'], ['terms.html', '/terms']]) {
    assert.ok(readPublic(file).includes('rel="canonical" href="' + origin + path + '"'));
  }
});
