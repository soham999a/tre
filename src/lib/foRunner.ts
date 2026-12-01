import type {
  FoContractDay, FoDailyDataset, FoLeg, FoStrategyName,
} from './data/foDailyAdapter';
import { getTimingOutput, isInSyntheticNewsWindow } from './models/gannCycles';
import { checkPaperRisk, frictionCost, type CostInputs } from './simulation';

/**
 * Official daily F&O settlement replay.
 *
 * Entry = selected session's NSE UDiFF settlement price. Exit = next session's
 * settlement price for the same contract. One lot is used per arm. Capital is a
 * research notional and an affordability proxy, not a broker margin calculation.
 * No intraday chain, live quote, fill, slippage observation or order is involved.
 */

export const FO_DEFAULT_CAPITAL = 100000;
export const FO_STRATEGY_NAMES: FoStrategyName[] = [
  'Short straddle', 'Iron condor', 'Bull put spread', 'Directional future',
];
export const FO_PATH = 'NSE UDiFF DAILY SETTLEMENT';

export type FoGate = 'PASS' | 'BLOCK' | 'NO TRADE' | 'INFO';
export type FoCategory = 'STRATEGY ARM' | 'RISK GATE' | 'DATA GATE' | 'EXECUTION PLAN';

export interface FoRow {
  id: string;
  category: FoCategory;
  name: string;
  signal: string;
  context: string;
  gate: FoGate;
  reason: string;
  entry: number | null;
  exit: number | null;
  pnl: number | null;
  whatIfPnl: number | null;
  cost: number | null;
  requiredCapital: number | null;
  legs: FoLeg[];
  path: string;
}

export interface FoGateState {
  allowed: boolean;
  reason: string;
  signal: string;
}

export interface FoResult {
  symbol: string;
  date: string;
  capital: number;
  available: boolean;
  error: string;
  path: string;
  spot: number;
  prevSpot: number;
  spotMovePct: number;
  expiry: string;
  step: number;
  lot: number;
  daysToExpiry: number;
  exitDate: string;
  timing: ReturnType<typeof getTimingOutput>;
  news: string;
  gates: {
    risk125: FoGateState;
    risk25: FoGateState;
    chop: FoGateState;
    sweep: FoGateState;
    timing: FoGateState;
    news: FoGateState;
    capital: FoGateState;
    expiry: FoGateState;
  };
  rows: FoRow[];
  summary: { arms: number; pass: number; block: number; noTrade: number; rowPnlSum: number; costs: number };
  note: string;
}

export interface FoPnlView {
  focus: FoRow | null;
  isTrade: boolean;
  isWhatIf: boolean;
  pnl: number;
  entry: number | null;
  exit: number | null;
}

export interface FoPeriodEntry {
  date: string;
  focusName: string;
  pnl: number;
  isTrade: boolean;
  isWhatIf: boolean;
}

export interface FoPeriodSummary {
  entries: FoPeriodEntry[];
  paperTotal: number;
  whatIfTotal: number;
  tradeDays: number;
  flatDays: number;
  days: number;
}

const round2 = (value: number) => Number(value.toFixed(2));
const round0 = (value: number) => Math.round(value);
const money = (value: number) => `₹${round0(value).toLocaleString('en-IN')}`;
const expiryDays = (date: string, expiry: string) => Math.max(0, Math.round(
  (Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000,
));

export function runFoDaily(
  dataset: FoDailyDataset | null,
  symbol: string,
  date: string,
  costs: CostInputs,
  capital = FO_DEFAULT_CAPITAL,
): FoResult {
  const baseCapital = Number.isFinite(capital) && capital > 0 ? capital : FO_DEFAULT_CAPITAL;
  const day: FoContractDay | undefined = dataset?.days[date]?.[symbol];
  const emptyGate = (reason: string, signal: string, allowed = false): FoGateState => ({ allowed, reason, signal });
  const base = (): FoResult => ({
    symbol, date, capital: baseCapital, available: false, error: '', path: FO_PATH,
    spot: 0, prevSpot: 0, spotMovePct: 0, expiry: '', step: 0, lot: 0, daysToExpiry: 0, exitDate: '',
    timing: getTimingOutput({ date, swingDays: 5, pivotType: 'high' }), news: '',
    gates: {
      risk125: emptyGate('Waiting for F&O data.', '—'),
      risk25: emptyGate('Waiting for F&O data.', '—'),
      chop: emptyGate('Waiting for F&O data.', '—'),
      sweep: emptyGate('Waiting for F&O data.', '—'),
      timing: emptyGate('Waiting for F&O data.', '—'),
      news: emptyGate('Waiting for F&O data.', '—'),
      capital: emptyGate('Waiting for F&O data.', '—'),
      expiry: emptyGate('Waiting for F&O data.', '—'),
    },
    rows: [], summary: { arms: 0, pass: 0, block: 0, noTrade: 0, rowPnlSum: 0, costs: 0 }, note: '',
  });
  if (!day) {
    const result = base();
    result.error = dataset ? `No official F&O settlement row for ${symbol} on ${date || 'this date'}.` : 'Daily F&O replay file is loading.';
    return result;
  }

  const spotMovePct = day.prevSpot > 0 ? (day.spot - day.prevSpot) / day.prevSpot * 100 : 0;
  const dte = expiryDays(date, day.expiry);
  const timing = getTimingOutput({ date, swingDays: 5, pivotType: spotMovePct >= 0 ? 'high' : 'low' });
  const news = isInSyntheticNewsWindow(date, '10:30');
  const risk125Reason = checkPaperRisk({ capital: baseCapital, risk: baseCapital * 0.0125, drawdownPct: 2.8, openPositions: 0, daysToExpiry: dte, highGamma: false, halted: false });
  const risk25Reason = checkPaperRisk({ capital: baseCapital, risk: baseCapital * 0.025, drawdownPct: 2.8, openPositions: 0, daysToExpiry: dte, highGamma: false, halted: false });
  const gates = {
    risk125: {
      allowed: risk125Reason === null,
      reason: risk125Reason ?? `${money(baseCapital * 0.0125)} 1.25% risk allowance is inside the 2% hard cap.`,
      signal: `${money(baseCapital * 0.0125)} ALLOWED`,
    },
    risk25: {
      allowed: risk25Reason === null,
      reason: risk25Reason ?? '2.5% scenario passed.',
      signal: `${money(baseCapital * 0.025)} BLOCKED`,
    },
    chop: {
      allowed: Math.abs(spotMovePct) >= 0.3,
      reason: Math.abs(spotMovePct) < 0.3
        ? `Daily spot move ${spotMovePct >= 0 ? '+' : ''}${spotMovePct.toFixed(2)}% is under the 0.30% chop proxy; entries halted. No intraday chain is available to refine this.`
        : `Daily spot move ${spotMovePct >= 0 ? '+' : ''}${spotMovePct.toFixed(2)}% clears the 0.30% chop proxy.`,
      signal: Math.abs(spotMovePct) < 0.3 ? 'CHOP ON' : 'CLEAR',
    },
    sweep: {
      allowed: Math.abs(spotMovePct) <= 1.2,
      reason: Math.abs(spotMovePct) > 1.2
        ? `Large daily spot move ${spotMovePct >= 0 ? '+' : ''}${spotMovePct.toFixed(2)}% is a sweep/range proxy; directional-future entry is vetoed.`
        : 'No large daily spot-range proxy; directional arm remains under review.',
      signal: Math.abs(spotMovePct) > 1.2 ? 'RANGE PROXY ON' : 'CLEAR',
    },
    timing: {
      allowed: timing.timing_alert !== 'High',
      reason: timing.timing_alert === 'High' ? `High timing alert: ${timing.reason}` : `Timing alert ${timing.timing_alert}; no directional timing veto.`,
      signal: timing.timing_alert.toUpperCase(),
    },
    news: {
      allowed: !news,
      reason: news ? `${news.label} mock window (±30 min) halts entries; real news feed unavailable.` : 'No synthetic news event in the mock window.',
      signal: news?.label ?? 'CLEAR',
    },
    expiry: {
      allowed: dte > 2,
      reason: dte > 2 ? `${dte} session(s) to expiry; T−2 high-gamma guard clear.` : `Expiry in ${dte} session(s); T−2 high-gamma guard blocks new option entries.`,
      signal: `T−${dte}`,
    },
    capital: { allowed: true, reason: 'Capital check is applied per strategy arm below.', signal: 'PER ARM' },
  };

  const rows: FoRow[] = [];
  const pushGate = (id: string, name: string, state: FoGateState, category: FoCategory = 'RISK GATE') => {
    rows.push({
      id, category, name, signal: state.signal, context: 'Official daily settlement replay',
      gate: state.allowed ? 'PASS' : 'BLOCK', reason: state.reason,
      entry: null, exit: null, pnl: null, whatIfPnl: null, cost: null, requiredCapital: null, legs: [], path: FO_PATH,
    });
  };
  pushGate('risk-125', 'Risk / trade 1.25%', gates.risk125);
  pushGate('risk-25', 'Risk / trade 2.5%', gates.risk25);
  pushGate('chop-veto', 'Chop proxy', gates.chop, 'DATA GATE');
  pushGate('sweep-proxy', 'Sweep / range proxy', gates.sweep, 'DATA GATE');
  pushGate('timing', 'Timing cycle', gates.timing, 'DATA GATE');
  pushGate('news', 'Mock news window', gates.news, 'DATA GATE');
  pushGate('expiry', 'T−2 gamma guard', gates.expiry, 'DATA GATE');

  let armPass = 0;
  let armBlock = 0;
  let armNoTrade = 0;
  let rowPnlSum = 0;
  let costsTotal = 0;
  const affordableCount = FO_STRATEGY_NAMES.filter((name) => {
    const outcome = day.strategies[name];
    if (!outcome) return false;
    const required = name === 'Directional future' ? outcome.entryNotional * 0.1 : outcome.maxLossPerLot ?? outcome.entryNotional;
    return baseCapital >= required;
  }).length;
  gates.capital = {
    allowed: affordableCount > 0,
    reason: affordableCount > 0
      ? `${affordableCount}/4 arm(s) have at least one lot affordable on ${money(baseCapital)} simulated capital.`
      : `No arm has one lot affordable on ${money(baseCapital)} simulated capital. Cash / no-trade is the only allowed paper action.`,
    signal: `${affordableCount}/4 AFFORDABLE`,
  };
  pushGate('capital-lot', 'Capital / one-lot gate', gates.capital, 'DATA GATE');

  for (const name of FO_STRATEGY_NAMES) {
    const outcome = day.strategies[name];
    if (!outcome) {
      armNoTrade += 1;
      rows.push({
        id: `arm-${name}`, category: 'STRATEGY ARM', name, signal: 'NO CONTRACT',
        context: `No usable ${name} settlement legs on ${date}`, gate: 'NO TRADE',
        reason: 'Official bhavcopy did not contain enough settleable legs for this arm.',
        entry: null, exit: null, pnl: null, whatIfPnl: null, cost: null, requiredCapital: null, legs: [], path: FO_PATH,
      });
      continue;
    }
    const required = name === 'Directional future' ? outcome.entryNotional * 0.1 : outcome.maxLossPerLot ?? outcome.entryNotional;
    const blockers: string[] = [];
    if (name === 'Short straddle') blockers.push('Short straddle has no defined max loss in this file; no broker margin validation is available, so it stays what-if only.');
    if (baseCapital < required) blockers.push(`One lot needs about ${money(required)} capital/defined-risk proxy; simulated capital is ${money(baseCapital)}.`);
    if (!gates.risk125.allowed) blockers.push(gates.risk125.reason);
    if (!gates.chop.allowed) blockers.push(gates.chop.reason);
    if (!gates.news.allowed) blockers.push(gates.news.reason);
    if (!gates.expiry.allowed) blockers.push(gates.expiry.reason);
    if (name === 'Directional future' && !gates.sweep.allowed) blockers.push(gates.sweep.reason);
    if (name === 'Directional future' && !gates.timing.allowed) blockers.push(gates.timing.reason);

    const allowed = blockers.length === 0;
    const cost = allowed ? frictionCost(costs, outcome.legs.length * 0.55, baseCapital) : 0;
    const pnl = allowed ? round0(outcome.grossPnlPerLot - cost) : null;
    const whatIfPnl = allowed ? null : round0(outcome.grossPnlPerLot);
    if (allowed) { armPass += 1; rowPnlSum += pnl ?? 0; costsTotal += cost; } else armBlock += 1;
    const structure = name === 'Directional future'
      ? `${outcome.direction} future · 1 lot × ${day.lot} · margin proxy ${money(required)}`
      : `1 lot × ${day.lot} · defined-risk proxy ${money(required)}`;
    rows.push({
      id: `arm-${name}`, category: 'STRATEGY ARM', name,
      signal: `${outcome.credit < 0 ? 'NET CREDIT' : 'NET DEBIT'} ${money(Math.abs(outcome.credit))} · ${outcome.legs.length} leg(s)`,
      context: `${structure} · expiry ${day.expiry} · exit ${day.exitDate}`,
      gate: allowed ? 'PASS' : 'BLOCK',
      reason: allowed
        ? `Settlement-to-settlement payoff; cost proxy ${money(cost)}. Daily settlement only, not an intraday fill.`
        : blockers.join(' '),
      entry: round2(outcome.entry), exit: round2(outcome.exit), pnl, whatIfPnl,
      cost: allowed ? round0(cost) : null, requiredCapital: round0(required),
      legs: outcome.legs, path: FO_PATH,
    });
  }

  rows.push({
    id: 'cash', category: 'EXECUTION PLAN', name: 'Cash / no-trade', signal: 'FLAT',
    context: 'Always a valid paper action', gate: 'PASS', reason: 'No capital exposed; ₹0 paper P&L.',
    entry: null, exit: null, pnl: 0, whatIfPnl: null, cost: null, requiredCapital: 0, legs: [], path: FO_PATH,
  });
  rows.push({
    id: 'settlement-exit', category: 'EXECUTION PLAN', name: 'Entry / exit basis',
    signal: `${date} → ${day.exitDate}`, context: `Same contract · expiry ${day.expiry}`,
    gate: 'INFO', reason: 'Entry is the selected session settlement; exit is the next available session settlement for the same contract. No intra-bar stop, target or fill is assumed.',
    entry: round2(day.spot), exit: null, pnl: null, whatIfPnl: null, cost: null, requiredCapital: null, legs: [], path: FO_PATH,
  });

  return {
    symbol, date, capital: baseCapital, available: true, error: '', path: FO_PATH,
    spot: day.spot, prevSpot: day.prevSpot, spotMovePct: round2(spotMovePct),
    expiry: day.expiry, step: day.step, lot: day.lot, daysToExpiry: dte, exitDate: day.exitDate,
    timing, news: news?.label ?? '', gates, rows,
    summary: { arms: FO_STRATEGY_NAMES.length, pass: armPass, block: armBlock, noTrade: armNoTrade, rowPnlSum: round0(rowPnlSum), costs: round0(costsTotal) },
    note: 'Official NSE UDiFF daily settlement prices only. Strategy legs are selected from real settlement/OI rows, but one-lot capital, cost and chop/sweep/timing gates are research proxies. Not an intraday option chain, broker margin, fill or execution record.',
  };
}

export function foPnlView(result: FoResult | null): FoPnlView {
  const eligible = (row: FoRow) => row.category === 'STRATEGY ARM' && row.name !== 'Cash / no-trade';
  const passFocus = result?.rows.find((row) => eligible(row) && row.gate === 'PASS' && row.pnl !== null) ?? null;
  const whatIfFocus = result?.rows.find((row) => eligible(row) && row.pnl === null && row.whatIfPnl !== null) ?? null;
  const focus = passFocus ?? whatIfFocus ?? result?.rows.find((row) => row.name === 'Cash / no-trade') ?? null;
  const isTrade = Boolean(passFocus);
  const isWhatIf = !isTrade && focus?.pnl === null && focus?.whatIfPnl !== null;
  return {
    focus, isTrade, isWhatIf,
    pnl: isTrade ? passFocus?.pnl ?? 0 : isWhatIf ? whatIfFocus?.whatIfPnl ?? 0 : 0,
    entry: isTrade ? passFocus?.entry ?? null : isWhatIf ? whatIfFocus?.entry ?? null : null,
    exit: isTrade ? passFocus?.exit ?? null : isWhatIf ? whatIfFocus?.exit ?? null : null,
  };
}

export function summarizeFoPeriod(
  dataset: FoDailyDataset | null,
  symbol: string,
  dates: string[],
  costs: CostInputs,
  capital = FO_DEFAULT_CAPITAL,
): FoPeriodSummary {
  const entries = dates.map((date) => {
    const result = runFoDaily(dataset, symbol, date, costs, capital);
    const view = foPnlView(result);
    return {
      date,
      focusName: view.focus?.name ?? 'Cash / no-trade',
      pnl: view.pnl,
      isTrade: view.isTrade,
      isWhatIf: view.isWhatIf,
    };
  });
  return {
    entries,
    paperTotal: entries.reduce((sum, entry) => sum + (entry.isTrade ? entry.pnl : 0), 0),
    whatIfTotal: entries.reduce((sum, entry) => sum + (entry.isWhatIf ? entry.pnl : 0), 0),
    tradeDays: entries.filter((entry) => entry.isTrade).length,
    flatDays: entries.filter((entry) => !entry.isTrade).length,
    days: entries.length,
  };
}
