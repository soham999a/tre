# NSE Quant — Implementation Plan

## Scope and operating boundary

Build a browser-based NSE F&O research and paper-trading workbench inspired by the supplied brief. The first release is a functional, interactive product prototype with synthetic/illustrative data only. It will not connect to a broker, accept broker credentials, expose order/webhook endpoints, claim regulatory compliance, or send live orders. It will not ingest live market data. All strategy decisions, PnL, cost examples, and charts will be clearly labeled simulated; no win-rate or return is promised. The quantum-inspired workspace is a research sandbox only and cannot authorize or route trades.

The supplied API pricing, vendor capabilities, regulatory requirements and 2026 statements are not independently verified by this build. They must not be presented as validated facts. Broker connectivity, production Python services, real market data and operational compliance will require a separate design/validation phase and explicit authorization.

## Implementation approach

Use a lightweight React + TypeScript + Vite single-page website, with local deterministic mock data and browser-only state. No server, managed database, Redis, sign-in, external trading SDKs, API keys, or paid market-data dependency are needed for this release. Use modular components and pure TypeScript simulation helpers so future data/execution adapters can be added without coupling them to the UI. The site must distinguish strategy research, backtesting, paper simulation and the disabled live-execution boundary.

The decision-workbench concept will express a six-stage agent-style flow (regime, strategy selection, signal validation, risk, paper execution, reflection) as explainable UI/state transitions, not autonomous background agents. The adaptive strategy selector and evolutionary tuning will be illustrative simulations, not claims of a trained or statistically validated model. Walk-forward results and transaction costs are generated from synthetic fixtures and will be labeled accordingly. Hard limits will be visible and enforced inside the paper-simulation path: 2% capital risk per trade, 10% drawdown stop, no more than three simultaneous simulated positions, and no new simulated entry inside two days to expiry when the illustrative gamma-risk flag is high. The exact fees/threshold assumptions are adjustable research inputs, not current exchange guidance. No real-market order placement exists.

## Product outcomes

- **Workbench overview:** NSE F&O-first terminal with simulated NIFTY/BANKNIFTY context, illustrative volatility/regime, exposure, paper PnL, OTR-style activity counters and active risk limits; prominently label synthetic data and as-of/demo context.
- **Adaptive strategy lab:** show the contextual bandit concept and ranked arms for short straddle, iron condor, bull put spread, directional future, and cash/no-trade; expose illustrative context features (VIX level/percentile, PCR, expiry distance, ATM OI concentration, realized volatility, trend strength) and explain confidence as simulated.
- **Walk-forward research:** run a local synthetic 6-month train / 1-month test rolling-window demonstration; include realistic-cost categories (STT, exchange charges, GST, slippage) as editable assumptions, performance metrics (win rate, profit factor, Sharpe, Sortino, max drawdown, Calmar, duration, worst 5% tail), and warnings when demo win rate >85%, profit factor >5, or Sharpe >3. Warnings state manual review is required before any paper-promotion decision.
- **Paper desk and risk console:** permit only simulated entries/exits and simulated fills; surface ATR-based futures stops, premium-doubling and VIX-spike option-selling exits, volatility-adjusted targets, drawdown kill switch, exposure, position count and expiry/gamma guardrails. A manual stop control halts further simulation. Make all rules visible and not imply fills reflect actual liquidity.
- **Quantum research sandbox:** separate panel for quantum-inspired feature weighting/portfolio allocation experiments, show that outputs are exploratory, and ensure results cannot flow into execution or bypass paper risk constraints. No Qiskit/PennyLane dependency in this frontend-only iteration.
- **Reflection/history:** local session-only synthetic trade log with regime, strategy, entry/exit reason and PnL attribution; provide a simple outcome feedback visualization only, no persistent account/trade storage.
- **Compliance/limitations:** visible capability boundary: no broker integration, no live feed, no live orders, no validated SEBI/NSE compliance; no win-rate guarantee; educational/research-only prototype.

## Project structure

- `index.html`: Vite document shell and metadata.
- `src/main.tsx`, `src/App.tsx`: SPA bootstrap, shell and top-level view navigation.
- `src/components/`: reusable navigation, metric cards, charts, strategy table, guardrail panels, alerts and labeled demo badges.
- `src/views/`: overview, strategy lab, backtest, paper desk, risk and quantum research screens (or cohesive view modules under the starter structure).
- `src/lib/`: deterministic mock fixtures, synthetic backtest/cost calculation, risk checks, strategy ranking and session state; no external API calls.
- `src/styles/`: design tokens, layout, responsive and component styling.
- `public/manus-routes.json`: required route manifest (one route if implemented as a single-path app).
- `TODO.md`: approved outcomes and their full acceptance clauses.

## Design direction

Three distinct alternatives considered: **Quantitative brutalism / 0.06** — dense instrument-panel typography, restrained phosphor accents and visible data provenance; **Swiss editorial / 0.04** — calm typographic hierarchy with generous spacing and crisp charts; **Soft glass terminal / 0.03** — translucent layered panels and luminous status cues. Choose **Quantitative brutalism**.

- **Design Movement:** Quantitative brutalism, borrowing from institutional risk terminals and technical field instruments without imitating any broker brand.
- **Core Principles:** information density with clear hierarchy; every metric carries provenance; risk states are conspicuous; research and execution boundaries are unmistakable.
- **Color Philosophy:** near-black ink and graphite establish focus; warm ivory text reduces glare; a distinctive electric chartreuse marks active research, while teal/amber/red are reserved for neutral/attention/breach states. Color never carries meaning alone.
- **Layout Paradigm:** a left rail for workspaces, compact top context strip, and a broad asymmetric dashboard canvas with a primary research surface and narrower right-side risk/agent rail. Reflow into stacked panels on narrow screens.
- **Signature Elements:** fine-grain instrument rules and separators; a persistent “SIMULATED DATA” provenance stamp; risk-limit rails that visibly change state.
- **Interaction Philosophy:** fast, deliberate controls with immediate explanatory feedback; destructive-looking trading actions remain explicitly paper-only and reversible; no hidden automatic action.
- **Animation:** restrained 120–180 ms opacity/position transitions, subtle chart line draw on view change, immediate red/amber risk-state transitions; respect reduced-motion settings and avoid flashing/live-tick deception.
- **Typography System:** use a clear sans-serif UI stack (Inter/system) for labels and a tabular monospaced stack for prices, ratios and timestamps; compact uppercase micro-labels, sentence-case explanatory copy, tabular numerals for all metrics.
- **Brand Essence:** “A transparent F&O research bench for disciplined strategy experiments before paper execution.” Personality: precise, skeptical, composed.
- **Brand Voice:** direct and evidence-aware; sample lines: “Research the setup. Respect the risk.” and “Synthetic session — no broker connection.”
- **Wordmark & Logo:** custom text wordmark “NSE / QUANT” with a compact bracketed waveform/strike-mark motif, rendered in CSS/SVG rather than a generic emoji.
- **Signature Brand Color:** electric chartreuse, used sparingly for the active research signal.

## Material constraints and serving

The current managed project is an empty flexible Web project on port 3000, with Server and Database disabled and auto-publish disabled. Configure a pinned Node package manager, explicit lifecycle build policy, React/Vite/TypeScript dependencies, and host-managed TypeScript diagnostics before application-code edits. Serve the single-page site via Vite on `0.0.0.0:3000`; create the route manifest before starting the dev server and verify its JSON route list after startup. The first deliverable remains in Preview and will not be published unless separately requested. No external data, broker services or secrets are required.
