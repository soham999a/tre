/**
 * Loader for the compact daily F&O replay file built from the bundled official
 * NSE UDiFF bhavcopy archives. This is daily settlement data only: no intraday
 * chain, no broker quote, no margin validation and no order routing.
 */

export type FoStrategyName =
  | 'Short straddle'
  | 'Iron condor'
  | 'Bull put spread'
  | 'Directional future';

export interface FoLeg {
  side: 'BUY' | 'SELL';
  option: 'CE' | 'PE' | 'FUT';
  strike: number;
  premium: number;
  exitPremium: number;
  oi: number;
  volume: number;
}

export interface FoStrategyOutcome {
  grossPnlPerLot: number;
  entry: number;
  exit: number;
  credit: number;
  entryNotional: number;
  maxLossPerLot: number | null;
  direction?: 'LONG' | 'SHORT';
  legs: FoLeg[];
}

export interface FoContractDay {
  spot: number;
  prevSpot: number;
  expiry: string;
  step: number;
  lot: number;
  exitDate: string;
  strategies: Partial<Record<FoStrategyName, FoStrategyOutcome>>;
}

export interface FoDailyDataset {
  source: string;
  fetchedAt: string;
  note: string;
  range: { first: string; last: string };
  symbols: string[];
  strategies: FoStrategyName[];
  days: Record<string, Record<string, FoContractDay>>;
}

/** Fetches a small runtime JSON file; it never downloads the full 2.2 GB archive. */
export async function loadFoDailyDataset(): Promise<FoDailyDataset> {
  const response = await fetch('/data/fo-daily.json');
  if (!response.ok) throw new Error(`F&O replay file unavailable (HTTP ${response.status})`);
  const dataset = await response.json() as FoDailyDataset;
  if (!dataset.days || !dataset.range || !Array.isArray(dataset.symbols)) {
    throw new Error('F&O replay file is missing its expected structure.');
  }
  return dataset;
}

export const foDatesFor = (dataset: FoDailyDataset | null, symbol: string): string[] =>
  dataset ? Object.keys(dataset.days).filter((date) => Boolean(dataset.days[date][symbol])).sort() : [];
