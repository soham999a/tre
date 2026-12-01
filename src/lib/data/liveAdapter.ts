import type { MarketDataAdapter } from './marketData';
import type { IndexKey } from './marketData';

/**
 * Optional live-quote boundary. It is disabled until the user explicitly
 * connects a feed, only polls during NSE market hours, and has no order method.
 * Public endpoints may be delayed, rate-limited, or blocked by browser CORS.
 */

export interface LiveQuote {
  symbol: IndexKey;
  price: number;
  change: number;
  high: number;
  low: number;
  previousClose: number;
  timestamp: number;
  source: string;
  simulated: boolean;
}

export interface LiveDataAdapter {
  readonly id: string;
  readonly simulated: boolean;
  fetchQuote(index: IndexKey): Promise<LiveQuote>;
}

/** Default for the prototype: latest bundled candle, clearly labelled simulated. */
export class FixtureLiveAdapter implements LiveDataAdapter {
  readonly id = 'bundled-fixture';
  readonly simulated = true;

  constructor(private readonly historical: MarketDataAdapter) {}

  async fetchQuote(index: IndexKey): Promise<LiveQuote> {
    const intraday = this.historical.getHistorical(index, 'intraday15');
    const daily = this.historical.getHistorical(index, 'daily');
    const last = intraday[intraday.length - 1] ?? daily[daily.length - 1];
    if (!last) throw new Error('No bundled candles available for this index.');
    const previousClose = daily.length > 1 ? daily[daily.length - 2].close : last.open;
    return {
      symbol: index,
      price: last.close,
      change: previousClose ? ((last.close - previousClose) / previousClose) * 100 : 0,
      high: last.high,
      low: last.low,
      previousClose,
      timestamp: last.time,
      source: 'Bundled historical fixture · no network',
      simulated: true,
    };
  }
}

const YAHOO_SYMBOL: Record<IndexKey, string> = {
  'NIFTY 50': '%5ENSEI',
  'BANK NIFTY': '%5ENSEBANK',
};

/**
 * Public Yahoo chart endpoint. In local development `/api/yahoo` is proxied by
 * Vite; a deployed static site needs a same-origin proxy of its own. This
 * adapter never sends credentials and never submits an order.
 */
export class YahooLiveAdapter implements LiveDataAdapter {
  readonly id = 'yahoo-public';
  readonly simulated = false;

  constructor(private readonly proxyBase = '/api/yahoo') {}

  async fetchQuote(index: IndexKey): Promise<LiveQuote> {
    const base = this.proxyBase.replace(/\/$/, '');
    const path = `/v8/finance/chart/${YAHOO_SYMBOL[index]}?range=1d&interval=1m`;
    const url = `${base}${path}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Live feed HTTP ${response.status}. Check proxy/CORS/rate limits.`);
    const payload = await response.json() as {
      chart?: { result?: Array<{
        meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; symbol?: string };
        timestamp?: number[];
        indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> };
      }> };
    };
    const result = payload.chart?.result?.[0];
    const meta = result?.meta;
    const quote = result?.indicators?.quote?.[0];
    const closes = (quote?.close ?? []).filter((value): value is number => typeof value === 'number');
    const price = meta?.regularMarketPrice ?? closes[closes.length - 1];
    if (!Number.isFinite(price)) throw new Error('Live feed returned no usable price.');
    const previousClose = meta?.chartPreviousClose ?? meta?.previousClose ?? price;
    const highs = (quote?.high ?? []).filter((value): value is number => typeof value === 'number');
    const lows = (quote?.low ?? []).filter((value): value is number => typeof value === 'number');
    const timestamps = result?.timestamp ?? [];
    return {
      symbol: index,
      price,
      change: previousClose ? ((price - previousClose) / previousClose) * 100 : 0,
      high: highs.length ? Math.max(...highs) : price,
      low: lows.length ? Math.min(...lows) : price,
      previousClose,
      timestamp: timestamps.length ? timestamps[timestamps.length - 1] : Math.floor(Date.now() / 1000),
      source: 'Yahoo public chart endpoint · delayed/unverified',
      simulated: false,
    };
  }
}
