/**
 * Simulated regime-transition estimates derived only from the supplied labels.
 * These are synthetic/demo outputs, not observed or predictive market data.
 */
export const REGIMES = [
  "low-vol trend",
  "high-vol trend",
  "mean-reverting",
  "crisis",
] as const;

export type Regime = (typeof REGIMES)[number];
export type TransitionMatrix = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

/** Simulated/synthetic Markov outputs; no live market data is used. */
export interface MarkovResult {
  /** Fixed ordering corresponding to rows and columns of transitionMatrix. */
  regimes: typeof REGIMES;
  /** Row-normalized, Laplace-smoothed synthetic transition probabilities. */
  transitionMatrix: TransitionMatrix;
  /** Index of currentRegime in REGIMES. */
  currentRegimeIndex: number;
  /** Simulated probability of staying in currentRegime at the next step. */
  probabilityOfStaying: number;
}

/**
 * Build a deterministic, Laplace-smoothed model from synthetic regime labels.
 * One count is added to every possible next regime for each source row.
 */
export function buildMarkovModel(
  labels: readonly Regime[],
  currentRegime: Regime,
): MarkovResult {
  const counts: number[][] = Array.from({ length: REGIMES.length }, () =>
    Array<number>(REGIMES.length).fill(0),
  );

  for (let i = 0; i + 1 < labels.length; i += 1) {
    const from = REGIMES.indexOf(labels[i]);
    const to = REGIMES.indexOf(labels[i + 1]);
    if (from >= 0 && to >= 0) counts[from][to] += 1;
  }

  const smoothed = counts.map((row) => row.map((count) => count + 1));
  const matrix = smoothed.map((row) => {
    const total = row.reduce((sum, count) => sum + count, 0);
    return row.map((count) => count / total);
  }) as TransitionMatrix;
  const currentRegimeIndex = REGIMES.indexOf(currentRegime);

  return {
    regimes: REGIMES,
    transitionMatrix: matrix,
    currentRegimeIndex,
    probabilityOfStaying: matrix[currentRegimeIndex][currentRegimeIndex],
  };
}

/** Simulated exploration guidance based on the supplied synthetic model. */
export interface ExplorationWidening {
  /** True when simulated P(stay) is below the fixed 0.60 threshold. */
  widenedExploration: boolean;
  /** Simulated confidence-interval multiplier; 1 when not widened. */
  confidenceIntervalWideningFactor: number;
}

/**
 * Determine simulated exploration widening. Below P(stay)=0.60, widen by
 * 1 + (0.60 - P(stay)); otherwise leave the interval unchanged (factor 1).
 */
export function getExplorationWidening(
  probabilityOfStaying: number,
): ExplorationWidening {
  const widenedExploration = probabilityOfStaying < 0.6;
  return {
    widenedExploration,
    confidenceIntervalWideningFactor: widenedExploration
      ? 1 + (0.6 - probabilityOfStaying)
      : 1,
  };
}
