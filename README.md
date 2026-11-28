# NSE Quant — Research Workbench

A browser-only prototype for NSE F&O strategy research and paper-trading demonstrations. The first release is a UI and synthetic simulation, not a brokerage product.

## Start locally

Requirements: Node.js 20+ and pnpm 10.18.0.

```bash
pnpm install
pnpm dev
```

Create a production bundle with `pnpm build`; run TypeScript checks with `pnpm check`. The app is served on port 3000 in the managed Preview.

## Workspaces

- **Overview:** illustrative synthetic index context, regime posterior, strategy ranking and locally enforced risk rails.
- **Strategy lab:** contextual strategy-arm ranking and visible mock regime/positioning features.
- **Backtest lab:** rolling-window demo with synthetic return fixtures, adjustable assumed costs and suspicious-result review gates.
- **Paper desk:** in-memory simulated positions, hard checks for per-trade capital risk, drawdown, concurrent-position and expiry/gamma limits, plus visible example stop/target rules.
- **Quantum lab:** isolated classical sketch of quantum-inspired feature-weighting/portfolio experiments; no circuit execution or connection to paper trading.
- **Trade journal:** session-memory-only closed simulation records and illustrative attribution.

The pure TypeScript demonstration helpers are in `src/lib/simulation.ts`. The shell, panels, and interaction states are in `src/App.tsx`; responsive styles live in `src/styles.css`.

## Explicit boundaries and limitations

This platform uses deterministic synthetic fixtures and in-memory browser state. It is **not connected to NSE, any broker, historical or real-time market data, an event calendar, or a live execution system**. No order/webhook endpoint, credential form, account persistence, or exchange order function is included. A “paper entry” only changes local UI state; its fill, price, P&L, OI, VIX, regime, and backtest metrics are not market observations.

Cost percentages and exit thresholds are editable research assumptions supplied for demonstration, not verified current exchange tariffs, tax guidance, or regulations. The UI does not establish SEBI/NSE compliance, Algo ID tagging, static-IP whitelisting, or authentication compliance. Broker/API statements in the initial concept were not independently verified. A production integration would require separate market-data/broker diligence, security and compliance review, production-grade risk controls, exchange/broker approval, and explicit authorization.

Quantum-inspired methods are research ideas only. This build has no Qiskit or PennyLane integration and makes no quantum advantage or expected-alpha claim. The adaptive selector is an illustrative ranking—not a trained contextual bandit. The backtest uses a fixed synthetic series, not historical NSE data, and lacks realistic contract roll, order-book, market-impact, and full brokerage/tax treatment.

**Research/educational purposes only. No investment advice or win-rate/performance guarantee is made.** Simulated returns do not represent actual trading. Nothing in this prototype should be relied upon to make an investment or trade decision.
