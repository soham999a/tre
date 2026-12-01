import { syntheticRangeRegime } from '../liquidityFilters';
import type { SquareOfNineLevels } from '../models/gannCycles';
import type { Candle } from '../data/marketData';

/** Classic floor-trader pivots computed from one completed daily candle. */
export interface PivotLevels {
  pivot: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}

export interface FibonacciLevels {
  high: number;
  low: number;
  levels: { ratio: number; value: number }[];
}

export interface SrLevel {
  label: string;
  value: number;
  kind: 'classic' | 'fibonacci' | 'gann' | 'oi';
}

export interface SweepEvent {
  side: 'support' | 'resistance';
  level: number;
  time: number;
  breachPoints: number;
  explanation: string;
}

export interface ZoneAnalysis {
  support: number;
  resistance: number;
  sweeps: SweepEvent[];
  zonesCrossed: number;
  atr: number;
  atrPct: number;
  realizedVol: number;
  consolidation: boolean;
  lastVolume: number;
  priorVolume: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function classicPivots(candle: Candle): PivotLevels {
  const pivot = (candle.high + candle.low + candle.close) / 3;
  const range = candle.high - candle.low;
  return {
    pivot: round2(pivot),
    r1: round2(2 * pivot - candle.low),
    r2: round2(pivot + range),
    r3: round2(candle.high + 2 * (pivot - candle.low)),
    s1: round2(2 * pivot - candle.high),
    s2: round2(pivot - range),
    s3: round2(candle.low - 2 * (candle.high - pivot)),
  };
}

/** Fibonacci retracements of the swing high/low in a trailing candle window. */
export function fibonacciRetracements(candles: Candle[], lookback = 40): FibonacciLevels {
  const window = candles.slice(-Math.max(5, lookback));
  const high = Math.max(...window.map((candle) => candle.high));
  const low = Math.min(...window.map((candle) => candle.low));
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  return {
    high: round2(high),
    low: round2(low),
    levels: ratios.map((ratio) => ({ ratio, value: round2(high - (high - low) * ratio) })),
  };
}

/** Combined level book used by the chart, research context and paper gate. */
export function buildSrLevels(
  daily: Candle[],
  options: { gann?: SquareOfNineLevels; oiWall?: number; lookback?: number } = {},
): SrLevel[] {
  if (daily.length === 0) return [];
  const pivots = classicPivots(daily[daily.length - 1]);
  const fib = fibonacciRetracements(daily, options.lookback ?? 40);
  const levels: SrLevel[] = [
    ...Object.entries(pivots).map(([key, value]) => ({ label: key.toUpperCase(), value, kind: 'classic' as const })),
    ...fib.levels.map(({ ratio, value }) => ({ label: `FIB ${ratio}`, value, kind: 'fibonacci' as const })),
  ];
  if (options.gann) {
    for (const [key, group] of Object.entries(options.gann)) {
      levels.push({ label: `GANN ${key} DN`, value: group.down, kind: 'gann' });
      levels.push({ label: `GANN ${key} UP`, value: group.up, kind: 'gann' });
    }
  }
  if (Number.isFinite(options.oiWall)) {
    levels.push({ label: 'OI WALL', value: options.oiWall as number, kind: 'oi' });
  }
  return levels.sort((a, b) => a.value - b.value);
}

export function atr(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const ranges = candles.slice(-(period + 1)).map((candle, index, list) => {
    if (index === 0) return candle.high - candle.low;
    const previousClose = list[index - 1].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  return ranges.reduce((sum, value) => sum + value, 0) / ranges.length;
}

export function realizedVolatility(candles: Candle[], period = 20): number {
  const slice = candles.slice(-(period + 1));
  if (slice.length < 3) return 0;
  const returns = slice.slice(1).map((candle, i) => (candle.close - slice[i].close) / slice[i].close);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
  return Math.sqrt(variance * 252);
}

/** Data-driven replacement for the manual sweep/chop/consolidation toggles. */
export function analyzeZones(intraday: Candle[], daily: Candle[], levels: SrLevel[]): ZoneAnalysis {
  const lastPrice = daily.length ? daily[daily.length - 1].close : intraday.length ? intraday[intraday.length - 1].close : 0;
  const below = levels.filter((level) => level.value < lastPrice).sort((a, b) => b.value - a.value);
  const above = levels.filter((level) => level.value > lastPrice).sort((a, b) => a.value - b.value);
  const support = below[0]?.value ?? lastPrice * 0.99;
  const resistance = above[0]?.value ?? lastPrice * 1.01;

  const sweeps: SweepEvent[] = [];
  const seen = new Set<string>();
  for (let i = Math.max(1, intraday.length - 80); i < intraday.length; i++) {
    const candle = intraday[i];
    const prior = intraday[i - 1];
    for (const level of levels) {
      const breachBelow = level.value - candle.low;
      const breachAbove = candle.high - level.value;
      const isSupport = breachBelow >= 10 && breachBelow <= 20 && candle.close > level.value;
      const isResistance = breachAbove >= 10 && breachAbove <= 20 && candle.close < level.value;
      const smallPct = (v: number) => v / Math.max(1, candle.close) >= 0.001 && v / Math.max(1, candle.close) <= 0.003;
      const key = `${level.label}-${level.value}-${i < intraday.length - 10 ? 'old' : 'recent'}`;
      if (seen.has(key)) continue;
      if (isSupport && (prior.volume > candle.volume || smallPct(breachBelow))) {
        seen.add(key);
        sweeps.push({ side: 'support', level: level.value, time: candle.time, breachPoints: round2(breachBelow), explanation: `Support ${level.label} swept ${round2(breachBelow)} pts, close recovered on falling volume.` });
      } else if (isResistance && (prior.volume > candle.volume || smallPct(breachAbove))) {
        seen.add(key);
        sweeps.push({ side: 'resistance', level: level.value, time: candle.time, breachPoints: round2(breachAbove), explanation: `Resistance ${level.label} swept ${round2(breachAbove)} pts, close rejected on falling volume.` });
      }
    }
  }

  const session = intraday.slice(-30);
  const crossed = new Set<string>();
  for (let i = 1; i < session.length; i++) {
    const before = session[i - 1].close;
    const after = session[i].close;
    for (const level of levels) {
      if ((before < level.value && after > level.value) || (before > level.value && after < level.value)) {
        crossed.add(`${level.kind}-${level.value}`);
      }
    }
  }

  const atrValue = atr(daily);
  const atrPct = lastPrice ? atrValue / lastPrice : 0;
  const vol = realizedVolatility(daily);
  return {
    support: round2(support),
    resistance: round2(resistance),
    sweeps: sweeps.slice(-6),
    zonesCrossed: crossed.size,
    atr: round2(atrValue),
    atrPct: Math.round(atrPct * 10000) / 10000,
    realizedVol: Math.round(vol * 10000) / 10000,
    consolidation: syntheticRangeRegime(atrPct, vol, 0.015, 0.18) === 'Consolidation',
    lastVolume: intraday.length ? intraday[intraday.length - 1].volume : 0,
    priorVolume: intraday.length > 1 ? intraday[intraday.length - 2].volume : 0,
  };
}
