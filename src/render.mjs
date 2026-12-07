// Renderers — one memo object in, text (CLI) or an HTML fragment (web UI) out.
// Both renderers show the same numbers and the same per-section source tags,
// so the memo a judge reads on the web is the memo the CLI prints.
import { fmtUSD, fmtPct, fmtChange, fmtInt, fmtDate, fmtDateTime, sparkline, escHtml } from './util.mjs';

const SOURCE_LABEL = {
  live: 'LIVE',
  fixture: 'DEMO DATA',
  unavailable: 'UNAVAILABLE',
};

function sectionTitle(n, label, source) {
  return `${n}. ${label} [${SOURCE_LABEL[source] || source}]`;
}

// ---------- SVG price chart (no external libs) ----------

export function chartSvg(points, { w = 600, h = 180 } = {}) {
  if (!points || points.length < 2) return '';
  const padL = 8, padR = 8, padT = 14, padB = 22;
  const vals = points.map(([, p]) => p);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const xs = points.map((_, i) => padL + (i * (w - padL - padR)) / (points.length - 1));
  const ys = vals.map((v) => padT + (1 - (v - min) / span) * (h - padT - padB));
  const line = xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
  const area = `${padL},${h - padB} ${line} ${w - padR},${h - padB}`;
  const first = points[0];
  const last = points[points.length - 1];
  const up = last[1] >= first[1];
  const color = up ? '#15803d' : '#b91c1c';
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="180" role="img" aria-label="Price chart, ${fmtDate(first[0])} to ${fmtDate(last[0])}">
  <polygon points="${area}" fill="${color}" fill-opacity="0.08"/>
  <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
  <text x="${padL}" y="12" font-size="11" fill="#666">High ${fmtUSD(max)}</text>
  <text x="${w - padR}" y="12" font-size="11" fill="#666" text-anchor="end">Low ${fmtUSD(min)}</text>
  <text x="${padL}" y="${h - 6}" font-size="11" fill="#666">${fmtDate(first[0])} · ${fmtUSD(first[1])}</text>
  <text x="${w - padR}" y="${h - 6}" font-size="11" fill="#666" text-anchor="end">${fmtDate(last[0])} · ${fmtUSD(last[1])}</text>
</svg>`;
}

// ---------- text (CLI) ----------

function textSectionSnapshot(m) {
  const s = m.sections.snapshot.data;
  if (!s) return '  No market data available.\n';
  const lines = [
    `  Price: ${fmtUSD(s.priceUsd)}   24h: ${fmtChange(s.change24h)}   7d: ${fmtChange(s.change7d)}   30d: ${fmtChange(s.change30d)}`,
    `  Market cap: ${fmtUSD(s.marketCapUsd)}${s.marketCapRank ? ` (rank #${s.marketCapRank})` : ''}   FDV: ${fmtUSD(s.fdvUsd)}`,
    `  24h volume: ${fmtUSD(s.volume24h)}`,
  ];
  if (s.circulatingSupply != null) {
    lines.push(`  Circulating: ${fmtInt(s.circulatingSupply)} / Total: ${fmtInt(s.totalSupply)} ${m.resolved.symbol}`);
  }
  if (s.athUsd != null) lines.push(`  All-time high: ${fmtUSD(s.athUsd)} (${fmtPct(s.athChangePct)})`);
  if (s.lastUpdated) lines.push(`  Last updated: ${fmtDateTime(s.lastUpdated)}`);
  return lines.join('\n') + '\n';
}

function textSectionChart(m) {
  const c = m.sections.chart.data;
  if (!c?.points?.length) return '  No chart data available.\n';
  const vals = c.points.map(([, p]) => p);
  const first = c.points[0];
  const last = c.points[c.points.length - 1];
  return [
    `  ${sparkline(vals, 48)}`,
    `  ${fmtDate(first[0])} ${fmtUSD(first[1])}  →  ${fmtDate(last[0])} ${fmtUSD(last[1])}   (low ${fmtUSD(Math.min(...vals))}, high ${fmtUSD(Math.max(...vals))})`,
    `  ${c.label || ''}`,
  ].join('\n') + '\n';
}

function textSectionLiquidity(m) {
  const l = m.sections.liquidity.data;
  if (!l?.pools?.length) return '  No pool data available.\n';
  const lines = [`  Total liquidity (top ${l.pools.length} pools): ${fmtUSD(l.totalLiquidityUsd)}`];
  for (const p of l.pools) {
    lines.push(`  - ${p.name} [${p.dex}]  liq ${fmtUSD(p.liquidityUsd)}  vol24 ${fmtUSD(p.volume24h)}  24h ${fmtChange(p.change24h)}${p.txns24h != null ? `  txns24 ${fmtInt(p.txns24h)}` : ''}`);
  }
  return lines.join('\n') + '\n';
}

function textSectionHolders(m) {
  const h = m.sections.holders.data;
  const sec = m.sections.holders;
  if (!h?.top?.length) return '  Holder data not available — connect a Coingecko API key for live top holders.\n';
  const lines = [];
  if (h.sample) lines.push('  NOTE: sample holder distribution (demo data) — connect a Coingecko API key for live holders.');
  if (h.top10SharePct != null) lines.push(`  Top 10 holders: ${h.top10SharePct.toFixed(1)}% of supply`);
  for (const r of h.top.slice(0, 5)) {
    const who = r.label || `${r.address.slice(0, 10)}…`;
    lines.push(`  - ${who}  ${r.sharePct != null ? r.sharePct.toFixed(2) + '%' : fmtInt(r.amount)}`);
  }
  if (sec.source === 'fixture' && !h.sample) lines.push('  (Recorded snapshot — values as of the recording date.)');
  return lines.join('\n') + '\n';
}

function textSectionSecurity(m) {
  const s = m.sections.security.data;
  if (!s) return '  Mint data not available — Solana RPC unreachable.\n';
  return [
    `  Mint authority: ${s.mintAuthority ? `ACTIVE (${s.mintAuthority.slice(0, 8)}…)` : 'renounced (none)'}`,
    `  Freeze authority: ${s.freezeAuthority ? `ACTIVE (${s.freezeAuthority.slice(0, 8)}…)` : 'renounced (none)'}`,
    s.supply != null ? `  Mint supply (onchain): ${fmtInt(s.supply)} (decimals: ${s.decimals})` : '',
  ].filter(Boolean).join('\n') + '\n';
}

function textSectionComparables(m) {
  const c = m.sections.comparables.data;
  if (!c?.length) return '  No comparables available.\n';
  const lines = c.map((r) => `  - ${r.symbol} ${r.name}  ${fmtUSD(r.priceUsd)}  ${r.capKind === 'fdv' ? 'fdv' : 'mcap'} ${fmtUSD(r.marketCapUsd)}  24h ${fmtChange(r.change24h)}  vol24 ${fmtUSD(r.volume24h)}`);
  return lines.join('\n') + '\n';
}

export function renderText(m) {
  const r = m.resolved;
  const out = [];
  out.push(`SOURCED MEMO — ${r.name} (${r.symbol})`);
  out.push(`Input: ${m.input}   |   Mode: ${m.mode.toUpperCase()}   |   Generated: ${fmtDateTime(m.generatedAt)}`);
  if (r.address) out.push(`Solana address: ${r.address}`);
  if (r.coingeckoId) out.push(`Coingecko: ${r.coingeckoId}`);
  out.push('');
  out.push(sectionTitle(1, 'IDENTITY & PRICE SNAPSHOT', m.sections.snapshot.source));
  out.push(textSectionSnapshot(m));
  out.push(sectionTitle(2, 'PRICE HISTORY (30 DAYS)', m.sections.chart.source));
  out.push(textSectionChart(m));
  out.push(sectionTitle(3, 'LIQUIDITY — TOP POOLS', m.sections.liquidity.source));
  out.push(textSectionLiquidity(m));
  out.push(sectionTitle(4, 'HOLDER CONCENTRATION', m.sections.holders.source));
  out.push(textSectionHolders(m));
  out.push(sectionTitle(5, 'SECURITY FLAGS', m.sections.security.source));
  out.push(textSectionSecurity(m));
  out.push(sectionTitle(6, 'COMPARABLES', m.sections.comparables.source));
  out.push(textSectionComparables(m));
  out.push('7. VERDICT');
  out.push(`  ${m.verdict}`);
  if (m.findings.length) {
    out.push('');
    out.push('  Findings:');
    for (const f of m.findings) {
      out.push(`  [${f.level.toUpperCase()}] ${f.text}`);
    }
  }
  out.push('');
  out.push(`Sources: ${m.sourcesUsed.join(' · ')}`);
  out.push('Every number above is traceable to its source. Missing data is stated, never invented.');
  out.push('Not financial advice.');
  return out.join('\n');
}

// ---------- HTML fragment (web UI) ----------

function badge(source) {
  const cls = source === 'live' ? 'live' : source === 'fixture' ? 'fixture' : 'unavail';
  return `<span class="badge ${cls}">${SOURCE_LABEL[source] || source}</span>`;
}

function card(n, label, section, inner, plain) {
  const sub = plain ? `<p class="card-sub">${escHtml(plain)}</p>` : '';
  return `<section class="card"><h2>${n}. ${escHtml(label)} ${badge(section.source)}</h2>${sub}${inner}</section>`;
}

// ---------- verdict-first summary (web UI only; CLI text is untouched) ----------

function verdictCard(m) {
  const risks = m.findings.filter((f) => f.level === 'risk').length;
  const watches = m.findings.filter((f) => f.level === 'watch').length;
  const level = risks ? 'risk' : watches ? 'watch' : 'ok';
  const label = risks ? 'RISK' : watches ? 'WATCH' : 'OK';
  // Plain-language one-liner derived from the findings levels — the same
  // information as the verdict paragraph, in words a beginner can read.
  const blurb = level === 'risk'
    ? 'Be careful — the data shows real red flags. Read the details below before deciding anything.'
    : level === 'watch'
      ? 'Worth a closer look — a few things need attention, but no major red flags.'
      : 'No major red flags in the data checked.';
  const findings = m.findings.map((f) => `<li class="${f.level}"><b>[${f.level.toUpperCase()}]</b> ${escHtml(f.text)}</li>`).join('');
  return `<section class="card verdict verdict-${level}" aria-label="Verdict: ${label}">
    <p class="verdict-kicker">Verdict — read this first, details below</p>
    <div class="verdict-top"><span class="verdict-chip verdict-chip-${level}">${label}</span><p class="verdict-blurb">${blurb}</p></div>
    <p class="verdict-text">${escHtml(m.verdict)}</p>
    ${findings ? `<ul class="findings">${findings}</ul>` : ''}
  </section>`;
}

function keyStats(m) {
  const s = m.sections.snapshot.data;
  const liq = m.sections.liquidity.data;
  const hol = m.sections.holders.data;
  const tile = (label, value, cls) => `<div class="stat"><span>${escHtml(label)}</span><b class="${cls || ''}">${value}</b></div>`;
  const changeCls = s && s.change24h != null ? (s.change24h >= 0 ? 'good' : 'bad') : '';
  const holderCls = hol && hol.top10SharePct != null
    ? (hol.top10SharePct > 50 ? 'bad' : hol.top10SharePct > 30 ? 'warn-text' : 'good') : '';
  return `<div class="stats" aria-label="Key numbers at a glance">
    ${tile('Price', s ? escHtml(fmtUSD(s.priceUsd)) : 'n/a')}
    ${tile('24h change', s && s.change24h != null ? escHtml(fmtChange(s.change24h)) : 'n/a', changeCls)}
    ${tile('Market cap', s ? escHtml(fmtUSD(s.marketCapUsd)) : 'n/a')}
    ${tile('Total liquidity', liq ? escHtml(fmtUSD(liq.totalLiquidityUsd)) : 'n/a')}
    ${tile('Top-10 holders', hol && hol.top10SharePct != null ? escHtml(hol.top10SharePct.toFixed(1)) + '%' : 'n/a', holderCls)}
  </div>`;
}

function kv(k, v) {
  return `<div class="kv"><span>${escHtml(k)}</span><b>${v}</b></div>`;
}

function htmlSnapshot(m) {
  const s = m.sections.snapshot.data;
  if (!s) return '<p class="muted">No market data available.</p>';
  return `<div class="grid">
    ${kv('Price', escHtml(fmtUSD(s.priceUsd)))}
    ${kv('24h', escHtml(fmtChange(s.change24h)))}
    ${kv('7d', escHtml(fmtChange(s.change7d)))}
    ${kv('30d', escHtml(fmtChange(s.change30d)))}
    ${kv('Market cap', escHtml(fmtUSD(s.marketCapUsd)) + (s.marketCapRank ? ` (#${s.marketCapRank})` : ''))}
    ${kv('FDV', escHtml(fmtUSD(s.fdvUsd)))}
    ${kv('24h volume', escHtml(fmtUSD(s.volume24h)))}
    ${kv('Circulating', s.circulatingSupply != null ? escHtml(fmtInt(s.circulatingSupply)) : 'n/a')}
    ${kv('Total supply', s.totalSupply != null ? escHtml(fmtInt(s.totalSupply)) : 'n/a')}
    ${kv('All-time high', s.athUsd != null ? `${escHtml(fmtUSD(s.athUsd))} (${escHtml(fmtPct(s.athChangePct))})` : 'n/a')}
  </div>${s.lastUpdated ? `<p class="muted">Last updated: ${escHtml(fmtDateTime(s.lastUpdated))}</p>` : ''}`;
}

function htmlChart(m) {
  const c = m.sections.chart.data;
  if (!c?.points?.length) return '<p class="muted">No chart data available.</p>';
  return `${chartSvg(c.points)}<p class="muted">${escHtml(c.label || '')}</p>`;
}

function htmlLiquidity(m) {
  const l = m.sections.liquidity.data;
  if (!l?.pools?.length) return '<p class="muted">No pool data available.</p>';
  const rows = l.pools.map((p) => `<tr><td>${escHtml(p.name)}</td><td>${escHtml(p.dex)}</td><td class="num">${escHtml(fmtUSD(p.liquidityUsd))}</td><td class="num">${escHtml(fmtUSD(p.volume24h))}</td><td class="num">${escHtml(fmtChange(p.change24h))}</td><td class="num">${p.txns24h != null ? escHtml(fmtInt(p.txns24h)) : 'n/a'}</td></tr>`).join('');
  return `<p>Total liquidity (top ${l.pools.length} pools): <b>${escHtml(fmtUSD(l.totalLiquidityUsd))}</b></p>
  <div class="tablewrap"><table><thead><tr><th>Pool</th><th>DEX</th><th class="num">Liquidity</th><th class="num">Vol 24h</th><th class="num">24h</th><th class="num">Txns 24h</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function htmlHolders(m) {
  const h = m.sections.holders.data;
  if (!h?.top?.length) return '<p class="muted">Holder data not available — connect a Coingecko API key for live top holders.</p>';
  const note = h.sample ? '<p class="warn">Sample holder distribution (demo data) — connect a Coingecko API key for live holders.</p>' : '';
  const rows = h.top.map((r) => {
    const who = r.label ? escHtml(r.label) : `<code>${escHtml(r.address.slice(0, 12))}…</code>`;
    return `<tr><td>${who}</td><td class="num">${r.sharePct != null ? escHtml(r.sharePct.toFixed(2)) + '%' : escHtml(fmtInt(r.amount))}</td></tr>`;
  }).join('');
  return `${note}${h.top10SharePct != null ? `<p>Top 10 holders: <b>${escHtml(h.top10SharePct.toFixed(1))}%</b> of supply</p>` : ''}
  <div class="tablewrap"><table><thead><tr><th>Holder</th><th class="num">Share</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function htmlSecurity(m) {
  const s = m.sections.security.data;
  if (!s) return '<p class="muted">Mint data not available — Solana RPC unreachable.</p>';
  const flag = (v, label) => `<div class="kv"><span>${label}</span><b class="${v ? 'bad' : 'good'}">${v ? `ACTIVE (${escHtml(v.slice(0, 8))}…)` : 'renounced (none)'}</b></div>`;
  return `<div class="grid">${flag(s.mintAuthority, 'Mint authority')}${flag(s.freezeAuthority, 'Freeze authority')}${kv('Mint supply (onchain)', s.supply != null ? escHtml(fmtInt(s.supply)) : 'n/a')}${kv('Decimals', s.decimals ?? 'n/a')}</div>
  <p class="muted">Read directly from the Solana mint account (Solana RPC, no key). Honeypot simulation is not provided by the Coingecko API, so it is not claimed here — use liquidity and holder concentration above as the checkable proxies.</p>`;
}

function htmlComparables(m) {
  const c = m.sections.comparables.data;
  if (!c?.length) return '<p class="muted">No comparables available.</p>';
  const rows = c.map((r) => `<tr><td><b>${escHtml(r.symbol)}</b> ${escHtml(r.name)}</td><td class="num">${escHtml(fmtUSD(r.priceUsd))}</td><td class="num">${escHtml(fmtUSD(r.marketCapUsd))}</td><td class="num">${escHtml(fmtChange(r.change24h))}</td><td class="num">${escHtml(fmtUSD(r.volume24h))}</td></tr>`).join('');
  return `<div class="tablewrap"><table><thead><tr><th>Token</th><th class="num">Price</th><th class="num">Mcap / FDV</th><th class="num">24h</th><th class="num">Vol 24h</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function renderHtml(m) {
  const r = m.resolved;
  // Verdict first: the answer in 5 seconds, then the evidence.
  // Section numbers stay 1–6 so the memo matches the CLI and the README.
  return `<div class="memo">
  <header>
    <h1>${escHtml(r.name)} (${escHtml(r.symbol)})</h1>
    <p class="muted">Input: <code>${escHtml(m.input)}</code> · Mode: <b>${escHtml(m.mode.toUpperCase())}</b> · Generated: ${escHtml(fmtDateTime(m.generatedAt))}</p>
    ${r.address ? `<p class="muted">Solana address: <code>${escHtml(r.address)}</code>${r.coingeckoId ? ` · Coingecko: <code>${escHtml(r.coingeckoId)}</code>` : ''}</p>` : ''}
  </header>
  ${verdictCard(m)}
  ${keyStats(m)}
  ${card(1, 'Identity & price snapshot', m.sections.snapshot, htmlSnapshot(m), 'What it is, what it costs, and how big it is.')}
  ${card(2, 'Price history (30 days)', m.sections.chart, htmlChart(m), 'How the price moved over the last month.')}
  ${card(3, 'Liquidity — top pools', m.sections.liquidity, htmlLiquidity(m), 'Where you can actually trade it, and how easy that is.')}
  ${card(4, 'Holder concentration', m.sections.holders, htmlHolders(m), 'Who owns most of it — a few big wallets is a risk.')}
  ${card(5, 'Security flags', m.sections.security, htmlSecurity(m), 'Can the creator mint more tokens, or freeze your holdings?')}
  ${card(6, 'Comparables', m.sections.comparables, htmlComparables(m), 'Similar tokens, side by side, for a sense of scale.')}
  <footer><p class="muted">Sources: ${escHtml(m.sourcesUsed.join(' · '))}<br>Every number above is traceable to its source. Missing data is stated, never invented. Not financial advice.</p></footer>
</div>`;
}
