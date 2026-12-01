import { analyzeZones, atr, buildSrLevels, classicPivots, fibonacciRetracements, realizedVolatility } from './analysis/supportResistance';
import type { Candle } from './data/marketData';
import { createDecisionSnapshot, type IndexInstrument } from './decisionSnapshot';
import { detectChopVeto } from './liquidityFilters';
import { getTimingOutput, isInSyntheticNewsWindow, squareOfNine } from './models/gannCycles';
import type { Regime } from './models/markovChain';
import { checkPaperRisk, frictionCost, STRATEGIES, type CostInputs, type Strategy } from './simulation';

/**
 * Single-day, per-algorithm research runner.
 *
 * Uses only bundled historical candles. Intraday rows are evaluated bar by bar
 * with entry on the following 15-minute open. If a date has no bundled 15-minute
 * candles, the UI falls back to a completed daily-bar proxy that is explicitly
 * labelled as not an executable intra-day fill. Option-arm P&L is a simplified
 * payoff proxy, not an option-chain quote. No broker, order or live feed is used.
 */

export type DayPath = 'INTRADAY 15m' | 'DAILY BAR PROXY';
export type DayRunnerCategory = 'SIGNAL ALGORITHM' | 'STRATEGY ARM' | 'RISK GATE' | 'EXECUTION PLAN';
export type DayRunnerGate = 'PASS' | 'BLOCK' | 'NO TRADE' | 'INFO';

export interface DayRunnerRow {
  id: string;
  category: DayRunnerCategory;
  name: string;
  signal: string;
  context: string;
  gate: DayRunnerGate;
  reason: string;
  entry: number | null;
  exit: number | null;
  pnl: number | null;
  cost: number | null;
  /** Raw signal outcome when a veto stopped the trade. Never an executed P&L. */
  whatIfPnl?: number | null;
  /** Unrounded values used when rescaling the cached year replay to a new capital. */
  rawPnl?: number | null;
  rawWhatIfPnl?: number | null;
  whatIfEntry?: number | null;
  whatIfExit?: number | null;
  bars: number;
  path: DayPath;
}

export interface DayRunnerResult {
  instrument: IndexInstrument;
  date: string;
  capital: number;
  path: DayPath;
  available: boolean;
  error: string;
  open: number;
  high: number;
  low: number;
  close: number;
  previousClose: number;
  historyCount: number;
  intradayCount: number;
  regime: Regime;
  rv: number;
  atr: number;
  atrPct: number;
  trend: number;
  swingDays: number;
  timing: ReturnType<typeof getTimingOutput>;
  support: number;
  resistance: number;
  pivotS1: number;
  pivotR1: number;
  fib618: number;
  sweeps: number;
  zonesCrossed: number;
  consolidation: boolean;
  chopVeto: boolean;
  sweepVeto: boolean;
  newsBlackout: string;
  topArm: Strategy;
  strategyScores: { name: Strategy; score: number }[];
  acoSlices: number;
  strikeCandidates: number;
  snapshotVeto: string | null;
  risk125: { allowed: boolean; reason: string };
  risk25: { allowed: boolean; reason: string };
  rows: DayRunnerRow[];
  summary: { evaluated: number; pass: number; block: number; noTrade: number; rowPnlSum: number; costs: number };
  note: string;
}

/** The one number shown in the simple view for a single day. */
export interface DayPnlView {
  focus: DayRunnerRow | null;
  isTrade: boolean;
  isWhatIf: boolean;
  pnl: number;
  rawPnl: number;
  entry: number | null;
  exit: number | null;
}

export interface MonthPnlEntry {
  date: string;
  focusName: string;
  pnl: number;
  rawPnl: number;
  isTrade: boolean;
  isWhatIf: boolean;
}

export interface PeriodPnlSummary {
  entries: MonthPnlEntry[];
  paperTotal: number;
  whatIfTotal: number;
  tradeDays: number;
  flatDays: number;
  days: number;
}

export function dayPnlView(result: DayRunnerResult | null): DayPnlView {
  const eligible = (row: DayRunnerRow) =>
    (row.category === 'SIGNAL ALGORITHM' || row.category === 'STRATEGY ARM') && row.name !== 'Cash / no-trade';
  const passFocus = result?.rows.find((row) => eligible(row) && row.gate === 'PASS' && row.pnl !== null);
  const whatIfFocus = result?.rows.find((row) => eligible(row) && row.pnl === null && row.whatIfPnl !== null);
  const focus = passFocus ?? whatIfFocus ?? result?.rows.find((row) => row.name === 'Cash / no-trade') ?? null;
  const whatIfPnl = focus?.whatIfPnl ?? null;
  const isTrade = Boolean(passFocus);
  const isWhatIf = !isTrade && focus?.pnl === null && whatIfPnl !== null;
  const pnl = isTrade ? focus?.pnl ?? 0 : isWhatIf ? whatIfPnl ?? 0 : 0;
  const rawPnl = isTrade ? focus?.rawPnl ?? pnl : isWhatIf ? focus?.rawWhatIfPnl ?? pnl : 0;
  const entry = isTrade ? focus?.entry ?? null : isWhatIf ? focus?.whatIfEntry ?? null : null;
  const exit = isTrade ? focus?.exit ?? null : isWhatIf ? focus?.whatIfExit ?? null : null;
  return { focus, isTrade, isWhatIf, pnl, rawPnl, entry, exit };
}

export const candleDate = (candle: Candle) => new Date(candle.time * 1000).toISOString().slice(0, 10);

export const DAY_RUNNER_DEFAULT_CAPITAL = 100000;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const price = (value: number | null) => value === null ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const moneyLabel = (value: number) => `₹${round(value, 0).toLocaleString('en-IN')}`;

type Direction = 'LONG' | 'SHORT';
type SignalKind = 'bounce' | 'rejection' | 'breakout' | 'breakdown';

interface SignalHit {
  index: number;
  direction: Direction;
  detail: string;
}

interface SignalDefinition {
  id: string;
  name: string;
  kind: SignalKind;
}

const SIGNAL_RULES: SignalDefinition[] = [
  { id: 'classic-s1', name: 'Classic S1 bounce', kind: 'bounce' },
  { id: 'classic-r1', name: 'Classic R1 rejection', kind: 'rejection' },
  { id: 'fib-618-breakout', name: 'Fib 61.8% breakout', kind: 'breakout' },
  { id: 'fib-618-breakdown', name: 'Fib 61.8% breakdown', kind: 'breakdown' },
];

const POINT_FOR_REGIME: Record<Regime, number> = {
  'low-vol trend': 1,
  'high-vol trend': 3,
  'mean-reverting': 0,
  crisis: 5,
};

function regimeFromHistory(history: Candle[]): { regime: Regime; rv: number; atrPct: number; trend: number } {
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
  return { regime, rv, atrPct, trend };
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

function findSignal(
  bars: Candle[],
  priorClose: number,
  rule: SignalRuleLevels,
  allowFinalBar: boolean,
): SignalHit | null {
  const last = allowFinalBar ? bars.length - 1 : bars.length - 2;
  for (let i = 0; i <= last; i += 1) {
    const candle = bars[i];
    const previousClose = i === 0 ? priorClose : bars[i - 1].close;
    if (rule.kind === 'bounce' && candle.low <= rule.s1 * 1.003 && candle.close > candle.open && candle.close > rule.s1) {
      return { index: i, direction: 'LONG', detail: `Low ${price(candle.low)} tagged S1 ${price(rule.s1)} and close recovered above it.` };
    }
    if (rule.kind === 'rejection' && candle.high >= rule.r1 * 0.997 && candle.close < candle.open && candle.close < rule.r1) {
      return { index: i, direction: 'SHORT', detail: `High ${price(candle.high)} tagged R1 ${price(rule.r1)} and close rejected below it.` };
    }
    if (rule.kind === 'breakout' && previousClose <= rule.fib618 && candle.close > rule.fib618) {
      return { index: i, direction: 'LONG', detail: `Close ${price(candle.close)} crossed above Fib 61.8% ${price(rule.fib618)}.` };
    }
    if (rule.kind === 'breakdown' && previousClose >= rule.fib618 && candle.close < rule.fib618) {
      return { index: i, direction: 'SHORT', detail: `Close ${price(candle.close)} crossed below Fib 61.8% ${price(rule.fib618)}.` };
    }
  }
  return null;
}

interface SignalRuleLevels extends SignalDefinition {
  s1: number;
  r1: number;
  fib618: number;
}

function evaluateExit(
  bars: Candle[],
  entryIndex: number,
  entry: number,
  direction: Direction,
  atrValue: number,
): { exit: number; exitIndex: number; stop: number; target: number; stopped: boolean; targeted: boolean } {
  const stopDistance = (1.5 * atrValue) / entry;
  const targetDistance = (2 * atrValue) / entry;
  const stop = direction === 'LONG' ? entry * (1 - stopDistance) : entry * (1 + stopDistance);
  const target = direction === 'LONG' ? entry * (1 + targetDistance) : entry * (1 - targetDistance);
  let exit = bars[entryIndex].close;
  let exitIndex = entryIndex;
  let stopped = false;
  let targeted = false;
  for (let j = entryIndex; j < bars.length; j += 1) {
    const path = bars[j];
    // Conservative research convention: if one bar touches both levels, treat the stop as first.
    if (direction === 'LONG' && path.low <= stop) { exit = stop; exitIndex = j; stopped = true; break; }
    if (direction === 'SHORT' && path.high >= stop) { exit = stop; exitIndex = j; stopped = true; break; }
    if (direction === 'LONG' && path.high >= target) { exit = target; exitIndex = j; targeted = true; break; }
    if (direction === 'SHORT' && path.low <= target) { exit = target; exitIndex = j; targeted = true; break; }
    exit = path.close;
    exitIndex = j;
  }
  return { exit, exitIndex, stop, target, stopped, targeted };
}

function emptyResult(instrument: IndexInstrument, date: string, error: string, note: string, capital: number): DayRunnerResult {
  return {
    instrument, date, capital, path: 'DAILY BAR PROXY', available: false, error,
    open: 0, high: 0, low: 0, close: 0, previousClose: 0,
    historyCount: 0, intradayCount: 0,
    regime: 'mean-reverting', rv: 0, atr: 0, atrPct: 0, trend: 0, swingDays: 0,
    timing: { timing_alert: 'Low', reason: 'No data', pressureDate: false, cycleCompletions: [], pivotType: 'low', swingDays: 0, simulated: true },
    support: 0, resistance: 0, pivotS1: 0, pivotR1: 0, fib618: 0,
    sweeps: 0, zonesCrossed: 0, consolidation: false, chopVeto: false, sweepVeto: false, newsBlackout: '',
    topArm: 'Cash / no-trade', strategyScores: [], acoSlices: 0, strikeCandidates: 0, snapshotVeto: null,
    risk125: { allowed: false, reason: 'No data' }, risk25: { allowed: false, reason: 'No data' },
    rows: [], summary: { evaluated: 0, pass: 0, block: 0, noTrade: 0, rowPnlSum: 0, costs: 0 }, note,
  };
}

export function runSingleDay(
  daily: Candle[],
  intraday: Candle[],
  instrument: IndexInstrument,
  date: string,
  costs: CostInputs,
  simulatedCapital = DAY_RUNNER_DEFAULT_CAPITAL,
): DayRunnerResult {
  const capital = Number.isFinite(simulatedCapital) && simulatedCapital > 0 ? simulatedCapital : DAY_RUNNER_DEFAULT_CAPITAL;
  const note = `Bundled public candles only. P&L and friction are scaled to ${moneyLabel(capital)} simulated notional capital; risk gates use the same base. Levels use completed prior sessions; option-arm P&L is a synthetic payoff proxy, not an option-chain quote. Paper research only.`;
  const candles = [...daily].sort((a, b) => a.time - b.time);
  const dayIndex = candles.findIndex((candle) => candleDate(candle) === date);
  if (dayIndex < 126) {
    return emptyResult(instrument, date, dayIndex < 0 ? 'No bundled daily candle for this date.' : 'At least 126 prior sessions are required for levels.', note, capital);
  }

  const history = candles.slice(0, dayIndex);
  const day = candles[dayIndex];
  const dayBars = intraday
    .filter((candle) => candleDate(candle) === date)
    .sort((a, b) => a.time - b.time);
  const path: DayPath = dayBars.length >= 2 ? 'INTRADAY 15m' : 'DAILY BAR PROXY';
  const evaluatedBars = path === 'INTRADAY 15m' ? dayBars : [day];
  const previousClose = history[history.length - 1].close;

  const context = regimeFromHistory(history);
  const swing = swingFromHistory(history);
  const timing = getTimingOutput({ date, swingDays: swing.days, pivotType: swing.pivotType });
  const pivots = classicPivots(history[history.length - 1]);
  const fib = fibonacciRetracements(history, 60);
  const fib618 = fib.levels.find((level) => level.ratio === 0.618)?.value ?? pivots.pivot;
  const atrValue = atr(history, 14);
  const levels = buildSrLevels(history, { gann: squareOfNine(previousClose), oiWall: previousClose });
  const zone = analyzeZones(evaluatedBars, history, levels);
  const chop = detectChopVeto(zone.zonesCrossed, 0, 0);
  const sweepVeto = zone.sweeps.length > 0;
  const news = isInSyntheticNewsWindow(date, '10:30');
  const risk125Reason = checkPaperRisk({ capital, risk: capital * 0.0125, drawdownPct: 2.8, openPositions: 0, daysToExpiry: 2, highGamma: false, halted: false });
  const risk25Reason = checkPaperRisk({ capital, risk: capital * 0.025, drawdownPct: 2.8, openPositions: 0, daysToExpiry: 2, highGamma: false, halted: false });
  const risk125 = { allowed: risk125Reason === null, reason: risk125Reason ?? `${moneyLabel(capital * 0.0125)} risk on ${moneyLabel(capital)} simulated capital is inside the 2% hard cap.` };
  const risk25 = { allowed: risk25Reason === null, reason: risk25Reason ?? `${moneyLabel(capital * 0.025)} scenario is over the 2% per-trade cap.` };

  const snapshot = createDecisionSnapshot({
    instrument,
    capital: 10000,
    selectedPoint: POINT_FOR_REGIME[context.regime],
    timingAlertHigh: timing.timing_alert === 'High',
    liquiditySweep: sweepVeto || chop.veto,
    spot: day.open,
    iv: Math.max(5, context.rv * 100),
    dte: 2,
    maxPain: Math.round(day.open / 100) * 100,
    oiConcentration: 0.64,
    midPrice: Math.max(20, atrValue * 0.4),
  });
  const costPerTrade = frictionCost(costs, 1.65, capital);
  const rows: DayRunnerRow[] = [];
  const sharedBlock = (): { gate: DayRunnerGate; reason: string } | null => {
    if (news) return { gate: 'BLOCK', reason: `${news.label} mock window · entries halted in this illustrative flow.` };
    if (chop.veto) return { gate: 'BLOCK', reason: chop.reason };
    if (!risk125.allowed) return { gate: 'BLOCK', reason: risk125.reason };
    return null;
  };

  const rules: SignalRuleLevels[] = SIGNAL_RULES.map((rule) => ({ ...rule, s1: pivots.s1, r1: pivots.r1, fib618 }));
  const signals = new Map<string, { hit: SignalHit; direction: Direction }>();
  for (const rule of rules) {
    const hit = findSignal(evaluatedBars, previousClose, rule, path === 'DAILY BAR PROXY');
    const shared = sharedBlock();
    let gate: DayRunnerGate = 'PASS';
    let reason = `Signal found on ${path === 'INTRADAY 15m' ? '15-minute' : 'completed daily'} bar; 1.25% risk PASS.`;
    if (shared) {
      gate = shared.gate;
      reason = shared.reason;
    } else if (!hit) {
      gate = 'NO TRADE';
      reason = `No ${rule.name} trigger on this date's ${path === 'INTRADAY 15m' ? '15-minute candles' : 'completed daily bar'}.`;
    } else if (hit.index >= evaluatedBars.length - 1 && path === 'INTRADAY 15m') {
      gate = 'NO TRADE';
      reason = 'Trigger appeared on the final bar; no following bar is available for a next-open paper fill.';
    } else if (sweepVeto && (rule.kind === 'bounce' || rule.kind === 'breakout')) {
      gate = 'BLOCK';
      reason = `${zone.sweeps.length} historical sweep(s) detected; breakout entries are vetoed. Mean-reversion arms remain under review.`;
    } else if (timing.timing_alert === 'High' && hit.direction === 'LONG') {
      gate = 'BLOCK';
      reason = `High timing alert (${timing.reason}); a synthetic 15-minute close beyond a Gann level would be required before a directional paper entry.`;
    }
    const canEvaluate = Boolean(hit && !(hit.index >= evaluatedBars.length - 1 && path === 'INTRADAY 15m'));
    const allowed = gate === 'PASS' && canEvaluate;
    let entry: number | null = null;
    let exit: number | null = null;
    let pnl: number | null = null;
    let cost: number | null = null;
    let barsHeld = 0;
    let whatIfEntry: number | null = null;
    let whatIfExit: number | null = null;
    let whatIfPnl: number | null = null;
    let rawPnl: number | null = null;
    let rawWhatIfPnl: number | null = null;
    let rawBars = 0;
    let detail = hit?.detail ?? 'No trigger.';
    if (hit && canEvaluate) {
      let rawEntry: number;
      let rawExit: number;
      if (path === 'INTRADAY 15m') {
        rawEntry = evaluatedBars[hit.index + 1].open;
        const result = evaluateExit(evaluatedBars, hit.index + 1, rawEntry, hit.direction, atrValue);
        rawExit = result.exit;
        rawBars = result.exitIndex - hit.index;
        detail += ` Stop ${price(result.stop)} · target ${price(result.target)} · ${result.stopped ? 'stopped' : result.targeted ? 'target hit' : 'session close exit'}.`;
      } else {
        rawEntry = day.open;
        rawExit = day.close;
        rawBars = 1;
        detail += ' Daily-bar proxy: entry at open, exit at close, no intra-bar stop order is assumed.';
      }
      const sign = hit.direction === 'LONG' ? 1 : -1;
      whatIfEntry = rawEntry;
      whatIfExit = rawExit;
      rawWhatIfPnl = ((rawExit - rawEntry) / rawEntry) * sign * capital - costPerTrade;
      whatIfPnl = round(rawWhatIfPnl, 0);
      if (allowed) {
        entry = whatIfEntry;
        exit = whatIfExit;
        pnl = whatIfPnl;
        rawPnl = rawWhatIfPnl;
        cost = round(costPerTrade, 0);
        barsHeld = rawBars;
        signals.set(rule.id, { hit, direction: hit.direction });
      }
    }
    rows.push({
      id: rule.id,
      category: 'SIGNAL ALGORITHM',
      name: rule.name,
      signal: hit ? hit.direction : 'NO SIGNAL',
      context: detail,
      gate,
      reason,
      entry,
      exit,
      pnl,
      cost,
      whatIfEntry,
      whatIfExit,
      whatIfPnl,
      rawPnl,
      rawWhatIfPnl,
      bars: barsHeld,
      path,
    });
  }

  const movePct = day.open > 0 ? (day.close - day.open) / day.open : 0;
  const absMove = Math.abs(movePct);
  const premiumPct = clamp(context.rv * 0.2, 0.004, 0.03);
  const preferredDirection: Direction = signals.size
    ? [...signals.values()][0].direction
    : context.trend >= 0 ? 'LONG' : 'SHORT';
  const armPayoff: Record<Strategy, number> = {
    'Short straddle': clamp(premiumPct * 0.9 - 1.6 * absMove, -2.2 * premiumPct, premiumPct * 0.9),
    'Iron condor': clamp(premiumPct * 0.55 - Math.max(0, absMove - premiumPct * 1.1) * 1.4, -premiumPct * 0.9, premiumPct * 0.55),
    'Bull put spread': clamp(premiumPct * 0.35 - Math.max(0, -movePct - premiumPct * 0.7) * 1.1, -premiumPct * 0.7, premiumPct * 0.35),
    'Directional future': (preferredDirection === 'LONG' ? 1 : -1) * movePct * 0.8,
    'Cash / no-trade': 0,
  };
  for (const arm of STRATEGIES) {
    const score = snapshot.strategyScores.find((item) => item.name === arm.name)?.score ?? arm.score;
    if (arm.name === 'Cash / no-trade') {
      rows.push({
        id: 'arm-Cash-no-trade',
        category: 'STRATEGY ARM',
        name: arm.name,
        signal: 'FLAT',
        context: 'Default fallback · no exposure, no fill and no option-chain assumption.',
        gate: 'PASS',
        reason: 'No risk gate is needed when no position is taken. This is the safe paper action when entries are blocked.',
        entry: null, exit: null, pnl: 0, cost: 0, bars: 0, path,
      });
      continue;
    }
    const shared = sharedBlock();
    let gate: DayRunnerGate = 'PASS';
    let reason = `1.25% risk PASS · illustrative payoff proxy on a ${(absMove * 100).toFixed(2)}% ${path === 'INTRADAY 15m' ? 'day' : 'daily-bar'} move.`;
    if (shared) {
      gate = shared.gate;
      reason = shared.reason;
    } else if (snapshot.riskVeto) {
      gate = 'BLOCK';
      reason = snapshot.riskVeto;
    } else if (sweepVeto && arm.name === 'Directional future') {
      gate = 'BLOCK';
      reason = 'Historical liquidity sweep present; directional breakout entry vetoed by this rule stack.';
    } else if (timing.timing_alert === 'High' && arm.name === 'Directional future') {
      gate = 'BLOCK';
      reason = `High timing alert (${timing.reason}); directional entry needs a synthetic Gann confirmation not present in this offline run.`;
    }
    const allowed = gate === 'PASS';
    const cost = allowed ? round(costPerTrade, 0) : 0;
    const rawOutcome = armPayoff[arm.name] * capital - costPerTrade;
    const rawPnl = round(rawOutcome, 0);
    const pnl = allowed ? rawPnl : null;
    rows.push({
      id: `arm-${arm.name.replaceAll(' ', '-')}`,
      category: 'STRATEGY ARM',
      name: arm.name,
      signal: arm.name === 'Directional future' ? preferredDirection : arm.bias,
      context: `Demo score ${score.toFixed(2)} · synthetic premium basis ${(premiumPct * 100).toFixed(2)}% · close ${price(day.close)} from open ${price(day.open)}.`,
      gate,
      reason,
      entry: allowed ? day.open : null,
      exit: allowed ? day.close : null,
      pnl,
      cost,
      whatIfEntry: day.open,
      whatIfExit: day.close,
      whatIfPnl: allowed ? null : rawPnl,
      rawPnl: allowed ? rawOutcome : null,
      rawWhatIfPnl: rawOutcome,
      bars: path === 'INTRADAY 15m' ? dayBars.length : 1,
      path,
    });
  }

  rows.push({
    id: 'risk-125',
    category: 'RISK GATE',
    name: 'Risk / trade 1.25%',
    signal: `${moneyLabel(capital * 0.0125)} at risk`,
    context: `${moneyLabel(capital)} simulated capital base`,
    gate: risk125.allowed ? 'PASS' : 'BLOCK',
    reason: risk125.reason,
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'risk-25',
    category: 'RISK GATE',
    name: 'Risk / trade 2.5%',
    signal: `${moneyLabel(capital * 0.025)} scenario`,
    context: 'Deliberately over the 2% cap',
    gate: risk25.allowed ? 'PASS' : 'BLOCK',
    reason: risk25.reason,
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'chop-veto',
    category: 'RISK GATE',
    name: 'Chop / zone veto',
    signal: `${zone.zonesCrossed} zones crossed`,
    context: `${zone.consolidation ? 'Consolidation' : 'Normal range'} · ATR ${(context.atrPct * 100).toFixed(2)}%`,
    gate: chop.veto ? 'BLOCK' : 'PASS',
    reason: chop.reason,
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'sweep-veto',
    category: 'RISK GATE',
    name: 'Liquidity sweep',
    signal: `${zone.sweeps.length} historical sweep(s)`,
    context: zone.sweeps.length ? zone.sweeps[zone.sweeps.length - 1].explanation : 'No sweep in this date’s replay bars',
    gate: sweepVeto ? 'BLOCK' : 'PASS',
    reason: sweepVeto ? 'Breakout-style entries are vetoed; mean-reversion arms are still evaluated.' : 'No sweep veto for this date.',
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'timing-gate',
    category: 'RISK GATE',
    name: 'Time-cycle overlay',
    signal: timing.timing_alert.toUpperCase(),
    context: `${swing.days}-day swing · ${timing.reason}`,
    gate: timing.timing_alert === 'High' ? 'BLOCK' : 'PASS',
    reason: timing.timing_alert === 'High'
      ? 'High alert blocks directional entries unless a synthetic 15-minute Gann confirmation is supplied.'
      : 'No High timing alert for this date.',
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'news-gate',
    category: 'RISK GATE',
    name: 'News blackout',
    signal: news ? 'MOCK EVENT' : 'CLEAR',
    context: 'Mock 10:30 IST check · real news feed unavailable',
    gate: news ? 'BLOCK' : 'PASS',
    reason: news ? `${news.label} mock window (±30 min) halts entries.` : 'No synthetic event in the mock window.',
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'strike-gate',
    category: 'RISK GATE',
    name: 'Strike / capital gate',
    signal: `${snapshot.instruments.length} candidates`,
    context: 'Synthetic option chain · illustrative capital only',
    gate: snapshot.riskVeto ? 'BLOCK' : 'PASS',
    reason: snapshot.riskVeto ?? snapshot.instrumentMessage,
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });
  rows.push({
    id: 'aco-plan',
    category: 'EXECUTION PLAN',
    name: snapshot.aco.label,
    signal: `${snapshot.aco.children.length} slices`,
    context: 'ACO-style synthetic slicing · no orders',
    gate: 'INFO',
    reason: snapshot.aco.disclaimer,
    entry: null, exit: null, pnl: null, cost: null, bars: 0, path,
  });

  const evaluatedRows = rows.filter((row) => row.category === 'SIGNAL ALGORITHM' || row.category === 'STRATEGY ARM');
  const summary = {
    evaluated: evaluatedRows.length,
    pass: evaluatedRows.filter((row) => row.gate === 'PASS').length,
    block: evaluatedRows.filter((row) => row.gate === 'BLOCK').length,
    noTrade: evaluatedRows.filter((row) => row.gate === 'NO TRADE').length,
    rowPnlSum: round(evaluatedRows.reduce((sum, row) => sum + (row.pnl ?? 0), 0), 0),
    costs: round(evaluatedRows.reduce((sum, row) => sum + (row.cost ?? 0), 0), 0),
  };
  const pathNote = path === 'INTRADAY 15m'
    ? `${dayBars.length} bundled 15-minute bars were replayed with next-open paper entries.`
    : 'No 15-minute candles exist for this date; the completed daily bar is used as a proxy with entry at open and exit at close. This is not an executable intra-day fill.';
  return {
    instrument, date, capital, path, available: true, error: '',
    open: day.open, high: day.high, low: day.low, close: day.close, previousClose,
    historyCount: history.length, intradayCount: dayBars.length,
    regime: context.regime, rv: context.rv, atr: round(atrValue), atrPct: context.atrPct, trend: context.trend, swingDays: swing.days,
    timing,
    support: zone.support, resistance: zone.resistance, pivotS1: pivots.s1, pivotR1: pivots.r1, fib618,
    sweeps: zone.sweeps.length, zonesCrossed: zone.zonesCrossed, consolidation: zone.consolidation,
    chopVeto: chop.veto, sweepVeto, newsBlackout: news?.label ?? '',
    topArm: snapshot.topStrategy,
    strategyScores: snapshot.strategyScores.map(({ name, score }) => ({ name, score })),
    acoSlices: snapshot.aco.children.length,
    strikeCandidates: snapshot.instruments.length,
    snapshotVeto: snapshot.riskVeto,
    risk125, risk25, rows, summary,
    note: `${note} ${pathNote} ${history.length} completed prior sessions fed the levels. ${evaluatedBars.length} bar(s) evaluated.`,
  };
}
