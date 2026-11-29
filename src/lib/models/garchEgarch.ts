/**
 * Deterministic, synthetic volatility estimates for research/prototyping only.
 * These values are simulated, not calibrated to live NSE/index market data.
 * Variance units are squared return units; volatility units are return units.
 * Returns are represented as decimal simple returns (e.g. 0.01 = 1%).
 */

export interface SyntheticIndexSeries {
  index: string;
  returns: readonly number[];
}

export interface VolatilityEstimate {
  index: string;
  variance: number;
  volatility: number;
  simulated: true;
  units: 'decimal-return^2' | 'decimal-return';
}

export interface LeverageEstimate {
  index: string;
  term: number;
  logVariance: number;
  simulated: true;
  units: 'dimensionless';
  interpretation: string;
}

// Stable deterministic pseudo-series, seeded by index name; no randomness or I/O.
function syntheticReturns(index: string, length = 160): number[] {
  let seed = 2166136261;
  for (let i = 0; i < index.length; i++) seed = Math.imul(seed ^ index.charCodeAt(i), 16777619) >>> 0;
  const values: number[] = [];
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const u = (seed / 0x100000000) * 2 - 1;
    const regime = 1 + 0.35 * Math.sin((i + 1) * 0.17) + (i % 41 < 4 ? 1.2 : 0);
    // Add deterministic downside asymmetry to make the synthetic leverage signal meaningful.
    const shock = u < 0 ? u * 1.18 : u;
    values.push(shock * regime * 0.0075);
  }
  return values;
}

/** One-step GARCH(1,1) conditional variance forecast from deterministic synthetic returns. */
export function garch_vol_forecast_t1(index: string): VolatilityEstimate {
  const returns = syntheticReturns(index);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const centered = returns.map((value) => value - mean);
  const longRunVariance = centered.reduce((sum, value) => sum + value * value, 0) / centered.length;
  const omega = longRunVariance * 0.04;
  const alpha = 0.08;
  const beta = 0.90;
  let variance = longRunVariance;
  for (const residual of centered) variance = omega + alpha * residual * residual + beta * variance;
  const last = centered[centered.length - 1] ?? 0;
  const forecast = Math.max(0, omega + alpha * last * last + beta * variance);
  return {
    index,
    variance: forecast,
    volatility: Math.sqrt(forecast),
    simulated: true,
    units: 'decimal-return^2',
  };
}

/**
 * EGARCH(1,1) signed leverage estimate. Negative values indicate that downside
 * shocks raise conditional log-variance more than equally sized upside shocks.
 */
export function egarch_leverage_term(index: string): LeverageEstimate {
  const returns = syntheticReturns(index);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const scale = Math.sqrt(returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length) || 1;
  const z = returns.map((value) => (value - mean) / scale);
  const gamma = -0.18;
  const alpha = 0.12;
  const beta = 0.94;
  let logVariance = Math.log(scale * scale);
  let leverage = 0;
  for (const shock of z) {
    leverage = gamma * shock + alpha * (Math.abs(shock) - Math.sqrt(2 / Math.PI));
    logVariance = -0.06 + beta * logVariance + leverage;
  }
  return {
    index,
    term: leverage,
    logVariance,
    simulated: true,
    units: 'dimensionless',
    interpretation: 'Negative indicates asymmetric downside-shock variance impact; synthetic estimate only.',
  };
}

export interface PositionAdjustment {
  futuresStopMultiplier: number;
  optionSaleQuantityMultiplier: number;
  applied: boolean;
  absoluteRiskCapDecisionChanged: false;
}

/**
 * In a high-volatility trend, strongly negative leverage widens a futures stop
 * by 25% and cuts option-sale quantity to 75%. This helper never alters or
 * overrides an absolute risk-cap decision; callers must enforce that separately.
 */
export function adjustForHighVolTrend(
  highVolatilityTrend: boolean,
  leverageTerm: number,
  absoluteRiskCapDecision: boolean,
): PositionAdjustment {
  const applied = highVolatilityTrend && leverageTerm <= -0.25 && absoluteRiskCapDecision;
  return {
    futuresStopMultiplier: applied ? 1.25 : 1,
    optionSaleQuantityMultiplier: applied ? 0.75 : 1,
    applied,
    absoluteRiskCapDecisionChanged: false,
  };
}
