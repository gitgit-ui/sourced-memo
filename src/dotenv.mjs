// Minimal .env loader — zero dependencies.
// Reads `.env` in the repo root (the parent of this file's directory),
// parses KEY=VALUE lines (ignoring blanks and `#` comments, stripping a
// leading `export ` and surrounding quotes), and sets process.env entries
// ONLY when not already set (the shell always wins). Never logs values.
// A missing `.env` is a no-op — the key may come from the shell instead.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export async function loadDotEnv() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let text;
  try {
    text = await readFile(path.join(root, '.env'), 'utf8');
  } catch {
    return; // no .env — nothing to do
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const body = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eq = body.indexOf('=');
    if (eq <= 0) continue;
    const key = body.slice(0, eq).trim();
    let value = body.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (!value) continue; // empty value = unset (e.g. the placeholder line
    // in .env.example): skip it so a later non-empty line can fill the key
    if (key && !(key in process.env)) process.env[key] = value;
  }
}
