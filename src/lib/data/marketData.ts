/**
 * Market-data contracts and time utilities.
 *
 * The shipped application uses bundled historical candles from a public source
 * and, optionally, a live quote adapter that must be explicitly enabled by the
 * user. Nothing here places orders. Public data is delayed/unverified and is
 * for research/education only.
 */

export type IndexKey = 'NIFTY 50' | 'BANK NIFTY';
export type Timeframe = 'daily' | 'intraday15';

export interface Candle {
  /** Unix epoch seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface HistoricalDataset {
  source: string;
  sourceUrl: string;
  fetchedAt: string;
  /** Archived daily history length selected when the dataset was fetched. */
  dailyRange?: string;
  /** Recent intraday history length selected when the dataset was fetched. */
  intradayRange?: string;
  licenseNote: string;
  symbols: Record<IndexKey, Record<Timeframe, number[][]>>;
}

export interface MarketDataAdapter {
  readonly id: string;
  readonly simulated: boolean;
  getHistorical(index: IndexKey, timeframe: Timeframe): Candle[];
}

export interface DatasetInfo {
  source: string;
  fetchedAt: string;
  licenseNote: string;
  dailyCount: number;
  intradayCount: number;
  asOf: string;
  firstDate: string;
}

export function normalizeCandles(rows: number[][]): Candle[] {
  return rows
    .filter((row) => row.length >= 6 && row.slice(0, 6).every((value) => Number.isFinite(value)))
    .map((row) => ({ time: row[0], open: row[1], high: row[2], low: row[3], close: row[4], volume: row[5] }))
    .sort((a, b) => a.time - b.time);
}

export function formatEpoch(epochSeconds: number, timeZone = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochSeconds * 1000));
}

export function istParts(now: Date): { date: string; time: string; minutes: number; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = Number(pick('hour'));
  const minute = Number(pick('minute'));
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
    weekday: pick('weekday'),
  };
}

/** Configure exchange holidays here when a verified calendar is available. */
export const MARKET_HOLIDAYS: readonly string[] = [];

/** NSE cash/F&O session: Mon–Fri, 09:15–15:30 IST, excluding configured holidays. */
export function isNseMarketOpen(now: Date): boolean {
  const { date, minutes, weekday } = istParts(now);
  if (weekday === 'Sat' || weekday === 'Sun' || MARKET_HOLIDAYS.includes(date)) return false;
  return minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30;
}

export function marketStatus(now: Date): { open: boolean; label: string; asOf: string } {
  const parts = istParts(now);
  const open = isNseMarketOpen(now);
  return {
    open,
    label: open ? 'MARKET OPEN · IST' : 'MARKET CLOSED · IST',
    asOf: `${parts.date} ${parts.time} IST`,
  };
}

export function dailyChange(candles: Candle[]): { price: number; change: number } {
  if (candles.length === 0) return { price: 0, change: 0 };
  const last = candles[candles.length - 1].close;
  const previous = candles.length > 1 ? candles[candles.length - 2].close : last;
  return { price: last, change: previous ? ((last - previous) / previous) * 100 : 0 };
}
