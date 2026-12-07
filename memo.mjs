#!/usr/bin/env node
// CLI: node memo.mjs <ticker-or-address> [--json] [--mode live|fixture|auto]
// Prints the sourced due-diligence memo as plain text (or JSON with --json).
import { buildMemo, makeClients } from './src/memo.mjs';
import { renderText } from './src/render.mjs';
import { loadDotEnv } from './src/dotenv.mjs';

// A `.env` in the repo root is read (shell env always wins); without it the
// key may come from the environment. Must run before makeClients.
await loadDotEnv();

function usage() {
  console.log(`Sourced Memo — token due diligence (Coingecko data)

Usage:
  node memo.mjs <ticker-or-address> [--json] [--mode live|fixture|auto]

  <ticker-or-address>   e.g. SOL, JUP, or a Solana token address
  --json                 print the memo as JSON instead of text
  --mode auto            live data first, recorded demo data as fallback (default)
  --mode live            live data only; fails if any section cannot go live
  --mode fixture         recorded demo data only; works fully offline

Environment:
  COINGECKO_API_KEY      free hackathon Analyst key (see README.md).
                         Without it, public Coingecko endpoints and
                         GeckoTerminal stay live; onchain holders use
                         recorded demo data.

Examples:
  node memo.mjs SOL
  node memo.mjs JUP --json
  node memo.mjs 5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump --mode fixture`);
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h') || args.length === 0) {
  usage();
  process.exit(args.length === 0 ? 1 : 0);
}

const input = args.find((a) => !a.startsWith('--'));
const asJson = args.includes('--json');
// Accept both --mode=fixture and --mode fixture.
let mode = 'auto';
const modeEq = args.find((a) => a.startsWith('--mode='));
if (modeEq) {
  mode = modeEq.split('=')[1];
} else {
  const i = args.indexOf('--mode');
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) mode = args[i + 1];
}

try {
  const clients = makeClients(process.env.COINGECKO_API_KEY);
  const memo = await buildMemo(input, { mode, clients });
  if (asJson) {
    console.log(JSON.stringify(memo, null, 2));
  } else {
    console.log(renderText(memo));
  }
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
