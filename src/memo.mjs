// Memo builder — resolves an input (ticker or Solana address) to a token,
// gathers every section from the data layer, and writes findings + verdict.
// Every number in the memo is traceable: each section carries its source
// ('live' with the API named, 'fixture', or 'unavailable').
// Modes: 'auto' (live first, fixture fallback per section), 'live' (no
// fixtures — a failed live fetch fails the memo), 'fixture' (offline only).
import { CoingeckoClient, GeckoTerminalClient, SolanaRpcClient } from './clients.mjs';
import { loadFixture } from './fixtures.mjs';
import { isSolanaAddress } from './util.mjs';

const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';

export function makeClients(apiKey) {
  return {
    cg: new CoingeckoClient(apiKey),
    gt: new GeckoTerminalClient(),
    rpc: new SolanaRpcClient(),
    hasKey: Boolean(apiKey),
  };
}

// ---------- normalizers (live API shapes -> memo shapes) ----------

function normalizeMarketsRow(r) {
  return {
    name: r.name,
    symbol: (r.symbol || '').toUpperCase(),
    priceUsd: r.current_price ?? null,
    change24h: r.price_change_percentage_24h ?? null,
    change7d: r.price_change_percentage_7d_in_currency ?? null,
    change30d: r.price_change_percentage_30d_in_currency ?? null,
    marketCapUsd: r.market_cap ?? null,
    fdvUsd: r.fully_diluted_valuation ?? null,
    volume24h: r.total_volume ?? null,
    circulatingSupply: r.circulating_supply ?? null,
    totalSupply: r.total_supply ?? null,
    marketCapRank: r.market_cap_rank ?? null,
    athUsd: r.ath ?? null,
    athChangePct: r.ath_change_percentage ?? null,
    lastUpdated: r.last_updated ?? null,
  };
}

function normalizeGtToken(attr) {
  return {
    name: attr.name,
    symbol: (attr.symbol || '').toUpperCase(),
    priceUsd: attr.price_usd != null ? Number(attr.price_usd) : null,
    change24h: null, // pool-level change is used instead
    change7d: null,
    change30d: null,
    marketCapUsd: attr.market_cap_usd != null ? Number(attr.market_cap_usd) : null,
    fdvUsd: attr.fdv_usd != null ? Number(attr.fdv_usd) : null,
    volume24h: attr.volume_usd?.h24 != null ? Number(attr.volume_usd.h24) : null,
    circulatingSupply: null,
    totalSupply: attr.normalized_total_supply != null ? Number(attr.normalized_total_supply) : null,
    marketCapRank: null,
    athUsd: null,
    athChangePct: null,
    lastUpdated: null,
  };
}

function normalizePool(p) {
  const a = p.attributes || {};
  const rel = p.relationships || {};
  const dexId = rel.dex?.data?.id || '';
  return {
    name: a.name || p.id || 'pool',
    dex: dexId.replace(/^solana_/, '') || '—',
    address: a.address || (p.id || '').replace(/^solana_/, ''),
    priceUsd: a.base_token_price_usd != null ? Number(a.base_token_price_usd) : null,
    liquidityUsd: a.reserve_in_usd != null ? Number(a.reserve_in_usd) : null,
    volume24h: a.volume_usd?.h24 != null ? Number(a.volume_usd.h24) : null,
    change24h: a.price_change_percentage?.h24 != null ? Number(a.price_change_percentage.h24) : null,
    txns24h: a.transactions?.h24
      ? (a.transactions.h24.buys || 0) + (a.transactions.h24.sells || 0)
      : null,
    fdvUsd: a.fdv_usd != null ? Number(a.fdv_usd) : null,
  };
}

function normalizeTopHolders(json) {
  // Coingecko onchain /top_holders (verified live 2026-12-07):
  // { data: { id, type: "top_holder", attributes: { last_updated_at,
  //   holders: [{ rank, address, label, amount, percentage, value }] } } }
  // amount/percentage arrive as strings. The older array shape
  // { data: [{ attributes: { address, amount, percentage } }] } is still
  // accepted as a fallback.
  const holders = json?.data?.attributes?.holders
    ?? (Array.isArray(json?.data) ? json.data : []);
  const rows = holders.map((h) => {
    const a = h.attributes || h;
    return {
      address: a.address || h.id || '—',
      amount: a.amount != null ? Number(a.amount) : null,
      sharePct: a.percentage != null ? Number(a.percentage) : null,
      label: a.label ?? null,
    };
  }).filter((r) => r.address !== '—');
  const top10 = rows.slice(0, 10).reduce((s, r) => s + (r.sharePct || 0), 0);
  return { top: rows.slice(0, 10), top10SharePct: rows.length ? top10 : null, sample: false };
}

// ---------- resolution ----------

async function resolveInput(input, clients) {
  const q = String(input).trim();
  if (isSolanaAddress(q)) {
    // A bad address must fail with a clean "not found", never with the raw
    // API URL from the fetch error (GeckoTerminal answers 404 for it).
    let gt;
    try {
      gt = await clients.gt.token(q);
    } catch (e) {
      if (e.status === 404) throw new Error(`Token not found for address ${q}`);
      throw e;
    }
    const attr = gt?.data?.attributes;
    if (!attr) throw new Error(`Token not found for address ${q}`);
    const resolved = {
      name: attr.name,
      symbol: (attr.symbol || '').toUpperCase(),
      address: q,
      coingeckoId: null,
    };
    // Try to link it to a Coingecko coin id for markets/chart/comparables.
    try {
      const s = await clients.cg.search(resolved.symbol);
      const cands = (s.coins || []).filter(
        (c) => (c.symbol || '').toUpperCase() === resolved.symbol,
      );
      for (const c of cands) {
        try {
          const detail = await clients.cg.coin(c.id);
          if (detail?.platforms?.solana === q) {
            resolved.coingeckoId = c.id;
            break;
          }
        } catch { /* keep looking */ }
      }
    } catch { /* address-only token: fine, GeckoTerminal covers it */ }
    return resolved;
  }

  const s = await clients.cg.search(q);
  const coins = s.coins || [];
  if (!coins.length) throw new Error(`Token not found for "${q}"`);
  // Prefer an exact id match, else the best-ranked symbol match.
  let pick = coins.find((c) => c.id.toLowerCase() === q.toLowerCase());
  if (!pick) {
    const bySymbol = coins.filter((c) => (c.symbol || '').toUpperCase() === q.toUpperCase());
    const pool = bySymbol.length ? bySymbol : coins;
    pool.sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9));
    pick = pool[0];
  }
  const detail = await clients.cg.coin(pick.id).catch(() => null);
  return {
    name: pick.name,
    symbol: (pick.symbol || '').toUpperCase(),
    address: detail?.platforms?.solana || (pick.id === 'solana' ? WRAPPED_SOL : null),
    coingeckoId: pick.id,
  };
}

// ---------- section fetchers (live) ----------

async function fetchSnapshot(resolved, clients) {
  if (resolved.coingeckoId) {
    const rows = await clients.cg.markets([resolved.coingeckoId]);
    if (!rows?.length) throw new Error('No market row returned');
    return normalizeMarketsRow(rows[0]);
  }
  const gt = await clients.gt.token(resolved.address);
  const attr = gt?.data?.attributes;
  if (!attr) throw new Error('No token data returned');
  const snap = normalizeGtToken(attr);
  snap.name = resolved.name;
  snap.symbol = resolved.symbol;
  return snap;
}

async function fetchChart(resolved, clients, pools) {
  if (resolved.coingeckoId) {
    const c = await clients.cg.marketChart(resolved.coingeckoId, 30);
    const points = (c.prices || []).map(([ts, p]) => [ts, p]);
    if (points.length < 2) throw new Error('Not enough chart points');
    points.sort((a, b) => a[0] - b[0]);
    return { points, label: '30-day daily closes (Coingecko)' };
  }
  const pool = pools?.[0];
  if (!pool?.address) throw new Error('No pool to chart from');
  const o = await clients.gt.poolOhlcv(pool.address, { limit: 30 });
  const list = o?.data?.attributes?.ohlcv_list || [];
  const points = list.map(([ts, , , , close]) => [ts * 1000, close]).filter(([, p]) => p > 0);
  if (points.length < 2) throw new Error('Not enough chart points');
  points.sort((a, b) => a[0] - b[0]);
  return { points, label: `Daily closes, top pool (GeckoTerminal) — ${points.length} days of history` };
}

async function fetchLiquidity(resolved, clients) {
  let json;
  if (clients.hasKey) {
    json = await clients.cg.onchainPools(resolved.address);
  } else {
    json = await clients.gt.tokenPools(resolved.address);
  }
  const all = json?.data || [];
  // Pools are listed by total reserve regardless of which side the token is
  // on. Keep pools where our token is the BASE token (e.g. SOL/USDC, not
  // XMR/SOL for a SOL memo); fall back to all pools if none qualify.
  const baseId = `solana_${resolved.address}`;
  const mine = all.filter((p) => p.relationships?.base_token?.data?.id === baseId);
  const pools = (mine.length ? mine : all).slice(0, 3).map(normalizePool);
  if (!pools.length) throw new Error('No pools returned');
  const totalLiquidityUsd = pools.reduce((s, p) => s + (p.liquidityUsd || 0), 0);
  return { pools, totalLiquidityUsd };
}

async function fetchHolders(resolved, clients) {
  if (!clients.hasKey) throw new Error('Holder data needs a Coingecko API key');
  const json = await clients.cg.onchainTopHolders(resolved.address);
  return normalizeTopHolders(json);
}

async function fetchSecurity(resolved, clients) {
  const info = await clients.rpc.getMintInfo(resolved.address);
  if (!info) throw new Error('Solana RPC did not return mint data');
  return info;
}

// Symbols that are not comparable assets: stablecoins and tokenized funds.
// Comparables should be traded volatile tokens, not pegged instruments.
const NOT_COMPARABLE = new Set([
  'USDC', 'USDT', 'USDS', 'DAI', 'FDUSD', 'TUSD', 'USDE', 'USD1', 'USDP',
  'GUSD', 'PYUSD', 'EURC', 'USDD', 'FRAX', 'LUSD', 'MIM', 'USDY', 'USTB',
  'JAAA', 'BUIDL', 'OUSG', 'BENJI', 'TBILL', 'USTB',
  // More pegged dollars that slip past the name check.
  'USDG', 'USD0', 'USDB', 'SUSD', 'OUSD', 'USDN', 'XUSD', 'MUSD', 'DOLA',
  'EUSD', 'GHO',
]);
// Same idea by name — catches pegged/yield wrappers whose symbol is not
// on the list (e.g. syrupUSDC, tokenized treasury funds). DOLLAR catches
// "Global Dollar" (USDG); GOLD catches gold-backed tokens (PAXG, XAUt).
const NOT_COMPARABLE_NAME = /USDC|USDT|US DOLLAR|\bDOLLAR\b|\bGOLD\b|TREASURY|FUND|T-BILL|TBILL|STABLECOIN/i;

// Wrapped tokens track another asset 1:1 — they are not comparable assets
// (WSOL, WBTC, CBBTC, ...). Junk-named rows (e.g. "TEST") are not real tokens.
const WRAPPED_SYMBOLS = new Set([
  'WSOL', 'WBTC', 'WETH', 'WBCH', 'CBBTC', 'CBETH', 'WSTETH', 'WBNB',
  'WMATIC', 'WAVAX', 'WFTM', 'WLTC', 'WDOGE', 'WBTT', 'WTRX', 'WNEAR',
]);
const WRAPPED_NAME = /\bWRAPPED\b/i;
const JUNK_SYMBOL = /^TEST$/i;

/** One comparability rule for both sources (category markets + trending pools). */
function isComparableAsset(symbol, name) {
  const sym = (symbol || '').toUpperCase();
  return (
    !NOT_COMPARABLE.has(sym) &&
    !WRAPPED_SYMBOLS.has(sym) &&
    !JUNK_SYMBOL.test(sym) &&
    !NOT_COMPARABLE_NAME.test(name || '') &&
    !WRAPPED_NAME.test(name || '')
  );
}

async function fetchComparables(resolved, clients, snapshot) {
  if (resolved.coingeckoId) {
    const rows = await clients.cg.marketsByCategory('solana-ecosystem', 60);
    const self = rows.find((r) => r.id === resolved.coingeckoId);
    const target = snapshot?.marketCapUsd || self?.market_cap || null;
    const others = rows.filter(
      (r) =>
        r.id !== resolved.coingeckoId &&
        r.market_cap &&
        (r.total_volume || 0) >= 100000 && // skip dead / untraded rows
        isComparableAsset(r.symbol, r.name),
    );
    others.sort((a, b) => {
      const da = target ? Math.abs(Math.log(a.market_cap / target)) : 0;
      const db = target ? Math.abs(Math.log(b.market_cap / target)) : 0;
      return da - db;
    });
    return others.slice(0, 3).map((r) => ({
      symbol: (r.symbol || '').toUpperCase(),
      name: r.name,
      priceUsd: r.current_price,
      marketCapUsd: r.market_cap,
      capKind: 'mcap',
      change24h: r.price_change_percentage_24h,
      change7d: r.price_change_percentage_7d_in_currency,
      volume24h: r.total_volume,
    }));
  }
  const t = await clients.gt.trendingPools();
  const targetFdv = snapshot?.fdvUsd || null;
  const cands = (t?.data || [])
    .map((p) => {
      const a = p.attributes || {};
      return {
        symbol: (a.name || '').split(' / ')[0],
        name: a.name || '',
        priceUsd: a.base_token_price_usd != null ? Number(a.base_token_price_usd) : null,
        marketCapUsd: null,
        capKind: 'fdv', // unlisted tokens have no market cap; FDV is shown instead
        fdvUsd: a.fdv_usd != null ? Number(a.fdv_usd) : null,
        change24h: a.price_change_percentage?.h24 != null ? Number(a.price_change_percentage.h24) : null,
        volume24h: a.volume_usd?.h24 != null ? Number(a.volume_usd.h24) : null,
      };
    })
    .filter((c) => c.symbol && c.symbol !== resolved.symbol && c.fdvUsd && isComparableAsset(c.symbol, c.name));
  cands.sort((a, b) => {
    const da = targetFdv ? Math.abs(Math.log(a.fdvUsd / targetFdv)) : 0;
    const db = targetFdv ? Math.abs(Math.log(b.fdvUsd / targetFdv)) : 0;
    return da - db;
  });
  return cands.slice(0, 3).map(({ fdvUsd, ...rest }) => ({ ...rest, marketCapUsd: fdvUsd }));
}

// ---------- findings + verdict ----------

function buildFindings(m) {
  const f = [];
  const s = m.sections.snapshot.data;
  const liq = m.sections.liquidity.data;
  const sec = m.sections.security.data;
  const hol = m.sections.holders.data;

  if (s) {
    if (s.change30d != null && s.change30d < -50) {
      f.push({ level: 'watch', text: `Price is down ${Math.abs(s.change30d).toFixed(1)}% over 30 days — a steep drawdown, not a dip.` });
    } else if (s.change30d != null && s.change30d > 100) {
      f.push({ level: 'watch', text: `Price is up ${s.change30d.toFixed(0)}% over 30 days — strong momentum; check what drove it.` });
    }
    if (s.change24h != null && Math.abs(s.change24h) >= 20) {
      f.push({ level: 'watch', text: `24h move of ${s.change24h.toFixed(1)}% — volatile day; the 30-day picture matters more.` });
    }
    if (s.marketCapUsd && s.fdvUsd && s.fdvUsd / s.marketCapUsd > 2) {
      f.push({ level: 'watch', text: `Fully diluted valuation (${fmtUsdShort(s.fdvUsd)}) is ${(s.fdvUsd / s.marketCapUsd).toFixed(1)}x market cap (${fmtUsdShort(s.marketCapUsd)}) — most supply is not circulating yet.` });
    }
    if (s.athChangePct != null && s.athChangePct < -90) {
      f.push({ level: 'watch', text: `Still ${Math.abs(s.athChangePct).toFixed(0)}% below its all-time high of $${s.athUsd}.` });
    }
  }
  if (liq) {
    const total = liq.totalLiquidityUsd;
    if (total < 50000) {
      f.push({ level: 'risk', text: `Liquidity is very thin: ${fmtUsdShort(total)} across the top pools — large orders will move the price a lot.` });
    } else if (total < 500000) {
      f.push({ level: 'watch', text: `Liquidity is thin: ${fmtUsdShort(total)} across the top pools.` });
    }
    // Compare DEX volume (top pools) to DEX liquidity — total 24h volume
    // includes centralised-exchange flow, which would inflate the ratio for
    // tokens listed on CEXs. For DEX-only tokens the two are the same.
    const dexVol = (liq.pools || []).reduce((sum, p) => sum + (p.volume24h || 0), 0);
    if (dexVol && total > 0 && dexVol / total > 10) {
      f.push({ level: 'risk', text: `DEX 24h volume (${fmtUsdShort(dexVol)}) is ${(dexVol / total).toFixed(0)}x total liquidity — extreme churn; most of today's flow is short-term trading.` });
    } else if (dexVol && total > 0 && dexVol / total > 3) {
      f.push({ level: 'watch', text: `DEX 24h volume (${fmtUsdShort(dexVol)}) is ${(dexVol / total).toFixed(1)}x total liquidity — high turnover.` });
    }
  }
  if (sec) {
    if (sec.mintAuthority) {
      f.push({ level: 'risk', text: `Mint authority is still active (${sec.mintAuthority.slice(0, 8)}…) — new supply can be minted.` });
    } else {
      f.push({ level: 'ok', text: 'Mint authority is renounced — the supply cannot be inflated by the creator.' });
    }
    if (sec.freezeAuthority) {
      f.push({ level: 'risk', text: `Freeze authority is still active (${sec.freezeAuthority.slice(0, 8)}…) — token accounts can be frozen.` });
    } else {
      f.push({ level: 'ok', text: 'Freeze authority is renounced — holdings cannot be frozen by the creator.' });
    }
  }
  if (hol) {
    const share = hol.top10SharePct;
    if (share != null) {
      const prefix = hol.sample ? 'Sample holder data suggests ' : '';
      if (share > 50) {
        f.push({ level: 'risk', text: `${prefix}the top 10 holders control ${share.toFixed(1)}% of supply — highly concentrated.` });
      } else if (share > 30) {
        f.push({ level: 'watch', text: `${prefix}the top 10 holders control ${share.toFixed(1)}% of supply — moderately concentrated.` });
      } else {
        f.push({ level: 'ok', text: `${prefix}the top 10 holders control ${share.toFixed(1)}% of supply — reasonably distributed.` });
      }
    }
  }
  return f;
}

function fmtUsdShort(n) {
  if (n == null) return 'n/a';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  return `$${n.toFixed(2)}`;
}

function buildVerdict(m, findings) {
  const s = m.sections.snapshot.data;
  const risks = findings.filter((x) => x.level === 'risk');
  const watches = findings.filter((x) => x.level === 'watch');
  const tier = !s?.marketCapUsd
    ? 'an unlisted micro-cap token'
    : s.marketCapUsd >= 1e9
      ? 'a large-cap asset'
      : s.marketCapUsd >= 1e8
        ? 'a mid-cap asset'
        : s.marketCapUsd >= 1e7
          ? 'a small-cap asset'
          : 'a micro-cap asset';
  const name = m.resolved.name;
  let v = `${name} (${m.resolved.symbol}) is ${tier}`;
  if (s?.marketCapUsd) v += ` at ${fmtUsdShort(s.marketCapUsd)} market cap`;
  if (s?.change30d != null) v += `, ${s.change30d >= 0 ? 'up' : 'down'} ${Math.abs(s.change30d).toFixed(1)}% over 30 days`;
  v += '. ';
  if (risks.length) {
    v += `Main risks: ${risks.map((r) => r.text.replace(/\.$/, '')).join('; ')}. `;
  } else if (watches.length) {
    v += `Worth watching: ${watches.map((r) => r.text.replace(/\.$/, '')).join('; ')}. `;
  } else {
    v += 'No major red flags in the data checked. ';
  }
  const gaps = Object.entries(m.sections)
    .filter(([, sec]) => sec.source === 'unavailable')
    .map(([k]) => k);
  if (gaps.length) v += `Gaps: ${gaps.join(', ')} could not be verified from the available data. `;
  v += 'This memo is due diligence, not investment advice.';
  return v;
}

// ---------- main builder ----------

export async function buildMemo(input, { mode = 'auto', clients = null } = {}) {
  if (!['auto', 'live', 'fixture'].includes(mode)) {
    throw new Error(`Unknown mode "${mode}" (use auto, live or fixture)`);
  }
  const cl = clients || makeClients(process.env.COINGECKO_API_KEY);

  let fixture = null;
  if (mode !== 'live') fixture = await loadFixture(input);

  if (mode === 'fixture') {
    if (!fixture) throw new Error(`No fixture for "${input}" (available: sol, jup, fepe)`);
    return memoFromFixture(input, fixture);
  }

  // Resolve live first (resolution itself needs the APIs, except fixture mode).
  const resolved = await resolveInput(input, cl);
  const sections = {};
  let anyFixture = false;

  async function section(name, liveFn, fixtureData) {
    try {
      const data = await liveFn();
      sections[name] = { source: 'live', data };
    } catch (e) {
      if (mode === 'live') throw new Error(`Section "${name}" failed live: ${e.message}`);
      if (fixtureData !== undefined && fixtureData !== null) {
        sections[name] = { source: 'fixture', data: fixtureData };
        anyFixture = true;
      } else {
        sections[name] = { source: 'unavailable', data: null, note: e.message };
      }
    }
  }

  const fx = fixture || {};
  await section('snapshot', () => fetchSnapshot(resolved, cl), fx.snapshot);
  // Liquidity is needed by the chart fallback (top pool), so fetch it before chart.
  await section('liquidity', () => fetchLiquidity(resolved, cl), fx.liquidity);
  // Unlisted tokens have no Coingecko 24h change; the top pool's 24h
  // change is the best available proxy for the token's own move.
  if (sections.snapshot.data && sections.snapshot.data.change24h == null) {
    const top = sections.liquidity.data?.pools?.[0];
    if (top?.change24h != null) sections.snapshot.data.change24h = top.change24h;
  }
  await section(
    'chart',
    () => fetchChart(resolved, cl, sections.liquidity.data?.pools),
    fx.chart,
  );
  await section('holders', () => fetchHolders(resolved, cl), fx.holders);
  await section('security', () => fetchSecurity(resolved, cl), fx.security);
  await section(
    'comparables',
    () => fetchComparables(resolved, cl, sections.snapshot.data),
    fx.comparables,
  );

  const memo = {
    input: String(input),
    resolved,
    generatedAt: new Date().toISOString(),
    mode: anyFixture ? 'mixed' : 'live',
    sections,
    findings: [],
    verdict: '',
    sourcesUsed: ['Coingecko API', 'GeckoTerminal (Coingecko onchain)', 'Solana RPC'],
  };
  memo.findings = buildFindings(memo);
  memo.verdict = buildVerdict(memo, memo.findings);
  return memo;
}

function memoFromFixture(input, fx) {
  const recordedDate = (fx.recordedAt || '').slice(0, 10) || 'unknown date';
  const memo = {
    input: String(input),
    resolved: fx.resolved,
    generatedAt: fx.recordedAt,
    mode: 'fixture',
    sections: {
      snapshot: { source: 'fixture', data: fx.snapshot },
      chart: { source: 'fixture', data: fx.chart },
      liquidity: { source: 'fixture', data: fx.liquidity },
      holders: { source: 'fixture', data: fx.holders },
      security: { source: 'fixture', data: fx.security },
      comparables: { source: 'fixture', data: fx.comparables },
    },
    findings: [],
    verdict: '',
    sourcesUsed: [`Coingecko API data recorded ${recordedDate} (fixture)`],
  };
  memo.findings = buildFindings(memo);
  memo.verdict = buildVerdict(memo, memo.findings);
  return memo;
}
