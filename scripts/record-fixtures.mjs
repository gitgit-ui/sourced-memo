// Record live snapshots as fixture data for offline demo mode.
// Run:  node scripts/record-fixtures.mjs
// Writes data/fixtures/{sol,jup,fepe}.json from real API responses.
// Holder distributions are recorded live from the top_holders endpoint
// when COINGECKO_API_KEY is set (the key is a Pro key: the client uses the
// Pro host). Without a key, the previously recorded holders are kept as-is.
// Holders are NEVER invented: if no live holders can be fetched and no
// recorded holders exist, the script fails loudly instead of writing
// sample data.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMemo, makeClients } from '../src/memo.mjs';
import { sleep } from '../src/util.mjs';
import { loadDotEnv } from '../src/dotenv.mjs';

// A `.env` in the repo root is read (shell env always wins); without it the
// key may come from the environment. Must run before makeClients.
await loadDotEnv();

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'data', 'fixtures');
await mkdir(outDir, { recursive: true });

const TOKENS = [
  {
    key: 'sol',
    input: 'SOL',
    aliases: ['SOL', 'solana', 'So11111111111111111111111111111111111111112'],
  },
  {
    key: 'jup',
    input: 'JUP',
    aliases: ['JUP', 'jupiter', 'jupiter-exchange-solana', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'],
  },
  {
    key: 'fepe',
    input: '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump',
    aliases: ['FEPE', '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump'],
  },
];

const clients = makeClients(process.env.COINGECKO_API_KEY);

for (const t of TOKENS) {
  // Previously recorded holders (if any): the fallback when live holders
  // cannot be fetched. A stale sample must never be carried forward.
  let existing = null;
  try {
    existing = JSON.parse(await readFile(path.join(outDir, `${t.key}.json`), 'utf8'));
  } catch { /* no previous fixture yet */ }
  const keptHolders = existing?.holders && existing.holders.sample !== true
    ? existing.holders
    : null;

  // Retry until every section is live. Without a key, holders can never go
  // live (they fall back to the recorded fixture), so they are excluded
  // from the retry condition — but never from the output.
  const needLive = clients.hasKey
    ? ['snapshot', 'chart', 'liquidity', 'holders', 'security', 'comparables']
    : ['snapshot', 'chart', 'liquidity', 'security', 'comparables'];
  let memo = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    console.log(`Recording ${t.key} (${t.input}) — attempt ${attempt} ...`);
    memo = await buildMemo(t.input, { mode: 'auto', clients });
    const notLive = needLive.filter((k) => memo.sections[k]?.source !== 'live');
    if (!notLive.length) break;
    console.log(`  sections not live yet: ${notLive.join(', ')} — waiting 20s before retry`);
    if (attempt < 4) await sleep(20000);
  }

  // If any non-holder section never went live, FAIL LOUDLY instead of
  // re-baking stale sections under a fresh recordedAt — a stale fixture
  // presented as fresh would mislead the demo and the judges.
  const notLive = needLive.filter((k) => memo.sections[k]?.source !== 'live');
  if (notLive.length) {
    throw new Error(
      `Recording ${t.key} failed: sections never went live: ${notLive.join(', ')} — ` +
      `not writing stale sections under a fresh timestamp.`,
    );
  }

  // Holders: live first, previously recorded holders second. If neither
  // exists, fail instead of inventing a distribution.
  const liveHolders = memo.sections.holders.source === 'live'
    ? memo.sections.holders.data
    : null;
  const holders = liveHolders || keptHolders;
  if (!holders) {
    throw new Error(
      `No holder data for ${t.key}: holders are never invented — ` +
      `re-run with COINGECKO_API_KEY set so they can be recorded live.`,
    );
  }
  const note = liveHolders
    ? `Recorded live snapshot for offline demo mode. Holder distribution recorded live from the Coingecko API (top_holders endpoint) on ${new Date().toISOString().slice(0, 10)}.`
    : (existing?.note || 'Recorded live snapshot for offline demo mode.');

  const fx = {
    key: t.key,
    aliases: t.aliases,
    recordedAt: new Date().toISOString(),
    note,
    resolved: memo.resolved,
    snapshot: memo.sections.snapshot.data,
    chart: memo.sections.chart.data,
    liquidity: memo.sections.liquidity.data,
    holders,
    security: memo.sections.security.data,
    comparables: memo.sections.comparables.data,
  };
  const file = path.join(outDir, `${t.key}.json`);
  await writeFile(file, JSON.stringify(fx, null, 2) + '\n');
  console.log(`  wrote ${file}`);
  console.log(`  holders: ${liveHolders ? 'live (re-recorded)' : 'kept from previous fixture'}`);
  console.log(`  sections: ${Object.entries(memo.sections).map(([k, s]) => `${k}:${s.source}`).join(' ')}`);
}
console.log('Done.');
