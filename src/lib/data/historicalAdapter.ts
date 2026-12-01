import {
  normalizeCandles,
  type Candle,
  type DatasetInfo,
  type HistoricalDataset,
  type IndexKey,
  type MarketDataAdapter,
  type Timeframe,
} from './marketData';

export const EMPTY_DATASET: HistoricalDataset = {
  source: 'Not loaded',
  sourceUrl: '',
  fetchedAt: '',
  licenseNote: 'Historical dataset has not loaded yet.',
  symbols: {
    'NIFTY 50': { daily: [], intraday15: [] },
    'BANK NIFTY': { daily: [], intraday15: [] },
  },
};

/** Fetches the bundled public candles at runtime (no rebuild needed to refresh). */
export async function loadHistoricalDataset(): Promise<HistoricalDataset> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/historical.json`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Historical dataset HTTP ${response.status}. Run scripts/fetch-history.ps1.`);
  const payload = await response.json() as HistoricalDataset;
  if (!payload.symbols?.['NIFTY 50'] || !payload.symbols?.['BANK NIFTY']) {
    throw new Error('Historical dataset is missing index candles.');
  }
  return payload;
}

export class HistoricalDataAdapter implements MarketDataAdapter {
  readonly id = 'bundled-historical';
  readonly simulated = false;

  constructor(private readonly dataset: HistoricalDataset = EMPTY_DATASET) {}

  getHistorical(index: IndexKey, timeframe: Timeframe): Candle[] {
    return normalizeCandles(this.dataset.symbols[index]?.[timeframe] ?? []);
  }

  getDatasetInfo(index: IndexKey): DatasetInfo {
    const daily = this.getHistorical(index, 'daily');
    const intraday = this.getHistorical(index, 'intraday15');
    return {
      source: this.dataset.source,
      fetchedAt: this.dataset.fetchedAt,
      licenseNote: this.dataset.licenseNote,
      dailyCount: daily.length,
      intradayCount: intraday.length,
      asOf: daily.length ? new Date(daily[daily.length - 1].time * 1000).toISOString().slice(0, 10) : 'loading…',
      firstDate: daily.length ? new Date(daily[0].time * 1000).toISOString().slice(0, 10) : 'loading…',
    };
  }
}
