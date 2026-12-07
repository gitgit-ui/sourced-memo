// Unit test for Coingecko host selection (src/clients.mjs).
// Run:  node scripts/test-host-selection.mjs
// No network, no API key: fetch is mocked. Exit 0 when every case passes.
//
// Background (verified live 2026-12-07): the hackathon Analyst key is a Pro
// key — /ping answers 200 on pro-api.coingecko.com and 400 error_code 10010
// on api.coingecko.com. A Demo key belongs on the public host instead.
// The client must therefore pick the host by key, retry once on the other
// host when the key is rejected (400/10010 or 401), then stick with
// whichever host answers — and never loop.
import { CoingeckoClient } from '../src/clients.mjs';

const PRO = 'https://pro-api.coingecko.com/api/v3';
const API = 'https://api.coingecko.com/api/v3';
const OK = { gecko_says: '(V3) To the Moon!' };

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function errWith(status, body) {
  const e = new Error(`HTTP ${status}`);
  e.status = status;
  if (body !== undefined) e.body = body;
  return e;
}

// behaviour: { pro: <mode>, api: <mode> }; mode is 'ok' or an error to throw.
// '400-10010' is Coingecko's wrong-host signal; '400-other' is a plain 400.
function makeMock(behaviour) {
  const calls = [];
  const fetchFn = async (url, { headers = {} } = {}) => {
    calls.push({ url, headers: { ...headers } });
    const host = url.startsWith(PRO) ? 'pro' : url.startsWith(API) ? 'api' : 'other';
    const mode = behaviour[host] ?? 'ok';
    if (mode === 'ok') return OK;
    if (mode === '401') throw errWith(401);
    if (mode === '400-10010') throw errWith(400, { status: { error_code: 10010, error_message: 'If you are using Pro API key, please change your root URL from api.coingecko.com to pro-api.coingecko.com' } });
    if (mode === '400-other') throw errWith(400, { status: { error_code: 10001 } });
    if (mode === '429') throw errWith(429);
    throw new Error(`unknown mock mode ${mode}`);
  };
  return { fetchFn, calls };
}

const KEY = 'CG-test-key';

// 1. No key → public host, no auth header, one call.
{
  const { fetchFn, calls } = makeMock({});
  const cg = new CoingeckoClient(null, fetchFn);
  const out = await cg.ping();
  check('1. no key → public host', calls.length === 1 && calls[0].url.startsWith(API + '/ping'), JSON.stringify(calls));
  check('1. no key → no auth header', Object.keys(calls[0].headers).length === 0, JSON.stringify(calls[0].headers));
  check('1. no key → returns body', out === OK);
}

// 2. Pro key, Pro host answers → Pro host + pro header, no retry; sticky.
{
  const { fetchFn, calls } = makeMock({});
  const cg = new CoingeckoClient(KEY, fetchFn);
  await cg.ping();
  await cg.ping();
  check('2. pro key → pro host', calls.every((c) => c.url.startsWith(PRO)), JSON.stringify(calls.map((c) => c.url)));
  check('2. pro key → pro header', calls.every((c) => c.headers['x-cg-pro-api-key'] === KEY), JSON.stringify(calls.map((c) => c.headers)));
  check('2. pro key → no retry', calls.length === 2, `${calls.length} calls`);
}

// 3. Demo key: Pro host 401s → retry on public host with demo header, then sticky.
{
  const { fetchFn, calls } = makeMock({ pro: '401', api: 'ok' });
  const cg = new CoingeckoClient(KEY, fetchFn);
  await cg.ping();
  await cg.ping();
  check('3. demo key → first attempt on pro host', calls[0].url.startsWith(PRO) && calls[0].headers['x-cg-pro-api-key'] === KEY, JSON.stringify(calls[0]));
  check('3. demo key → retry on public host with demo header', calls[1].url.startsWith(API) && calls[1].headers['x-cg-demo-api-key'] === KEY, JSON.stringify(calls[1]));
  check('3. demo key → settled on public host (no more pro attempts)', calls.length === 3 && calls[2].url.startsWith(API), `${calls.length} calls: ${calls.map((c) => c.url).join(' | ')}`);
}

// 4. Pro key sent to the public host (the old bug) → 400/10010 → pro host.
{
  const { fetchFn, calls } = makeMock({ pro: 'ok', api: '400-10010' });
  const cg = new CoingeckoClient(KEY, fetchFn);
  cg.base = API; // simulate the old behaviour: starting on the public host
  cg.keyHeader = 'x-cg-demo-api-key';
  await cg.ping();
  check('4. 400/10010 → switch to pro host with pro header', calls.length === 2 && calls[1].url.startsWith(PRO) && calls[1].headers['x-cg-pro-api-key'] === KEY, `${calls.length} calls: ${JSON.stringify(calls)}`);
}

// 5. Wrong key: 401 on both hosts → throws after exactly 2 calls (no loop).
{
  const { fetchFn, calls } = makeMock({ pro: '401', api: '401' });
  const cg = new CoingeckoClient(KEY, fetchFn);
  let threw = null;
  try { await cg.ping(); } catch (e) { threw = e; }
  check('5. wrong key → throws', threw?.status === 401, `threw: ${threw?.message}`);
  check('5. wrong key → exactly 2 attempts, no loop', calls.length === 2, `${calls.length} calls`);
}

// 6. Plain 400 (not 10010) → throws immediately, no host switch.
{
  const { fetchFn, calls } = makeMock({ pro: '400-other' });
  const cg = new CoingeckoClient(KEY, fetchFn);
  let threw = null;
  try { await cg.ping(); } catch (e) { threw = e; }
  check('6. plain 400 → throws, no switch', threw?.status === 400 && calls.length === 1, `threw: ${threw?.message}, ${calls.length} calls`);
}

// 7. 429 (rate limit) → throws, no host switch (not a host problem).
{
  const { fetchFn, calls } = makeMock({ pro: '429' });
  const cg = new CoingeckoClient(KEY, fetchFn);
  let threw = null;
  try { await cg.ping(); } catch (e) { threw = e; }
  check('7. 429 → throws, no switch', threw?.status === 429 && calls.length === 1, `threw: ${threw?.message}, ${calls.length} calls`);
}

console.log(failures === 0 ? '\nAll host-selection cases passed.' : `\n${failures} case(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
