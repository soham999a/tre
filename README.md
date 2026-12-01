# NSE Quant — Research Workbench

A browser-only prototype for NSE F&O strategy research and paper-trading demonstrations. It uses bundled **public historical candles** for real walk-forward backtests and optional **opt-in public quote polling** during market hours. It is not a brokerage product and sends no orders.

## Start locally

Requirements: Node.js 20+ and pnpm 10.18.0.

```bash
pnpm install
pnpm dev
```

Create a production bundle with `pnpm build`; run TypeScript checks with `pnpm check`. The app is served on port 3000 in the managed Preview.

### Deploy to Vercel

Import this folder as a GitHub repo, keep the framework preset **Vite**, build command `pnpm build` and output directory `dist`. `vercel.json` already pins these values. The deployed site is the static research UI only: the local Data Ops helper, the raw exchange archive and the optional offline refresh are intentionally not deployed. On a hosted build the Data archive page reads the last published `public/data/data-ops-status.json`; the refresh buttons stay local-only.

`pnpm dev` starts both Vite (port 3000) and a tiny local **Data Ops helper** (Node, `127.0.0.1:3100`, proxied at `/api/data-ops`). Use `pnpm dev:ui` for the UI alone or `pnpm dev:ops` for the helper alone. The helper is local-only: it binds loopback, uses only Node built-ins, and never touches broker credentials, orders or order APIs.

Refresh the bundled candles (public Yahoo Finance chart endpoint) with `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch-history.ps1 -DailyRange 10y`. The default archived daily range is now **10 years** (about 2,470 sessions per index from 2016-11-28); use `-DailyRange 2y` for the older short sample or `-DailyRange max` for the full archive. Recent 15-minute candles remain at `60d` and can be changed with `-IntradayRange`. The JSON is written to `public/data/historical.json` and loaded at runtime, so no rebuild is needed after a refresh.

Free official NSE/BSE end-of-day archives are fetched separately into `data/exchange/` (summary) and `data/exchange-raw.zip` (raw payloads). The website has a **Data archive** page in the Research sidebar that reads `public/data/exchange-summary.json` and shows file counts, coverage and ZIP verification. See [README-exchange-data.md](README-exchange-data.md) for what is inside, coverage gaps and how to rerun it. This extraction is offline research data only; it does not change the bundled app dataset or add any broker access.

### Data Ops (local automation)

`python scripts/data-ops.py` checks the archive ZIP CRC, validates `public/data/fo-daily.json`, compares its latest session against the last weekday, and writes `public/data/data-ops-status.json` plus `data/data-ops/last-run.log`. Add `--rebuild` to regenerate the F&O replay from the local archive with `scripts/build-fo-daily.py`.

The Data archive page shows the last run, latest vs expected trading day, days behind, step results and a local log. `Check now` runs the read-only checks; `Refresh & rebuild` also regenerates the replay. The helper is optional: if it is not running, the page falls back to the last published status JSON, and F&O results stay visible with a clear `STALE REPLAY` label instead of being hidden. Data Ops does **not** download new exchange files by itself yet; fetching is still the separate `scripts/fetch-exchange-data.py` step.

## Historical data and live overlay

- `src/lib/data/marketData.ts` defines candle/adapter contracts, IST market-hours checks (09:15–15:30, Mon–Fri) and dataset provenance.
- `src/lib/data/historicalAdapter.ts` loads `public/data/historical.json`; `src/lib/backtestEngine.ts` runs 126-session train / 1-month test rolling windows with next-open entries, ATR stops/targets and the editable friction model.
- `src/lib/analysis/supportResistance.ts` computes classic pivots, Fibonacci retracements, ATR, realized volatility, zone crossings and 10–20 point liquidity sweeps from the candles.
- `src/lib/data/liveAdapter.ts` has two opt-in feeds: a bundled fixture (no network) and a public Yahoo quote adapter. Vite proxies `/api/yahoo` locally; a deployed static site needs its own same-origin proxy. Polling only runs while the NSE session is open and is disabled by default.
- The Backtest page also shows an **Algorithm-wise Win Rate** table: trades are grouped by candle signal (classic S1/R1 and Fibonacci breakout/breakdown) with wins, losses, win rate, profit factor and net P&L on the old data. This is the closest historical win-rate check available from index candles.
- The Backtest page also runs an **Offline Algorithm Replay**: 114 monthly checkpoints over the archived candles drive candle-derived regime, ATR/RV, S/R, sweep, chop, timing-swing and risk-gate inputs through the decision snapshot. It never calls a live adapter or broker; the Markov/GARCH/HMM/bandit/ACO internals stay labelled illustrative.
- The **Day runner** page replays one selected trading date at a time. Beside the date are **Year**, **Month** and an editable **Simulated capital** input (default ₹1,00,000); P&L, friction and the 1.25%/2.5% risk-gate amounts scale with that capital, and return % is a simple `P&L ÷ capital` proxy, not compounding. The date dropdown then shows only that month’s bundled sessions, and a `MONTH TOTAL · PAPER` cell shows the sum of days where the focus algorithm actually passed the gates. A `YEAR TOTAL · PAPER` cell sits beside it with the same rule across the selected year. A separate `WHAT-IF ... NOT TAKEN` figure is never added to either paper total. Its default **simple view** gives one clear `WHAT TO DO` verdict plus a four-step context → algorithm → gates → result summary; **full view** expands the 17-row audit table, a month ledger with one clickable row per session and a year ledger with one clickable row per month. Four classic/Fibonacci candle rules and five strategy arms show signal, top arm, regime, 1.25%/2.5% risk gates, sweep/chop/timing/news vetoes, paper entry/exit and net P&L or a no-trade reason. Vetoed rows show the raw signal/payoff outcome clearly labelled `WHAT-IF · NOT TAKEN`; it is not executed P&L and not available profit. `Cash / no-trade` is always a valid fallback and stays ₹0. Dates with bundled 15-minute candles use next-open 15-minute entries; older dates use a clearly labelled completed daily-bar proxy. Option-arm P&L is a synthetic payoff proxy, not an option-chain quote.
- The **F&O daily** page replays official NSE UDiFF daily settlement prices from `public/data/fo-daily.json`, built by `python scripts/build-fo-daily.py` from the bundled `data/exchange-raw.zip`. It covers NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY and NIFTYNXT50 from 2024-10-01 onward, with Year/Month/Date/Symbol/Capital selectors. Entry is the selected session settlement and exit is the next session settlement for the same contract; P&L is one-lot settlement move minus a friction proxy. It is **not** an intraday option chain, broker margin, live quote, fill, or execution record. Short straddle is kept as what-if only because a defined max-loss is not available from daily settlement alone.
- The Paper Desk shows the historical S/R strip and data-driven overlay statuses. Manual toggles remain available for scenario testing, but all hard paper-risk vetoes are unchanged.

## Workspaces

- **Overview:** illustrative synthetic index context, regime posterior, strategy ranking and locally enforced risk rails.
- **Strategy lab:** contextual strategy-arm ranking and visible mock regime/positioning features.
- **Backtest lab:** rolling-window demo with synthetic return fixtures, adjustable assumed costs and suspicious-result review gates.
- **Day runner:** one-date full-flow replay of every algorithm/arm and gate; shows paper entry, exit, P&L or the exact no-trade reason.
- **F&O daily:** official NSE daily UDiFF settlement replay for index F&O symbols; real settlement legs, next-session exit, one-lot P&L, paper gates and month/year ledgers. Daily only, not intraday chain or broker execution.
- **Paper desk:** in-memory simulated positions, hard checks for per-trade capital risk, drawdown, concurrent-position and expiry/gamma limits, plus visible example stop/target rules.
- **Quantum lab:** isolated classical sketch of quantum-inspired feature-weighting/portfolio experiments; no circuit execution or connection to paper trading.
- **Trade journal:** session-memory-only closed simulation records and illustrative attribution.
- **Data archive:** local official NSE/BSE archive coverage plus Data Ops status, refresh/rebuild and log; no live feed or broker access.

The pure TypeScript demonstration helpers are in `src/lib/simulation.ts`. The shell, panels, and interaction states are in `src/App.tsx`; responsive styles live in `src/styles.css`.

## Explicit boundaries and limitations

Strategy, paper P&L and overlay decisions use deterministic simulations and in-memory browser state. Historical candles and optional quotes come from an **unauthenticated public endpoint (Yahoo Finance)**; they are delayed/unverified, are not an exchange feed, and must not be used for trading decisions. There is **no broker connection, credentials, event/news feed, or live execution system**. No order/webhook endpoint, credential form, account persistence, or exchange order function is included. A “paper entry” only changes local UI state; its fill, price, P&L, OI, VIX, regime, and backtest metrics are not market observations.

Cost percentages and exit thresholds are editable research assumptions supplied for demonstration, not verified current exchange tariffs, tax guidance, or regulations. The UI does not establish SEBI/NSE compliance, Algo ID tagging, static-IP whitelisting, or authentication compliance. Broker/API statements in the initial concept were not independently verified. A production integration would require separate market-data/broker diligence, security and compliance review, production-grade risk controls, exchange/broker approval, and explicit authorization.

Quantum-inspired methods are research ideas only. This build has no Qiskit or PennyLane integration and makes no quantum advantage or expected-alpha claim. The adaptive selector is an illustrative ranking—not a trained contextual bandit. The backtest now uses public historical index candles (not option chain data, NSE-certified history, or a live feed) and still lacks realistic contract roll, order-book, market-impact, and full brokerage/tax treatment. The live overlay is a price quote only; it cannot validate fills or liquidity.

**Research/educational purposes only. No investment advice or win-rate/performance guarantee is made.** Simulated returns do not represent actual trading. Nothing in this prototype should be relied upon to make an investment or trade decision.
