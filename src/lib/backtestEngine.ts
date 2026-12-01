import { atr, classicPivots, fibonacciRetracements } from './analysis/supportResistance';
import type { Candle } from './data/marketData';
import { frictionCost, type BacktestMetrics, type CostInputs } from './simulation';

/**
 * Rolling walk-forward over real bundled daily candles: six months of prior
 * data define static levels, the next month is tested with no look-ahead.
 * Entries occur at the following candle's open. Results are research output,
 * not validated performance or a trading recommendation.
 */

export interface BacktestWindow {
  trainFrom: string;
  trainTo: string;
  testFrom: string;
  testTo: string;
  trades: number;
}

export interface HistoricalTrade {
  date: string;
  direction: 'LONG' | 'SHORT';
  signal: string;
  entry: number;
  exit: number;
  days: number;
  pnl: number;
  costs: number;
}

export interface HistoricalBacktestResult extends BacktestMetrics {
  windows: BacktestWindow[];
  equityCurve: { date: string; equity: number }[];
  tradesLog: HistoricalTrade[];
  candlesUsed: number;
  dataNote: string;
}

const TRAIN_SESSIONS = 126;
const NOTIONAL = 100000;
const dateOf = (candle: Candle) => new Date(candle.time * 1000).toISOString().slice(0, 10);
const monthOf = (candle: Candle) => dateOf(candle).slice(0, 7);
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

export function runWalkForwardBacktest(daily: Candle[], costs: CostInputs): HistoricalBacktestResult {
  const candles = [...daily].sort((a, b) => a.time - b.time);
  const monthStarts: number[] = [];
  candles.forEach((candle, index) => {
    const month = monthOf(candle);
    if (index === 0 || month !== monthOf(candles[index - 1])) monthStarts.push(index);
  });

  const trades: HistoricalTrade[] = [];
  const windows: BacktestWindow[] = [];
  const costPerTrade = frictionCost(costs, 1.65, NOTIONAL);

  for (let monthIndex = 0; monthIndex < monthStarts.length; monthIndex += 1) {
    const testStart = monthStarts[monthIndex];
    const testEnd = monthStarts[monthIndex + 1] ?? candles.length;
    if (testStart < TRAIN_SESSIONS || testEnd - testStart < 3) continue;
    const train = candles.slice(Math.max(0, testStart - TRAIN_SESSIONS), testStart);
    const test = candles.slice(testStart, testEnd);
    const pivots = classicPivots(train[train.length - 1]);
    const fib = fibonacciRetracements(train, 60);
    const fibMid = fib.levels.find((level) => level.ratio === 0.5)?.value ?? pivots.pivot;
    const volatility = atr(train, 14);
    const testTradesBefore = trades.length;

    for (let i = 0; i < test.length; i += 1) {
      const candle = test[i];
      const previous = test[i - 1];
      let signal = '';
      let direction: 'LONG' | 'SHORT' = 'LONG';
      if (previous && candle.low <= pivots.s1 * 1.003 && candle.close > candle.open && candle.close > pivots.s1) {
        signal = 'Classic S1 bounce';
        direction = 'LONG';
      } else if (previous && candle.high >= pivots.r1 * 0.997 && candle.close < candle.open && candle.close < pivots.r1) {
        signal = 'Classic R1 rejection';
        direction = 'SHORT';
      } else if (previous && previous.close <= fibMid && candle.close > fibMid) {
        signal = 'Fib 61.8% breakout';
        direction = 'LONG';
      } else if (previous && previous.close >= fibMid && candle.close < fibMid) {
        signal = 'Fib 61.8% breakdown';
        direction = 'SHORT';
      }
      if (!signal || i + 1 >= test.length) continue;

      const entryIndex = i + 1;
      const entry = test[entryIndex].open;
      if (!(entry > 0)) continue;
      const stopDistance = (1.5 * volatility) / entry;
      const targetDistance = (2 * volatility) / entry;
      const stop = direction === 'LONG' ? entry * (1 - stopDistance) : entry * (1 + stopDistance);
      const target = direction === 'LONG' ? entry * (1 + targetDistance) : entry * (1 - targetDistance);
      let exit = test[entryIndex].close;
      let exitIndex = entryIndex;
      for (let j = entryIndex; j < Math.min(test.length, entryIndex + 5); j += 1) {
        const path = test[j];
        if (direction === 'LONG' && path.low <= stop) { exit = stop; exitIndex = j; break; }
        if (direction === 'SHORT' && path.high >= stop) { exit = stop; exitIndex = j; break; }
        if (direction === 'LONG' && path.high >= target) { exit = target; exitIndex = j; break; }
        if (direction === 'SHORT' && path.low <= target) { exit = target; exitIndex = j; break; }
        exit = path.close;
        exitIndex = j;
      }
      const directionSign = direction === 'LONG' ? 1 : -1;
      const pnl = ((exit - entry) / entry) * directionSign * NOTIONAL - costPerTrade;
      trades.push({
        date: dateOf(test[entryIndex]),
        direction,
        signal,
        entry: round(entry),
        exit: round(exit),
        days: exitIndex - entryIndex + 1,
        pnl: round(pnl, 0),
        costs: round(costPerTrade, 0),
      });
      i = exitIndex + 1;
    }

    windows.push({
      trainFrom: dateOf(train[0]),
      trainTo: dateOf(train[train.length - 1]),
      testFrom: dateOf(test[0]),
      testTo: dateOf(test[test.length - 1]),
      trades: trades.length - testTradesBefore,
    });
  }

  const returns = trades.map((trade) => trade.pnl / NOTIONAL);
  const netPnl = trades.reduce((sum, trade) => sum + trade.pnl, 0);
  const totalCosts = trades.reduce((sum, trade) => sum + trade.costs, 0);
  let equity = 100000;
  let peak = equity;
  let maxDrawdown = 0;
  const equityCurve: { date: string; equity: number }[] = [{ date: candles.length ? dateOf(candles[0]) : '', equity }];
  trades.forEach((trade, index) => {
    equity *= 1 + returns[index];
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);
    equityCurve.push({ date: trade.date, equity: round(equity, 0) });
  });
  const mean = returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : 0;
  const variance = returns.length ? returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length : 0;
  const downside = returns.filter((value) => value < 0);
  const downsideDev = returns.length ? Math.sqrt(downside.reduce((sum, value) => sum + value ** 2, 0) / returns.length) : 0;
  const wins = returns.filter((value) => value > 0);
  const losses = returns.filter((value) => value < 0);
  const positive = wins.reduce((sum, value) => sum + value, 0);
  const negative = Math.abs(losses.reduce((sum, value) => sum + value, 0));
  const tail = [...returns].sort((a, b) => a - b).slice(0, Math.max(1, Math.ceil(returns.length * 0.05)));
  const drawdownPct = maxDrawdown * 100;
  const avgDays = trades.length ? trades.reduce((sum, trade) => sum + trade.days, 0) / trades.length : 0;

  return {
    winRate: returns.length ? (wins.length / returns.length) * 100 : 0,
    profitFactor: positive / (negative || 1),
    sharpe: (mean / (Math.sqrt(variance) || 1)) * Math.sqrt(12),
    sortino: (mean / (downsideDev || 1)) * Math.sqrt(12),
    maxDrawdown: drawdownPct,
    calmar: (Math.max(0, netPnl / 100000) * 100) / (drawdownPct || 1),
    avgDuration: `${avgDays.toFixed(1)} sessions`,
    tailLoss: Math.abs(tail.reduce((sum, value) => sum + value, 0) / tail.length) * 100,
    netPnl: round(netPnl, 0),
    totalCosts: round(totalCosts, 0),
    trades: trades.length,
    windows,
    equityCurve,
    tradesLog: trades,
    candlesUsed: candles.length,
    dataNote: 'Historical public candles, static train/test levels, next-open entries, ATR stop/target, user-set friction. Not live NSE data or validated performance.',
  };
}
