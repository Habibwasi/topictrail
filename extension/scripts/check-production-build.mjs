// BAC-32 R-20: the development-only test token must never reach a production build.
// Runs after `wxt build` (see package.json). Fails if the built files contain the
// test-token code's marker, the variable name, or the token value itself.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const outDir = process.argv[2] ?? '.output/chrome-mv3';
if (!existsSync(outDir)) {
  console.error(`check-production-build: ${outDir} does not exist; run wxt build first.`);
  process.exit(1);
}

// The same .env files WXT reads for a production Chrome build.
const env = {};
for (const file of ['.env', '.env.local', '.env.production', '.env.production.local', '.env.chrome', '.env.chrome.local']) {
  if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, 'utf-8')));
}
const token = (process.env.WXT_DEV_TEST_ID_TOKEN ?? env.WXT_DEV_TEST_ID_TOKEN ?? '').trim();

const forbidden = ['topictrail-dev-test-token', 'WXT_DEV_TEST_ID_TOKEN', ...(token ? [token] : [])];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const hits = [];
for (const file of files(outDir)) {
  const text = readFileSync(file, 'latin1');
  forbidden.forEach((needle, i) => {
    // Never print the token itself.
    if (text.includes(needle)) hits.push(`${file}: ${i === 2 ? 'the test token value' : needle}`);
  });
}

if (hits.length > 0) {
  console.error('check-production-build: development-only test token code found in the production build:');
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log(`check-production-build: ${outDir} contains no test-token code.`);
