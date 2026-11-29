/**
 * SIMULATED four-state HMM-style agreement wrapper.
 *
 * This is a deterministic illustrative wrapper around an injected Markov
 * transition matrix and current state. It is not trained, does not fetch market
 * data, and is not a standalone learned forecaster or investment advice.
 */

export const HMM_STATES = ["calm", "rising", "volatile", "falling"] as const;
export type HmmState = (typeof HMM_STATES)[number];
export type HmmTransitionMatrix = readonly (readonly [number, number, number, number])[];
export type HmmExplorationMode = "pure" | "adaptive";

export interface HmmAgreementResult {
  stateProbability: number;
  markovStayProbability: number;
  disagreement: number;
  uncertain: boolean;
  explorationMode: HmmExplorationMode;
}

/** Deterministic synthetic state labels/emissions; explicitly simulated. */
export const SIMULATED_HMM_FIXTURES: Readonly<Record< HmmState, {
  label: string;
  emission: number;
}>> = {
  calm: { label: "simulated-low-volatility", emission: 0.9 },
  rising: { label: "simulated-positive-momentum", emission: 0.8 },
  volatile: { label: "simulated-volatility-spike", emission: 0.7 },
  falling: { label: "simulated-negative-momentum", emission: 0.85 },
};

/** A reproducible example transition matrix; values are illustrative only. */
export const SIMULATED_HMM_TRANSITIONS: HmmTransitionMatrix = [
  [0.70, 0.15, 0.10, 0.05],
  [0.10, 0.65, 0.15, 0.10],
  [0.15, 0.20, 0.50, 0.15],
  [0.10, 0.10, 0.15, 0.65],
];

function validateMatrix(matrix: HmmTransitionMatrix): void {
  if (matrix.length !== 4) throw new Error("Transition matrix must have four rows.");
  for (const row of matrix) {
    if (row.length !== 4 || row.some((p) => !Number.isFinite(p) || p < 0 || p > 1)) {
      throw new Error("Each transition row must contain four finite probabilities in [0, 1].");
    }
    const total = row.reduce((sum, p) => sum + p, 0);
    if (Math.abs(total - 1) > 1e-9) throw new Error("Each transition row must sum to 1.");
  }
}

/**
 * Combine a Markov transition prior with deterministic synthetic emission
 * likelihoods. The emission profile is a fixed fixture, not a learned model.
 */
export function getHmmAgreement(
  transitionMatrix: HmmTransitionMatrix,
  currentState: HmmState,
): HmmAgreementResult {
  validateMatrix(transitionMatrix);
  const currentIndex = HMM_STATES.indexOf(currentState);
  if (currentIndex < 0) throw new Error(`Unsupported HMM state: ${currentState}`);

  const row = transitionMatrix[currentIndex];
  const weighted = HMM_STATES.map((state, index) =>
    row[index] * SIMULATED_HMM_FIXTURES[state].emission,
  );
  const total = weighted.reduce((sum, value) => sum + value, 0);
  const stateProbability = total === 0 ? 0 : weighted[currentIndex] / total;
  const markovStayProbability = row[currentIndex];
  const disagreement = Math.abs(stateProbability - markovStayProbability);
  const uncertain = disagreement > 0.20;

  return {
    stateProbability,
    markovStayProbability,
    disagreement,
    uncertain,
    explorationMode: uncertain ? "pure" : "adaptive",
  };
}
