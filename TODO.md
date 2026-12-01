# TODO

## Interactive NSE F&O workbench overview
- Provide an NSE F&O-first terminal with simulated NIFTY/BANKNIFTY context, illustrative volatility/regime, exposure, paper PnL, OTR-style activity counters, and visible active risk limits.
- Prominently label synthetic data and the demo/as-of context.
- Distinguish strategy research, backtesting, paper simulation, and the disabled live-execution boundary.

## Adaptive strategy lab
- Show the contextual bandit concept and ranked arms for short straddle, iron condor, bull put spread, directional future, and cash/no-trade.
- Expose illustrative context features: VIX level/percentile, PCR, expiry distance, ATM OI concentration, realized volatility, and trend strength.
- Explain that strategy ranking/confidence is simulated and not statistically validated.

## Synthetic walk-forward research and cost model
- Run a local synthetic six-month training / one-month testing rolling-window demonstration.
- Include adjustable research assumptions for STT, exchange charges, GST, and slippage; do not represent them as verified current exchange guidance.
- Show win rate, profit factor, Sharpe, Sortino, max drawdown, Calmar, average trade duration, and worst-five-percent tail metrics.
- Raise a warning if demo win rate is greater than 85%, profit factor is greater than 5, or Sharpe is greater than 3; state that manual review is required before a paper-promotion decision.
- Label all generated results synthetic and illustrative.

## Paper desk and enforceable simulated risk controls
- Permit simulated entries/exits and simulated fills only; make clear that fills do not represent actual liquidity.
- Surface ATR-based futures stops, option-selling premium-doubling and VIX-spike exits, volatility-adjusted targets, a drawdown kill switch, exposure, position count, and expiry/gamma guardrails.
- Enforce the approved paper-simulation limits: maximum 2% capital risk per trade; stop at 10% portfolio drawdown; no more than three concurrent simulated positions; no new simulated entry within two days to expiry when the illustrative gamma-risk flag is high.
- Provide a manual stop control that halts further simulation.
- Keep the rules visible; they are research assumptions, not current exchange guidance.

## Isolated quantum-inspired research sandbox
- Provide a separate panel for quantum-inspired feature-weighting/portfolio-allocation experiments.
- Label outputs exploratory and ensure they cannot flow into execution or bypass paper risk constraints.
- Do not add a Qiskit/PennyLane dependency or route live orders through quantum components in this release.

## Session-only reflection/history
- Show a local, session-only synthetic trade log containing regime, strategy, entry/exit reason, and PnL attribution.
- Provide a simple outcome-feedback visualization without persistent account/trade storage.

## Compliance boundary and delivery limitations
- State visibly that there is no broker integration, no live market feed, no live orders, and no validated SEBI/NSE compliance.
- Include the research/educational-purpose and no-win-rate-guarantee notice.
- Do not collect broker credentials, call external market/broker APIs, provide live order endpoints, or imply any performance guarantee.
- Treat broker pricing/API/regulatory assertions in the source brief as unverified inputs, not validated facts.

## Responsive interface and project workflow
- Build a React + TypeScript + Vite single-page app with modular components and pure TypeScript simulation helpers.
- Use the approved quantitative-brutalist visual direction: high information density with hierarchy, provenance labels, conspicuous risk states, unmistakable separation of research and execution, and electric chartreuse as the signature accent.
- Include `public/manus-routes.json` before the first dev-server start and keep it synchronized with the implemented routes.
- Keep the initial release browser-only with no server, managed database, Redis, sign-in, external trading SDK, API key, or paid market-data dependency.
- Do not publish the website unless the user separately requests publication.


# Additive pre-integration audit outcomes

## Decision-flow provenance and adaptive exploration
- Show left-to-right badges for Markov transition probability, GARCH/EGARCH forecast, Bayesian RV/IV mean and interval, HMM agreement/uncertainty, contextual-bandit strategy/confidence, capital-constrained instrument, ACO slice count, risk-agent veto, and paper-only simulated fill.
- Recompute dependent outputs when instrument tab, capital selection, or chart-point selection changes.
- Compute a four-regime Markov transition matrix from deterministic synthetic labels. When current-regime self-transition probability is below 0.60, widen strategy confidence intervals and prefer exploration over exploitation.
- Compute an HMM-style probabilistic wrapper around the same synthetic regime labels. If its state probability disagrees with Markov by more than 0.20, label the decision uncertain and use pure exploration for that cycle.

## RV/IV and volatility estimation
- Add deterministic Bayesian RV/IV updating for NIFTY and BANK NIFTY returning `rv_iv_posterior_mean`, `rv_iv_credible_low`, and `rv_iv_credible_high`.
- Bias toward option-selling arms only when mean <0.85 and the full credible interval lies below 1.0; bias toward option-buying arms only when mean >1.15 and the full interval is above 1.0; otherwise show neutral/no structural bias.
- Display a three-zone simulated RV/IV posterior gauge with mean and interval.
- Add lightweight recursive GARCH(1,1) and EGARCH(1,1) outputs for synthetic series: next-step volatility forecast and leverage term.
- When downside leverage is strongly negative in a high-vol-trend state, demonstrate a 20–30% wider illustrative futures stop and 25% smaller illustrative option-selling size without weakening absolute risk caps.

## Capital-aware synthetic instrument selector
- Provide ₹5,000 / ₹10,000 capital selection on Strategy Lab and recompute a deterministic ranked list of concrete synthetic contracts/spreads.
- Show symbol, strike, option type, premium, lot size, required capital, maximum loss, maximum gain, breakeven and margin estimate; explain eligibility and ranking.
- Keep naked option-sale capital based on the specified synthetic spot × lot-size × 0.12 estimate; use defined-risk maximum loss for credit spreads.
- If no candidate fits, show “Insufficient capital” and the calculated minimum capital. Ensure candidate output visibly differs where different instruments fit; never invent an eligible naked short if its margin does not fit.

## Illustrative ACO paper schedule
- Add deterministic ACO-inspired synthetic order slicing for a quantity and fixture depth ladder.
- Display slice number, child size, synthetic bid/ask and estimated slippage in the Paper Desk, labelled exactly “Illustrative ACO execution plan — synthetic order book.” Do not claim real slippage reduction or place orders.

## Overview premium chart and context linking
- Add NIFTY 50 and BANK NIFTY instrument tabs with synthetic spot, synthetic change and VIX pill.
- Add an SVG call/put premium chart with teal/amber lines, chart-point tooltip, strike/expiry/call LTP/put LTP/PCR/max-pain strip, persistent simulated stamp and synthetic-session time range.
- Render the whole fixture without live ticking. Respect reduced motion; keep all existing overview cards below the new surface.
- Chart-point selection only updates research context for Strategy Lab and cannot create an order.

## API-readiness boundary, safety and documentation
- Add a documented single future-adapter configuration boundary and a broker-adapter TypeScript interface for placeOrder/cancelOrder/getPositions/getOrderBook/subscribeQuotes.
- Wire only a synthetic paper adapter; do not include a real broker implementation, credentials, API keys, market-data network calls, webhook, or live-order path.
- Keep any UI order/simulation path risk-gated; retain the existing hard limits, kill switch, paper-only label, synthetic data warnings, manual-review thresholds, and quantum isolation.
- Keep the existing visual palette/movement, no win-rate target, no compliance claim, no live data, and no real-order behavior.
- Add `README-strategy.md` specifying each new module’s inputs, output schema, and exact decision rule; identify every output as simulated.
- Run TypeScript checks, production build, route-manifest check and source-tree scans for credentials/forbidden network or broker implementations. Preserve artifacts and report any remaining gap.


## Gann timing, liquidity-defense overlays, chop and mock event blackout
- Add `src/lib/models/gannCycles.ts` with fixed Gann pressure dates Mar 21, Jun 21, Sep 23, Dec 21 and the 45° midpoints Feb 5, May 6, Aug 8, Nov 8; add synthetic Mercury Retrograde dates and moon phases, labeled Synthetic / Illustrative.
- Compute swing-to-swing day counts 7, 9, 14, 21, 30, 45, 90, 144 from the most recent synthetic pivot highs/lows, Square-of-Nine 45°, 90°, 180° levels, and High/Medium/Low `timing_alert`; pressure date or 45/90-day completion is High.
- When timing alert is High, lower contextual-bandit exploration and do not try new strategies; require a simulated 15-minute close beyond the Square-of-Nine level before approving a selected directional-buy paper entry. During mock news blackouts, ignore cycle-driven ranking changes.
- Define support/resistance from synthetic Square-of-Nine levels and OI walls. If synthetic price breaches a zone by 0.1–0.3% or 10–20 points, fails to sustain beyond two 5-minute candles and fixture volume is falling, flag Liquidity Sweep, veto breakout entries, and boost Iron Condor/Short Straddle arms while penalizing Directional Future.
- Track the selected synthetic count of distinct support/resistance zones crossed; at 3+ apply a 30-minute Chop Veto. When synthetic ATR and GARCH volatility are low, label Consolidation and favor premium-selling.
- Show a mock RBI Policy / US CPI / Union Budget event calendar. Within ±30 minutes of a mock event, block all new paper entries and flag open positions for manual synthetic review. Retain prior six-stage agent flow, all UI, original risk caps and quantum isolation.
- Add faint Square-of-Nine level lines and Gann pressure-date indicator to Overview; show timing badge and Gann proximity in Strategy Lab; log Liquidity Sweep and Chop Veto tags in Paper Desk.
- Do not claim scientific proof, 95% win rate, compliance, live data, or order-routing capability. Keep all astronomy, levels, and overlays synthetic / illustrative.

## Historical data, real backtest and optional live overlay — completed 29 Nov 2026
- Bundle 10 years of public daily candles plus recent 15-minute candles for NIFTY 50 / BANK NIFTY in `public/data/historical.json` with a reproducible `scripts/fetch-history.ps1` (`-DailyRange 10y` default); load at runtime and show provenance/as-of.
- Replace the fixed synthetic return array with a real 126-session train / one-month test walk-forward on daily candles, next-open entries, ATR stops/targets, editable friction, equity curve, window and trade logs, and unchanged review warnings.
- Compute classic pivot and Fibonacci support/resistance from candles; derive ATR(14), realized volatility, zone crossings and 10–20 point liquidity sweeps instead of manual-only inputs. Keep manual toggles for scenario testing.
- Add an opt-in live quote adapter (fixture or public endpoint) with market-hours gating, 60-second polling, explicit status, and no credentials or order path. Keep all hard paper-risk vetoes, quantum isolation and paper-only labels.
- Add an offline algorithm replay over the 10-year archive: 114 monthly checkpoints feed candle-derived regime/ATR/RV/S-R/sweep/chop/swing inputs into the decision snapshot and risk-gate scenarios, with no live adapter, broker or order.
- Update `README.md` and `README-strategy.md` with data boundaries; keep no win-rate/performance claim and no compliance claim.
