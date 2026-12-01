export type Strategy = 'Short straddle' | 'Iron condor' | 'Bull put spread' | 'Directional future' | 'Cash / no-trade';
export type MarketMode = 'LOW_VOL_TREND' | 'HIGH_VOL_TREND' | 'MEAN_REVERTING' | 'CRISIS';

export interface CostInputs {
  futuresSttPct: number;
  optionsSttPct: number;
  exchangeFuturesPct: number;
  exchangeOptionsPct: number;
  gstPct: number;
  liquidSlippagePct: number;
  otmSlippagePct: number;
}

export interface BacktestMetrics {
  winRate: number;
  profitFactor: number;
  sharpe: number;
  sortino: number;
  maxDrawdown: number;
  calmar: number;
  avgDuration: string;
  tailLoss: number;
  netPnl: number;
  totalCosts: number;
  trades: number;
}

export const DEFAULT_COSTS: CostInputs = {
  futuresSttPct: 0.05,
  optionsSttPct: 0.15,
  exchangeFuturesPct: 0.0035,
  exchangeOptionsPct: 0.035,
  gstPct: 18,
  liquidSlippagePct: 0.05,
  otmSlippagePct: 0.2,
};

/** Shared friction formula for both the synthetic sample and historical engine. Research assumptions only. */
export function frictionCost(costs: CostInputs, turnover: number, notional: number): number {
  const sttPct = costs.optionsSttPct * 0.75 + costs.futuresSttPct * 0.25;
  const exchangePct = costs.exchangeOptionsPct * 0.75 + costs.exchangeFuturesPct * 0.25;
  const slippagePct = (costs.liquidSlippagePct + costs.otmSlippagePct) / 2;
  const costRate = (sttPct + exchangePct + slippagePct) / 100;
  const gstOnCharges = ((exchangePct + 0.03) * costs.gstPct) / 10000;
  return (costRate + gstOnCharges) * turnover * notional;
}

export const STRATEGIES: { name: Strategy; short: string; bias: string; fit: string; score: number }[] = [
  { name: 'Iron condor', short: 'Defined-risk neutral', bias: 'RANGE', fit: '92%', score: 0.82 },
  { name: 'Bull put spread', short: 'Defined-risk bullish', bias: 'BULLISH', fit: '78%', score: 0.68 },
  { name: 'Short straddle', short: 'Short volatility', bias: 'NEUTRAL', fit: '61%', score: 0.55 },
  { name: 'Directional future', short: 'Trend-following', bias: 'TREND', fit: '48%', score: 0.39 },
  { name: 'Cash / no-trade', short: 'Preserve capital', bias: 'FLAT', fit: '—', score: 0.24 },
];

export const MOCK_FEATURES = [
  { label: 'India VIX · level', value: '14.82', unit: 'pts', note: 'Illustrative' },
  { label: 'VIX · 20d percentile', value: '38', unit: 'th', note: 'Below median' },
  { label: 'PCR · OI based', value: '1.08', unit: 'x', note: 'Near neutral' },
  { label: 'Expiry distance', value: '09', unit: 'days', note: 'Weekly cycle' },
  { label: 'ATM OI concentration', value: '64', unit: '%', note: 'Concentrated' },
  { label: 'Realized vol · 20d', value: '12.6', unit: '%', note: 'Annualized' },
  { label: 'Trend strength · ADX', value: '22.4', unit: 'pts', note: 'Moderate' },
  { label: 'ATM OI shift', value: '+8.2', unit: '%', note: 'Illustrative buildup' },
];

const SAMPLE_RETURNS = [0.014, -0.006, 0.009, 0.012, -0.021, 0.007, 0.011, -0.004, 0.018, -0.008, 0.006, 0.013, -0.011, 0.009, 0.005, -0.018, 0.015, 0.008, -0.003, 0.012, -0.007, 0.010, -0.014, 0.017, 0.004, -0.009, 0.013, 0.007, -0.005, 0.011];

export function simulateWalkForward(costs: CostInputs, seed = 0): BacktestMetrics {
  const returns = SAMPLE_RETURNS.map((r, i) => r * (1 + ((seed + i) % 5) * 0.018));
  const gross = returns.reduce((sum, r) => sum + r, 0);
  const averageTurnover = 1.65;
  const futuresWeight = 0.25;
  const optionsWeight = 1 - futuresWeight;
  const sttPct = costs.optionsSttPct * optionsWeight + costs.futuresSttPct * futuresWeight;
  const exchangePct = costs.exchangeOptionsPct * optionsWeight + costs.exchangeFuturesPct * futuresWeight;
  const slippagePct = (costs.liquidSlippagePct + costs.otmSlippagePct) / 2;
  const costRate = (sttPct + exchangePct + slippagePct) / 100;
  const gstOnCharges = ((exchangePct + 0.03) * costs.gstPct) / 10000;
  const totalCosts = (costRate + gstOnCharges) * averageTurnover * returns.length * 1000;
  const wins = returns.filter((r) => r > 0).length;
  const positive = returns.filter((r) => r > 0).reduce((sum, r) => sum + r, 0);
  const negative = Math.abs(returns.filter((r) => r < 0).reduce((sum, r) => sum + r, 0));
  let equity = 100000;
  let peak = equity;
  let maxDrawdown = 0;
  for (const r of returns) {
    equity *= 1 + r;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);
  }
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / returns.length;
  const downside = returns.filter((r) => r < 0);
  const downsideDev = Math.sqrt(downside.reduce((sum, r) => sum + r * r, 0) / returns.length);
  const sharpe = (mean / Math.sqrt(variance || 1)) * Math.sqrt(12);
  const netPnl = Math.round((gross * 100000) - totalCosts);
  const tail = [...returns].sort((a, b) => a - b).slice(0, Math.max(1, Math.ceil(returns.length * 0.05)));
  return {
    winRate: (wins / returns.length) * 100,
    profitFactor: positive / (negative || 1),
    sharpe,
    sortino: (mean / (downsideDev || 1)) * Math.sqrt(12),
    maxDrawdown: maxDrawdown * 100,
    calmar: (Math.max(0, netPnl / 100000) * 100) / (maxDrawdown * 100 || 1),
    avgDuration: '2h 18m',
    tailLoss: Math.abs(tail.reduce((sum, r) => sum + r, 0) / tail.length) * 100,
    netPnl,
    totalCosts,
    trades: returns.length,
  };
}

export function reviewWarnings(metrics: BacktestMetrics): string[] {
  const warnings: string[] = [];
  if (metrics.winRate > 85) warnings.push('Win rate > 85% — manual review required before any paper-promotion decision.');
  if (metrics.profitFactor > 5) warnings.push('Profit factor > 5 — inspect for overfit or data leakage before paper promotion.');
  if (metrics.sharpe > 3) warnings.push('Sharpe > 3 — independently validate assumptions and sample before paper promotion.');
  return warnings;
}

export interface SimPosition { id: number; strategy: Strategy; symbol: string; pnl: number; risk: number; regime: MarketMode }

export function checkPaperRisk(input: { capital: number; risk: number; drawdownPct: number; openPositions: number; daysToExpiry: number; highGamma: boolean; halted: boolean }): string | null {
  if (input.halted) return 'Paper kill switch is active.';
  if (input.risk > input.capital * 0.02) return 'Trade risk exceeds the 2% per-trade capital limit.';
  if (input.drawdownPct >= 10) return 'Portfolio drawdown reached the 10% hard stop.';
  if (input.openPositions >= 3) return 'Maximum of three concurrent paper positions reached.';
  if (input.daysToExpiry <= 2 && input.highGamma) return 'Entry blocked: expiry is within two days and illustrative gamma risk is high.';
  return null;
}
