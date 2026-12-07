// Shared helpers: formatting, fetch with timeout/retries, input checks.
// Zero dependencies — Node 20+ only.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fetch JSON with a timeout. Retries on HTTP 429 with backoff (the free
 *  Coingecko tier is strict: ~10-30 calls/min without a key).
 *  Throws an Error with `.status` set on HTTP errors. */
export async function fetchJSON(url, { timeoutMs = 15000, headers = {} } = {}) {
  const waits = [3000, 10000, 25000]; // waits between 429 retries
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (res.status === 429 && attempt < waits.length) {
        await sleep(waits[attempt]);
        continue;
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        // Keep the error payload when there is one: Coingecko signals a
        // wrong-host key with HTTP 400 + { error_code: 10010 }, and callers
        // need the code to tell that apart from a plain bad request.
        try {
          const text = await res.text();
          try { err.body = JSON.parse(text); } catch { err.bodyText = text; }
        } catch { /* body unreadable; status alone is enough */ }
        throw err;
      }
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError') {
        const err = new Error(`Timeout after ${timeoutMs}ms for ${url}`);
        err.status = 0;
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(t);
    }
  }
  throw new Error(`Failed to fetch ${url}`);
}

export function isSolanaAddress(s) {
  return typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
}

const trim = (s) => (typeof s === 'string' ? s.trim() : s);

/** Compact USD formatting: $36.52B, $705.29M, $16.32K, $0.2125, $0.0000163. */
export function fmtUSD(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs > 0) return `${sign}$${abs.toPrecision(3)}`;
  return '$0';
}

/** Plain number with thousands separators (supply, holders). */
export function fmtInt(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  return Math.round(n).toLocaleString('en-US');
}

export function fmtPct(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

/** Signed change with an arrow for quick scanning. */
export function fmtChange(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 'n/a';
  const arrow = n > 0 ? '▲' : n < 0 ? '▼' : '–';
  return `${arrow} ${fmtPct(n)}`;
}

export function fmtDate(ts) {
  if (!ts) return 'n/a';
  return new Date(ts).toISOString().slice(0, 10);
}

export function fmtDateTime(ts) {
  if (!ts) return 'n/a';
  return new Date(ts).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

/** Tiny ASCII sparkline from an array of numbers. */
export function sparkline(values, width = 40) {
  if (!values || values.length < 2) return '';
  const blocks = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = Math.max(1, Math.floor(values.length / width));
  const sampled = values.filter((_, i) => i % step === 0).slice(0, width);
  return sampled
    .map((v) => {
      const r = max === min ? 0.5 : (v - min) / (max - min);
      return blocks[Math.min(7, Math.max(0, Math.floor(r * 8)))];
    })
    .join('');
}

export function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export { trim };
