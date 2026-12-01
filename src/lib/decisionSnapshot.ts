import { buildMarkovModel, getExplorationWidening, REGIMES, type Regime } from './models/markovChain';
import { getSimulatedRvIvFixture } from './models/bayesianRvIv';
import { adjustForHighVolTrend, egarch_leverage_term, garch_vol_forecast_t1 } from './models/garchEgarch';
import { getHmmAgreement, type HmmState } from './models/hmm';
import { selectStrikes, type OptionCandidate } from './strikeSelector';
import { createAcoSlicePlan } from './acoSlicer';
import { syntheticRangeRegime } from './liquidityFilters';
import { STRATEGIES, type Strategy } from './simulation';

export type IndexInstrument = 'NIFTY 50' | 'BANK NIFTY';
export interface DecisionSnapshot {
  instrument: IndexInstrument;
  capital: 5000 | 10000;
  selectedPoint: number;
  currentRegime: Regime;
  markov: ReturnType<typeof buildMarkovModel>;
  widening: ReturnType<typeof getExplorationWidening>;
  rvIv: ReturnType<typeof getSimulatedRvIvFixture>;
  garch: ReturnType<typeof garch_vol_forecast_t1>;
  egarch: ReturnType<typeof egarch_leverage_term>;
  positionAdjustment: ReturnType<typeof adjustForHighVolTrend>;
  hmm: ReturnType<typeof getHmmAgreement>;
  topStrategy: Strategy;
  strategyScores: { name: Strategy; score: number; confidenceLow: number; confidenceHigh: number }[];
  instruments: OptionCandidate[];
  instrumentMessage: string;
  aco: ReturnType<typeof createAcoSlicePlan>;
  riskVeto: string | null;
  timingMode: 'reduced-exploration' | 'adaptive' | 'pure-exploration';
  explorationRate: number;
  consolidation: boolean;
  liquiditySweep: boolean;
  synthetic: true;
}

const REGIME_AT_POINT: readonly Regime[] = ['mean-reverting', 'low-vol trend', 'mean-reverting', 'high-vol trend', 'low-vol trend', 'crisis', 'mean-reverting', 'high-vol trend', 'low-vol trend', 'mean-reverting', 'crisis', 'high-vol trend'];
const HMM_STATE_FOR_REGIME: Record<Regime, HmmState> = {
  'low-vol trend': 'calm', 'high-vol trend': 'volatile', 'mean-reverting': 'rising', crisis: 'falling',
};

function syntheticLabels(current: Regime, point: number, instrument: IndexInstrument): Regime[] {
  const shift = (point + (instrument === 'BANK NIFTY' ? 2 : 0)) % REGIMES.length;
  const base = Array.from({ length: 60 }, (_, i) => REGIMES[Math.floor(i / 5) % REGIMES.length]);
  const rotated = base.map((_, i) => REGIMES[(REGIMES.indexOf(base[i]) + shift) % REGIMES.length]);
  rotated[rotated.length - 1] = current;
  return rotated;
}

export function createDecisionSnapshot(input: {
  instrument: IndexInstrument;
  capital: 5000 | 10000;
  selectedPoint: number;
  selectedStrategy?: Strategy;
  timingAlertHigh?: boolean;
  liquiditySweep?: boolean;
  /** Optional observed context; fallbacks remain explicitly synthetic fixtures. */
  spot?: number;
  iv?: number;
  dte?: number;
  maxPain?: number;
  oiConcentration?: number;
  midPrice?: number;
}): DecisionSnapshot {
  const point = Math.max(0, Math.min(11, Math.floor(input.selectedPoint)));
  const instrument = input.instrument;
  const currentRegime = REGIME_AT_POINT[point];
  const markov = buildMarkovModel(syntheticLabels(currentRegime, point, instrument), currentRegime);
  const widening = getExplorationWidening(markov.probabilityOfStaying);
  const rvIv = getSimulatedRvIvFixture(instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY');
  const spot = input.spot ?? (instrument === 'NIFTY 50' ? 24318.4 : 48632.75);
  const garch = garch_vol_forecast_t1(instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY');
  const egarch = egarch_leverage_term(instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY');
  const positionAdjustment = adjustForHighVolTrend(currentRegime === 'high-vol trend', egarch.term, true);
  const hmm = getHmmAgreement(markov.transitionMatrix, HMM_STATE_FOR_REGIME[currentRegime]);
  const pureExploration = hmm.uncertain;
  const timingMode = pureExploration ? 'pure-exploration' : input.timingAlertHigh ? 'reduced-exploration' : 'adaptive';
  const consolidation = syntheticRangeRegime(point % 2 === 0 ? 0.0012 : 0.0021, garch.volatility * Math.sqrt(252)) === 'Consolidation';
  const structuralBias = rvIv.decisionBias;
  const strategyScores = STRATEGIES.map((arm, i) => {
    let score = arm.score;
    if (structuralBias === 'sell-options' && ['Iron condor', 'Short straddle', 'Bull put spread'].includes(arm.name)) score += 0.12;
    if (structuralBias === 'buy-options' && arm.name === 'Directional future') score += 0.16;
    if (consolidation && ['Iron condor', 'Short straddle'].includes(arm.name)) score += 0.18;
    if (consolidation && arm.name === 'Directional future') score -= 0.18;
    if (input.liquiditySweep && ['Iron condor', 'Short straddle'].includes(arm.name)) score += 0.25;
    if (input.liquiditySweep && arm.name === 'Directional future') score -= 0.40;
    if (pureExploration) score = 0.5 + (((i + point) % STRATEGIES.length) - 2) * 0.025;
    const half = 0.08 * widening.confidenceIntervalWideningFactor + (pureExploration ? 0.13 : 0);
    return { name: arm.name, score, confidenceLow: Math.max(0, score - half), confidenceHigh: Math.min(1, score + half) };
  }).sort((a, b) => b.score - a.score);
  const topStrategy = strategyScores[0].name;
  const chosenStrategy = input.selectedStrategy ?? topStrategy;
  const explorationRate = pureExploration ? 1 : input.timingAlertHigh ? 0.05 : 0.25;
  const selectorStrategy = chosenStrategy === 'Iron condor' ? 'iron_condor' : chosenStrategy === 'Bull put spread' ? 'bull_put_spread' : chosenStrategy === 'Short straddle' ? 'sell' : chosenStrategy === 'Directional future' ? 'buy' : 'any';
  const strikeSelection = selectStrikes({ capital: input.capital, spot, iv: input.iv ?? (instrument === 'NIFTY 50' ? 14.82 : 17.3), dte: input.dte ?? 2, strategy: selectorStrategy, rvIvBias: structuralBias === 'sell-options' ? 'overpriced' : structuralBias === 'buy-options' ? 'underpriced' : 'fair', maxPain: input.maxPain ?? (instrument === 'NIFTY 50' ? 24300 : 48600), oiConcentration: input.oiConcentration ?? 0.64, underlying: instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY' });
  const aco = createAcoSlicePlan({ quantity: instrument === 'NIFTY 50' ? 100 : 60, slices: 5, midPrice: input.midPrice ?? 142 + point * 0.7, depthPerLevel: 80, tickSize: 0.05, baseDelayMs: 300, initialPheromone: 1 });
  const riskVeto = strikeSelection.insufficientCapital ? strikeSelection.message : null;
  return { instrument, capital: input.capital, selectedPoint: point, currentRegime, markov, widening, rvIv, garch, egarch, positionAdjustment, hmm, topStrategy, strategyScores, instruments: strikeSelection.candidates, instrumentMessage: strikeSelection.message, aco, riskVeto, timingMode, explorationRate, consolidation, liquiditySweep: input.liquiditySweep ?? false, synthetic: true };
}
