# Sourced Memo — Token Due Diligence

A small AI-agent-style tool for the **Coingecko Long Tail hackathon** ("AI Agents with Coingecko Data", Superteam Earn). Give it a token ticker or a Solana token address and it writes a **due-diligence memo where every number is traceable to its source** — price, liquidity, holders, security flags, comparables, and a verdict grounded in the data. No invented numbers: missing data is stated, never filled in.

No trading, no wallet funding, no live transactions — this agent only reads public data.

## Quick start

Requires **Node 20+**. Zero dependencies, no build step.

```bash
# 1. No install step — there is nothing to install.
# 2. (Optional) set a Coingecko API key — see "Getting the free API key" below.
#    Without a key, prices and pools still work live; holders use demo data.
cp .env.example .env        # then put your key in .env, or:
export COINGECKO_API_KEY=your_key_here

# CLI — print a memo
node memo.mjs SOL
node memo.mjs JUP --json
node memo.mjs 5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump --mode fixture

# Web UI — single page: input box → memo. The verdict comes first (big OK / WATCH / RISK
# plus one plain sentence), then the key numbers, then the 7 sections with their evidence.
node server.mjs             # serves http://localhost:3000
# or: PORT=8080 node server.mjs
```

Try these three inputs — one big-cap, one mid-cap, one low-cap Solana token:

| Input | What it shows |
|---|---|
| `SOL` | Large-cap ($36B): live price, SOL/USDC pools, renounced authorities |
| `JUP` | Mid-cap ($705M): Jupiter Exchange, live pools, FDV 2.1x market cap |
| `5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump` | Low-cap FEPE (~$18K FDV): thin liquidity, -90% 24h, honest "4 days of history" chart |

## Screenshots

![Sourced Memo — SOL](screenshots/memo-sol.png)
![Sourced Memo — JUP](screenshots/memo-jup.png)
![Sourced Memo — FEPE](screenshots/memo-fepe.png)

## What the memo contains

1. **Identity & price snapshot** — price, 24h / 7d / 30d change, market cap, FDV, 24h volume, circulating / total supply, all-time high.
2. **Price history** — 30-day daily closes (chart + sparkline); for unlisted tokens, daily closes from the top pool since it was created.
3. **Liquidity** — top 3 pools where the token is the base token, with DEX, liquidity, 24h volume, 24h change, transaction count.
4. **Holder concentration** — top-10 share and the largest holders. **Needs a Coingecko API key for live data** (see below); without one, the memo shows the real holder distribution recorded in the fixtures on 2026-12-07, tagged DEMO DATA.
5. **Security flags** — mint authority and freeze authority read directly from the Solana mint account (renounced or active), plus total supply. Honeypot simulation is *not* provided by the Coingecko API, so it is not claimed — liquidity and holder concentration are the checkable proxies.
6. **Comparables** — 2–3 nearest-by-size traded tokens from the Solana ecosystem (stablecoins, tokenized funds and dead rows excluded), same metrics side by side. For unlisted tokens, nearest-by-FDV trending pools are shown instead (labelled FDV, not market cap).
7. **Verdict** — a short paragraph grounded in the findings, plus a findings list (`[OK] / [WATCH] / [RISK]`). Every section carries a source tag: **LIVE**, **DEMO DATA**, or **UNAVAILABLE**.

## Modes

| Mode | Flag | Behaviour |
|---|---|---|
| `auto` (default) | `--mode auto` | Live data first; any section that cannot go live falls back to recorded demo data. |
| `live` | `--mode live` | Live data only; the memo fails if any section cannot go live. |
| `fixture` | `--mode fixture` | Recorded demo data only; works fully offline. |

The demo data is a recorded snapshot of real API responses (SOL, JUP, FEPE) in `data/fixtures/`, re-recordable with `node scripts/record-fixtures.mjs`. Holder data in the fixtures is real, recorded live from the top_holders endpoint on 2026-12-07 (`sample: false`); it is shown tagged DEMO DATA when live holders are unavailable, never as invented samples.

## Getting the free API key

The hackathon provides a free Coingecko API key (Analyst plan until 31 Dec 2026, 500k calls, 500 RPM). Fill in the access form **by 12 Dec 2026, 23:59 UTC**:

- Form: <https://tally.so/r/4arjxO>
- The key arrives by email. Put it in `.env` as `COINGECKO_API_KEY=...` or export it before running.

With the key, the app also uses the Coingecko onchain endpoints for pools and top holders; without it, it uses the public Coingecko endpoints plus GeckoTerminal (both work without a key) and holder data falls back to the real holder distribution recorded in the fixtures (DEMO DATA).

**Never commit a key.** The repo ships only `.env.example` (placeholder, no real key).

## How Coingecko API is used

Coingecko is the core data source. Endpoints used. **Host selection:** with a key the client uses `pro-api.coingecko.com/api/v3` (the hackathon Analyst key is a Pro key — a Pro key on the public host is rejected with HTTP 400 error_code 10010); without a key it uses `api.coingecko.com/api/v3`, whose public endpoints work keyless. If a key is rejected on one host (400/10010 or 401), the client retries once on the other host with the matching header and sticks with whichever host answers:

| Endpoint | Feeds |
|---|---|
| `GET /ping` | Client method for a live Coingecko check. `/api/health` does not call it — it returns ok + hasKey with no live check. |
| `GET /search?query=` | Resolves a ticker to a Coingecko coin id — by lowest `market_cap_rank`, never by guessing ids (e.g. `jupiter` is an unrelated token; Jupiter Exchange is `jupiter-exchange-solana`) |
| `GET /coins/markets?ids=&vs_currency=usd&price_change_percentage=24h,7d,30d` | Price snapshot (price, changes, market cap, FDV, volume, supply, ATH) |
| `GET /coins/{id}/market_chart?days=30&interval=daily` | 30-day price history |
| `GET /coins/markets?category=solana-ecosystem&per_page=60` | Comparables (nearest by market cap) |
| `GET /coins/{id}` | Links a Solana address to its Coingecko id via `platforms.solana` |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Top pools for a token — **key required** |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Live holder concentration — **key required** |

Without a key, the onchain calls fall back to **GeckoTerminal** (`api.geckoterminal.com`, Coingecko's onchain API, no key needed): token, token pools, pool OHLCV, and trending pools. The two sources return the same shapes, so the memo is identical in structure either way.

## How Solana is used

- **Coingecko onchain endpoints** (above) are the primary Solana integration: pools, token data and holders for Solana tokens, keyed by the Solana mint address.
- **Solana RPC** (`solana-rpc.publicnode.com`, `getAccountInfo` with `jsonParsed`): reads the mint account directly for **mint authority**, **freeze authority**, **supply** and **decimals** — the security section. No key, no wallet, no signing, no transactions.
- The input itself is a Solana address (or a ticker that resolves to one); every memo shows the Solana address and, where known, the Coingecko id.

## Project structure

```
memo.mjs                  CLI: node memo.mjs <ticker-or-address> [--json] [--mode live|fixture|auto]
server.mjs                Web UI (node:http): / , /api/health, /api/memo?input&mode&format=json|html
public/index.html         Single-page UI (no external assets)
src/
  memo.mjs                buildMemo: resolve → fetch sections → findings → verdict
  clients.mjs             CoingeckoClient, GeckoTerminalClient, SolanaRpcClient
  render.mjs              renderText (CLI) + renderHtml (web), SVG price chart
  fixtures.mjs            loadFixture / listFixtures
  util.mjs                formatting, fetchJSON (timeout + 429 retry), isSolanaAddress
scripts/record-fixtures.mjs   Re-record data/fixtures/{sol,jup,fepe}.json from live APIs
data/fixtures/            Recorded demo data (real API responses, including real recorded holder distributions)
screenshots/              Memo screenshots from headless runs
DEMO-SCRIPT.md            Shot-by-shot plan for the 3-minute demo video
```

## Limitations (stated honestly)

- **Holders need a key for live data.** There is no free live holder source: `getTokenLargestAccounts` is blocked on the public Solana RPC, and GeckoTerminal's `top_holders` requires a key. Without a key the memo shows the real holder distribution recorded in the fixtures on 2026-12-07 (tagged DEMO DATA); it may be stale — the recording date is shown.
- **No-key rate limits.** The public Coingecko tier is strict (~10–30 calls/min). The app retries 429s with backoff, but running several memos in one minute can degrade sections to demo data. With the free Analyst key this goes away.
- **Volume vs liquidity** is compared on DEX data only (top pools), so the ratio is not inflated by centralised-exchange volume.
- **No honeypot check.** The Coingecko API does not provide honeypot simulation; the memo does not pretend otherwise.
