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
