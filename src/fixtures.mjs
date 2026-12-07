// Fixture data — recorded live snapshots for the demo tokens, used when the
// app runs without a Coingecko API key (fixture mode, or per-section fallback
// in auto mode). Fixtures are recorded by scripts/record-fixtures.mjs from
// real API responses, including real holder distributions from the
// top_holders endpoint (recorded 2026-12-07). Holders are never samples: if
// live holders cannot be fetched, the recorder keeps the previously recorded
// holders instead of inventing any. Never put a real API key in a fixture file.
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'fixtures');

const cache = new Map();

export async function listFixtures() {
  const files = await readdir(dir).catch(() => []);
  return files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
}

export async function loadFixture(input) {
  const needle = String(input).trim().toLowerCase();
  for (const key of await listFixtures()) {
    if (!cache.has(key)) {
      try {
        cache.set(key, JSON.parse(await readFile(path.join(dir, `${key}.json`), 'utf8')));
      } catch {
        cache.set(key, null);
      }
    }
    const fx = cache.get(key);
    if (!fx) continue;
    const aliases = (fx.aliases || [fx.key]).map((a) => String(a).toLowerCase());
    if (aliases.includes(needle) || fx.key.toLowerCase() === needle) return fx;
  }
  return null;
}
