// Web UI server — zero dependencies, Node 20+ (node:http only).
//   GET /                  the single-page UI
//   GET /api/memo?input=SOL[&mode=auto|live|fixture][&format=json|html]
//   GET /api/health        { ok, hasKey, mode }
// Run:  node server.mjs            (PORT env or 3000)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildMemo, makeClients } from './src/memo.mjs';
import { renderHtml } from './src/render.mjs';
import { loadDotEnv } from './src/dotenv.mjs';

// A `.env` in the repo root is read (shell env always wins); without it the
// key may come from the environment. Must run before makeClients.
await loadDotEnv();

const PORT = Number(process.env.PORT || 3000);
const root = path.dirname(fileURLToPath(import.meta.url));
const indexHtml = await readFile(path.join(root, 'public', 'index.html'), 'utf8');
const clients = makeClients(process.env.COINGECKO_API_KEY);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
      return;
    }
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        hasKey: Boolean(process.env.COINGECKO_API_KEY),
        mode: process.env.COINGECKO_API_KEY ? 'live-capable' : 'demo (no key)',
        version: '1.0.0',
      }));
      return;
    }
    if (url.pathname === '/api/memo') {
      const input = (url.searchParams.get('input') || '').trim();
      const mode = url.searchParams.get('mode') || 'auto';
      const format = url.searchParams.get('format') || 'json';
      if (!input) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing ?input=<ticker-or-address>' }));
        return;
      }
      const memo = await buildMemo(input, { mode, clients });
      if (format === 'html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderHtml(memo));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(memo, null, 2));
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => {
  console.log(`Sourced Memo running at http://localhost:${PORT}`);
  console.log(`Coingecko API key: ${process.env.COINGECKO_API_KEY ? 'set (live onchain data)' : 'not set (demo data for holders; live prices/pools)'}`);
});
