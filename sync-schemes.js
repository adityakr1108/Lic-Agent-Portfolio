import { syncCatalog } from './catalog.js';
let last = -1;
try {
  const result = await syncCatalog(({ done, total }) => {
    const bucket = Math.floor(done / 25);
    if (bucket !== last || done === total) { console.log(`Policy details ${done}/${total}`); last = bucket; }
  });
  console.log(`Saved ${result.records.length} policy versions. ${result.warnings.length} detail warnings.`);
} catch (error) {
  console.error('Catalog sync failed:', error.message);
  process.exitCode = 1;
}
