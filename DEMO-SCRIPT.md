# Demo video script — Sourced Memo (3 minutes)

Target: a judge who has never seen the app. Show the real thing running, one
token per act, no slides. Total ≤ 3:00. Record the screen at 1280×800 with the
terminal and the browser side by side where useful. All three demo tokens work
live without an API key; holders show the real recorded holder distribution,
tagged DEMO DATA (say so on camera).

## 0:00–0:15 — Hook (browser, `http://localhost:3000`)

- Open the app. One line on camera: "Sourced Memo — type a token, get a
  due-diligence memo where every number can be traced to its source."
- Type `SOL` in the input box, hit Enter. The memo loads live.

## 0:15–0:55 — Act 1: SOL, the big-cap (browser)

- Scroll the memo slowly, top to bottom, pausing on each section header:
  1. Snapshot: read the price, market cap and rank off the screen (about
     $61.50, $36.5B, rank #7 when recorded) — a large-cap.
  2. Chart: 30-day closes, down about 32% over the month (read the exact
     figure off the screen).
  3. Liquidity: SOL/USDC pools on Orca / Raydium / Meteora (about $22.7M
     total when recorded).
  4. Holders: point at the DEMO DATA badge — "without a key, holders come
     from the recorded snapshot of real holder data; with the key they go
     live. Either way the memo labels where the numbers came from instead
     of inventing them."
  5. Security: mint and freeze authority renounced — read from the Solana
     mint account.
  6. Comparables: LINK, AAVE, ENA side by side.
  7. Verdict: read the verdict sentence aloud — it leads with the main
     risk, top-10 holders at 59.6%.
- Point at the LIVE / DEMO DATA badges: "every section is labelled with
  where its numbers came from."

## 0:55–1:35 — Act 2: JUP, the mid-cap (browser)

- Clear the input, type `JUP`, Enter.
- Highlight what changes vs SOL: mid-cap (about $705M when recorded), FDV
  2.1x market cap (most supply not circulating yet), JUP/SOL pools, and the
  verdict's "Main risks" line — top-10 holders at 64.7%.
- Say: "same memo structure, different story — the data writes the verdict,
  not a template."

## 1:35–2:20 — Act 3: FEPE, the low-cap (browser + terminal)

- Type the FEPE address `5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump`, Enter.
- Show the honest gaps: market cap "n/a", chart "4 days of history" (the pool
  is 3 days old), liquidity around $8.3K (read it off the screen), 24h about
  -90% (read it off the screen), verdict calls out thin liquidity and about
  22x churn (read it off the screen).
- Say: "this is the point — a low-cap token gets a memo that says what it
  doesn't know."

## 2:20–2:50 — Act 4: the CLI + how it runs (terminal)

- Switch to the terminal. Run:
  - `node memo.mjs JUP` — same memo, plain text.
  - `node memo.mjs SOL --mode fixture` — "fully offline, recorded demo data,
    runs in under a second" (show it finishing instantly).
- Say: "Node 20+, zero dependencies, no build step. The README has the setup,
  the key form, and the endpoint list."

## 2:50–3:00 — Close (browser)

- Back on the app, one line: "Sourced Memo — Coingecko data, Solana
  onchain, every number traceable. Repo, README and screenshots are in the
  submission."
- End card: repo URL.

## Recording checklist

- [ ] Start the server first: `node server.mjs` (port 3000).
- [ ] No API key set — the demo must work exactly as the judge will see it.
- [ ] Check the three memos load before recording (rate limits: wait ~30s
      between token loads if a section degrades to demo data).
- [ ] Keep the mouse still while each memo loads; scroll slowly.
- [ ] Do not show `.env`, keys, or terminal history with secrets.
