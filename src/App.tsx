import { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, Atom, BarChart3, BookOpenCheck,
  ChevronDown, CircleHelp, Clock3, Command, Cpu, Database, FileChartColumnIncreasing,
  Gauge, Layers3, ListChecks, Menu, Pause, Play, Radio, RefreshCw, Shield, CalendarDays,
  ShieldAlert, SlidersHorizontal, Sparkles, SquareActivity, Target, TrendingUp,
  WalletCards, X,
} from 'lucide-react';
import {
  DEFAULT_COSTS, MOCK_FEATURES, STRATEGIES, checkPaperRisk, reviewWarnings,
  type CostInputs, type SimPosition, type Strategy,
} from './lib/simulation';
import MobileChartHeader, { SESSION_POINTS } from './components/MobileChartHeader';
import { createDecisionSnapshot, type IndexInstrument } from './lib/decisionSnapshot';
import { HistoricalDataAdapter, loadHistoricalDataset } from './lib/data/historicalAdapter';
import { FixtureLiveAdapter, YahooLiveAdapter, type LiveQuote } from './lib/data/liveAdapter';
import { dailyChange, formatEpoch, isNseMarketOpen, marketStatus, type Candle, type DatasetInfo, type HistoricalDataset } from './lib/data/marketData';
import { analyzeZones, buildSrLevels, type SrLevel, type ZoneAnalysis } from './lib/analysis/supportResistance';
import { runWalkForwardBacktest, type HistoricalBacktestResult } from './lib/backtestEngine';
import { runHistoricalReplay, type HistoricalReplayResult } from './lib/historicalReplay';
import { DAY_RUNNER_DEFAULT_CAPITAL, candleDate, dayPnlView, runSingleDay, type DayRunnerResult, type PeriodPnlSummary } from './lib/dayRunner';
import { foDatesFor, loadFoDailyDataset, type FoDailyDataset } from './lib/data/foDailyAdapter';
import { FO_DEFAULT_CAPITAL, foPnlView, runFoDaily, summarizeFoPeriod, type FoPeriodSummary, type FoResult } from './lib/foRunner';
import { getSyntheticSwingCount, getTimingOutput, isInSyntheticNewsWindow, squareOfNine, SYNTHETIC_PLANETARY_EVENTS } from './lib/models/gannCycles';
import { detectChopVeto, detectLiquiditySweep, syntheticZones } from './lib/liquidityFilters';
import { SyntheticPaperAdapter } from './lib/adapters/syntheticPaperAdapter';
import { BROKER_CONFIG } from './lib/config/broker';

type Page = 'Overview' | 'Strategy lab' | 'Backtest' | 'Day runner' | 'F&O daily' | 'Paper desk' | 'Quantum lab' | 'Trade journal' | 'Data archive';
type ExchangeSummary = {
  generatedAt: string;
  range: { start: string; end: string };
  sources: { key: string; label: string; files: number; missing: number; bytes: number; first: string | null; last: string | null }[];
  totals: { files: number; missing: number; bytes: number };
  normalized: Record<string, { sessions: number; first: string; last: string }>;
  archive: { file: string; entries: number; rawFiles: number; bytes: number; verified: boolean };
  note: string;
};
type DataOpsStep = { name: string; status: 'pass' | 'warn' | 'fail' | 'info'; detail: string; durationMs: number };
type DataOpsStatus = {
  generatedAt?: string;
  state?: 'ok' | 'warn' | 'failed' | 'running' | 'unknown';
  lastRunAt?: string | null;
  lastSuccessAt?: string | null;
  latestTradingDay?: string | null;
  expectedTradingDay?: string | null;
  daysBehind?: number;
  stale?: boolean;
  archive?: { exists: boolean; verified: boolean; rawFiles: number; bytes: number; range: { start: string; end: string } | null; files: number; missing: number };
  fo?: { exists: boolean; range: { first: string; last: string } | null; days: number; symbols: string[]; strategies: string[]; bytes: number };
  steps?: DataOpsStep[];
  logFile?: string;
  note?: string;
  busy?: boolean;
  lastResult?: { ok: boolean; exitCode: number | null; durationMs: number; error?: string } | null;
  error?: string;
};
const pages: { name: Page; icon: typeof Gauge; section: string }[] = [
  { name: 'Overview', icon: Gauge, section: 'WORKSPACE' },
  { name: 'Strategy lab', icon: Layers3, section: 'WORKSPACE' },
  { name: 'Backtest', icon: FileChartColumnIncreasing, section: 'RESEARCH' },
  { name: 'Day runner', icon: CalendarDays, section: 'RESEARCH' },
  { name: 'F&O daily', icon: FileChartColumnIncreasing, section: 'RESEARCH' },
  { name: 'Paper desk', icon: WalletCards, section: 'RESEARCH' },
  { name: 'Quantum lab', icon: Atom, section: 'RESEARCH' },
  { name: 'Trade journal', icon: BookOpenCheck, section: 'RESEARCH' },
  { name: 'Data archive', icon: Database, section: 'RESEARCH' },
];
const timeToMinutes = (time: string) => Number(time.slice(0,2))*60 + Number(time.slice(3,5));
const money = (value: number) => `${value < 0 ? '−' : ''}₹${Math.abs(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function Sparkline({ down = false, wide = false }: { down?: boolean; wide?: boolean }) {
  const points = down ? '0,22 9,20 18,21 27,14 36,16 45,10 54,17 63,13 72,15 81,9 90,12 100,4' : '0,22 9,18 18,20 27,13 36,17 45,11 54,13 63,6 72,10 81,5 90,8 100,2';
  return <svg className={`sparkline ${wide ? 'sparkline-wide' : ''}`} viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} fill="none" stroke={down ? '#ff7468' : '#c5f369'} strokeWidth="1.7" vectorEffect="non-scaling-stroke" /></svg>;
}

function MiniAreaChart({ tall = false, levels, instrument, candles }: { tall?: boolean; levels: ReturnType<typeof squareOfNine>; instrument: IndexInstrument; candles: Candle[] }) {
  const series = candles.slice(-60);
  const low = Math.min(...series.map((candle) => candle.low));
  const high = Math.max(...series.map((candle) => candle.high));
  const center = series.length ? (low + high) / 2 : instrument === 'NIFTY 50' ? 24318 : 48633;
  const range = Math.max(1, high - low);
  const yOf = (value: number) => Math.max(2, Math.min(108, 108 - ((value - (center - range * 0.6)) / (range * 1.2)) * 108));
  const line = series.length > 1
    ? series.map((candle, index) => `${((index / (series.length - 1)) * 504).toFixed(1)},${yOf(candle.close).toFixed(1)}`).join(' ')
    : '0,90 504,20';
  const markerIndex = Math.max(0, series.length - 1);
  const markerX = series.length > 1 ? (markerIndex / (series.length - 1)) * 504 : 360;
  const markerY = series.length ? yOf(series[markerIndex].close) : 32;
  const labels = [low, center - range / 4, center, center + range / 4, high].map((v) => Math.round(v).toLocaleString('en-IN'));
  return <div className={`chart-wrap ${tall ? 'chart-wrap-tall' : ''}`}>
    <div className="chart-ylabels">{labels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}</div>
    <svg className="area-chart" viewBox="0 0 504 112" preserveAspectRatio="none" role="img" aria-label={`Historical daily closes for ${instrument}`}>
      <defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#c5f369" stopOpacity=".2"/><stop offset="100%" stopColor="#c5f369" stopOpacity="0"/></linearGradient></defs>
      {[15, 40, 65, 90].map((y) => <line key={y} x1="0" x2="504" y1={y} y2={y} className="chart-grid" />)}
      {[['90°', levels.degrees90.up], ['180°', levels.degrees180.up]].map(([label, price]) => <g key={String(label)} className="chart-gann-level"><line x1="0" x2="504" y1={yOf(Number(price))} y2={yOf(Number(price))}/><text x="6" y={yOf(Number(price)) - 3}>{label} Square of Nine</text></g>)}
      <polygon points={`0,110 ${line} 504,110`} fill="url(#chartFill)" />
      <polyline points={line} fill="none" stroke="#c5f369" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1={markerX} x2={markerX} y1="0" y2="110" className="chart-marker" />
      <circle cx={markerX} cy={markerY} r="3.5" fill="#c5f369" stroke="#141611" strokeWidth="2" />
    </svg>
    <div className="chart-xlabels"><span>{series.length ? new Date(series[0].time * 1000).toISOString().slice(0, 10) : '—'}</span><span>DAILY CANDLES</span><span>{series.length ? new Date(series[series.length - 1].time * 1000).toISOString().slice(0, 10) : '—'}</span></div>
  </div>;
}

function Badge({ children, kind = 'neutral' }: { children: React.ReactNode; kind?: 'neutral' | 'good' | 'warn' | 'bad' | 'lime' }) {
  return <span className={`badge badge-${kind}`}><i />{children}</span>;
}

function App() {
  const [page, setPage] = useState<Page>('Overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [costs, setCosts] = useState<CostInputs>(DEFAULT_COSTS);
  const [runs, setRuns] = useState(0);
  const [dayRunnerDate, setDayRunnerDate] = useState('');
  const [dayRunnerCapital, setDayRunnerCapital] = useState(100000);
  const [dayRunnerRuns, setDayRunnerRuns] = useState(0);
  const [foDataset, setFoDataset] = useState<FoDailyDataset | null>(null);
  const [foError, setFoError] = useState('');
  const [foSymbol, setFoSymbol] = useState('NIFTY');
  const [foDate, setFoDate] = useState('');
  const [foCapital, setFoCapital] = useState(FO_DEFAULT_CAPITAL);
  const [foRuns, setFoRuns] = useState(0);
  const [halted, setHalted] = useState(false);
  const [notice, setNotice] = useState('');
  const [positions, setPositions] = useState<SimPosition[]>([
    { id: 1, strategy: 'Iron condor', symbol: 'NIFTY 24,000 / 24,300', pnl: 1860, risk: 8800, regime: 'MEAN_REVERTING' },
    { id: 2, strategy: 'Bull put spread', symbol: 'NIFTY 23,800 / 23,700', pnl: -420, risk: 6400, regime: 'MEAN_REVERTING' },
  ]);
  const [journal, setJournal] = useState<SimPosition[]>([]);
  const [riskPct, setRiskPct] = useState(1.25);
  const [drawdownPct, setDrawdownPct] = useState(2.8);
  const [daysToExpiry, setDaysToExpiry] = useState(9);
  const [highGamma, setHighGamma] = useState(false);
  const [researchWeight, setResearchWeight] = useState(58);
  const [instrument, setInstrument] = useState<IndexInstrument>('NIFTY 50');
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [researchCapital, setResearchCapital] = useState<5000 | 10000>(5000);
  const [selectedStrategy, setSelectedStrategy] = useState<Strategy>('Iron condor');
  const [sessionTime, setSessionTime] = useState('10:30');
  const [simulateSweep, setSimulateSweep] = useState(false);
  const [zonesCrossed, setZonesCrossed] = useState(0);
  const [chopStartedAtMinute, setChopStartedAtMinute] = useState<number | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [riskLog, setRiskLog] = useState<string[]>([]);
  const [dataMode, setDataMode] = useState<'historical' | 'live'>('historical');
  const [feedMode, setFeedMode] = useState<'fixture' | 'yahoo'>('fixture');
  const [feedConnected, setFeedConnected] = useState(false);
  const [feedStatus, setFeedStatus] = useState('Fixture feed · no network');
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [dataset, setDataset] = useState<HistoricalDataset | null>(null);
  const [dataError, setDataError] = useState('');
  const [exchangeSummary, setExchangeSummary] = useState<ExchangeSummary | null>(null);
  const [exchangeError, setExchangeError] = useState('');
  const [dataOps, setDataOps] = useState<DataOpsStatus | null>(null);
  const [dataOpsError, setDataOpsError] = useState('');
  const [dataOpsBusy, setDataOpsBusy] = useState(false);
  const [dataOpsLog, setDataOpsLog] = useState('');
  const paperAdapter = useMemo(() => new SyntheticPaperAdapter(), []);
  const historical = useMemo(() => new HistoricalDataAdapter(dataset ?? undefined), [dataset]);

  useEffect(() => {
    let cancelled = false;
    loadHistoricalDataset()
      .then((loaded) => { if (!cancelled) setDataset(loaded); })
      .catch((error) => { if (!cancelled) setDataError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, []);
  const fixtureAdapter = useMemo(() => new FixtureLiveAdapter(historical), [historical]);
  const yahooAdapter = useMemo(() => new YahooLiveAdapter(), []);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/exchange-summary.json')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then((summary: ExchangeSummary) => { if (!cancelled) setExchangeSummary(summary); })
      .catch((error) => { if (!cancelled) setExchangeError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/data-ops/status');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json() as DataOpsStatus;
      } catch {
        // The helper service is optional; fall back to the last published status.
        const response = await fetch('/data/data-ops-status.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json() as DataOpsStatus;
      }
    };
    load()
      .then((status) => { if (!cancelled) { setDataOps(status); setDataOpsError(''); } })
      .catch((error) => { if (!cancelled) setDataOpsError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, []);

  const runDataOps = async (rebuild: boolean) => {
    setDataOpsBusy(true);
    setDataOpsError('');
    setDataOpsLog('');
    try {
      const response = await fetch('/api/data-ops/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rebuild }),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }
      // Poll until the helper reports the run finished.
      for (let attempt = 0; attempt < 600; attempt += 1) {
        await new Promise((resolve) => { window.setTimeout(resolve, 2000); });
        const status = await fetch('/api/data-ops/status').then((res) => res.json()).catch(() => null) as DataOpsStatus | null;
        if (status) setDataOps(status);
        if (!status || !status.busy) break;
      }
      const logPayload = await fetch('/api/data-ops/log').then((res) => res.ok ? res.json() : null).catch(() => null) as { log?: string } | null;
      if (logPayload?.log) setDataOpsLog(logPayload.log);
    } catch (error) {
      setDataOpsError(`${error instanceof Error ? error.message : String(error)} — Data Ops refresh is local-only. On a hosted build this panel is read-only; run the helper locally with "pnpm dev:ops".`);
    } finally {
      setDataOpsBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    loadFoDailyDataset()
      .then((loaded) => { if (!cancelled) setFoDataset(loaded); })
      .catch((error) => { if (!cancelled) setFoError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!feedConnected) return;
    let cancelled = false;
    const adapter = feedMode === 'yahoo' ? yahooAdapter : fixtureAdapter;
    const poll = async () => {
      if (feedMode === 'yahoo' && !isNseMarketOpen(new Date())) {
        setFeedStatus('Market closed · public feed polling paused');
        return;
      }
      try {
        const quote = await adapter.fetchQuote(instrument);
        if (cancelled) return;
        setLiveQuote(quote);
        setFeedStatus(`${quote.source} · ${formatEpoch(quote.timestamp)} IST`);
      } catch (error) {
        if (cancelled) return;
        try {
          const fallback = await fixtureAdapter.fetchQuote(instrument);
          if (!cancelled) {
            setLiveQuote(fallback);
            setFeedStatus(`Feed unavailable: ${error instanceof Error ? error.message : String(error)} · showing bundled fixture`);
          }
        } catch {
          if (!cancelled) setFeedStatus(`Feed unavailable: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    };
    void poll();
    const id = window.setInterval(() => { void poll(); }, 60000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [feedConnected, feedMode, instrument, fixtureAdapter, yahooAdapter]);

  const dailyCandles = useMemo(() => historical.getHistorical(instrument, 'daily'), [historical, instrument]);
  const intradayCandles = useMemo(() => historical.getHistorical(instrument, 'intraday15'), [historical, instrument]);
  const datasetInfo = useMemo(() => historical.getDatasetInfo(instrument), [historical, instrument]);
  const market = useMemo(() => marketStatus(clock), [clock]);
  const historicalChange = useMemo(() => dailyChange(dailyCandles), [dailyCandles]);
  const marketPrice = liveQuote?.price ?? historicalChange.price;
  const marketChange = liveQuote?.change ?? historicalChange.change;
  const squareLevels = useMemo(() => squareOfNine(marketPrice || (instrument === 'NIFTY 50' ? 24318.4 : 48632.75)), [marketPrice, instrument]);
  const srLevels = useMemo(() => buildSrLevels(dailyCandles, { gann: squareLevels, oiWall: marketPrice }), [dailyCandles, squareLevels, marketPrice]);
  const zoneAnalysis = useMemo(() => analyzeZones(intradayCandles, dailyCandles, srLevels), [intradayCandles, dailyCandles, srLevels]);
  const sweepSpot = marketPrice;
  const liquidityZones = useMemo(() => syntheticZones(squareLevels, sweepSpot), [squareLevels, sweepSpot]);
  const sweepResult = useMemo(() => detectLiquiditySweep({ spot: sweepSpot, support: simulateSweep ? sweepSpot + 15 : liquidityZones.support, resistance: simulateSweep ? sweepSpot - 15 : liquidityZones.resistance, breachPoints: 15, sustainedFiveMinuteCandles: 1, volumeNow: simulateSweep ? 70 : 100, volumePrior: 100 }), [simulateSweep, sweepSpot, liquidityZones]);
  const zonesWithHistory = Math.max(zonesCrossed, zoneAnalysis.zonesCrossed);
  const chopVeto = useMemo(() => detectChopVeto(zonesWithHistory, timeToMinutes(sessionTime), chopStartedAtMinute), [zonesWithHistory, sessionTime, chopStartedAtMinute]);
  const timing = useMemo(() => getTimingOutput({ date: '2026-11-28', ...getSyntheticSwingCount(selectedPoint, instrument) }), [selectedPoint, instrument]);
  const newsEvent = useMemo(() => isInSyntheticNewsWindow('2026-11-28', sessionTime), [sessionTime]);
  const snapshot = useMemo(() => createDecisionSnapshot({
    instrument, capital: researchCapital, selectedPoint, selectedStrategy,
    timingAlertHigh: !newsEvent && timing.timing_alert === 'High',
    liquiditySweep: sweepResult.detected || zoneAnalysis.sweeps.length > 0,
    spot: marketPrice,
    iv: Math.max(5, zoneAnalysis.realizedVol * 100),
    dte: 2,
    maxPain: Math.round(marketPrice / 100) * 100,
    oiConcentration: 0.64,
    midPrice: SESSION_POINTS[selectedPoint]?.call ?? 142,
  }), [instrument, researchCapital, selectedPoint, selectedStrategy, timing.timing_alert, sweepResult.detected, zoneAnalysis.sweeps.length, zoneAnalysis.realizedVol, newsEvent, marketPrice]);
  const historicalBacktest = useMemo(() => runWalkForwardBacktest(dailyCandles, costs), [dailyCandles, costs]);
  const historicalReplay = useMemo(() => runHistoricalReplay(dailyCandles, intradayCandles, instrument), [dailyCandles, intradayCandles, instrument]);
  const dayRunnerDates = useMemo(() => dailyCandles.slice(126).map(candleDate), [dailyCandles]);
  const dayRun = useMemo(
    () => dayRunnerDate ? runSingleDay(dailyCandles, intradayCandles, instrument, dayRunnerDate, costs, dayRunnerCapital) : null,
    [dailyCandles, intradayCandles, instrument, dayRunnerDate, costs, dayRunnerCapital],
  );
  const dayRunnerYear = dayRunnerDate.slice(0, 4) || dayRunnerDates[dayRunnerDates.length - 1]?.slice(0, 4) || '';
  const dayRunnerMonth = dayRunnerDate.slice(5, 7) || dayRunnerDates[dayRunnerDates.length - 1]?.slice(5, 7) || '';
  const yearDates = useMemo(
    () => dayRunnerDates.filter((value) => value.startsWith(dayRunnerYear)),
    [dayRunnerDates, dayRunnerYear],
  );
  const finishSummary = (entries: PeriodPnlSummary['entries']): PeriodPnlSummary => ({
    entries,
    paperTotal: entries.reduce((sum, entry) => sum + (entry.isTrade ? entry.pnl : 0), 0),
    whatIfTotal: entries.reduce((sum, entry) => sum + (entry.isWhatIf ? entry.pnl : 0), 0),
    tradeDays: entries.filter((entry) => entry.isTrade).length,
    flatDays: entries.filter((entry) => !entry.isTrade).length,
    days: entries.length,
  });
  // Gate outcomes are capital-invariant; only money scales. Cache the expensive year replay
  // at the default notional so typing a new capital only rescales numbers, not candle analysis.
  const baseYearSummary = useMemo<PeriodPnlSummary>(() => finishSummary(yearDates.map((date) => {
    const day = runSingleDay(dailyCandles, intradayCandles, instrument, date, costs, DAY_RUNNER_DEFAULT_CAPITAL);
    const view = dayPnlView(day);
    return {
      date,
      focusName: view.focus?.name ?? 'Cash / no-trade',
      pnl: view.pnl,
      rawPnl: view.rawPnl,
      isTrade: view.isTrade,
      isWhatIf: view.isWhatIf,
    };
  })), [yearDates, dailyCandles, intradayCandles, instrument, costs]);
  const scaleSummary = (base: PeriodPnlSummary, scale: number): PeriodPnlSummary => finishSummary(
    base.entries.map((entry) => ({ ...entry, pnl: Math.round(entry.rawPnl * scale) })),
  );
  const capitalScale = dayRunnerCapital / DAY_RUNNER_DEFAULT_CAPITAL;
  const monthSummary = useMemo(
    () => scaleSummary(finishSummary(baseYearSummary.entries.filter((entry) => entry.date.startsWith(`${dayRunnerYear}-${dayRunnerMonth}`))), capitalScale),
    [baseYearSummary, dayRunnerYear, dayRunnerMonth, capitalScale],
  );
  const yearSummary = useMemo(() => scaleSummary(baseYearSummary, capitalScale), [baseYearSummary, capitalScale]);
  useEffect(() => {
    if (!dayRunnerDate && dayRunnerDates.length) setDayRunnerDate(dayRunnerDates[dayRunnerDates.length - 1]);
  }, [dayRunnerDate, dayRunnerDates]);
  const foDates = useMemo(() => foDatesFor(foDataset, foSymbol), [foDataset, foSymbol]);
  useEffect(() => {
    if (foDates.length && !foDates.includes(foDate)) setFoDate(foDates[foDates.length - 1]);
  }, [foDates, foDate]);
  const foRun = useMemo(
    () => runFoDaily(foDataset, foSymbol, foDate, costs, foCapital),
    [foDataset, foSymbol, foDate, costs, foCapital],
  );
  const foYear = foDate.slice(0, 4) || foDates[foDates.length - 1]?.slice(0, 4) || '';
  const foMonth = foDate.slice(5, 7) || foDates[foDates.length - 1]?.slice(5, 7) || '';
  const foYearDates = useMemo(() => foDates.filter((value) => value.startsWith(foYear)), [foDates, foYear]);
  const foMonthDates = useMemo(() => foDates.filter((value) => value.startsWith(`${foYear}-${foMonth}`)), [foDates, foYear, foMonth]);
  const foMonthSummary = useMemo(
    () => summarizeFoPeriod(foDataset, foSymbol, foMonthDates, costs, foCapital),
    [foDataset, foSymbol, foMonthDates, costs, foCapital],
  );
  const foYearSummary = useMemo(
    () => summarizeFoPeriod(foDataset, foSymbol, foYearDates, costs, foCapital),
    [foDataset, foSymbol, foYearDates, costs, foCapital],
  );
  const warnings = useMemo(() => reviewWarnings(historicalBacktest), [historicalBacktest]);

  const simulateEntry = () => {
    const veto = (tag: string, message: string) => { setRiskLog((items) => [`[${tag}] ${message}`, ...items].slice(0, 8)); setNotice(message); };
    if (newsEvent) { veto('NEWS BLACKOUT', `${newsEvent.label} window (±30 minutes). New simulated entries halted; existing paper positions require manual synthetic review.`); return; }
    if (chopVeto.veto) { veto('CHOP VETO', chopVeto.reason); return; }
    const sweepEvidence = zoneAnalysis.sweeps[zoneAnalysis.sweeps.length - 1];
    if ((sweepResult.detected || sweepEvidence) && selectedStrategy === 'Directional future') { veto('LIQUIDITY SWEEP', `Breakout entry blocked. ${sweepEvidence?.explanation ?? sweepResult.explanation} Mean-reversion arms temporarily favored.`); return; }
    if (timing.timing_alert === 'High' && selectedStrategy === 'Directional future' && !confirmation) { veto('TIME-CYCLE CONFIRMATION', 'High timing alert: wait for a synthetic 15-minute close beyond a Square of Nine level before simulated entry.'); return; }
    const risk = (250000 * riskPct) / 100;
    const blocked = checkPaperRisk({ capital: 250000, risk, drawdownPct, openPositions: positions.length, daysToExpiry, highGamma, halted });
    if (blocked) { veto('RISK AGENT', blocked); return; }
    // The sole adapter is synthetic and is invoked only after every hard risk/overlay veto passes.
    const receipt = paperAdapter.placeOrder({ symbol: `${instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY'}-SYN-${selectedStrategy.replaceAll(' ', '-')}`, side: 'BUY', quantity: 1, limitPrice: marketPrice });
    const item: SimPosition = { id: Date.now(), strategy: selectedStrategy, symbol: receipt.request.symbol, pnl: 0, risk, regime: 'MEAN_REVERTING' };
    setPositions((current) => [...current, item]);
    setNotice(`Synthetic paper record ${receipt.id} added. No broker order was sent.`);
  };

  const closePosition = (position: SimPosition) => {
    setPositions((current) => current.filter((item) => item.id !== position.id));
    setJournal((current) => [{ ...position, pnl: position.pnl + 640 }, ...current]);
    setNotice(`${position.symbol} closed in the paper ledger. Synthetic fill only.`);
  };

  const runBacktest = () => {
    setRuns((value) => value + 1);
    setNotice(`Historical walk-forward recalculated on ${datasetInfo.dailyCount} ${instrument} daily candles with current cost assumptions.`);
  };

  const runDayRunner = () => {
    setDayRunnerRuns((value) => value + 1);
    setNotice(dayRun?.available
      ? `${dayRunnerDate} replayed for ${instrument} · ${dayRun.rows.length} algorithm/gate rows · ${dayRun.path}. Paper only.`
      : `No usable single-day result for ${dayRunnerDate || 'the selected date'}. Pick another bundled trading date.`);
  };

  const runFo = () => {
    setFoRuns((value) => value + 1);
    setNotice(foRun.available
      ? `${foDate} replayed for ${foSymbol} from official daily bhavcopy settlements · ${foRun.rows.length} rows · paper only.`
      : `No official F&O settlement row for ${foSymbol} on ${foDate || 'the selected date'}. Pick another date.`);
  };

  const updateCost = (key: keyof CostInputs, value: number) => setCosts((current) => ({ ...current, [key]: value }));

  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><span /><span /><span /></div><div><b>NSE <em>QUANT</em></b><small>RESEARCH TERMINAL <sup>0.1</sup></small></div><button className="mobile-close icon-button" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={17}/></button></div>
      <div className="workspace-select"><div className="workspace-avatar">SQ</div><div><strong>Somnath’s workspace</strong><small>Personal · Research</small></div><ChevronDown size={14}/></div>
      {['WORKSPACE', 'RESEARCH'].map((section) => <nav key={section} className="nav-group" aria-label={section.toLowerCase()}><div className="nav-label">{section}</div>{pages.filter((p) => p.section === section).map(({ name, icon: Icon }) => <button key={name} onClick={() => { setPage(name); setMobileOpen(false); }} className={`nav-item ${page === name ? 'active' : ''}`}><Icon size={16}/><span>{name}</span>{name === 'Paper desk' && <span className="nav-count">{positions.length}</span>}</button>)}</nav>)}
      <div className="sidebar-bottom"><div className="sidebar-status"><div className="pulse-dot"/><div><b>Simulation engine</b><small>LOCAL · ISOLATED</small></div><span className="status-on">ON</span></div><div className="sidebar-footer"><span>BUILD 0.1.0 · DEMO</span><button className="icon-button" title="Help and limitations"><CircleHelp size={16}/></button></div></div>
    </aside>
    {mobileOpen && <button className="mobile-scrim" onClick={() => setMobileOpen(false)} aria-label="Close menu"/>}
    <main className="main-content">
      <header className="topbar"><div className="top-left"><button className="mobile-menu icon-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19}/></button><div className="breadcrumb">Workspace <span>/</span> <strong>{page}</strong></div></div><div className="top-right"><div className="market-state"><span className="dot-soft"/> <span>{market.label}</span><i/></div><div className="top-date">{market.asOf}</div><button className="top-icon icon-button" title="Command menu"><Command size={15}/><kbd>⌘ K</kbd></button><div className="avatar">SB</div></div></header>
      <div className="demo-ribbon"><span><Radio size={13}/> {dataMode === 'live' && feedConnected && !liveQuote?.simulated ? 'LIVE QUOTE · PUBLIC FEED' : 'HISTORICAL / SIMULATED DATA'}</span><i/> {dataError ? `Dataset error: ${dataError}` : dataMode === 'live' && feedConnected ? feedStatus : `${datasetInfo.source} · ${datasetInfo.dailyCount} daily candles · as of ${datasetInfo.asOf}`} <b>RESEARCH / EDUCATIONAL ONLY</b><button onClick={() => setNotice('Historical candles come from a public endpoint and are delayed/unverified. No broker connection or order routing exists.')}>Why?</button></div>
      {notice && <div className="toast" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14}/></button></div>}
      <div className="page-body">
        {page === 'Overview' && <Overview positions={positions} setPage={setPage} onEntry={simulateEntry} onClose={closePosition} instrument={instrument} setInstrument={setInstrument} selectedPoint={selectedPoint} onSelectPoint={setSelectedPoint} timing={timing} levels={squareLevels} price={marketPrice} change={marketChange} asOf={datasetInfo.asOf} dataSource={dataMode === 'live' && feedConnected && !liveQuote?.simulated ? 'LIVE PUBLIC FEED' : 'HISTORICAL CANDLES'} feedStatus={feedStatus} dailyCandles={dailyCandles} srLevels={srLevels} zoneAnalysis={zoneAnalysis} />}
        {page === 'Strategy lab' && <StrategyLab setPage={setPage} snapshot={snapshot} capital={researchCapital} setCapital={setResearchCapital} selectedStrategy={selectedStrategy} setSelectedStrategy={setSelectedStrategy} timing={timing} srLevels={srLevels} dataSource={dataMode === 'live' && feedConnected ? feedStatus : `${datasetInfo.source} · ${datasetInfo.asOf}`} />}
        {page === 'Backtest' && <Backtest result={historicalBacktest} replay={historicalReplay} datasetInfo={datasetInfo} costs={costs} updateCost={updateCost} warnings={warnings} run={runBacktest} runs={runs} instrument={instrument} />}
        {page === 'Day runner' && <DayRunner result={dayRun} dates={dayRunnerDates} date={dayRunnerDate} setDate={setDayRunnerDate} capital={dayRunnerCapital} setCapital={setDayRunnerCapital} monthSummary={monthSummary} yearSummary={yearSummary} run={runDayRunner} runs={dayRunnerRuns} datasetInfo={datasetInfo} instrument={instrument} setPage={setPage} />}
        {page === 'F&O daily' && <FoDaily dataset={foDataset} error={foError} result={foRun} dates={foDates} date={foDate} setDate={setFoDate} symbol={foSymbol} setSymbol={setFoSymbol} capital={foCapital} setCapital={setFoCapital} monthSummary={foMonthSummary} yearSummary={foYearSummary} run={runFo} runs={foRuns} setPage={setPage} dataOps={dataOps} />}
        {page === 'Paper desk' && <PaperDesk positions={positions} halted={halted} setHalted={setHalted} onEntry={simulateEntry} onClose={closePosition} riskPct={riskPct} setRiskPct={setRiskPct} drawdownPct={drawdownPct} setDrawdownPct={setDrawdownPct} daysToExpiry={daysToExpiry} setDaysToExpiry={setDaysToExpiry} highGamma={highGamma} setHighGamma={setHighGamma} snapshot={snapshot} riskLog={riskLog} sessionTime={sessionTime} setSessionTime={setSessionTime} newsEvent={newsEvent} simulateSweep={simulateSweep} setSimulateSweep={setSimulateSweep} zonesCrossed={zonesCrossed} setZonesCrossed={(v)=>{const next=Math.max(0,v);setZonesCrossed(next);if(next>=3&&zonesCrossed<3)setChopStartedAtMinute(timeToMinutes(sessionTime));if(next<3)setChopStartedAtMinute(null)}} chopVeto={chopVeto} confirmation={confirmation} setConfirmation={setConfirmation} timing={timing} selectedStrategy={selectedStrategy} zoneAnalysis={zoneAnalysis} srLevels={srLevels} datasetInfo={datasetInfo} feedStatus={feedStatus} feedConnected={feedConnected} setFeedConnected={setFeedConnected} feedMode={feedMode} setFeedMode={setFeedMode} dataMode={dataMode} setDataMode={setDataMode} marketPrice={marketPrice} marketLabel={market.label} liveQuote={liveQuote} />}
        {page === 'Quantum lab' && <QuantumLab weight={researchWeight} setWeight={setResearchWeight} />}
        {page === 'Trade journal' && <TradeJournal journal={journal} />}
        {page === 'Data archive' && <DataArchive summary={exchangeSummary} error={exchangeError} dataOps={dataOps} dataOpsError={dataOpsError} busy={dataOpsBusy} log={dataOpsLog} onRefresh={runDataOps} />}
      </div>
      <footer className="disclaimer"><Shield size={13}/><span>Research prototype. No live feed, broker link, or order execution. No performance or win-rate guarantee.</span><span className="disclaimer-right">NOT FINANCIAL ADVICE</span></footer>
    </main>
  </div>;
}

function PageHeading({ eyebrow, title, detail, actions }: { eyebrow: string; title: string; detail: string; actions?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{detail}</p></div><div className="heading-actions">{actions}</div></div>;
}

function Overview({ positions, setPage, onEntry, onClose, instrument, setInstrument, selectedPoint, onSelectPoint, timing, levels, price, change, asOf, dataSource, feedStatus, dailyCandles, srLevels, zoneAnalysis }: { positions: SimPosition[]; setPage: (p: Page) => void; onEntry: () => void; onClose: (p: SimPosition) => void; instrument: IndexInstrument; setInstrument: (v: IndexInstrument) => void; selectedPoint: number; onSelectPoint: (v: number) => void; timing: ReturnType<typeof getTimingOutput>; levels: ReturnType<typeof squareOfNine>; price: number; change: number; asOf: string; dataSource: string; feedStatus: string; dailyCandles: Candle[]; srLevels: SrLevel[]; zoneAnalysis: ZoneAnalysis }) {
  return <>
    <MobileChartHeader instrument={instrument} setInstrument={setInstrument} selectedPoint={selectedPoint} onSelectPoint={onSelectPoint}/>
    <div className={`cycle-level-strip ${timing.pressureDate ? 'pressure-active' : ''}`}><CalendarDays size={14}/><span>TIME CYCLE · {timing.timing_alert.toUpperCase()} · {timing.reason}</span><span>90° {levels.degrees90.up.toLocaleString('en-IN')} / 180° {levels.degrees180.up.toLocaleString('en-IN')}</span><small>{timing.pressureDate ? 'GANN PRESSURE DATE' : 'Synthetic / Illustrative'}</small></div>
    <PageHeading eyebrow="HISTORICAL RESEARCH · PUBLIC CANDLES" title="Research workbench" detail={`${dataSource} · as of ${asOf}. Live overlay is manual and only polls inside market hours.`} actions={<><button className="button button-secondary" onClick={() => setPage('Backtest')}><BarChart3 size={15}/> Run research</button><button className="button button-primary" onClick={onEntry}><Play size={14} fill="currentColor"/> Paper entry</button></>}/>
    <div className="context-row"><div className="context-main"><span className="context-pill"><span className="pulse-dot"/> HISTORICAL SESSION</span><span className="context-separator"/><span>INDEX</span><b>{instrument}</b><span className="context-price">{price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span><span className={change >= 0 ? 'positive' : 'negative'}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span><Sparkline/></div><div className="context-right"><span>AS OF</span><b>{asOf}</b><span className="vert-sep"/> <span>DATA SOURCE</span><b>{dataSource}</b></div></div>
    <div className="sr-strip"><span><i className="legend-line"/> CLASSIC + FIBONACCI S/R</span><b>SUPPORT {zoneAnalysis.support.toLocaleString('en-IN')}</b><b>RESISTANCE {zoneAnalysis.resistance.toLocaleString('en-IN')}</b><span>ATR(14) {zoneAnalysis.atr.toLocaleString('en-IN')} · {(zoneAnalysis.atrPct * 100).toFixed(2)}%</span><span>REALIZED VOL {(zoneAnalysis.realizedVol * 100).toFixed(1)}%</span><span>{zoneAnalysis.consolidation ? 'CONSOLIDATION' : 'TRENDING / NORMAL'}</span><small>{zoneAnalysis.sweeps.length ? `${zoneAnalysis.sweeps.length} historical sweep(s) detected` : 'No historical sweep in replay window'} · {srLevels.length} levels</small></div>
    <div className="feed-strip"><Radio size={12}/><span>{feedStatus}</span><small>Public data may be delayed; no broker connection</small></div>
    <section className="metric-grid">
      <MetricCard label="PAPER EQUITY" value="₹2,50,000" change="+1.84%" note="Session balance · synthetic" icon={WalletCards} trend="up" />
      <MetricCard label="OPEN P&L" value="+₹1,440" change="2 positions" note="Unrealized paper value" icon={TrendingUp} trend="up" />
      <MetricCard label="MAX DRAWDOWN" value="2.8%" change="of 10.0% limit" note="Risk rail · within bounds" icon={Shield} trend="flat" />
      <MetricCard label="REGIME POSTERIOR" value="0.68" change="Mean reverting" note="Demo classifier output" icon={Activity} trend="up" />
    </section>
    <div className="primary-grid">
      <section className="panel price-panel"><div className="panel-header"><div><div className="panel-overline"><SquareActivity size={13}/> INDEX CONTEXT <span className="tiny-badge">PUBLIC HISTORY</span></div><div className="panel-title-row"><h2>{instrument}</h2><span className="panel-index">NSE · DAILY</span></div></div><div className="chart-head-right"><strong>{price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong><span className="positive">{dataSource}</span></div></div><MiniAreaChart levels={levels} instrument={instrument} candles={dailyCandles}/><div className="chart-legend"><span><i className="legend-line"/>Historical daily closes</span><span>Gann 90° / 180° overlay</span><div className="range-select">60D <ChevronDown size={12}/></div></div></section>
      <section className="panel regime-panel"><div className="panel-header"><div><div className="panel-overline"><Cpu size={13}/> REGIME AGENT</div><h2>Context snapshot</h2></div><button className="dots-button">•••</button></div><div className="regime-main"><div className="regime-icon"><Activity size={20}/></div><div><div className="regime-name">Mean reverting</div><div className="regime-meta">POSTERIOR PROBABILITY <b>0.68</b></div></div><Badge kind="good">BASE CASE</Badge></div><div className="prob-list"><Probability label="Mean reverting" value={68} color="lime"/><Probability label="Low-vol trend" value={18} color="teal"/><Probability label="High-vol trend" value={10} color="amber"/><Probability label="Crisis" value={4} color="red"/></div><div className="agent-foot"><span>MODEL <b>HMM · DEMO</b></span><span>RECALCULATED <b>15:29:30</b></span></div></section>
    </div>
    <div className="secondary-grid"><section className="panel strategy-panel"><div className="panel-header"><div><div className="panel-overline"><Layers3 size={13}/> STRATEGY SELECTOR</div><h2>Arms ranked for this context</h2></div><button className="text-link" onClick={() => setPage('Strategy lab')}>Open lab <ArrowUpRight size={13}/></button></div><div className="table-wrap"><table><thead><tr><th>STRATEGY ARM</th><th>FIT*</th><th>RISK SHAPE</th><th>POSTERIOR*</th><th></th></tr></thead><tbody>{STRATEGIES.slice(0, 4).map((s, i) => <tr key={s.name}><td><span className={`rank ${i === 0 ? 'rank-active' : ''}`}>0{i + 1}</span><b>{s.name}</b><small>{s.short}</small></td><td>{s.fit}</td><td><span className="risk-tag">DEFINED</span></td><td><div className="mini-bar"><i style={{ width: `${s.score * 100}%` }}/></div><small>{s.score.toFixed(2)}</small></td><td><button className="row-arrow" onClick={() => setPage('Strategy lab')} aria-label={`View ${s.name}`}><ArrowUpRight size={14}/></button></td></tr>)}</tbody></table></div><div className="table-foot">*Simulated ranking only · not a recommendation <span>CONTEXTUAL BANDIT · THOMPSON SAMPLE</span></div></section>
      <section className="panel risk-panel"><div className="panel-header"><div><div className="panel-overline"><ShieldAlert size={13}/> RISK GUARDRAILS</div><h2>Hard limits · paper only</h2></div><Badge kind="good">ALL CLEAR</Badge></div><RiskRail label="Risk / trade" current="1.25%" limit="2.00%" fill={62}/><RiskRail label="Portfolio drawdown" current="2.80%" limit="10.00%" fill={28}/><RiskRail label="Concurrent positions" current={`${positions.length}`} limit="3 max" fill={(positions.length / 3) * 100}/><div className="risk-note"><Shield size={14}/><span>Limits are checked locally before each simulated entry.</span></div><button className="button button-quiet full-button" onClick={() => setPage('Paper desk')}>Open risk console <ArrowUpRight size={13}/></button></section></div>
    <section className="panel positions-panel"><div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> PAPER POSITIONS <span className="count-chip">{positions.length}</span></div><h2>Open simulated positions</h2></div><button className="text-link" onClick={() => setPage('Paper desk')}>Paper desk <ArrowUpRight size={13}/></button></div><PositionsTable positions={positions} onClose={onClose}/></section>
    <div className="lower-row"><div className="method-note"><div className="method-icon"><Sparkles size={16}/></div><div><b>Every signal is explainable by design.</b><span>Inputs, confidence and hard limits are visible before a paper action. Nothing routes to a broker.</span></div><button onClick={() => setPage('Strategy lab')}>Explore context <ArrowUpRight size={13}/></button></div><div className="sample-note"><span>RESEARCH SAMPLE</span><strong>06m <i/> 01m</strong><small>TRAIN <i/> TEST WINDOW</small><button onClick={() => setPage('Backtest')}>See methodology</button></div></div>
    <div className="metric-caption">Historical public candles, delayed and unverified. Paper equity and P&L remain in-memory simulations. Not investment advice or a performance claim.</div>
  </>;
}

function MetricCard({ label, value, change, note, icon: Icon, trend }: { label: string; value: string; change: string; note: string; icon: typeof Gauge; trend: 'up' | 'flat' }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><Icon size={15}/></div><div className="metric-value">{value}</div><div className="metric-change"><span className={trend === 'up' ? 'positive' : 'neutral'}>{change}</span><Sparkline down={label === 'MAX DRAWDOWN'}/></div><div className="metric-note">{note}</div></div>;
}
function Probability({ label, value, color }: { label: string; value: number; color: string }) { return <div className="prob-row"><span>{label}</span><div className="prob-track"><i className={`fill-${color}`} style={{ width: `${value}%` }}/></div><b>{value}%</b></div>; }
function RiskRail({ label, current, limit, fill }: { label: string; current: string; limit: string; fill: number }) { return <div className="risk-rail"><div><span>{label}</span><b>{current} <i>/ {limit}</i></b></div><div className="risk-track"><i style={{ width: `${fill}%` }}/></div></div>; }

function PositionsTable({ positions, onClose }: { positions: SimPosition[]; onClose: (p: SimPosition) => void }) {
  return <div className="table-wrap"><table className="positions-table"><thead><tr><th>INSTRUMENT · PAPER</th><th>STRATEGY</th><th>REGIME TAG</th><th>OPEN P&L</th><th>RISK AT ENTRY</th><th></th></tr></thead><tbody>{positions.length === 0 ? <tr><td colSpan={6} className="empty-cell">No open paper positions. Research a setup before entering a simulation.</td></tr> : positions.map((p) => <tr key={p.id}><td><b>{p.symbol}</b><small>NFO · SYNTHETIC LEG</small></td><td>{p.strategy}</td><td><span className="risk-tag">{p.regime.replace('_', ' ')}</span></td><td className={p.pnl >= 0 ? 'positive' : 'negative'}>{money(p.pnl)}</td><td>{money(p.risk)}</td><td><button className="close-position" onClick={() => onClose(p)}>CLOSE</button></td></tr>)}</tbody></table></div>;
}

function StrategyLab({ setPage, snapshot, capital, setCapital, selectedStrategy, setSelectedStrategy, timing, srLevels, dataSource }: { setPage: (p: Page) => void; snapshot: ReturnType<typeof createDecisionSnapshot>; capital: 5000 | 10000; setCapital: (v: 5000 | 10000) => void; selectedStrategy: Strategy; setSelectedStrategy: (v: Strategy) => void; timing: ReturnType<typeof getTimingOutput>; srLevels: SrLevel[]; dataSource: string }) {
  const proximity = (strike: number) => {
    if (!srLevels.length) return 'No computed level';
    const nearest = srLevels.reduce((best, level) => Math.abs(level.value - strike) < Math.abs(best.value - strike) ? level : best, srLevels[0]);
    return `${nearest.kind.toUpperCase()} ${nearest.label}`;
  };
  return <>
    <PageHeading eyebrow="RESEARCH / ADAPTIVE SELECTION" title="Strategy lab" detail={`${dataSource} · contextual ranking with classic/Fibonacci/Gann level proximity.`} actions={<Badge kind="warn">ILLUSTRATIVE BANDIT</Badge>}/>
    <section className="panel model-dashboard"><div className="panel-header"><div><div className="panel-overline"><Activity size={13}/> SHARED SYNTHETIC DECISION SNAPSHOT</div><h2>{snapshot.instrument} · point {snapshot.selectedPoint + 1} · {snapshot.currentRegime}</h2></div><div className="capital-control"><span>CAPITAL</span>{([5000, 10000] as const).map((v) => <button key={v} className={capital === v ? 'capital-active' : ''} onClick={() => setCapital(v)}>₹{v.toLocaleString('en-IN')}</button>)}</div></div><div className="decision-flow-badges">{[['Markov',`P(stay) ${snapshot.markov.probabilityOfStaying.toFixed(2)}`],['GARCH / EGARCH',`${(snapshot.garch.volatility * 100).toFixed(2)}% · L ${snapshot.egarch.term.toFixed(2)}`],['Bayes RV/IV',`${snapshot.rvIv.rv_iv_posterior_mean.toFixed(2)} · ${snapshot.rvIv.decisionBias}`],['HMM',snapshot.hmm.uncertain ? 'UNCERTAIN · explore' : `Agree ${snapshot.hmm.stateProbability.toFixed(2)}`],['Bandit',`${snapshot.topStrategy} · ${snapshot.strategyScores[0].score.toFixed(2)}`],['Selector',`${snapshot.instruments.length} eligible`],['ACO',`${snapshot.aco.children.length} slices`],['Risk',snapshot.riskVeto ?? 'NO VETO'],['Fill',`PAPER ONLY · ${BROKER_CONFIG.mode}`],['Timing',`${timing.timing_alert.toUpperCase()} · ${timing.reason}`],['Bandit mode',`${snapshot.timingMode} · ${(snapshot.explorationRate*100).toFixed(0)}% explore`],['Liquidity / range',snapshot.liquiditySweep?'MEAN-REVERSION OVERRIDE':snapshot.consolidation?'CONSOLIDATION · SELL BIAS':'NORMAL']].map(([label,value]) => <span className="decision-flow-chip" key={label}><small>{label}</small><b>{value}</b></span>)}</div><div className="model-summary-grid"><div><b>RV/IV posterior · simulated</b><div className="posterior-track"><i style={{left:`${Math.max(0,Math.min(100,snapshot.rvIv.rv_iv_credible_low*50))}%`,width:`${Math.max(2,Math.min(100,(snapshot.rvIv.rv_iv_credible_high-snapshot.rvIv.rv_iv_credible_low)*50))}%`}}/></div><small>{snapshot.rvIv.rv_iv_credible_low.toFixed(2)} — {snapshot.rvIv.rv_iv_posterior_mean.toFixed(2)} — {snapshot.rvIv.rv_iv_credible_high.toFixed(2)} · {snapshot.rvIv.decisionBias} · SELL &lt;0.85 / NEUTRAL 0.85–1.15 / BUY &gt;1.15</small></div><div><b>Markov transition heatmap</b><div className="transition-grid">{snapshot.markov.transitionMatrix.map((row,i)=>row.map((prob,j)=><span key={`${i}-${j}`} title={`${['low-vol trend','high-vol trend','mean-reverting','crisis'][i]} → ${['low-vol trend','high-vol trend','mean-reverting','crisis'][j]}: ${prob.toFixed(2)}`} style={{opacity:.25+prob*.75}}>{prob.toFixed(2)}</span>))}</div></div><div><b>Volatility adjustment · illustrative</b><small>{snapshot.positionAdjustment.futuresStopMultiplier}× futures stop · {snapshot.positionAdjustment.optionSaleQuantityMultiplier}× options-sale size, subject to unchanged hard caps</small></div></div><div className="instrument-table-wrap"><b>Capital-feasible synthetic contracts / spreads</b><small>{snapshot.instrumentMessage}</small>{snapshot.riskVeto && <strong className="synthetic-veto">Insufficient capital · {snapshot.riskVeto}</strong>}<table><thead><tr><th>RANK / SYMBOL</th><th>TYPE · STRIKE</th><th>PREMIUM / LOT</th><th>REQUIRED / MARGIN</th><th>MAX LOSS / GAIN</th><th>BREAKEVEN</th><th>GANN LEVEL PROXIMITY</th></tr></thead><tbody>{snapshot.instruments.slice(0,5).map((c)=><tr key={c.symbol}><td>{c.rank} · {c.symbol}</td><td>{c.type} · {c.strike.toLocaleString('en-IN')}</td><td>₹{c.premium.toFixed(2)} · {c.lotSize}</td><td>₹{c.capitalRequired.toFixed(0)} · ₹{c.marginEstimate.toFixed(0)}</td><td>{Number.isFinite(c.maxLoss)?`₹${c.maxLoss.toFixed(0)}`:'Unlimited'} / {Number.isFinite(c.maxGain)?`₹${c.maxGain.toFixed(0)}`:'Unlimited'}</td><td>{Array.isArray(c.breakeven)?c.breakeven.join(' / '):c.breakeven.toLocaleString('en-IN')}</td><td>{proximity(c.strike)}</td></tr>)}</tbody></table></div><div className="table-foot">Every value is SIMULATED / SYNTHETIC. No exchange feed. No recommendation. Quantum lab does not feed this snapshot or risk path.</div></section>
    <div className="lab-grid"><section className="panel"><div className="panel-header"><div><div className="panel-overline"><Cpu size={13}/> SELECTION LAYER</div><h2>Arms for current context</h2></div><span className="tiny-badge">THOMPSON · DEMO</span></div><div className="arm-list">{snapshot.strategyScores.map((s, i) => <button key={s.name} className={`arm-card ${selectedStrategy === s.name ? 'arm-selected' : ''}`} onClick={() => setSelectedStrategy(s.name)}><span className="arm-rank">{String(i + 1).padStart(2, '0')}</span><span className="arm-info"><b>{s.name}</b><small>SIMULATED ARM · {s.confidenceLow.toFixed(2)}–{s.confidenceHigh.toFixed(2)} CI</small></span><span className="arm-score"><b>{s.score.toFixed(2)}</b><small>DEMO SCORE</small></span><span className="mini-bar"><i style={{ width: `${s.score * 100}%` }}/></span><ArrowUpRight size={14}/></button>)}</div><div className="notice-box"><CircleHelp size={15}/><span>Rankings and confidence are deterministic synthetic demonstrations, not trained market posteriors or recommendations.</span></div></section>
      <section className="panel"><div className="panel-header"><div><div className="panel-overline"><Activity size={13}/> CONTEXT VECTOR</div><h2>Inputs to selection</h2></div><span className="context-pill">SIMULATED</span></div><div className="feature-grid">{MOCK_FEATURES.map((f) => <div className="feature-cell" key={f.label}><span>{f.label}</span><b>{f.value}<i>{f.unit}</i></b><small>{f.note}</small></div>)}</div><div className="lab-explain"><span className="explain-mark">01</span><div><b>Selected arm</b><strong>{selectedStrategy}</strong><p>This choice is an illustrative ranking output, not an actionable signal or financial recommendation.</p></div></div></section></div>
    <section className="panel selection-flow"><div><div className="panel-overline"><Command size={13}/> DECISION LOOP · EXPLAINABLE</div><h2>Six stages, explicit state transitions</h2></div><div className="flow-stages">{[['01','Regime','Markov · GARCH · HMM'],['02','Select','Bandit · time-cycle overlay'],['03','Validate','OI · volume · mock events'],['04','Risk','Limits · sweep · chop veto'],['05','Paper fill','ACO plan · synthetic only'],['06','Reflect','Local journal']].map(([n, title, desc], i) => <div className="flow-stage" key={n}><span>{n}</span><b>{title}</b><small>{desc}</small>{i < 5 && <i className="flow-line"/>}</div>)}</div><div className="table-foot">*Validation inputs and OI walls are synthetic fixtures; the mock event calendar is not a live news feed.</div></section>
    <div className="page-cta"><div><b>Test your assumptions, not a live order.</b><span>Take a selected research idea to a synthetic backtest or paper desk.</span></div><button className="button button-secondary" onClick={() => setPage('Backtest')}>Open backtest <ArrowUpRight size={14}/></button><button className="button button-primary" onClick={() => setPage('Paper desk')}>Paper desk <ArrowUpRight size={14}/></button></div>
  </>;
}

function Backtest({ result, replay, datasetInfo, costs, updateCost, warnings, run, runs, instrument }: { result: HistoricalBacktestResult; replay: HistoricalReplayResult; datasetInfo: DatasetInfo; costs: CostInputs; updateCost: (key: keyof CostInputs, value: number) => void; warnings: string[]; run: () => void; runs: number; instrument: IndexInstrument }) {
  const fields: { key: keyof CostInputs; label: string; step: number; max: number; unit: string }[] = [
    { key: 'optionsSttPct', label: 'Options STT', step: 0.01, max: 1, unit: '%' },
    { key: 'futuresSttPct', label: 'Futures STT', step: 0.01, max: 1, unit: '%' },
    { key: 'exchangeOptionsPct', label: 'Exchange charge', step: 0.005, max: 1, unit: '%' },
    { key: 'exchangeFuturesPct', label: 'Futures exchange charge', step: 0.001, max: 1, unit: '%' },
    { key: 'gstPct', label: 'GST on charges', step: 1, max: 30, unit: '%' },
    { key: 'liquidSlippagePct', label: 'Liquid strike slippage', step: 0.01, max: 1, unit: '%' },
    { key: 'otmSlippagePct', label: 'OTM slippage', step: 0.01, max: 2, unit: '%' },
  ];
  const curve = result.equityCurve;
  const low = Math.min(...curve.map((point) => point.equity), 100000);
  const high = Math.max(...curve.map((point) => point.equity), 100000);
  const yOf = (value: number) => 108 - ((value - low) / (high - low || 1)) * 100;
  const curveLine = curve.map((point, index) => `${((index / Math.max(1, curve.length - 1)) * 504).toFixed(1)},${yOf(point.equity).toFixed(1)}`).join(' ');
  const signalNames = ['Classic S1 bounce', 'Classic R1 rejection', 'Fib 61.8% breakout', 'Fib 61.8% breakdown'];
  const signalRows = signalNames.map((signal) => {
    const matches = result.tradesLog.filter((trade) => trade.signal === signal);
    const wins = matches.filter((trade) => trade.pnl > 0);
    const losses = matches.filter((trade) => trade.pnl < 0);
    const grossWin = wins.reduce((sum, trade) => sum + trade.pnl, 0);
    const grossLoss = losses.reduce((sum, trade) => sum + Math.abs(trade.pnl), 0);
    return {
      signal,
      trades: matches.length,
      wins: wins.length,
      losses: losses.length,
      winRate: matches.length ? (wins.length / matches.length) * 100 : 0,
      profitFactor: grossWin / (grossLoss || 1),
      netPnl: matches.reduce((sum, trade) => sum + trade.pnl, 0),
    };
  }).filter((row) => row.trades > 0);
  return <>
    <PageHeading eyebrow="RESEARCH / HISTORICAL WALK-FORWARD" title="Backtest lab" detail={`${instrument} · ${datasetInfo.dailyCount} public daily candles · ${datasetInfo.firstDate} to ${datasetInfo.asOf} · no look-ahead.`} actions={<button className="button button-primary" onClick={run}><RefreshCw size={14}/> {runs ? `Re-run #${runs + 1}` : 'Run walk-forward'}</button>}/>
    <div className="demo-warning"><ShieldAlert size={16}/><div><b>HISTORICAL PUBLIC CANDLES — DELAYED AND UNVERIFIED</b><span>{datasetInfo.licenseNote} Metrics are research output, not validated profitability or execution quality.</span></div></div>
    <div className="walk-forward-strip"><div><span>TRAINING WINDOW</span><b>126 sessions</b><small>Prior ~6 months · static levels</small></div><ArrowDownRight size={16}/><div><span>OUT-OF-SAMPLE TEST</span><b>1 month</b><small>Next calendar month holdout</small></div><ArrowDownRight size={16}/><div><span>ROLL FORWARD</span><b>{result.windows.length} windows</b><small>Signals at next candle open</small></div><div className="walk-state"><span className="pulse-dot"/> {runs ? `RUN #${runs}` : 'READY'}</div></div>
    {warnings.length > 0 && <div className="warning-stack">{warnings.map((w) => <div key={w}><ShieldAlert size={14}/>{w}</div>)}</div>}
    <div className="backtest-grid"><section className="panel"><div className="panel-header"><div><div className="panel-overline"><BarChart3 size={13}/> HISTORICAL PERFORMANCE</div><h2>Classic pivot + Fibonacci rules · {result.trades} trades</h2></div><span className="tiny-badge">NET OF ASSUMED COSTS</span></div><div className="backtest-result">{[
      ['WIN RATE', `${result.winRate.toFixed(1)}%`], ['PROFIT FACTOR', result.profitFactor.toFixed(2)], ['SHARPE', result.sharpe.toFixed(2)], ['SORTINO', result.sortino.toFixed(2)], ['MAX DRAWDOWN', `${result.maxDrawdown.toFixed(1)}%`], ['CALMAR', result.calmar.toFixed(2)], ['AVG DURATION', result.avgDuration], ['WORST 5% TAIL', `−${result.tailLoss.toFixed(2)}%`],
    ].map(([label, value]) => <div className="result-cell" key={label}><span>{label}</span><b>{value}</b><small>HISTORICAL</small></div>)}</div>
      <div className="equity-chart"><div className="panel-overline">EQUITY · ₹1,00,000 START</div><svg viewBox="0 0 504 112" preserveAspectRatio="none" role="img" aria-label="Historical walk-forward equity curve"><polyline points={curveLine} fill="none" stroke="#c5f369" strokeWidth="2" vectorEffect="non-scaling-stroke"/><line x1="0" x2="504" y1={yOf(100000)} y2={yOf(100000)} stroke="#67cbb3" strokeDasharray="3 4" strokeWidth="1"/></svg><div className="chart-xlabels"><span>{datasetInfo.firstDate}</span><span>TRAIN / TEST STEPS</span><span>{datasetInfo.asOf}</span></div></div>
      <div className="result-summary"><span>NET P&L</span><b className={result.netPnl >= 0 ? 'positive' : 'negative'}>{money(result.netPnl)}</b><span>EST. FRICTION</span><b>{money(result.totalCosts)}</b><span>TRADES</span><b>{result.trades}</b></div><div className="chart-footnote">{result.dataNote} No survivorship controls, contract roll, order book, or live NSE feed.</div></section>
      <section className="panel cost-panel"><div className="panel-header"><div><div className="panel-overline"><SlidersHorizontal size={13}/> FRICTION MODEL</div><h2>Cost assumptions</h2></div><Badge kind="warn">EDITABLE</Badge></div><p className="cost-intro">User-set research values, not verified current tariff data.</p>{fields.map((f) => <label className="cost-field" key={f.key}><span>{f.label}<small>ASSUMED %</small></span><input type="number" min="0" max={f.max} step={f.step} value={costs[f.key]} onChange={(e) => updateCost(f.key, Number(e.target.value))}/><i>{f.unit}</i></label>)}<div className="cost-note">Includes illustrative STT, exchange charges, GST and slippage. Brokerage, impact cost and contract-specific costs are not fully modeled.</div><button className="button button-secondary full-button" onClick={run}><RefreshCw size={14}/> Apply & recalculate</button></section></div>
    <section className="panel window-panel"><div className="panel-header"><div><div className="panel-overline"><Clock3 size={13}/> ROLLING WINDOWS</div><h2>{result.windows.length} train/test splits</h2></div><span className="tiny-badge">NO LOOK-AHEAD</span></div><div className="table-wrap"><table><thead><tr><th>TRAIN FROM</th><th>TRAIN TO</th><th>TEST FROM</th><th>TEST TO</th><th>TRADES</th></tr></thead><tbody>{result.windows.slice(-10).map((window, index) => <tr key={`${window.testFrom}-${index}`}><td>{window.trainFrom}</td><td>{window.trainTo}</td><td>{window.testFrom}</td><td>{window.testTo}</td><td>{window.trades}</td></tr>)}</tbody></table></div></section>
    <section className="panel window-panel"><div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> TRADE LOG</div><h2>Last {Math.min(8, result.tradesLog.length)} simulated trades</h2></div><span className="tiny-badge">HISTORICAL SIGNALS</span></div><div className="table-wrap"><table><thead><tr><th>DATE</th><th>SIGNAL</th><th>SIDE</th><th>ENTRY</th><th>EXIT</th><th>DAYS</th><th>P&L</th></tr></thead><tbody>{result.tradesLog.slice(-8).map((trade, index) => <tr key={`${trade.date}-${trade.signal}-${index}`}><td>{trade.date}</td><td>{trade.signal}</td><td>{trade.direction}</td><td>{trade.entry.toLocaleString('en-IN')}</td><td>{trade.exit.toLocaleString('en-IN')}</td><td>{trade.days}</td><td className={trade.pnl >= 0 ? 'positive' : 'negative'}>{money(trade.pnl)}</td></tr>)}</tbody></table></div></section>
    <section className="panel window-panel signal-panel"><div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> ALGORITHM-WISE WIN RATE</div><h2>{signalRows.length} candle-derived signals · old data only</h2></div><span className="tiny-badge">NET OF ASSUMED COSTS</span></div>
      <div className="table-wrap"><table><thead><tr><th>SIGNAL ALGORITHM</th><th>TRADES</th><th>WINS</th><th>LOSSES</th><th>WIN RATE</th><th>PROFIT FACTOR</th><th>NET P&L</th></tr></thead><tbody>{signalRows.map((row) => <tr key={row.signal}><td><b>{row.signal}</b><small>HISTORICAL CANDLE RULE</small></td><td>{row.trades}</td><td className="positive">{row.wins}</td><td className="negative">{row.losses}</td><td><b>{row.winRate.toFixed(1)}%</b></td><td>{row.profitFactor.toFixed(2)}</td><td className={row.netPnl >= 0 ? 'positive' : 'negative'}>{money(row.netPnl)}</td></tr>)}</tbody></table></div>
      <div className="chart-footnote">Win rate is the share of historical trades with positive P&L after assumed costs. These are candle-rule signals, not option-strategy arms; arm selection counts appear in the replay panel below.</div>
    </section>
    <section className="panel window-panel replay-panel"><div className="panel-header"><div><div className="panel-overline"><Cpu size={13}/> OFFLINE ALGORITHM REPLAY</div><h2>{replay.counts.checkpoints} monthly checkpoints · archived candles only</h2></div><span className="tiny-badge">NO LIVE FEED</span></div>
      <div className="replay-summary">{[
        ['CHECKPOINTS', replay.counts.checkpoints],
        ['HIGH TIMING', replay.counts.highTiming],
        ['SWEEP STEPS', replay.counts.sweepSteps],
        ['CHOP STEPS', replay.counts.chopSteps],
        ['CONSOLIDATION', replay.counts.consolidationSteps],
        ['RISK 1.25% PASS', replay.counts.riskAllowedSteps],
        ['RISK 2.5% BLOCK', replay.counts.riskBlockedSteps],
        ['SNAPSHOT VETO', replay.counts.snapshotVetoSteps],
      ].map(([label, value]) => <span key={label}><small>{label}</small><b>{value}</b></span>)}</div>
      <div className="replay-regimes"><span>REGIME MIX</span>{Object.entries(replay.byRegime).map(([regime, count]) => <b key={regime}>{regime}: {count}</b>)}<span>TOP ARM</span>{Object.entries(replay.byStrategy).map(([strategy, count]) => <b key={strategy}>{strategy}: {count}</b>)}</div>
      <div className="table-wrap"><table><thead><tr><th>DATE</th><th>SPOT</th><th>REGIME</th><th>TOP ARM</th><th>TIMING</th><th>RV</th><th>SWEEP</th><th>CHOP</th><th>RISK 1.25</th><th>RISK 2.5</th><th>STRIKES</th><th>ACO</th></tr></thead><tbody>{replay.rows.slice(-10).map((row, index) => <tr key={`${row.date}-${index}`}><td>{row.date}</td><td>{row.spot.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td><td>{row.regime}</td><td>{row.topStrategy}</td><td>{row.timingAlert}</td><td>{(row.realizedVol * 100).toFixed(1)}%</td><td>{row.sweeps}</td><td>{row.chopVeto ? 'VETO' : '—'}</td><td className="positive">{row.riskAllowed ? 'PASS' : 'BLOCK'}</td><td className="negative">{row.riskBlocked ? 'BLOCK' : 'PASS'}</td><td>{row.strikeCount}</td><td>{row.acoSlices}</td></tr>)}</tbody></table></div>
      <div className="chart-footnote">{replay.dataNote}</div>
    </section>
    <section className="panel gate-panel"><div className="gate-icon"><ShieldAlert size={17}/></div><div><b>Promotion gate</b><span>If win rate exceeds 85%, profit factor exceeds 5, or Sharpe exceeds 3, the result is flagged for manual review. Backtest success never auto-promotes a strategy to paper mode.</span></div><Badge kind="good">REVIEW GATE ON</Badge></section>
  </>;
}

function DayRunner({ result, dates, date, setDate, capital, setCapital, monthSummary, yearSummary, run, runs, datasetInfo, instrument, setPage }: { result: DayRunnerResult | null; dates: string[]; date: string; setDate: (value: string) => void; capital: number; setCapital: (value: number) => void; monthSummary: PeriodPnlSummary; yearSummary: PeriodPnlSummary; run: () => void; runs: number; datasetInfo: DatasetInfo; instrument: IndexInstrument; setPage: (page: Page) => void }) {
  const [view, setView] = useState<'simple' | 'full'>('simple');
  const available = Boolean(result?.available);
  const gateKind = (gate: string): 'good' | 'bad' | 'warn' | 'neutral' => gate === 'PASS' ? 'good' : gate === 'BLOCK' ? 'bad' : gate === 'NO TRADE' ? 'warn' : 'neutral';
  const number = (value: number | null) => value === null ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const focusView = dayPnlView(result);
  const { focus, isTrade, isWhatIf, pnl: shownPnl, entry: shownEntry, exit: shownExit } = focusView;
  const percent = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)}%`;
  const shownReturn = capital > 0 ? shownPnl / capital * 100 : 0;
  const monthReturn = capital > 0 ? monthSummary.paperTotal / capital * 100 : 0;
  const yearReturn = capital > 0 ? yearSummary.paperTotal / capital * 100 : 0;
  const selectedYear = date.slice(0, 4);
  const selectedMonth = date.slice(5, 7);
  const years = useMemo(() => Array.from(new Set(dates.map((value) => value.slice(0, 4)))).sort().reverse(), [dates]);
  const monthOptions = useMemo(
    () => Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
      .filter((month) => dates.some((value) => value.startsWith(`${selectedYear}-${month}`))),
    [dates, selectedYear],
  );
  const visibleDates = useMemo(
    () => dates.filter((value) => value.startsWith(`${selectedYear}-${selectedMonth}`)),
    [dates, selectedYear, selectedMonth],
  );
  const yearMonths = useMemo(() => Array.from(new Set(yearSummary.entries.map((entry) => entry.date.slice(5, 7)))).sort().map((month) => {
    const entries = yearSummary.entries.filter((entry) => entry.date.startsWith(`${selectedYear}-${month}`));
    return {
      month,
      days: entries.length,
      tradeDays: entries.filter((entry) => entry.isTrade).length,
      paperTotal: entries.reduce((sum, entry) => sum + (entry.isTrade ? entry.pnl : 0), 0),
      whatIfTotal: entries.reduce((sum, entry) => sum + (entry.isWhatIf ? entry.pnl : 0), 0),
    };
  }), [yearSummary, selectedYear]);
  const monthName = (month: string) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1] ?? month;
  const chooseYear = (year: string) => {
    const first = dates.find((value) => value.startsWith(`${year}-`));
    if (first) setDate(first);
  };
  const chooseMonth = (month: string) => {
    const last = dates.filter((value) => value.startsWith(`${selectedYear}-${month}`)).pop();
    if (last) setDate(last);
  };
  const blockers = result?.rows.filter((row) => row.category === 'RISK GATE' && row.gate === 'BLOCK' && row.id !== 'risk-25') ?? [];
  const blockNotes = blockers.slice(0, 2).map((row) => row.reason).join(' · ');
  const gateLine = result
    ? `Risk 1.25 ${result.risk125.allowed ? 'PASS' : 'BLOCK'} · 2.5 BLOCK · Chop ${result.chopVeto ? 'ON' : 'OFF'} · Sweep ${result.sweepVeto ? 'ON' : 'OFF'} · Timing ${result.timing.timing_alert.toUpperCase()}`
    : '';
  return <>
    <PageHeading
      eyebrow="RESEARCH / SINGLE-DAY FULL FLOW"
      title="Day runner"
      detail={`${instrument} · pehle ek clear decision, phir chahiye to sab 17 algorithm rows.`}
      actions={<><Badge kind="good">PAPER ONLY</Badge><button className="button button-primary" onClick={run}><Play size={14} fill="currentColor"/> {runs ? `Re-run #${runs + 1}` : 'Run this day'}</button></>}
    />
    <div className="demo-warning"><ShieldAlert size={16}/><div><b>EK DIN · EK DECISION · SAB ALGORITHM</b><span>{datasetInfo.source} · {datasetInfo.dailyCount} daily candles · as of {datasetInfo.asOf}. Ye bundled candles se chalao hai; official NSE/BSE archive alag hai.</span></div></div>
    <section className="panel day-controls">
      <label className="day-period-select">YEAR<select value={selectedYear} onChange={(event) => chooseYear(event.target.value)}>{years.length === 0 ? <option value="">Loading…</option> : years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="day-period-select">MONTH<select value={selectedMonth} onChange={(event) => chooseMonth(event.target.value)}>{monthOptions.length === 0 ? <option value="">No sessions</option> : monthOptions.map((value) => <option key={value} value={value}>{monthName(value)} ({value})</option>)}</select></label>
      <label className="day-capital-input">SIMULATED CAPITAL<input type="number" min={1000} step={1000} value={capital} onChange={(event) => setCapital(Math.max(1000, Math.round(Number(event.target.value) || 0)))}/></label>
      <label>TRADING DATE<select value={date} onChange={(event) => setDate(event.target.value)}>{visibleDates.length === 0 ? <option value="">No bundled session</option> : visibleDates.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <div className="day-control-cell day-month-total"><span>{monthName(selectedMonth)} {selectedYear} TOTAL · PAPER</span><b className={monthSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(monthSummary.paperTotal)} · {percent(monthReturn)}</b><small>{monthSummary.tradeDays}/{monthSummary.days} trade days on {money(capital)} · WHAT-IF {money(monthSummary.whatIfTotal)} NOT TAKEN</small></div>
      <div className="day-control-cell day-year-total"><span>{selectedYear} YEAR TOTAL · PAPER</span><b className={yearSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.paperTotal)} · {percent(yearReturn)}</b><small>{yearSummary.tradeDays}/{yearSummary.days} trade days on {money(capital)} · WHAT-IF {money(yearSummary.whatIfTotal)} NOT TAKEN</small></div>
      <div className="day-control-cell"><span>INSTRUMENT</span><b>{instrument}</b></div>
      <div className="day-control-cell"><span>LEVEL SOURCE</span><b>Prior {result?.historyCount ?? 126} sessions</b></div>
      <div className="day-control-cell"><span>PATH</span><b>{result?.path ?? '—'}</b></div>
      <button className="button button-secondary" onClick={run}><RefreshCw size={14}/> Replay full flow</button>
    </section>
    {!result || !available ? (
      <section className="panel"><div className="empty-journal"><div><CalendarDays size={20}/></div><b>{result?.error || 'Waiting for bundled candles'}</b><span>{result?.error ? 'Choose another date from the dropdown; holidays and dates without 126 prior sessions are not replayable.' : 'The daily dataset is loading in the background.'}</span></div></section>
    ) : <>
      <section className={`day-verdict ${isTrade ? 'verdict-trade' : 'verdict-flat'}`}>
        <div className="verdict-icon">{isTrade ? <Play size={20} fill="currentColor"/> : <Shield size={20}/>}</div>
        <div className="verdict-main">
          <small>WHAT TO DO · {result.date} · {instrument}</small>
          <h2>{isTrade ? 'PAPER TRADE CANDIDATE' : 'STAY FLAT / CASH'}</h2>
          <p>{isTrade
            ? `${focus?.name} ne ${focus?.signal} signal diya aur gate pass hue. Ye sirf paper research hai, real order nahi.`
            : isWhatIf
              ? `Koi eligible entry nahi. Cash / no-trade hi sahi paper action hai; ${focus?.name} ka niche dikhaya raw what-if hai, koi trade nahi hua.`
              : 'Koi eligible entry nahi. Cash / no-trade hi sahi paper action hai.'}</p>
          {!isTrade && blockNotes && <span className="verdict-blocker">{blockNotes}</span>}
        </div>
        <div className="verdict-score">
          <small>{isTrade ? 'ILLUSTRATIVE P&L' : isWhatIf ? 'WHAT-IF · NOT TAKEN' : 'PAPER P&L'} · ON {money(capital)}</small>
          <b className={shownPnl < 0 ? 'negative' : 'positive'}>{money(shownPnl)} · {percent(shownReturn)}</b>
          <span>{isTrade || isWhatIf ? `${number(shownEntry)} → ${number(shownExit)} · ${isWhatIf ? 'NOT TAKEN' : `RETURN ON ${money(capital)}`}` : `No entry · no exit · 0.00%`}</span>
        </div>
      </section>
      <div className="day-steps">
        <div className="day-step"><span>01</span><b>Context</b><small>{result.regime} · RV {(result.rv * 100).toFixed(1)}% · ATR {number(result.atr)} · {result.path}</small></div>
        <div className="day-step"><span>02</span><b>Focus algorithm</b><small>{focus?.name} · {focus?.signal} · {result.topArm} top arm</small></div>
        <div className="day-step"><span>03</span><b>Gates</b><small>{gateLine}</small></div>
        <div className="day-step"><span>04</span><b>Result</b><small>{isTrade ? `${number(shownEntry)} entry · ${number(shownExit)} exit · ${money(shownPnl)}` : isWhatIf ? `Flat · IF TAKEN ${money(shownPnl)} · NOT TAKEN` : 'Flat · zero exposure · zero P&L'}</small></div>
      </div>
      <div className="day-next"><span>NEXT ACTION</span><b>{isTrade ? 'Is path ko Paper desk me sirf simulation ke liye dekho. Real order nahi bheja jata.' : 'Kuch mat karein. Cash / no-trade ko hi follow karein; agar detail dekhni hai to niche full view kholein.'}</b><button className="button button-secondary" onClick={() => setPage('Paper desk')}>Open paper desk</button></div>
      <div className="day-details-toggle"><span>Simple view = sirf decision. Full view = sab 17 rows, gates aur cost assumptions.</span><button className="button button-quiet" onClick={() => setView(view === 'simple' ? 'full' : 'simple')}>{view === 'simple' ? `Show all ${result.rows.length} rows` : 'Back to simple view'}</button></div>
      {view === 'full' && <>
        <div className="day-context">
          <span><small>DATE</small><b>{result.date}</b></span>
          <span><small>OPEN → CLOSE</small><b>{number(result.open)} → {number(result.close)}</b></span>
          <span><small>DAY RANGE</small><b>{number(result.low)} – {number(result.high)}</b></span>
          <span><small>REGIME</small><b>{result.regime}</b></span>
          <span><small>TOP ARM</small><b>{result.topArm}</b></span>
          <span><small>ATR(14) / RV</small><b>{number(result.atr)} · {(result.rv * 100).toFixed(1)}%</b></span>
          <span><small>TIMING</small><b>{result.timing.timing_alert.toUpperCase()}</b></span>
          <span><small>DATA PATH</small><b>{result.path}</b></span>
        </div>
        <div className="day-flow">
          {[['01', 'Context', `${result.regime} · RV ${(result.rv * 100).toFixed(1)}%`], ['02', 'Levels', `S1 ${number(result.pivotS1)} · Fib ${number(result.fib618)}`], ['03', 'Signals', `${result.summary.evaluated} algorithms`], ['04', 'Hard gates', `1.25% PASS · 2.5% BLOCK`], ['05', 'Paper fill', `Next-open · ${result.path}`], ['06', 'Day exit', `Close / ATR exit · ${result.summary.pass} passed`]].map(([step, title, detail]) => <div key={step}><span>{step}</span><b>{title}</b><small>{detail}</small></div>)}
        </div>
        <section className="metric-grid">
          <MetricCard label="ALGORITHMS RUN" value={`${result.summary.evaluated}`} change="4 rules + 5 arms" note="Alternative paths, not a portfolio" icon={Layers3} trend="flat" />
          <MetricCard label="GATE PASS" value={`${result.summary.pass}`} change={`${result.summary.block} blocked`} note={`${result.summary.noTrade} no-trade`} icon={Shield} trend="flat" />
          <MetricCard label="ROW P&L SUM*" value={money(result.summary.rowPnlSum)} change={`${money(result.summary.costs)} costs`} note="Illustrative alternatives only" icon={TrendingUp} trend={result.summary.rowPnlSum >= 0 ? 'up' : 'flat'} />
          <MetricCard label="ACO PLAN" value={`${result.acoSlices}`} change="synthetic slices" note="No orders routed" icon={Cpu} trend="flat" />
        </section>
        <section className="panel window-panel day-result-panel">
          <div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> PER-ALGORITHM DAY RESULT</div><h2>{result.date} · {result.instrument} · {result.rows.length} rows</h2></div><Badge kind={result.available ? 'good' : 'warn'}>{result.path}</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>ALGO / LAYER</th><th>SIGNAL / CONTEXT</th><th>GATE</th><th>PAPER ENTRY</th><th>PAPER EXIT</th><th>NET P&L / WHAT-IF</th><th>WHY / RESULT</th></tr></thead><tbody>{result.rows.map((row) => {
            const rowWhatIfPnl = row.whatIfPnl ?? null;
            const rowWhatIf = row.pnl === null && rowWhatIfPnl !== null;
            const rowPnl: number | null = rowWhatIf ? rowWhatIfPnl : row.pnl ?? null;
            const rowEntry: number | null = rowWhatIf ? row.whatIfEntry ?? null : row.entry ?? null;
            const rowExit: number | null = rowWhatIf ? row.whatIfExit ?? null : row.exit ?? null;
            return <tr key={row.id}><td><b>{row.name}</b><small>{row.category}</small></td><td><b className={row.gate === 'BLOCK' ? 'negative' : row.gate === 'PASS' ? 'positive' : 'neutral'}>{row.signal}</b><small>{row.context}</small></td><td><Badge kind={gateKind(row.gate)}>{row.gate}</Badge></td><td>{number(rowEntry)}</td><td>{number(rowExit)}</td><td className={rowPnl === null ? '' : rowPnl >= 0 ? 'positive' : 'negative'}>{rowPnl === null ? '—' : money(rowPnl)}{rowWhatIf && <small>WHAT-IF · NOT TAKEN</small>}</td><td><small>{row.reason}</small>{row.bars > 0 && <small>{row.bars} bar(s) · {row.path}</small>}</td></tr>;
          })}</tbody></table></div>
          <div className="chart-footnote">*All P&L and friction are scaled to the simulated capital of {money(capital)}; return % = P&L ÷ capital, a simple linear proxy, not compounding. Row P&L sums only gates that passed; it is not a combined strategy return. WHAT-IF numbers are the raw signal/payoff outcome before the veto, shown for learning only — they are not executed P&L and not available profit. LONG/SHORT rows are paper signals. Option-arm numbers are synthetic payoff proxies with no option chain, broker margin or fill validation.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><CalendarDays size={13}/> MONTH LEDGER</div><h2>{monthName(selectedMonth)} {selectedYear} · {monthSummary.days} bundled sessions</h2></div><Badge kind="warn">PAPER ONLY</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>DATE</th><th>FOCUS ALGORITHM</th><th>DAY RESULT</th><th>DAY P&L</th><th></th></tr></thead><tbody>{monthSummary.entries.length === 0 ? <tr><td colSpan={5} className="empty-cell">No bundled sessions for this month.</td></tr> : monthSummary.entries.map((entry) => <tr key={entry.date}><td><b>{entry.date}</b>{entry.date === date && <small>SELECTED DAY</small>}</td><td><b>{entry.focusName}</b></td><td><Badge kind={entry.isTrade ? 'good' : entry.isWhatIf ? 'warn' : 'neutral'}>{entry.isTrade ? 'PAPER TAKEN' : entry.isWhatIf ? 'WHAT-IF' : 'CASH'}</Badge></td><td className={entry.pnl < 0 ? 'negative' : 'positive'}>{money(entry.pnl)}{entry.isWhatIf && <small>NOT TAKEN</small>}</td><td><button className="button button-quiet" onClick={() => setDate(entry.date)}>OPEN DAY</button></td></tr>)}</tbody><tfoot><tr><td colSpan={3}><b>MONTH TOTAL · PAPER TAKEN ONLY</b></td><td className={monthSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(monthSummary.paperTotal)}</td><td><small>WHAT-IF {money(monthSummary.whatIfTotal)} · NOT TAKEN</small></td></tr></tfoot></table></div>
          <div className="chart-footnote">Month total adds only days where the focus algorithm passed the gates and was taken as paper research, all on {money(capital)} simulated capital. Blocked days contribute ₹0 to the paper total; their raw what-if outcome is shown separately and is not available profit. Cash / no-trade days also stay ₹0.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><CalendarDays size={13}/> YEAR LEDGER</div><h2>{selectedYear} · {yearMonths.length} months · {yearSummary.days} bundled sessions</h2></div><Badge kind="warn">PAPER ONLY</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>MONTH</th><th>SESSIONS</th><th>TRADE DAYS</th><th>PAPER TOTAL</th><th>WHAT-IF · NOT TAKEN</th><th></th></tr></thead><tbody>{yearMonths.length === 0 ? <tr><td colSpan={6} className="empty-cell">No bundled sessions for this year.</td></tr> : yearMonths.map((item) => <tr key={item.month}><td><b>{monthName(item.month)} {selectedYear}</b>{item.month === selectedMonth && <small>SELECTED MONTH</small>}</td><td>{item.days}</td><td>{item.tradeDays}/{item.days}</td><td className={item.paperTotal < 0 ? 'negative' : 'positive'}>{money(item.paperTotal)}</td><td className={item.whatIfTotal < 0 ? 'negative' : 'positive'}>{money(item.whatIfTotal)}<small>NOT TAKEN</small></td><td><button className="button button-quiet" onClick={() => chooseMonth(item.month)}>OPEN MONTH</button></td></tr>)}</tbody><tfoot><tr><td colSpan={3}><b>YEAR TOTAL · PAPER TAKEN ONLY</b></td><td className={yearSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.paperTotal)}</td><td className={yearSummary.whatIfTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.whatIfTotal)}<small>NOT TAKEN</small></td><td><small>{yearSummary.tradeDays}/{yearSummary.days} trade days</small></td></tr></tfoot></table></div>
          <div className="chart-footnote">Year total adds the same focus-rule paper P&L as the month card, session by session, on {money(capital)} simulated capital. What-if totals are raw vetoed outcomes kept separate and never treated as available profit. These are offline research outputs, not broker statements or validated returns.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><Target size={13}/> GATE SNAPSHOT</div><h2>Why a row traded or stayed flat</h2></div><span className="tiny-badge">{result.timing.timing_alert.toUpperCase()} TIMING</span></div>
          <div className="replay-summary day-gate-summary">{[
            ['RISK 1.25%', result.risk125.allowed ? 'PASS' : 'BLOCK'],
            ['RISK 2.5%', result.risk25.allowed ? 'PASS' : 'BLOCK'],
            ['CHOP VETO', result.chopVeto ? 'ON' : 'OFF'],
            ['SWEEP VETO', result.sweepVeto ? 'ON' : 'OFF'],
            ['NEWS MOCK', result.newsBlackout || 'CLEAR'],
            ['STRIKE GATE', result.snapshotVeto ? 'BLOCK' : `${result.strikeCandidates} CANDIDATES`],
            ['ZONES CROSSED', result.zonesCrossed],
            ['ACO SLICES', result.acoSlices],
          ].map(([label, value]) => <span key={String(label)}><small>{label}</small><b>{value}</b></span>)}</div>
          <div className="chart-footnote">{result.note}</div>
        </section>
      </>}
      <div className="notice-box"><CircleHelp size={15}/><span>Simple view sirf decision batata hai; full view sab assumptions aur gate reasons dikhata hai. Koi bhi row performance guarantee nahi hai. No broker, order, webhook, live feed ya paid data.</span></div>
    </>}
  </>;
}

function FoDaily({ dataset, error, result, dates, date, setDate, symbol, setSymbol, capital, setCapital, monthSummary, yearSummary, run, runs, setPage, dataOps }: {
  dataset: FoDailyDataset | null;
  error: string;
  result: FoResult;
  dates: string[];
  date: string;
  setDate: (value: string) => void;
  symbol: string;
  setSymbol: (value: string) => void;
  capital: number;
  setCapital: (value: number) => void;
  monthSummary: FoPeriodSummary;
  yearSummary: FoPeriodSummary;
  run: () => void;
  runs: number;
  setPage: (page: Page) => void;
  dataOps: DataOpsStatus | null;
}) {
  const [view, setView] = useState<'simple' | 'full'>('simple');
  const gateKind = (gate: string): 'good' | 'bad' | 'warn' | 'neutral' => gate === 'PASS' ? 'good' : gate === 'BLOCK' ? 'bad' : gate === 'NO TRADE' ? 'warn' : 'neutral';
  const number = (value: number | null) => value === null ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const percent = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)}%`;
  const focusView = foPnlView(result);
  const { focus, isTrade, isWhatIf, pnl: shownPnl, entry: shownEntry, exit: shownExit } = focusView;
  const shownReturn = capital > 0 ? shownPnl / capital * 100 : 0;
  const monthReturn = capital > 0 ? monthSummary.paperTotal / capital * 100 : 0;
  const yearReturn = capital > 0 ? yearSummary.paperTotal / capital * 100 : 0;
  const selectedYear = date.slice(0, 4);
  const selectedMonth = date.slice(5, 7);
  const years = useMemo(() => Array.from(new Set(dates.map((value) => value.slice(0, 4)))).sort().reverse(), [dates]);
  const monthOptions = useMemo(
    () => Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
      .filter((month) => dates.some((value) => value.startsWith(`${selectedYear}-${month}`))),
    [dates, selectedYear],
  );
  const visibleDates = useMemo(() => dates.filter((value) => value.startsWith(`${selectedYear}-${selectedMonth}`)), [dates, selectedYear, selectedMonth]);
  const yearMonths = useMemo(() => Array.from(new Set(yearSummary.entries.map((entry) => entry.date.slice(5, 7)))).sort().map((month) => {
    const entries = yearSummary.entries.filter((entry) => entry.date.startsWith(`${selectedYear}-${month}`));
    return {
      month,
      days: entries.length,
      tradeDays: entries.filter((entry) => entry.isTrade).length,
      paperTotal: entries.reduce((sum, entry) => sum + (entry.isTrade ? entry.pnl : 0), 0),
      whatIfTotal: entries.reduce((sum, entry) => sum + (entry.isWhatIf ? entry.pnl : 0), 0),
    };
  }), [yearSummary, selectedYear]);
  const monthName = (month: string) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1] ?? month;
  const chooseYear = (year: string) => { const first = dates.find((value) => value.startsWith(`${year}-`)); if (first) setDate(first); };
  const chooseMonth = (month: string) => { const last = dates.filter((value) => value.startsWith(`${selectedYear}-${month}`)).pop(); if (last) setDate(last); };
  const blockers = [
    !result.gates.chop.allowed && result.gates.chop.reason,
    !result.gates.sweep.allowed && result.gates.sweep.reason,
    !result.gates.timing.allowed && result.gates.timing.reason,
    !result.gates.news.allowed && result.gates.news.reason,
    !result.gates.expiry.allowed && result.gates.expiry.reason,
    !result.gates.capital.allowed && result.gates.capital.reason,
    focus?.gate === 'BLOCK' && focus.reason,
  ].filter(Boolean).slice(0, 2).join(' · ');
  const gateLine = `1.25 ${result.gates.risk125.allowed ? 'PASS' : 'BLOCK'} · 2.5 BLOCK · Chop ${result.gates.chop.allowed ? 'OFF' : 'ON'} · Range ${result.gates.sweep.allowed ? 'OFF' : 'ON'} · Timing ${result.gates.timing.signal}`;
  const legLabel = (leg: FoResult['rows'][number]['legs'][number]) => `${leg.side} ${leg.option === 'FUT' ? 'FUT' : `${leg.option} ${leg.strike.toLocaleString('en-IN')}`} ${number(leg.premium)} → ${number(leg.exitPremium)}`;
  return <>
    <PageHeading
      eyebrow="RESEARCH / OFFICIAL DAILY F&O"
      title="F&O daily replay"
      detail={`${symbol} · real NSE settlement prices, next-session exit. Pehle decision, phir audit.`}
      actions={<><Badge kind="lime">OFFICIAL EOD</Badge><button className="button button-primary" onClick={run}><Play size={14} fill="currentColor"/> {runs ? `Re-run #${runs + 1}` : 'Replay this day'}</button></>}
    />
    <div className="demo-warning"><ShieldAlert size={16}/><div><b>DAILY BHAVCOPY · NA KI INTRADAY OPTION CHAIN</b><span>Official NSE UDiFF settlement rows from {dataset?.range.first ?? '…'} to {dataset?.range.last ?? '…'}. Strike/premium/OI real hain; intraday fill, broker margin, live quote aur order routing nahi.</span></div></div>
    {dataOps?.stale && <div className="notice-box"><ShieldAlert size={15}/><span><b>STALE REPLAY · REFRESH RECOMMENDED</b> — latest official settlement is {dataOps.latestTradingDay ?? dataset?.range.last ?? 'unknown'}, expected weekday {dataOps.expectedTradingDay ?? 'unknown'}{typeof dataOps.daysBehind === 'number' && dataOps.daysBehind > 0 ? ` (${dataOps.daysBehind} weekday(s) behind)` : ''}. Purane results hide nahi kiye gaye hain; Data archive page se official archive refresh karein.</span></div>}
    {error && <div className="inline-error"><ShieldAlert size={14}/> {error}</div>}
    <section className="panel day-controls">
      <label className="day-period-select">YEAR<select value={selectedYear} onChange={(event) => chooseYear(event.target.value)}>{years.length === 0 ? <option value="">Loading…</option> : years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="day-period-select">MONTH<select value={selectedMonth} onChange={(event) => chooseMonth(event.target.value)}>{monthOptions.length === 0 ? <option value="">No sessions</option> : monthOptions.map((value) => <option key={value} value={value}>{monthName(value)} ({value})</option>)}</select></label>
      <label className="day-period-select">SYMBOL<select value={symbol} onChange={(event) => setSymbol(event.target.value)}>{(dataset?.symbols ?? [symbol]).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="day-capital-input">SIMULATED CAPITAL<input type="number" min={1000} step={1000} value={capital} onChange={(event) => setCapital(Math.max(1000, Math.round(Number(event.target.value) || 0)))}/></label>
      <label>SETTLEMENT DATE<select value={date} onChange={(event) => setDate(event.target.value)}>{visibleDates.length === 0 ? <option value="">No settlement session</option> : visibleDates.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <div className="day-control-cell day-month-total"><span>{monthName(selectedMonth)} {selectedYear} TOTAL · PAPER</span><b className={monthSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(monthSummary.paperTotal)} · {percent(monthReturn)}</b><small>{monthSummary.tradeDays}/{monthSummary.days} trade days on {money(capital)} · WHAT-IF {money(monthSummary.whatIfTotal)} NOT TAKEN</small></div>
      <div className="day-control-cell day-year-total"><span>{selectedYear} YEAR TOTAL · PAPER</span><b className={yearSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.paperTotal)} · {percent(yearReturn)}</b><small>{yearSummary.tradeDays}/{yearSummary.days} trade days on {money(capital)} · WHAT-IF {money(yearSummary.whatIfTotal)} NOT TAKEN</small></div>
      <div className="day-control-cell"><span>EXIT BASIS</span><b>{result.exitDate || '—'}</b></div>
      <div className="day-control-cell"><span>METHOD</span><b>{result.path}</b></div>
      <button className="button button-secondary" onClick={run}><RefreshCw size={14}/> Replay full flow</button>
    </section>
    {!result.available ? (
      <section className="panel"><div className="empty-journal"><div><CalendarDays size={20}/></div><b>{error || result.error || 'Waiting for official F&O settlements'}</b><span>The replay file is loaded at runtime; holidays and dates without a same-contract next settlement are not replayable.</span></div></section>
    ) : <>
      <section className={`day-verdict ${isTrade ? 'verdict-trade' : 'verdict-flat'}`}>
        <div className="verdict-icon">{isTrade ? <Play size={20} fill="currentColor"/> : <Shield size={20}/>}</div>
        <div className="verdict-main">
          <small>WHAT TO DO · {result.date} · {symbol} · SETTLEMENT → {result.exitDate}</small>
          <h2>{isTrade ? 'PAPER TRADE CANDIDATE' : 'STAY FLAT / CASH'}</h2>
          <p>{isTrade
            ? `${focus?.name} ne official settlement legs se payoff diya aur gates pass hue. Ye paper research hai, real order nahi.`
            : isWhatIf
              ? `Koi eligible entry nahi. Cash / no-trade hi sahi paper action hai; ${focus?.name} ka raw what-if niche hai, koi trade nahi hua.`
              : 'Koi eligible entry nahi. Cash / no-trade hi sahi paper action hai.'}</p>
          {!isTrade && blockers && <span className="verdict-blocker">{blockers}</span>}
        </div>
        <div className="verdict-score">
          <small>{isTrade ? 'OFFICIAL SETTLEMENT P&L' : isWhatIf ? 'WHAT-IF · NOT TAKEN' : 'PAPER P&L'} · ON {money(capital)}</small>
          <b className={shownPnl < 0 ? 'negative' : 'positive'}>{money(shownPnl)} · {percent(shownReturn)}</b>
          <span>{isTrade || isWhatIf ? `NET ${number(shownEntry)} → ${number(shownExit)} · ${isWhatIf ? 'NOT TAKEN' : `RETURN ON ${money(capital)}`}` : 'No entry · no exit · 0.00%'}</span>
        </div>
      </section>
      <div className="day-steps">
        <div className="day-step"><span>01</span><b>Official data</b><small>{symbol} spot {number(result.spot)} · {result.spotMovePct >= 0 ? '+' : ''}{result.spotMovePct.toFixed(2)}% · expiry {result.expiry}</small></div>
        <div className="day-step"><span>02</span><b>Focus arm</b><small>{focus?.name} · {focus?.signal} · 1 lot × {result.lot}</small></div>
        <div className="day-step"><span>03</span><b>Gates</b><small>{gateLine}</small></div>
        <div className="day-step"><span>04</span><b>Result</b><small>{isTrade ? `${number(shownEntry)} → ${number(shownExit)} · ${money(shownPnl)}` : isWhatIf ? `Flat · IF TAKEN ${money(shownPnl)} · NOT TAKEN` : 'Flat · zero exposure · zero P&L'}</small></div>
      </div>
      <div className="day-next"><span>NEXT ACTION</span><b>{isTrade ? 'Sirf paper research ke liye. Real broker margin/fill validate kiye bina koi order nahi.' : 'Kuch mat karein. Cash / no-trade follow karein; detail chahiye to full view kholein.'}</b><button className="button button-secondary" onClick={() => setPage('Paper desk')}>Open paper desk</button></div>
      <div className="day-details-toggle"><span>Simple view = sirf decision. Full view = settlement legs, gates, month aur year ledger.</span><button className="button button-quiet" onClick={() => setView(view === 'simple' ? 'full' : 'simple')}>{view === 'simple' ? `Show all ${result.rows.length} rows` : 'Back to simple view'}</button></div>
      {view === 'full' && <>
        <div className="day-context">
          <span><small>SYMBOL</small><b>{result.symbol}</b></span>
          <span><small>SETTLEMENT SPOT</small><b>{number(result.spot)}</b></span>
          <span><small>PRIOR SPOT</small><b>{number(result.prevSpot)}</b></span>
          <span><small>SPOT MOVE</small><b>{result.spotMovePct >= 0 ? '+' : ''}{result.spotMovePct.toFixed(2)}%</b></span>
          <span><small>STRIKE STEP</small><b>{number(result.step)}</b></span>
          <span><small>LOT SIZE</small><b>{result.lot}</b></span>
          <span><small>EXPIRY / DTE</small><b>{result.expiry} · T−{result.daysToExpiry}</b></span>
          <span><small>EXIT SESSION</small><b>{result.exitDate}</b></span>
        </div>
        <div className="day-flow">
          {[['01', 'Bhavcopy', `${result.date} settlements`], ['02', 'Legs', `${focus?.legs.length ?? 0} official legs`], ['03', 'Hard gates', '1.25 PASS · 2.5 BLOCK'], ['04', 'Capital', `${money(capital)} · 1 lot`], ['05', 'Exit', `${result.exitDate} settlement`], ['06', 'Paper result', `${result.summary.pass} arm(s) passed`]].map(([step, title, detail]) => <div key={step}><span>{step}</span><b>{title}</b><small>{detail}</small></div>)}
        </div>
        <section className="metric-grid">
          <MetricCard label="ARMS EVALUATED" value={`${result.summary.arms}`} change="4 F&O structures" note="Alternatives, not one portfolio" icon={Layers3} trend="flat" />
          <MetricCard label="GATE PASS" value={`${result.summary.pass}`} change={`${result.summary.block} blocked · ${result.summary.noTrade} no contract`} note="Per arm, per settlement" icon={Shield} trend="flat" />
          <MetricCard label="PAPER ROW P&L*" value={money(result.summary.rowPnlSum)} change={`${money(result.summary.costs)} cost proxy`} note="Passed arms only" icon={TrendingUp} trend={result.summary.rowPnlSum >= 0 ? 'up' : 'flat'} />
          <MetricCard label="DATA PATH" value="EOD" change="UDiFF settlements" note="No intraday chain" icon={Database} trend="flat" />
        </section>
        <section className="panel window-panel day-result-panel">
          <div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> OFFICIAL F&O SETTLEMENT RESULT</div><h2>{result.date} · {result.symbol} · {result.rows.length} rows</h2></div><Badge kind="good">NO ORDER</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>ARM / LAYER</th><th>STRUCTURE / LEGS</th><th>GATE</th><th>NET ENTRY</th><th>NET EXIT</th><th>P&L / WHAT-IF</th><th>WHY</th></tr></thead><tbody>{result.rows.map((row) => {
            const rowWhatIf = row.pnl === null && row.whatIfPnl !== null;
            const rowPnl = rowWhatIf ? row.whatIfPnl : row.pnl;
            return <tr key={row.id}><td><b>{row.name}</b><small>{row.category}</small></td><td><b className={row.gate === 'BLOCK' ? 'negative' : row.gate === 'PASS' ? 'positive' : 'neutral'}>{row.signal}</b><small>{row.context}</small>{row.legs.map((leg, index) => <small key={index}>{legLabel(leg)}</small>)}{row.requiredCapital !== null && <small>One-lot proxy {money(row.requiredCapital)}</small>}</td><td><Badge kind={gateKind(row.gate)}>{row.gate}</Badge></td><td>{number(row.entry)}</td><td>{number(row.exit)}</td><td className={rowPnl === null ? '' : rowPnl >= 0 ? 'positive' : 'negative'}>{rowPnl === null ? '—' : money(rowPnl)}{rowWhatIf && <small>WHAT-IF · NOT TAKEN</small>}</td><td><small>{row.reason}</small>{row.cost !== null && <small>Cost proxy {money(row.cost)}</small>}</td></tr>;
          })}</tbody></table></div>
          <div className="chart-footnote">*One lot per arm. P&L = official settlement-to-settlement premium/future move × {result.lot} − friction proxy. Return % = P&L ÷ simulated capital {money(capital)}, not compounding. Capital/defined-risk figures are research proxies, not broker margin. WHAT-IF numbers are raw blocked outcomes, never executed P&L or available profit.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><CalendarDays size={13}/> MONTH LEDGER</div><h2>{monthName(selectedMonth)} {selectedYear} · {monthSummary.days} official sessions</h2></div><Badge kind="warn">PAPER ONLY</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>DATE</th><th>FOCUS ARM</th><th>RESULT</th><th>DAY P&L</th><th></th></tr></thead><tbody>{monthSummary.entries.length === 0 ? <tr><td colSpan={5} className="empty-cell">No official settlement rows for this month.</td></tr> : monthSummary.entries.map((entry) => <tr key={entry.date}><td><b>{entry.date}</b>{entry.date === date && <small>SELECTED DAY</small>}</td><td><b>{entry.focusName}</b></td><td><Badge kind={entry.isTrade ? 'good' : entry.isWhatIf ? 'warn' : 'neutral'}>{entry.isTrade ? 'PAPER TAKEN' : entry.isWhatIf ? 'WHAT-IF' : 'CASH'}</Badge></td><td className={entry.pnl < 0 ? 'negative' : 'positive'}>{money(entry.pnl)}{entry.isWhatIf && <small>NOT TAKEN</small>}</td><td><button className="button button-quiet" onClick={() => setDate(entry.date)}>OPEN DAY</button></td></tr>)}</tbody><tfoot><tr><td colSpan={3}><b>MONTH TOTAL · PAPER TAKEN ONLY</b></td><td className={monthSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(monthSummary.paperTotal)}</td><td><small>WHAT-IF {money(monthSummary.whatIfTotal)} · NOT TAKEN</small></td></tr></tfoot></table></div>
          <div className="chart-footnote">Month total adds only sessions where the focus arm passed the gates on {money(capital)} simulated capital. Blocked sessions stay ₹0 in the paper total; raw what-if outcomes are kept separate and are not available profit.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><CalendarDays size={13}/> YEAR LEDGER</div><h2>{selectedYear} · {yearMonths.length} months · {yearSummary.days} official sessions</h2></div><Badge kind="warn">PAPER ONLY</Badge></div>
          <div className="table-wrap"><table><thead><tr><th>MONTH</th><th>SESSIONS</th><th>TRADE DAYS</th><th>PAPER TOTAL</th><th>WHAT-IF · NOT TAKEN</th><th></th></tr></thead><tbody>{yearMonths.length === 0 ? <tr><td colSpan={6} className="empty-cell">No official settlement rows for this year.</td></tr> : yearMonths.map((item) => <tr key={item.month}><td><b>{monthName(item.month)} {selectedYear}</b>{item.month === selectedMonth && <small>SELECTED MONTH</small>}</td><td>{item.days}</td><td>{item.tradeDays}/{item.days}</td><td className={item.paperTotal < 0 ? 'negative' : 'positive'}>{money(item.paperTotal)}</td><td className={item.whatIfTotal < 0 ? 'negative' : 'positive'}>{money(item.whatIfTotal)}<small>NOT TAKEN</small></td><td><button className="button button-quiet" onClick={() => chooseMonth(item.month)}>OPEN MONTH</button></td></tr>)}</tbody><tfoot><tr><td colSpan={3}><b>YEAR TOTAL · PAPER TAKEN ONLY</b></td><td className={yearSummary.paperTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.paperTotal)}</td><td className={yearSummary.whatIfTotal < 0 ? 'negative' : 'positive'}>{money(yearSummary.whatIfTotal)}<small>NOT TAKEN</small></td><td><small>{yearSummary.tradeDays}/{yearSummary.days} trade days</small></td></tr></tfoot></table></div>
          <div className="chart-footnote">Year total adds the same focus-arm paper P&L session by session on {money(capital)} simulated capital. These are offline official-data research outputs, not broker statements, margin reports or validated returns.</div>
        </section>
        <section className="panel window-panel">
          <div className="panel-header"><div><div className="panel-overline"><Target size={13}/> GATE SNAPSHOT</div><h2>Why the arm traded or stayed flat</h2></div><span className="tiny-badge">{result.gates.timing.signal} TIMING</span></div>
          <div className="replay-summary day-gate-summary">{[
            ['RISK 1.25%', result.gates.risk125.signal],
            ['RISK 2.5%', result.gates.risk25.signal],
            ['CHOP PROXY', result.gates.chop.signal],
            ['RANGE PROXY', result.gates.sweep.signal],
            ['TIMING', result.gates.timing.signal],
            ['MOCK NEWS', result.gates.news.signal],
            ['CAPITAL / LOT', result.gates.capital.signal],
            ['GAMMA GUARD', result.gates.expiry.signal],
          ].map(([label, value]) => <span key={String(label)}><small>{label}</small><b>{value}</b></span>)}</div>
          <div className="chart-footnote">{result.note}</div>
        </section>
      </>}
      <div className="notice-box"><CircleHelp size={15}/><span>Official daily bhavcopy = end-of-day settlement research. Intraday option chain, broker margin, real fills, taxes and order execution are outside this page. No performance guarantee.</span></div>
    </>}
  </>;
}

type PaperDeskProps = { positions: SimPosition[]; halted: boolean; setHalted: (v: boolean) => void; onEntry: () => void; onClose: (p: SimPosition) => void; riskPct: number; setRiskPct: (v: number) => void; drawdownPct: number; setDrawdownPct: (v: number) => void; daysToExpiry: number; setDaysToExpiry: (v: number) => void; highGamma: boolean; setHighGamma: (v: boolean) => void; snapshot: ReturnType<typeof createDecisionSnapshot>; riskLog: string[]; sessionTime: string; setSessionTime: (v: string) => void; newsEvent: ReturnType<typeof isInSyntheticNewsWindow>; simulateSweep: boolean; setSimulateSweep: (v: boolean) => void; zonesCrossed: number; setZonesCrossed: (v: number) => void; chopVeto: ReturnType<typeof detectChopVeto>; confirmation: boolean; setConfirmation: (v: boolean) => void; timing: ReturnType<typeof getTimingOutput>; selectedStrategy: Strategy; zoneAnalysis: ZoneAnalysis; srLevels: SrLevel[]; datasetInfo: DatasetInfo; feedStatus: string; feedConnected: boolean; setFeedConnected: (v: boolean) => void; feedMode: 'fixture' | 'yahoo'; setFeedMode: (v: 'fixture' | 'yahoo') => void; dataMode: 'historical' | 'live'; setDataMode: (v: 'historical' | 'live') => void; marketPrice: number; marketLabel: string; liveQuote: LiveQuote | null };
function PaperDesk({ positions, halted, setHalted, onEntry, onClose, riskPct, setRiskPct, drawdownPct, setDrawdownPct, daysToExpiry, setDaysToExpiry, highGamma, setHighGamma, snapshot, riskLog, sessionTime, setSessionTime, newsEvent, simulateSweep, setSimulateSweep, zonesCrossed, setZonesCrossed, chopVeto, confirmation, setConfirmation, timing, selectedStrategy, zoneAnalysis, srLevels, datasetInfo, feedStatus, feedConnected, setFeedConnected, feedMode, setFeedMode, dataMode, setDataMode, marketPrice, marketLabel, liveQuote }: PaperDeskProps) {
  return <>
    <PageHeading eyebrow="RESEARCH / EXECUTION SIMULATOR" title="Paper desk" detail="The only execution path in this prototype is a local simulated paper ledger." actions={<button className={`button ${halted ? 'button-primary' : 'button-danger'}`} onClick={() => setHalted(!halted)}>{halted ? <Play size={14}/> : <Pause size={14}/>} {halted ? 'Resume simulation' : 'Halt simulation'}</button>}/>
    {halted && <div className="halt-banner"><ShieldAlert size={17}/><b>SIMULATION HALTED</b><span>Further synthetic entries are blocked until resumed.</span></div>}
    <section className="panel feed-panel"><div className="panel-header"><div><div className="panel-overline"><Radio size={13}/> MARKET DATA · EXPLICIT OPT-IN</div><h2>{marketLabel} · {dataMode === 'live' && feedConnected ? 'Live quote polling' : 'Historical replay'}</h2></div><Badge kind={dataMode === 'live' && feedConnected ? 'lime' : 'neutral'}>{dataMode === 'live' && feedConnected ? 'FEED ON' : 'FEED OFF'}</Badge></div>
      <div className="feed-controls"><button className={`button ${dataMode === 'historical' ? 'button-primary' : 'button-secondary'}`} onClick={() => { setDataMode('historical'); setFeedConnected(false); }}>Historical candles</button><button className={`button ${dataMode === 'live' ? 'button-primary' : 'button-secondary'}`} onClick={() => setDataMode('live')}>Live quote overlay</button><label>Feed source<select value={feedMode} onChange={(e) => setFeedMode(e.target.value as 'fixture' | 'yahoo')}><option value="fixture">Bundled fixture (no network)</option><option value="yahoo">Yahoo public endpoint</option></select></label><button className="button button-secondary" onClick={() => { if (feedConnected) { setFeedConnected(false); setDataMode('historical'); } else { setDataMode('live'); setFeedConnected(true); } }}>{feedConnected ? 'Disconnect feed' : 'Connect feed'}</button></div>
      <div className="feed-readout"><span>STATUS <b>{feedStatus}</b></span><span>PRICE <b>₹{marketPrice.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></span><span>SOURCE <b>{liveQuote ? (liveQuote.simulated ? 'SIMULATED FIXTURE' : 'PUBLIC QUOTE') : datasetInfo.source}</b></span><span>CANDLES <b>{datasetInfo.dailyCount} daily / {datasetInfo.intradayCount} intraday</b></span></div>
      <div className="feed-levels"><span>CLASSIC + FIBONACCI S/R · {srLevels.length} levels</span><span>SUPPORT <b>{zoneAnalysis.support.toLocaleString('en-IN')}</b></span><span>RESISTANCE <b>{zoneAnalysis.resistance.toLocaleString('en-IN')}</b></span><span>ATR(14) <b>{zoneAnalysis.atr.toLocaleString('en-IN')}</b></span><span>REALIZED VOL <b>{(zoneAnalysis.realizedVol * 100).toFixed(1)}%</b></span></div>
      <div className="small-boundary">Public quotes can be delayed or blocked by CORS; a same-origin proxy is needed for deployed static sites. This panel never places orders or changes risk caps.</div>
    </section>
    <section className="panel overlays-panel"><div className="panel-header"><div><div className="panel-overline"><ShieldAlert size={13}/> SYNTHETIC OVERLAYS · PAPER GATE</div><h2>Calendar, liquidity and zone checks</h2></div><span className="tiny-badge">{dataMode === 'live' && feedConnected ? 'LIVE OPTIONAL' : 'HISTORICAL REPLAY'}</span></div><div className="overlay-controls"><label>Mock session time<input type="time" value={sessionTime} onChange={(e)=>setSessionTime(e.target.value)}/></label><label><input type="checkbox" checked={simulateSweep} onChange={(e)=>setSimulateSweep(e.target.checked)}/> Simulate 15-point liquidity sweep · historical detections: {zoneAnalysis.sweeps.length}</label><label>Support/resistance zones crossed today (historical: {zoneAnalysis.zonesCrossed})<input type="number" min="0" max="8" value={zonesCrossed} onChange={(e)=>setZonesCrossed(Math.max(0,Number(e.target.value)))}/></label><label><input type="checkbox" checked={confirmation} onChange={(e)=>setConfirmation(e.target.checked)}/> Synthetic 15-minute close confirmed beyond Square of Nine</label></div><div className="overlay-status-grid"><div><b>NEWS BLACKOUT</b><small>{newsEvent ? `ACTIVE · ${newsEvent.label} · entries halted` : 'Clear at selected fixture time'}</small></div><div><b>LIQUIDITY SWEEP</b><small>{(simulateSweep || zoneAnalysis.sweeps.length > 0) ? `ACTIVE · ${zoneAnalysis.sweeps[zoneAnalysis.sweeps.length - 1]?.explanation ?? 'manual sweep injection'} · breakout entries vetoed` : 'No sweep detected in historical replay'}</small></div><div><b>CHOP VETO</b><small>{chopVeto.veto ? `ACTIVE · ${chopVeto.reason}` : `${Math.max(zonesCrossed, zoneAnalysis.zonesCrossed)}/3 zones crossed · ATR ${(zoneAnalysis.atrPct * 100).toFixed(2)}% · ${zoneAnalysis.consolidation ? 'consolidation' : 'normal'}`}</small></div><div><b>TIME CYCLE</b><small>{timing.timing_alert.toUpperCase()} · {timing.reason}</small></div></div><div className="overlay-calendar"><b>Mock event calendar · Synthetic / Illustrative</b><span>2026-11-28 11:45 RBI Policy</span><span>2026-11-28 14:00 US CPI</span><span>2026-12-01 12:00 Union Budget</span>{SYNTHETIC_PLANETARY_EVENTS.map((event,i)=><span key={`${event.label}-${i}`}>{event.label} · {event.startDate ? `${event.startDate}–${event.endDate}` : `${event.date} · ${event.phase}`}</span>)}</div>{riskLog.length>0&&<div className="veto-log"><b>RISK AGENT VETO LOG</b>{riskLog.map((entry,i)=><span key={`${entry}-${i}`}>{entry}</span>)}</div>}</section>
    <section className="panel aco-panel"><div className="panel-header"><div><div className="panel-overline"><Layers3 size={13}/> SYNTHETIC EXECUTION RESEARCH</div><h2>{snapshot.aco.label}</h2></div><span className="tiny-badge">NO ORDERS SENT</span></div><div className="table-wrap"><table><thead><tr><th>SLICE</th><th>CHILD SIZE</th><th>SYNTHETIC BID</th><th>SYNTHETIC ASK</th><th>EST. SLIPPAGE</th><th>DELAY</th></tr></thead><tbody>{snapshot.aco.children.map((slice)=><tr key={slice.sliceNumber}><td>{slice.sliceNumber}</td><td>{slice.size}</td><td>{slice.syntheticBid.toFixed(2)}</td><td>{slice.syntheticAsk.toFixed(2)}</td><td>{slice.estimatedSlippage.toFixed(4)}</td><td>{slice.delayMs} ms</td></tr>)}</tbody></table></div><div className="small-boundary">{snapshot.aco.disclaimer}</div></section>
    <div className="desk-columns"><section className="panel desk-config"><div className="panel-header"><div><div className="panel-overline"><SlidersHorizontal size={13}/> PAPER CONTROLS</div><h2>Simulated entry</h2></div><Badge kind={halted ? 'bad' : 'good'}>{halted ? 'HALTED' : 'PAPER ONLY'}</Badge></div><label className="slider-label">Capital at risk per trade <b>{riskPct.toFixed(2)}%</b></label><input className="range-input" type="range" min="0.25" max="2.5" step="0.05" value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))}/><div className="slider-label muted-label"><span>0.25%</span><span>HARD CAP · 2.00%</span><span>2.50%</span></div>{riskPct > 2 && <div className="inline-error"><ShieldAlert size={13}/> Risk exceeds approved 2% cap; entry will be blocked.</div>}<div className="entry-spec"><div><span>SIMULATED DRAWDOWN</span><input type="number" min="0" max="15" step="0.1" value={drawdownPct} onChange={(e) => setDrawdownPct(Number(e.target.value))}/></div><div><span>DAYS TO EXPIRY</span><input type="number" min="0" max="30" value={daysToExpiry} onChange={(e) => setDaysToExpiry(Number(e.target.value))}/></div></div><label className="gamma-toggle"><input type="checkbox" checked={highGamma} onChange={(e) => setHighGamma(e.target.checked)}/> Simulate high gamma exposure <small>Expiry guard blocks entry at T−2</small></label><div className="entry-spec"><div><span>PROPOSED STRATEGY</span><b>{selectedStrategy}</b></div><div><span>SIMULATED SYMBOL</span><b>{snapshot.instrument} · {srLevels.length} S/R LEVELS</b></div><div><span>CAPITAL BASE</span><b>₹2,50,000</b></div><div><span>APPROX RISK</span><b>₹{Math.round(250000 * riskPct / 100).toLocaleString('en-IN')}</b></div></div><button className="button button-primary full-button" disabled={halted} onClick={onEntry}><Play size={13} fill="currentColor"/> {halted ? 'Simulation halted' : 'Create simulated entry'}</button><div className="small-boundary">This action creates a local in-memory paper record only. No API call, broker, exchange, or real funds.</div></section>
      <section className="panel guard-panel"><div className="panel-header"><div><div className="panel-overline"><Shield size={13}/> RISK AGENT</div><h2>Hard checks before entry</h2></div><span className="tiny-badge">LOCAL ENFORCEMENT</span></div>{[['Capital risk / trade','≤ 2.00%','ACTIVE'],['Portfolio drawdown stop','10.00%','ACTIVE'],['Concurrent positions','3 maximum','ACTIVE'],['Expiry + gamma guard','T−2 · high gamma','ACTIVE'],['Manual kill switch','One-click stop','ACTIVE']].map(([name, limit]) => <div className="guard-row" key={name}><span className="guard-check">✓</span><div><b>{name}</b><small>{limit}</small></div><span className="guard-active">ENFORCED</span></div>)}<div className="guard-caveat">Educational demonstration of local rules only; not evidence of SEBI/NSE compliance or a production risk engine.</div></section></div>
    <section className="panel positions-panel"><div className="panel-header"><div><div className="panel-overline"><WalletCards size={13}/> OPEN SIMULATIONS <span className="count-chip">{positions.length} / 3</span></div><h2>Paper position ledger</h2></div><span className="tiny-badge">SESSION MEMORY ONLY</span></div><PositionsTable positions={positions} onClose={onClose}/></section>
    <div className="exit-rules"><div className="panel-overline"><Target size={13}/> EXIT LOGIC · ILLUSTRATIVE</div><div className="exit-grid"><div><b>Option seller</b><span>Exit if premium doubles or illustrative VIX spikes &gt;20% intraday.</span></div><div><b>Directional future</b><span>1.5× ATR(14) stop; 2× ATR target with trailing stop.</span></div><div><b>Premium target</b><span>Capture 50–75% of collected premium, then exit.</span></div></div><small>Rules are described in the research brief; this prototype displays them but does not price live options or monitor a real portfolio.</small></div>
  </>;
}

function QuantumLab({ weight, setWeight }: { weight: number; setWeight: (v: number) => void }) {
  const [mode, setMode] = useState<'feature' | 'portfolio'>('feature');
  return <>
    <PageHeading eyebrow="RESEARCH / EXPERIMENTAL METHODS" title="Quantum-inspired lab" detail="A quarantined research panel. No quantum component connects to the paper execution path." actions={<Badge kind="warn">EXPLORATORY ONLY</Badge>}/>
    <div className="quantum-callout"><div className="quantum-symbol"><Atom size={23}/></div><div><b>Research sandbox · classical emulation</b><span>This build does not run quantum circuits or Qiskit/PennyLane. It visualizes tunable feature-weighting as an experimental idea, with no validated lift claim.</span></div><div className="quarantine"><Shield size={15}/> EXECUTION ISOLATED</div></div>
    <div className="quant-grid"><section className="panel"><div className="panel-header"><div><div className="panel-overline"><Atom size={13}/> EXPERIMENT TYPE</div><h2>Choose a research sketch</h2></div></div><div className="mode-switch"><button className={mode === 'feature' ? 'mode-active' : ''} onClick={() => setMode('feature')}><Sparkles size={15}/>Feature selection</button><button className={mode === 'portfolio' ? 'mode-active' : ''} onClick={() => setMode('portfolio')}><Layers3 size={15}/>Portfolio weights</button></div><div className="quant-inputs"><div className="feature-cell"><span>METHOD SKETCH</span><b>{mode === 'feature' ? 'QUBO-style ranking' : 'Constraint-weight sweep'}</b><small>Classical illustration</small></div><div className="feature-cell"><span>FEATURES / ASSETS</span><b>{mode === 'feature' ? '06 context inputs' : '05 strategy arms'}</b><small>Mock vector · no fit</small></div></div><label className="slider-label">Exploratory weighting <b>{weight}%</b></label><input className="range-input" type="range" min="0" max="100" value={weight} onChange={(e) => setWeight(Number(e.target.value))}/><div className="quant-bars">{['VIX percentile','OI concentration','Trend strength','PCR signal','Realized volatility'].map((name, i) => <div className="quant-bar" key={name}><span>{name}</span><div><i style={{ width: `${(weight + i * 7) % 100}%` }}/></div><b>{((weight + i * 7) % 100).toString().padStart(2, '0')}</b></div>)}</div><div className="small-boundary">Weights are illustrative control values only. They are not optimizer output.</div></section>
      <section className="panel quarantine-panel"><div className="panel-header"><div><div className="panel-overline"><Shield size={13}/> SANDBOX BOUNDARY</div><h2>Research stays quarantined</h2></div><span className="boundary-stamp">NO ROUTE</span></div><div className="boundary-flow"><div><Atom size={17}/><b>Experimental weights</b><small>Research sandbox</small></div><span className="blocked-arrow">×</span><div className="muted-block"><Radio size={17}/><b>Paper execution</b><small>Independent risk gate</small></div></div><ul><li>Cannot change paper position size or risk caps.</li><li>Cannot create, sign, or route orders.</li><li>No measured quantum advantage or strategy performance claim.</li><li>Evaluation against real, out-of-sample data is still required.</li></ul></section></div>
    <div className="metric-caption">Quantum-assisted methods are presented as a research hypothesis, not a production trading capability or expected source of alpha.</div>
  </>;
}

function TradeJournal({ journal }: { journal: SimPosition[] }) {
  return <>
    <PageHeading eyebrow="RESEARCH / REFLECTION" title="Trade journal" detail="Local session history for synthetic paper simulations; refresh clears the records." actions={<Badge kind="neutral">VOLATILE SESSION STATE</Badge>}/>
    <div className="journal-stats"><MetricCard label="CLOSED SIMULATIONS" value={`${journal.length}`} change="This session" note="In-memory synthetic ledger" icon={BookOpenCheck} trend="flat"/><MetricCard label="ATTRIBUTED P&L" value={money(journal.reduce((sum, p) => sum + p.pnl, 0))} change="Illustrative" note="Not actual realized proceeds" icon={TrendingUp} trend="up"/><MetricCard label="REGIME TAGGED" value={journal.length ? '100%' : '—'} change="Context captured" note="Synthetic context only" icon={Activity} trend="flat"/><MetricCard label="PERSISTENCE" value="OFF" change="No database" note="Session memory only" icon={Shield} trend="flat"/></div>
    <section className="panel positions-panel"><div className="panel-header"><div><div className="panel-overline"><BookOpenCheck size={13}/> REFLECTION LOG</div><h2>Closed paper simulations</h2></div><span className="tiny-badge">LOCAL ONLY</span></div>{journal.length ? <div className="journal-list">{journal.map((p) => <div className="journal-row" key={p.id}><div className="journal-check">✓</div><div><b>{p.symbol}</b><small>{p.strategy} · {p.regime.replace('_', ' ')} · Exit: manually closed in paper desk</small></div><strong className={p.pnl >= 0 ? 'positive' : 'negative'}>{money(p.pnl)}</strong><span>SIMULATED</span></div>)}</div> : <div className="empty-journal"><div><Clock3 size={20}/></div><b>No closed simulations yet</b><span>Close a paper position to capture its regime context, strategy and illustrative PnL attribution.</span></div>}</section>
    <div className="notice-box"><CircleHelp size={15}/><span>Outcomes are not fed into a persistent model. No posterior learning or next-day trading context is saved beyond this browser session.</span></div>
  </>;
}

function DataArchive({ summary, error, dataOps, dataOpsError, busy, log, onRefresh }: {
  summary: ExchangeSummary | null;
  error: string;
  dataOps: DataOpsStatus | null;
  dataOpsError: string;
  busy: boolean;
  log: string;
  onRefresh: (rebuild: boolean) => void;
}) {
  const [showLog, setShowLog] = useState(false);
  const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const nifty = summary?.normalized['NIFTY 50'];
  const opsKind: 'good' | 'warn' | 'bad' | 'lime' | 'neutral' =
    dataOps?.state === 'ok' ? 'good'
      : dataOps?.state === 'warn' ? 'warn'
        : dataOps?.state === 'failed' ? 'bad'
          : dataOps?.state === 'running' ? 'lime'
            : 'neutral';
  const opsLabel = busy ? 'RUNNING' : (dataOps?.state ?? 'unknown').toUpperCase();
  const stepKind = (status: DataOpsStep['status']): 'good' | 'warn' | 'bad' | 'neutral' =>
    status === 'pass' ? 'good' : status === 'warn' ? 'warn' : status === 'fail' ? 'bad' : 'neutral';
  return <>
    <PageHeading
      eyebrow="RESEARCH / OFFICIAL EXCHANGE ARCHIVE"
      title="Data archive"
      detail="Free NSE/BSE end-of-day files, read from the local manifest. Data Ops checks the archive and rebuilds the F&O replay when you ask it to."
      actions={<Badge kind={summary?.archive.verified ? 'good' : 'warn'}>{summary?.archive.verified ? 'ZIP VERIFIED' : 'AWAITING SUMMARY'}</Badge>}
    />
    <div className="demo-warning"><ShieldAlert size={16}/><div><b>OFFLINE RESEARCH DATA ONLY</b><span>{summary?.note ?? 'Free official exchange files. No live feed, broker credentials or order routing.'} The Backtest page still uses the bundled public candle dataset.</span></div></div>

    <section className="panel window-panel">
      <div className="panel-header">
        <div><div className="panel-overline"><Cpu size={13}/> DATA OPS · LOCAL AUTOMATION</div><h2>Official archive health &amp; replay refresh</h2></div>
        <Badge kind={opsKind}>{opsLabel}</Badge>
      </div>
      <div className="day-context">
        <span><small>LAST RUN</small><b>{when(dataOps?.lastRunAt)}</b></span>
        <span><small>LAST SUCCESS</small><b>{when(dataOps?.lastSuccessAt)}</b></span>
        <span><small>LATEST TRADING DAY</small><b>{dataOps?.latestTradingDay ?? '—'}</b></span>
        <span><small>EXPECTED WEEKDAY</small><b>{dataOps?.expectedTradingDay ?? '—'}</b></span>
        <span><small>DAYS BEHIND</small><b className={dataOps?.stale ? 'negative' : 'positive'}>{dataOps?.daysBehind ?? 0}</b></span>
        <span><small>ARCHIVE CRC</small><b>{dataOps?.archive ? (dataOps.archive.verified ? 'PASS' : 'FAIL') : '—'}</b></span>
      </div>
      {dataOps?.stale && <div className="inline-error"><ShieldAlert size={14}/> Replay is stale: latest {dataOps.latestTradingDay ?? 'unknown'} vs expected {dataOps.expectedTradingDay ?? 'unknown'}. Results stay visible and clearly labelled, not silently hidden.</div>}
      {dataOpsError && <div className="inline-error"><ShieldAlert size={14}/> {dataOpsError}</div>}
      {!dataOps && !dataOpsError && <div className="notice-box"><CircleHelp size={15}/><span>No Data Ops status yet. Click “Check now” or start the helper with <b>pnpm dev:ops</b>.</span></div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>STEP</th><th>STATE</th><th>DETAIL</th><th>TOOK</th></tr></thead>
          <tbody>
            {(dataOps?.steps ?? []).length === 0
              ? <tr><td colSpan={4} className="empty-cell">No steps recorded yet.</td></tr>
              : (dataOps?.steps ?? []).map((step, index) => <tr key={`${step.name}-${index}`}>
                <td><b>{step.name}</b></td>
                <td><Badge kind={stepKind(step.status)}>{step.status.toUpperCase()}</Badge></td>
                <td><small>{step.detail}</small></td>
                <td>{step.durationMs ? `${(step.durationMs / 1000).toFixed(1)}s` : '—'}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <div className="day-next">
        <span>LOCAL HELPER</span>
        <b>Check = manifest + replay file + stale guard. Rebuild = also regenerate public/data/fo-daily.json from the local official archive. No downloads, no broker, no orders.</b>
        <div className="table-actions">
          <button className="button button-secondary" disabled={busy} onClick={() => onRefresh(false)}><RefreshCw size={14}/> {busy ? 'Working…' : 'Check now'}</button>
          <button className="button button-primary" disabled={busy} onClick={() => onRefresh(true)}><Database size={14}/> Refresh &amp; rebuild</button>
          <button className="button button-quiet" onClick={() => setShowLog((value) => !value)}>{showLog ? 'Hide log' : 'Show log'}</button>
        </div>
      </div>
      {showLog && <pre className="ops-log">{log || 'No log loaded yet. Run a check, or open data/data-ops/last-run.log.'}</pre>}
      <div className="chart-footnote">{dataOps?.note ?? 'Local official-data automation only. No broker, order, live feed or paid data.'} Status file: public/data/data-ops-status.json · log: {dataOps?.logFile ?? 'data/data-ops/last-run.log'}. Last helper result: {dataOps?.lastResult ? `${dataOps.lastResult.ok ? 'ok' : 'failed'} in ${(dataOps.lastResult.durationMs / 1000).toFixed(1)}s` : '—'}.</div>
    </section>

    {error && <div className="inline-error">Summary file could not be loaded: {error}</div>}
    {!summary ? (
      <section className="panel"><div className="empty-journal"><div><Database size={20}/></div><b>No archive summary yet</b><span>Run the exchange fetcher and packager, then reload this page.</span></div></section>
    ) : <>
      <section className="metric-grid">
        <MetricCard label="RAW FILES" value={summary.totals.files.toLocaleString('en-IN')} change="archived" note="ok + cached from manifest" icon={Database} trend="flat" />
        <MetricCard label="ARCHIVE SIZE" value={mb(summary.archive.bytes)} change="single ZIP" note={`${summary.archive.entries.toLocaleString('en-IN')} entries · verified`} icon={FileChartColumnIncreasing} trend="flat" />
        <MetricCard label="MISSING WEEKDAYS" value={summary.totals.missing.toLocaleString('en-IN')} change="holidays / no file" note="recorded in manifest" icon={ShieldAlert} trend="flat" />
        <MetricCard label="INDEX SESSIONS" value={nifty?.sessions.toLocaleString('en-IN') ?? '—'} change="NIFTY 50" note={nifty ? `${nifty.first} → ${nifty.last}` : 'not available'} icon={Activity} trend="flat" />
      </section>
      <section className="panel window-panel"><div className="panel-header"><div><div className="panel-overline"><Database size={13}/> SOURCE COVERAGE</div><h2>{summary.range.start} → {summary.range.end}</h2></div><a className="button button-secondary" href="/data/exchange-summary.json" target="_blank" rel="noreferrer">Open raw JSON</a></div><div className="table-wrap"><table><thead><tr><th>SOURCE</th><th>FILES</th><th>MISSING</th><th>STORED</th><th>FIRST</th><th>LAST</th></tr></thead><tbody>{summary.sources.map((source) => <tr key={source.key}><td><b>{source.key}</b><small>{source.label}</small></td><td>{source.files.toLocaleString('en-IN')}</td><td>{source.missing.toLocaleString('en-IN')}</td><td>{mb(source.bytes)}</td><td>{source.first ?? '—'}</td><td>{source.last ?? '—'}</td></tr>)}</tbody></table></div></section>
      <section className="panel window-panel"><div className="panel-header"><div><div className="panel-overline"><BarChart3 size={13}/> NORMALIZED INDEX CANDLES</div><h2>Ready for walk-forward research</h2></div><span className="tiny-badge">OFFICIAL NSE INDEX FILES</span></div><div className="table-wrap"><table><thead><tr><th>SYMBOL</th><th>SESSIONS</th><th>FIRST</th><th>LAST</th></tr></thead><tbody>{Object.entries(summary.normalized).map(([symbol, info]) => <tr key={symbol}><td><b>{symbol}</b></td><td>{info.sessions.toLocaleString('en-IN')}</td><td>{info.first}</td><td>{info.last}</td></tr>)}</tbody></table></div></section>
      <div className="notice-box"><CircleHelp size={15}/><span>Generated {summary.generatedAt}. Files are gzip-wrapped CSVs or verbatim ZIPs inside <b>{summary.archive.file}</b>. Data Ops rebuilds the F&amp;O replay from these local files; downloading new official days is still a separate fetch step.</span></div>
    </>}
  </>;
}

export default App;
