/**
 * SIMULATED / SYNTHETIC RV-to-IV ratio posterior for NIFTY and BANKNIFTY.
 * This module uses no live market data and its outputs are illustrative only;
 * they are not investment advice or forecasts.
 *
 * Model: normal observations with fixed known sampling standard deviation and
 * a normal prior. For prior N(m0, v0), sample mean x-bar, n observations and
 * observation variance s², the conjugate posterior is normal with
 * v_n = 1/(1/v0 + n/s²), m_n = v_n(m0/v0 + n*x-bar/s²).
 */

export type RvIvSymbol = "NIFTY" | "BANKNIFTY";
export type DecisionBias = "sell-options" | "buy-options" | "neutral";

/** The complete simulated output contract; no extra fields are returned. */
export interface RvIvPosteriorResult {
  rv_iv_posterior_mean: number;
  rv_iv_credible_low: number;
  rv_iv_credible_high: number;
  decisionBias: DecisionBias;
}

/** Synthetic fixture observations, explicitly not historical market data. */
export const SIMULATED_RV_IV_FIXTURES: Readonly<Record<RvIvSymbol, readonly number[]>> = {
  NIFTY: [0.78, 0.82, 0.80, 0.84, 0.79, 0.81],
  BANKNIFTY: [1.18, 1.22, 1.19, 1.24, 1.21, 1.20],
};

const PRIOR_MEAN: Readonly<Record<RvIvSymbol, number>> = {
  NIFTY: 1,
  BANKNIFTY: 1,
};
const PRIOR_SD: Readonly<Record<RvIvSymbol, number>> = {
  NIFTY: 0.25,
  BANKNIFTY: 0.25,
};
/** Fixed assumed standard deviation of each synthetic ratio observation. */
export const SIMULATED_OBSERVATION_SD = 0.2;
/** Two-sided 95% normal credible interval critical value. */
export const NORMAL_95_Z = 1.959963984540054;

function assertSymbol(symbol: string): asserts symbol is RvIvSymbol {
  if (symbol !== "NIFTY" && symbol !== "BANKNIFTY") {
    throw new Error(`Unsupported symbol: ${symbol}. Expected NIFTY or BANKNIFTY.`);
  }
}

/**
 * Stateful sufficient-statistics updater for the conjugate posterior.
 * Each supplied ratio is treated as a synthetic independent normal sample.
 */
export class BayesianRvIvPosterior {
  readonly symbol: RvIvSymbol;
  private sampleCount = 0;
  private sampleSum = 0;

  constructor(symbol: RvIvSymbol, initialSamples: readonly number[] = []) {
    assertSymbol(symbol);
    this.symbol = symbol;
    this.update(initialSamples);
  }

  /** Add one or more synthetic RV/IV ratios; invalid/non-finite inputs fail. */
  update(samples: readonly number[]): this {
    for (const sample of samples) {
      if (!Number.isFinite(sample) || sample <= 0) {
        throw new Error("Synthetic RV/IV ratios must be finite positive numbers.");
      }
      this.sampleCount += 1;
      this.sampleSum += sample;
    }
    return this;
  }

  /** Return exactly the four documented simulated result fields. */
  result(): RvIvPosteriorResult {
    const priorVariance = PRIOR_SD[this.symbol] ** 2;
    const observationVariance = SIMULATED_OBSERVATION_SD ** 2;
    const precision = 1 / priorVariance + this.sampleCount / observationVariance;
    const posteriorVariance = 1 / precision;
    const posteriorMean = posteriorVariance * (
      PRIOR_MEAN[this.symbol] / priorVariance + this.sampleSum / observationVariance
    );
    const halfWidth = NORMAL_95_Z * Math.sqrt(posteriorVariance);
    const low = posteriorMean - halfWidth;
    const high = posteriorMean + halfWidth;

    let decisionBias: DecisionBias = "neutral";
    if (posteriorMean < 0.85 && high < 1.0) {
      decisionBias = "sell-options";
    } else if (posteriorMean > 1.15 && low > 1.0) {
      decisionBias = "buy-options";
    }

    return {
      rv_iv_posterior_mean: posteriorMean,
      rv_iv_credible_low: low,
      rv_iv_credible_high: high,
      decisionBias,
    };
  }
}

/** Convenience API to compute from supplied synthetic samples. */
export function estimateSimulatedRvIv(
  symbol: RvIvSymbol,
  samples: readonly number[],
): RvIvPosteriorResult {
  return new BayesianRvIvPosterior(symbol, samples).result();
}

/** Evaluate the built-in deterministic fixture for a supported symbol. */
export function getSimulatedRvIvFixture(symbol: RvIvSymbol): RvIvPosteriorResult {
  return estimateSimulatedRvIv(symbol, SIMULATED_RV_IV_FIXTURES[symbol]);
}
