import { analyzeZones, atr, buildSrLevels, realizedVolatility } from './analysis/supportResistance';
import type { Candle } from './data/marketData';
import { createDecisionSnapshot, type IndexInstrument } from './decisionSnapshot';
import { detectChopVeto } from './liquidityFilters';
import { getTimingOutput, squareOfNine } from './models/gannCycles';
import type { Regime } from './models/markovChain';
import { checkPaperRisk, type Strategy } from './simulation';

/**
 * Offline replay of the research stack over archived candles only.
 *
 * No live adapter, broker call, order, credential or network request is used.
 * Candle-derived inputs (spot, ATR, realized vol, S/R, sweep evidence, timing
 * swing length) are historical. The Markov / GARCH / HMM / bandit / ACO model
 * internals remain deterministic illustrative simulations and are labelled as
 * such in the UI.
 */

export interface ReplayRow {
  date: string;
  spot: number;
  regime: Regime;
  realizedVol: number;
  atrPct: number;
  topStrategy: Strategy;
  timingAlert: string;
  swingDays: number;
  sweeps: number;
  zonesCrossed: number;
  consolidation: boolean;
  chopVeto: boolean;
  riskAllowed: boolean;
  riskBlocked: boolean;
  snapshotVeto: string | null;
  markovStay: number;
  hmmUncertain: boolean;
  explorationRate: number;
  strikeCount: number;
  acoSlices: number;
}

export interface HistoricalReplayResult {
  instrument: IndexInstrument;
  rows: ReplayRow[];
  counts: {
    checkpoints: number;
    highTiming: number;
    sweepSteps: number;
    chopSteps: number;
    consolidationSteps: number;
    riskAllowedSteps: number;
    riskBlockedSteps: number;
    snapshotVetoSteps: number;
  };
  byRegime: Record<string, number>;
  byStrategy: Record<string, number>;
  dataNote: string;
}

const POINT_FOR_REGIME: Record<Regime, number> = {
  'low-vol trend': 1,
  'high-vol trend': 3,
  'mean-reverting': 0,
  crisis: 5,
};

const dateOf = (candle: Candle) => new Date(candle.time * 1000).toISOString().slice(0, 10);

function regimeFromHistory(history: Candle[]): { regime: Regime; rv: number; atrPct: number } {
  const window = history.slice(-21);
  const last = window[window.length - 1];
  const rv = realizedVolatility(window, 20);
  const trend = window.length > 1 && window[0].close > 0 ? last.close / window[0].close - 1 : 0;
  const atrPct = last.close > 0 ? atr(window, 14) / last.close : 0;
  let regime: Regime;
  if (rv > 0.35 && trend < -0.05) regime = 'crisis';
  else if (rv > 0.25 || Math.abs(trend) > 0.08) regime = 'high-vol trend';
  else if (Math.abs(trend) < 0.02 && atrPct < 0.015) regime = 'mean-reverting';
  else regime = 'low-vol trend';
  return { regime, rv, atrPct };
}

function swingFromHistory(history: Candle[]): { days: number; pivotType: 'high' | 'low' } {
  const recent = history.slice(-30);
  let highIndex = 0;
  let lowIndex = 0;
  recent.forEach((candle, index) => {
    if (candle.high > recent[highIndex].high) highIndex = index;
    if (candle.low < recent[lowIndex].low) lowIndex = index;
  });
  const useHigh = highIndex >= lowIndex;
  const pivotIndex = useHigh ? highIndex : lowIndex;
  return { days: Math.max(1, recent.length - 1 - pivotIndex), pivotType: useHigh ? 'high' : 'low' };
}

function bump(record: Record<string, number>, key: string) {
  record[key] = (record[key] ?? 0) + 1;
}

export function runHistoricalReplay(
  daily: Candle[],
  intraday: Candle[],
  instrument: IndexInstrument,
): HistoricalReplayResult {
  const candles = [...daily].sort((a, b) => a.time - b.time);
  const monthStarts: number[] = [];
  candles.forEach((candle, index) => {
    const month = dateOf(candle).slice(0, 7);
    if (index === 0 || month !== dateOf(candles[index - 1]).slice(0, 7)) monthStarts.push(index);
  });

  const rows: ReplayRow[] = [];
  const counts: HistoricalReplayResult['counts'] = {
    checkpoints: 0,
    highTiming: 0,
    sweepSteps: 0,
    chopSteps: 0,
    consolidationSteps: 0,
    riskAllowedSteps: 0,
    riskBlockedSteps: 0,
    snapshotVetoSteps: 0,
  };
  const byRegime: Record<string, number> = {};
  const byStrategy: Record<string, number> = {};

  for (const start of monthStarts) {
    if (start < 126) continue;
    const history = candles.slice(0, start + 1);
    const last = history[history.length - 1];
    const context = regimeFromHistory(history);
    const spot = last.close;
    const levels = buildSrLevels(history, { gann: squareOfNine(spot), oiWall: spot });
    const zone = analyzeZones(intraday, history, levels);
    const swing = swingFromHistory(history);
    const timing = getTimingOutput({ date: dateOf(last), swingDays: swing.days, pivotType: swing.pivotType });
    const chop = detectChopVeto(zone.zonesCrossed, 0, 0);
    const capital = 250000;
    const riskAllowed = checkPaperRisk({ capital, risk: capital * 0.0125, drawdownPct: 2.8, openPositions: 0, daysToExpiry: 2, highGamma: false, halted: false }) === null;
    const riskBlocked = checkPaperRisk({ capital, risk: capital * 0.025, drawdownPct: 2.8, openPositions: 0, daysToExpiry: 2, highGamma: false, halted: false }) !== null;
    const snapshot = createDecisionSnapshot({
      instrument,
      capital: 10000,
      selectedPoint: POINT_FOR_REGIME[context.regime],
      timingAlertHigh: timing.timing_alert === 'High',
      liquiditySweep: zone.sweeps.length > 0 || chop.veto,
      spot,
      iv: Math.max(5, context.rv * 100),
      dte: 2,
      maxPain: Math.round(spot / 100) * 100,
      oiConcentration: 0.64,
      midPrice: Math.max(20, zone.atr * 0.4),
    });

    const row: ReplayRow = {
      date: dateOf(last),
      spot,
      regime: context.regime,
      realizedVol: context.rv,
      atrPct: context.atrPct,
      topStrategy: snapshot.topStrategy,
      timingAlert: timing.timing_alert,
      swingDays: swing.days,
      sweeps: zone.sweeps.length,
      zonesCrossed: zone.zonesCrossed,
      consolidation: zone.consolidation,
      chopVeto: chop.veto,
      riskAllowed,
      riskBlocked,
      snapshotVeto: snapshot.riskVeto,
      markovStay: snapshot.markov.probabilityOfStaying,
      hmmUncertain: snapshot.hmm.uncertain,
      explorationRate: snapshot.explorationRate,
      strikeCount: snapshot.instruments.length,
      acoSlices: snapshot.aco.children.length,
    };
    rows.push(row);
    bump(byRegime, context.regime);
    bump(byStrategy, snapshot.topStrategy);
    counts.checkpoints += 1;
    if (timing.timing_alert === 'High') counts.highTiming += 1;
    if (zone.sweeps.length > 0) counts.sweepSteps += 1;
    if (chop.veto) counts.chopSteps += 1;
    if (zone.consolidation) counts.consolidationSteps += 1;
    if (riskAllowed) counts.riskAllowedSteps += 1;
    if (riskBlocked) counts.riskBlockedSteps += 1;
    if (snapshot.riskVeto) counts.snapshotVetoSteps += 1;
  }

  return {
    instrument,
    rows,
    counts,
    byRegime,
    byStrategy,
    dataNote: `${candles.length ? dateOf(candles[0]) : 'n/a'}–${candles.length ? dateOf(candles[candles.length - 1]) : 'n/a'} archived candles only. Regime, ATR/RV, S/R, sweep, chop and swing-length inputs are candle-derived; Markov/GARCH/HMM/bandit/ACO internals remain illustrative. No live feed, no broker, no order.`,
  };
}
