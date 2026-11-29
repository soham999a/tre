import { useMemo, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, Atom, BarChart3, BookOpenCheck,
  ChevronDown, CircleHelp, Clock3, Command, Cpu, FileChartColumnIncreasing,
  Gauge, Layers3, ListChecks, Menu, Pause, Play, Radio, RefreshCw, Shield, CalendarDays,
  ShieldAlert, SlidersHorizontal, Sparkles, SquareActivity, Target, TrendingUp,
  WalletCards, X,
} from 'lucide-react';
import {
  DEFAULT_COSTS, MOCK_FEATURES, STRATEGIES, checkPaperRisk, reviewWarnings,
  simulateWalkForward, type BacktestMetrics, type CostInputs, type SimPosition,
  type Strategy,
} from './lib/simulation';
import MobileChartHeader from './components/MobileChartHeader';
import { createDecisionSnapshot, type IndexInstrument } from './lib/decisionSnapshot';
import { getSyntheticSwingCount, getTimingOutput, isInSyntheticNewsWindow, squareOfNine, SYNTHETIC_PLANETARY_EVENTS } from './lib/models/gannCycles';
import { detectChopVeto, detectLiquiditySweep, syntheticZones } from './lib/liquidityFilters';
import { SyntheticPaperAdapter } from './lib/adapters/syntheticPaperAdapter';
import { BROKER_CONFIG } from './lib/config/broker';

type Page = 'Overview' | 'Strategy lab' | 'Backtest' | 'Paper desk' | 'Quantum lab' | 'Trade journal';
const pages: { name: Page; icon: typeof Gauge; section: string }[] = [
  { name: 'Overview', icon: Gauge, section: 'WORKSPACE' },
  { name: 'Strategy lab', icon: Layers3, section: 'WORKSPACE' },
  { name: 'Backtest', icon: FileChartColumnIncreasing, section: 'RESEARCH' },
  { name: 'Paper desk', icon: WalletCards, section: 'RESEARCH' },
  { name: 'Quantum lab', icon: Atom, section: 'RESEARCH' },
  { name: 'Trade journal', icon: BookOpenCheck, section: 'RESEARCH' },
];
const initialMetrics = simulateWalkForward(DEFAULT_COSTS);
const timeToMinutes = (time: string) => Number(time.slice(0,2))*60 + Number(time.slice(3,5));
const money = (value: number) => `${value < 0 ? '−' : ''}₹${Math.abs(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function Sparkline({ down = false, wide = false }: { down?: boolean; wide?: boolean }) {
  const points = down ? '0,22 9,20 18,21 27,14 36,16 45,10 54,17 63,13 72,15 81,9 90,12 100,4' : '0,22 9,18 18,20 27,13 36,17 45,11 54,13 63,6 72,10 81,5 90,8 100,2';
  return <svg className={`sparkline ${wide ? 'sparkline-wide' : ''}`} viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} fill="none" stroke={down ? '#ff7468' : '#c5f369'} strokeWidth="1.7" vectorEffect="non-scaling-stroke" /></svg>;
}

function MiniAreaChart({ tall = false, levels, instrument }: { tall?: boolean; levels: ReturnType<typeof squareOfNine>; instrument: IndexInstrument }) {
  const line = '0,93 24,88 48,90 72,73 96,78 120,70 144,76 168,62 192,65 216,52 240,61 264,50 288,55 312,37 336,43 360,32 384,36 408,22 432,29 456,14 480,20 504,8';
  const center = instrument === 'NIFTY 50' ? 24318 : 48633;
  const range = instrument === 'NIFTY 50' ? 400 : 1000;
  const levelY = (value: number) => Math.max(2, Math.min(108, 108 - ((value - (center - range)) / (range * 2)) * 108));
  return <div className={`chart-wrap ${tall ? 'chart-wrap-tall' : ''}`}>
    <div className="chart-ylabels"><span>24,100</span><span>24,000</span><span>23,900</span><span>23,800</span></div>
    <svg className="area-chart" viewBox="0 0 504 112" preserveAspectRatio="none" role="img" aria-label="Synthetic sample index movement">
      <defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#c5f369" stopOpacity=".2"/><stop offset="100%" stopColor="#c5f369" stopOpacity="0"/></linearGradient></defs>
      {[15, 40, 65, 90].map((y) => <line key={y} x1="0" x2="504" y1={y} y2={y} className="chart-grid" />)}
      {[['90°', levels.degrees90.up], ['180°', levels.degrees180.up]].map(([label, price]) => <g key={String(label)} className="chart-gann-level"><line x1="0" x2="504" y1={levelY(Number(price))} y2={levelY(Number(price))}/><text x="6" y={levelY(Number(price)) - 3}>{label} Square of Nine</text></g>)}
      <polygon points={`0,110 ${line} 504,110`} fill="url(#chartFill)" />
      <polyline points={line} fill="none" stroke="#c5f369" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1="360" x2="360" y1="0" y2="110" className="chart-marker" />
      <circle cx="360" cy="32" r="3.5" fill="#c5f369" stroke="#141611" strokeWidth="2" />
    </svg>
    <div className="chart-xlabels"><span>09:20</span><span>10:30</span><span>11:45</span><span>13:00</span><span>14:15</span><span>15:25</span></div>
  </div>;
}

function Badge({ children, kind = 'neutral' }: { children: React.ReactNode; kind?: 'neutral' | 'good' | 'warn' | 'bad' | 'lime' }) {
  return <span className={`badge badge-${kind}`}><i />{children}</span>;
}

function App() {
  const [page, setPage] = useState<Page>('Overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [costs, setCosts] = useState<CostInputs>(DEFAULT_COSTS);
  const [metrics, setMetrics] = useState<BacktestMetrics>(initialMetrics);
  const [runs, setRuns] = useState(0);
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
  const paperAdapter = useMemo(() => new SyntheticPaperAdapter(), []);
  const timing = useMemo(() => getTimingOutput({ date: '2026-11-28', ...getSyntheticSwingCount(selectedPoint, instrument) }), [selectedPoint, instrument]);
  const newsEvent = useMemo(() => isInSyntheticNewsWindow('2026-11-28', sessionTime), [sessionTime]);
  const squareLevels = useMemo(() => squareOfNine(instrument === 'NIFTY 50' ? 24318.4 : 48632.75), [instrument]);
  const sweepSpot = instrument === 'NIFTY 50' ? 24318.4 : 48632.75;
  const liquidityZones = useMemo(() => syntheticZones(squareLevels, sweepSpot), [squareLevels, sweepSpot]);
  const sweepResult = useMemo(() => detectLiquiditySweep({ spot: sweepSpot, support: simulateSweep ? sweepSpot + 15 : liquidityZones.support, resistance: simulateSweep ? sweepSpot - 15 : liquidityZones.resistance, breachPoints: 15, sustainedFiveMinuteCandles: 1, volumeNow: simulateSweep ? 70 : 100, volumePrior: 100 }), [simulateSweep, sweepSpot, liquidityZones]);
  const chopVeto = useMemo(() => detectChopVeto(zonesCrossed, timeToMinutes(sessionTime), chopStartedAtMinute), [zonesCrossed, sessionTime, chopStartedAtMinute]);
  const snapshot = useMemo(() => createDecisionSnapshot({ instrument, capital: researchCapital, selectedPoint, selectedStrategy, timingAlertHigh: !newsEvent && timing.timing_alert === 'High', liquiditySweep: sweepResult.detected }), [instrument, researchCapital, selectedPoint, selectedStrategy, timing.timing_alert, sweepResult.detected, newsEvent]);
  const warnings = useMemo(() => reviewWarnings(metrics), [metrics]);

  const simulateEntry = () => {
    const veto = (tag: string, message: string) => { setRiskLog((items) => [`[${tag}] ${message}`, ...items].slice(0, 8)); setNotice(message); };
    if (newsEvent) { veto('NEWS BLACKOUT', `${newsEvent.label} window (±30 minutes). New simulated entries halted; existing paper positions require manual synthetic review.`); return; }
    if (chopVeto.veto) { veto('CHOP VETO', chopVeto.reason); return; }
    if (sweepResult.detected && selectedStrategy === 'Directional future') { veto('LIQUIDITY SWEEP', `Breakout entry blocked. ${sweepResult.explanation} Mean-reversion arms temporarily favored.`); return; }
    if (timing.timing_alert === 'High' && selectedStrategy === 'Directional future' && !confirmation) { veto('TIME-CYCLE CONFIRMATION', 'High timing alert: wait for a synthetic 15-minute close beyond a Square of Nine level before simulated entry.'); return; }
    const risk = (250000 * riskPct) / 100;
    const blocked = checkPaperRisk({ capital: 250000, risk, drawdownPct, openPositions: positions.length, daysToExpiry, highGamma, halted });
    if (blocked) { veto('RISK AGENT', blocked); return; }
    // The sole adapter is synthetic and is invoked only after every hard risk/overlay veto passes.
    const receipt = paperAdapter.placeOrder({ symbol: `${instrument === 'NIFTY 50' ? 'NIFTY' : 'BANKNIFTY'}-SYN-${selectedStrategy.replaceAll(' ', '-')}`, side: 'BUY', quantity: 1, limitPrice: instrument === 'NIFTY 50' ? 24318.4 : 48632.75 });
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
    setMetrics(simulateWalkForward(costs, runs + 1));
    setRuns((value) => value + 1);
    setNotice('Synthetic walk-forward sample recalculated with current cost assumptions.');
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
      <header className="topbar"><div className="top-left"><button className="mobile-menu icon-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19}/></button><div className="breadcrumb">Workspace <span>/</span> <strong>{page}</strong></div></div><div className="top-right"><div className="market-state"><span className="dot-soft"/> <span>MARKET CLOSED</span><i/></div><div className="top-date">SAT, 28 NOV 2026</div><button className="top-icon icon-button" title="Command menu"><Command size={15}/><kbd>⌘ K</kbd></button><div className="avatar">SB</div></div></header>
      <div className="demo-ribbon"><span><Radio size={13}/> SIMULATED DATA</span><i/> Illustrative values · No live market feed <b>RESEARCH / EDUCATIONAL ONLY</b><button onClick={() => setNotice('This build uses local synthetic values only. It is not connected to NSE or a broker.')}>Why?</button></div>
      {notice && <div className="toast" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14}/></button></div>}
      <div className="page-body">
        {page === 'Overview' && <Overview positions={positions} setPage={setPage} onEntry={simulateEntry} onClose={closePosition} instrument={instrument} setInstrument={setInstrument} selectedPoint={selectedPoint} onSelectPoint={setSelectedPoint} timing={timing} levels={squareLevels} />}
        {page === 'Strategy lab' && <StrategyLab setPage={setPage} snapshot={snapshot} capital={researchCapital} setCapital={setResearchCapital} selectedStrategy={selectedStrategy} setSelectedStrategy={setSelectedStrategy} timing={timing} />}
        {page === 'Backtest' && <Backtest metrics={metrics} costs={costs} updateCost={updateCost} warnings={warnings} run={runBacktest} runs={runs} />}
        {page === 'Paper desk' && <PaperDesk positions={positions} halted={halted} setHalted={setHalted} onEntry={simulateEntry} onClose={closePosition} riskPct={riskPct} setRiskPct={setRiskPct} drawdownPct={drawdownPct} setDrawdownPct={setDrawdownPct} daysToExpiry={daysToExpiry} setDaysToExpiry={setDaysToExpiry} highGamma={highGamma} setHighGamma={setHighGamma} snapshot={snapshot} riskLog={riskLog} sessionTime={sessionTime} setSessionTime={setSessionTime} newsEvent={newsEvent} simulateSweep={simulateSweep} setSimulateSweep={setSimulateSweep} zonesCrossed={zonesCrossed} setZonesCrossed={(v)=>{const next=Math.max(0,v);setZonesCrossed(next);if(next>=3&&zonesCrossed<3)setChopStartedAtMinute(timeToMinutes(sessionTime));if(next<3)setChopStartedAtMinute(null)}} chopVeto={chopVeto} confirmation={confirmation} setConfirmation={setConfirmation} timing={timing} />}
        {page === 'Quantum lab' && <QuantumLab weight={researchWeight} setWeight={setResearchWeight} />}
        {page === 'Trade journal' && <TradeJournal journal={journal} />}
      </div>
      <footer className="disclaimer"><Shield size={13}/><span>Research prototype. No live feed, broker link, or order execution. No performance or win-rate guarantee.</span><span className="disclaimer-right">NOT FINANCIAL ADVICE</span></footer>
    </main>
  </div>;
}

function PageHeading({ eyebrow, title, detail, actions }: { eyebrow: string; title: string; detail: string; actions?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{detail}</p></div><div className="heading-actions">{actions}</div></div>;
}

function Overview({ positions, setPage, onEntry, onClose, instrument, setInstrument, selectedPoint, onSelectPoint, timing, levels }: { positions: SimPosition[]; setPage: (p: Page) => void; onEntry: () => void; onClose: (p: SimPosition) => void; instrument: IndexInstrument; setInstrument: (v: IndexInstrument) => void; selectedPoint: number; onSelectPoint: (v: number) => void; timing: ReturnType<typeof getTimingOutput>; levels: ReturnType<typeof squareOfNine> }) {
  return <>
    <MobileChartHeader instrument={instrument} setInstrument={setInstrument} selectedPoint={selectedPoint} onSelectPoint={onSelectPoint}/>
    <div className={`cycle-level-strip ${timing.pressureDate ? 'pressure-active' : ''}`}><CalendarDays size={14}/><span>TIME CYCLE · {timing.timing_alert.toUpperCase()} · {timing.reason}</span><span>90° {levels.degrees90.up.toLocaleString('en-IN')} / 180° {levels.degrees180.up.toLocaleString('en-IN')}</span><small>{timing.pressureDate ? 'GANN PRESSURE DATE' : 'Synthetic / Illustrative'}</small></div>
    <PageHeading eyebrow="SATURDAY · SESSION 01 / SIMULATED" title="Research workbench" detail="Static research context from illustrative fixtures; there are no live market ticks." actions={<><button className="button button-secondary" onClick={() => setPage('Backtest')}><BarChart3 size={15}/> Run research</button><button className="button button-primary" onClick={onEntry}><Play size={14} fill="currentColor"/> Paper entry</button></>}/>
    <div className="context-row"><div className="context-main"><span className="context-pill"><span className="pulse-dot"/> SYNTHETIC SESSION</span><span className="context-separator"/><span>INDEX</span><b>NIFTY 50</b><span className="context-price">23,984.35</span><span className="positive">+0.42%</span><Sparkline/></div><div className="context-right"><span>LAST UPDATE</span><b>15:29:58 IST</b><span className="vert-sep"/> <span>DATA SOURCE</span><b>LOCAL FIXTURE</b></div></div>
    <section className="metric-grid">
      <MetricCard label="PAPER EQUITY" value="₹2,50,000" change="+1.84%" note="Session balance · synthetic" icon={WalletCards} trend="up" />
      <MetricCard label="OPEN P&L" value="+₹1,440" change="2 positions" note="Unrealized paper value" icon={TrendingUp} trend="up" />
      <MetricCard label="MAX DRAWDOWN" value="2.8%" change="of 10.0% limit" note="Risk rail · within bounds" icon={Shield} trend="flat" />
      <MetricCard label="REGIME POSTERIOR" value="0.68" change="Mean reverting" note="Demo classifier output" icon={Activity} trend="up" />
    </section>
    <div className="primary-grid">
      <section className="panel price-panel"><div className="panel-header"><div><div className="panel-overline"><SquareActivity size={13}/> INDEX CONTEXT <span className="tiny-badge">ILLUSTRATIVE</span></div><div className="panel-title-row"><h2>{instrument}</h2><span className="panel-index">NSE · 15 MIN</span></div></div><div className="chart-head-right"><strong>{instrument === 'NIFTY 50' ? '23,984.35' : '48,632.75'}</strong><span className="positive">SYNTHETIC FIXTURE</span></div></div><MiniAreaChart levels={levels} instrument={instrument}/><div className="chart-legend"><span><i className="legend-line"/>Synthetic index path</span><span>DEC 01 · SAMPLE</span><div className="range-select">1D <ChevronDown size={12}/></div></div></section>
      <section className="panel regime-panel"><div className="panel-header"><div><div className="panel-overline"><Cpu size={13}/> REGIME AGENT</div><h2>Context snapshot</h2></div><button className="dots-button">•••</button></div><div className="regime-main"><div className="regime-icon"><Activity size={20}/></div><div><div className="regime-name">Mean reverting</div><div className="regime-meta">POSTERIOR PROBABILITY <b>0.68</b></div></div><Badge kind="good">BASE CASE</Badge></div><div className="prob-list"><Probability label="Mean reverting" value={68} color="lime"/><Probability label="Low-vol trend" value={18} color="teal"/><Probability label="High-vol trend" value={10} color="amber"/><Probability label="Crisis" value={4} color="red"/></div><div className="agent-foot"><span>MODEL <b>HMM · DEMO</b></span><span>RECALCULATED <b>15:29:30</b></span></div></section>
    </div>
    <div className="secondary-grid"><section className="panel strategy-panel"><div className="panel-header"><div><div className="panel-overline"><Layers3 size={13}/> STRATEGY SELECTOR</div><h2>Arms ranked for this context</h2></div><button className="text-link" onClick={() => setPage('Strategy lab')}>Open lab <ArrowUpRight size={13}/></button></div><div className="table-wrap"><table><thead><tr><th>STRATEGY ARM</th><th>FIT*</th><th>RISK SHAPE</th><th>POSTERIOR*</th><th></th></tr></thead><tbody>{STRATEGIES.slice(0, 4).map((s, i) => <tr key={s.name}><td><span className={`rank ${i === 0 ? 'rank-active' : ''}`}>0{i + 1}</span><b>{s.name}</b><small>{s.short}</small></td><td>{s.fit}</td><td><span className="risk-tag">DEFINED</span></td><td><div className="mini-bar"><i style={{ width: `${s.score * 100}%` }}/></div><small>{s.score.toFixed(2)}</small></td><td><button className="row-arrow" onClick={() => setPage('Strategy lab')} aria-label={`View ${s.name}`}><ArrowUpRight size={14}/></button></td></tr>)}</tbody></table></div><div className="table-foot">*Simulated ranking only · not a recommendation <span>CONTEXTUAL BANDIT · THOMPSON SAMPLE</span></div></section>
      <section className="panel risk-panel"><div className="panel-header"><div><div className="panel-overline"><ShieldAlert size={13}/> RISK GUARDRAILS</div><h2>Hard limits · paper only</h2></div><Badge kind="good">ALL CLEAR</Badge></div><RiskRail label="Risk / trade" current="1.25%" limit="2.00%" fill={62}/><RiskRail label="Portfolio drawdown" current="2.80%" limit="10.00%" fill={28}/><RiskRail label="Concurrent positions" current={`${positions.length}`} limit="3 max" fill={(positions.length / 3) * 100}/><div className="risk-note"><Shield size={14}/><span>Limits are checked locally before each simulated entry.</span></div><button className="button button-quiet full-button" onClick={() => setPage('Paper desk')}>Open risk console <ArrowUpRight size={13}/></button></section></div>
    <section className="panel positions-panel"><div className="panel-header"><div><div className="panel-overline"><ListChecks size={13}/> PAPER POSITIONS <span className="count-chip">{positions.length}</span></div><h2>Open simulated positions</h2></div><button className="text-link" onClick={() => setPage('Paper desk')}>Paper desk <ArrowUpRight size={13}/></button></div><PositionsTable positions={positions} onClose={onClose}/></section>
    <div className="lower-row"><div className="method-note"><div className="method-icon"><Sparkles size={16}/></div><div><b>Every signal is explainable by design.</b><span>Inputs, confidence and hard limits are visible before a paper action. Nothing routes to a broker.</span></div><button onClick={() => setPage('Strategy lab')}>Explore context <ArrowUpRight size={13}/></button></div><div className="sample-note"><span>RESEARCH SAMPLE</span><strong>06m <i/> 01m</strong><small>TRAIN <i/> TEST WINDOW</small><button onClick={() => setPage('Backtest')}>See methodology</button></div></div>
    <div className="metric-caption">Illustrative values only. Not live market data, investment advice, or a performance claim. Backtest sample: synthetic fixtures.</div>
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

function StrategyLab({ setPage, snapshot, capital, setCapital, selectedStrategy, setSelectedStrategy, timing }: { setPage: (p: Page) => void; snapshot: ReturnType<typeof createDecisionSnapshot>; capital: 5000 | 10000; setCapital: (v: 5000 | 10000) => void; selectedStrategy: Strategy; setSelectedStrategy: (v: Strategy) => void; timing: ReturnType<typeof getTimingOutput> }) {
  const spot = snapshot.instrument === 'NIFTY 50' ? 24318.4 : 48632.75;
  const levels = squareOfNine(spot);
  const proximity = (strike: number) => { const candidates = [{d:Math.abs(strike-levels.degrees45.up),label:'Near 45° level'},{d:Math.abs(strike-levels.degrees90.up),label:'Near 90° level'},{d:Math.abs(strike-levels.degrees180.up),label:'Near 180° resistance'},{d:Math.abs(strike-levels.degrees90.down),label:'Near 90° support'}].sort((a,b)=>a.d-b.d); return candidates[0].label; };
  return <>
    <PageHeading eyebrow="RESEARCH / ADAPTIVE SELECTION" title="Strategy lab" detail="Contextual strategy ranking — an explainable, illustrative bandit simulation." actions={<Badge kind="warn">NOT TRAINED ON LIVE DATA</Badge>}/>
    <section className="panel model-dashboard"><div className="panel-header"><div><div className="panel-overline"><Activity size={13}/> SHARED SYNTHETIC DECISION SNAPSHOT</div><h2>{snapshot.instrument} · point {snapshot.selectedPoint + 1} · {snapshot.currentRegime}</h2></div><div className="capital-control"><span>CAPITAL</span>{([5000, 10000] as const).map((v) => <button key={v} className={capital === v ? 'capital-active' : ''} onClick={() => setCapital(v)}>₹{v.toLocaleString('en-IN')}</button>)}</div></div><div className="decision-flow-badges">{[['Markov',`P(stay) ${snapshot.markov.probabilityOfStaying.toFixed(2)}`],['GARCH / EGARCH',`${(snapshot.garch.volatility * 100).toFixed(2)}% · L ${snapshot.egarch.term.toFixed(2)}`],['Bayes RV/IV',`${snapshot.rvIv.rv_iv_posterior_mean.toFixed(2)} · ${snapshot.rvIv.decisionBias}`],['HMM',snapshot.hmm.uncertain ? 'UNCERTAIN · explore' : `Agree ${snapshot.hmm.stateProbability.toFixed(2)}`],['Bandit',`${snapshot.topStrategy} · ${snapshot.strategyScores[0].score.toFixed(2)}`],['Selector',`${snapshot.instruments.length} eligible`],['ACO',`${snapshot.aco.children.length} slices`],['Risk',snapshot.riskVeto ?? 'NO VETO'],['Fill',`PAPER ONLY · ${BROKER_CONFIG.mode}`],['Timing',`${timing.timing_alert.toUpperCase()} · ${timing.reason}`],['Bandit mode',`${snapshot.timingMode} · ${(snapshot.explorationRate*100).toFixed(0)}% explore`],['Liquidity / range',snapshot.liquiditySweep?'MEAN-REVERSION OVERRIDE':snapshot.consolidation?'CONSOLIDATION · SELL BIAS':'NORMAL']].map(([label,value]) => <span className="decision-flow-chip" key={label}><small>{label}</small><b>{value}</b></span>)}</div><div className="model-summary-grid"><div><b>RV/IV posterior · simulated</b><div className="posterior-track"><i style={{left:`${Math.max(0,Math.min(100,snapshot.rvIv.rv_iv_credible_low*50))}%`,width:`${Math.max(2,Math.min(100,(snapshot.rvIv.rv_iv_credible_high-snapshot.rvIv.rv_iv_credible_low)*50))}%`}}/></div><small>{snapshot.rvIv.rv_iv_credible_low.toFixed(2)} — {snapshot.rvIv.rv_iv_posterior_mean.toFixed(2)} — {snapshot.rvIv.rv_iv_credible_high.toFixed(2)} · {snapshot.rvIv.decisionBias} · SELL &lt;0.85 / NEUTRAL 0.85–1.15 / BUY &gt;1.15</small></div><div><b>Markov transition heatmap</b><div className="transition-grid">{snapshot.markov.transitionMatrix.map((row,i)=>row.map((prob,j)=><span key={`${i}-${j}`} title={`${['low-vol trend','high-vol trend','mean-reverting','crisis'][i]} → ${['low-vol trend','high-vol trend','mean-reverting','crisis'][j]}: ${prob.toFixed(2)}`} style={{opacity:.25+prob*.75}}>{prob.toFixed(2)}</span>))}</div></div><div><b>Volatility adjustment · illustrative</b><small>{snapshot.positionAdjustment.futuresStopMultiplier}× futures stop · {snapshot.positionAdjustment.optionSaleQuantityMultiplier}× options-sale size, subject to unchanged hard caps</small></div></div><div className="instrument-table-wrap"><b>Capital-feasible synthetic contracts / spreads</b><small>{snapshot.instrumentMessage}</small>{snapshot.riskVeto && <strong className="synthetic-veto">Insufficient capital · {snapshot.riskVeto}</strong>}<table><thead><tr><th>RANK / SYMBOL</th><th>TYPE · STRIKE</th><th>PREMIUM / LOT</th><th>REQUIRED / MARGIN</th><th>MAX LOSS / GAIN</th><th>BREAKEVEN</th><th>GANN LEVEL PROXIMITY</th></tr></thead><tbody>{snapshot.instruments.slice(0,5).map((c)=><tr key={c.symbol}><td>{c.rank} · {c.symbol}</td><td>{c.type} · {c.strike.toLocaleString('en-IN')}</td><td>₹{c.premium.toFixed(2)} · {c.lotSize}</td><td>₹{c.capitalRequired.toFixed(0)} · ₹{c.marginEstimate.toFixed(0)}</td><td>{Number.isFinite(c.maxLoss)?`₹${c.maxLoss.toFixed(0)}`:'Unlimited'} / {Number.isFinite(c.maxGain)?`₹${c.maxGain.toFixed(0)}`:'Unlimited'}</td><td>{Array.isArray(c.breakeven)?c.breakeven.join(' / '):c.breakeven.toLocaleString('en-IN')}</td><td>{proximity(c.strike)}</td></tr>)}</tbody></table></div><div className="table-foot">Every value is SIMULATED / SYNTHETIC. No exchange feed. No recommendation. Quantum lab does not feed this snapshot or risk path.</div></section>
    <div className="lab-grid"><section className="panel"><div className="panel-header"><div><div className="panel-overline"><Cpu size={13}/> SELECTION LAYER</div><h2>Arms for current context</h2></div><span className="tiny-badge">THOMPSON · DEMO</span></div><div className="arm-list">{snapshot.strategyScores.map((s, i) => <button key={s.name} className={`arm-card ${selectedStrategy === s.name ? 'arm-selected' : ''}`} onClick={() => setSelectedStrategy(s.name)}><span className="arm-rank">{String(i + 1).padStart(2, '0')}</span><span className="arm-info"><b>{s.name}</b><small>SIMULATED ARM · {s.confidenceLow.toFixed(2)}–{s.confidenceHigh.toFixed(2)} CI</small></span><span className="arm-score"><b>{s.score.toFixed(2)}</b><small>DEMO SCORE</small></span><span className="mini-bar"><i style={{ width: `${s.score * 100}%` }}/></span><ArrowUpRight size={14}/></button>)}</div><div className="notice-box"><CircleHelp size={15}/><span>Rankings and confidence are deterministic synthetic demonstrations, not trained market posteriors or recommendations.</span></div></section>
      <section className="panel"><div className="panel-header"><div><div className="panel-overline"><Activity size={13}/> CONTEXT VECTOR</div><h2>Inputs to selection</h2></div><span className="context-pill">SIMULATED</span></div><div className="feature-grid">{MOCK_FEATURES.map((f) => <div className="feature-cell" key={f.label}><span>{f.label}</span><b>{f.value}<i>{f.unit}</i></b><small>{f.note}</small></div>)}</div><div className="lab-explain"><span className="explain-mark">01</span><div><b>Selected arm</b><strong>{selectedStrategy}</strong><p>This choice is an illustrative ranking output, not an actionable signal or financial recommendation.</p></div></div></section></div>
    <section className="panel selection-flow"><div><div className="panel-overline"><Command size={13}/> DECISION LOOP · EXPLAINABLE</div><h2>Six stages, explicit state transitions</h2></div><div className="flow-stages">{[['01','Regime','Markov · GARCH · HMM'],['02','Select','Bandit · time-cycle overlay'],['03','Validate','OI · volume · mock events'],['04','Risk','Limits · sweep · chop veto'],['05','Paper fill','ACO plan · synthetic only'],['06','Reflect','Local journal']].map(([n, title, desc], i) => <div className="flow-stage" key={n}><span>{n}</span><b>{title}</b><small>{desc}</small>{i < 5 && <i className="flow-line"/>}</div>)}</div><div className="table-foot">*Validation inputs and OI walls are synthetic fixtures; the mock event calendar is not a live news feed.</div></section>
    <div className="page-cta"><div><b>Test your assumptions, not a live order.</b><span>Take a selected research idea to a synthetic backtest or paper desk.</span></div><button className="button button-secondary" onClick={() => setPage('Backtest')}>Open backtest <ArrowUpRight size={14}/></button><button className="button button-primary" onClick={() => setPage('Paper desk')}>Paper desk <ArrowUpRight size={14}/></button></div>
  </>;
}

function Backtest({ metrics, costs, updateCost, warnings, run, runs }: { metrics: BacktestMetrics; costs: CostInputs; updateCost: (key: keyof CostInputs, value: number) => void; warnings: string[]; run: () => void; runs: number }) {
  const fields: { key: keyof CostInputs; label: string; step: number; max: number; unit: string }[] = [
    { key: 'optionsSttPct', label: 'Options STT', step: 0.01, max: 1, unit: '%' },
    { key: 'futuresSttPct', label: 'Futures STT', step: 0.01, max: 1, unit: '%' },
    { key: 'exchangeOptionsPct', label: 'Exchange charge', step: 0.005, max: 1, unit: '%' },
    { key: 'exchangeFuturesPct', label: 'Futures exchange charge', step: 0.001, max: 1, unit: '%' },
    { key: 'gstPct', label: 'GST on charges', step: 1, max: 30, unit: '%' },
    { key: 'liquidSlippagePct', label: 'Liquid strike slippage', step: 0.01, max: 1, unit: '%' },
    { key: 'otmSlippagePct', label: 'OTM slippage', step: 0.01, max: 2, unit: '%' },
  ];
  return <>
    <PageHeading eyebrow="RESEARCH / WALK-FORWARD" title="Backtest lab" detail="Rolling synthetic samples · six months train / one month test · friction included." actions={<button className="button button-primary" onClick={run}><RefreshCw size={14}/> {runs ? 'Re-run sample' : 'Run walk-forward'}</button>}/>
    <div className="demo-warning"><ShieldAlert size={16}/><div><b>SYNTHETIC FIXTURES — NOT HISTORICAL NSE DATA</b><span>These metrics are a software demonstration. They cannot validate profitability, execution quality, or strategy suitability.</span></div></div>
    <div className="walk-forward-strip"><div><span>TRAINING WINDOW</span><b>06 months</b><small>Rolling lookback · illustrative</small></div><ArrowDownRight size={16}/><div><span>OUT-OF-SAMPLE TEST</span><b>01 month</b><small>Next-window holdout</small></div><ArrowDownRight size={16}/><div><span>ROLL FORWARD</span><b>Monthly</b><small>Refit from prior window</small></div><div className="walk-state"><span className="pulse-dot"/> DEMO {runs ? `RUN #${runs}` : 'READY'}</div></div>
    {warnings.length > 0 && <div className="warning-stack">{warnings.map((w) => <div key={w}><ShieldAlert size={14}/>{w}</div>)}</div>}
    <div className="backtest-grid"><section className="panel"><div className="panel-header"><div><div className="panel-overline"><BarChart3 size={13}/> SAMPLE PERFORMANCE</div><h2>Iron condor · 30 illustrative trades</h2></div><span className="tiny-badge">NET OF ASSUMED COSTS</span></div><div className="backtest-result">{[
      ['WIN RATE', `${metrics.winRate.toFixed(1)}%`], ['PROFIT FACTOR', metrics.profitFactor.toFixed(2)], ['SHARPE', metrics.sharpe.toFixed(2)], ['SORTINO', metrics.sortino.toFixed(2)], ['MAX DRAWDOWN', `${metrics.maxDrawdown.toFixed(1)}%`], ['CALMAR', metrics.calmar.toFixed(2)], ['AVG DURATION', metrics.avgDuration], ['WORST 5% TAIL', `−${metrics.tailLoss.toFixed(2)}%`],
    ].map(([label, value]) => <div className="result-cell" key={label}><span>{label}</span><b>{value}</b><small>ILLUSTRATIVE</small></div>)}</div><div className="result-summary"><span>NET P&L SAMPLE</span><b className={metrics.netPnl >= 0 ? 'positive' : 'negative'}>{money(metrics.netPnl)}</b><span>EST. FRICTION</span><b>{money(metrics.totalCosts)}</b><span>TRADES</span><b>{metrics.trades}</b></div><div className="chart-footnote">Metrics computed from a fixed, synthetic return series. No historical candles, survivorship controls, order book, or contract roll data.</div></section>
      <section className="panel cost-panel"><div className="panel-header"><div><div className="panel-overline"><SlidersHorizontal size={13}/> FRICTION MODEL</div><h2>Cost assumptions</h2></div><Badge kind="warn">EDITABLE</Badge></div><p className="cost-intro">User-set research values, not verified current tariff data.</p>{fields.map((f) => <label className="cost-field" key={f.key}><span>{f.label}<small>ASSUMED %</small></span><input type="number" min="0" max={f.max} step={f.step} value={costs[f.key]} onChange={(e) => updateCost(f.key, Number(e.target.value))}/><i>{f.unit}</i></label>)}<div className="cost-note">Includes illustrative STT, exchange charges, GST and slippage. Brokerage, impact cost and contract-specific costs are not fully modeled.</div><button className="button button-secondary full-button" onClick={run}><RefreshCw size={14}/> Apply & recalculate</button></section></div>
    <section className="panel gate-panel"><div className="gate-icon"><ShieldAlert size={17}/></div><div><b>Promotion gate</b><span>If demo win rate exceeds 85%, profit factor exceeds 5, or Sharpe exceeds 3, the result is flagged for manual review. Backtest success never auto-promotes a strategy to paper mode.</span></div><Badge kind="good">REVIEW GATE ON</Badge></section>
  </>;
}

type PaperDeskProps = { positions: SimPosition[]; halted: boolean; setHalted: (v: boolean) => void; onEntry: () => void; onClose: (p: SimPosition) => void; riskPct: number; setRiskPct: (v: number) => void; drawdownPct: number; setDrawdownPct: (v: number) => void; daysToExpiry: number; setDaysToExpiry: (v: number) => void; highGamma: boolean; setHighGamma: (v: boolean) => void; snapshot: ReturnType<typeof createDecisionSnapshot>; riskLog: string[]; sessionTime: string; setSessionTime: (v: string) => void; newsEvent: ReturnType<typeof isInSyntheticNewsWindow>; simulateSweep: boolean; setSimulateSweep: (v: boolean) => void; zonesCrossed: number; setZonesCrossed: (v: number) => void; chopVeto: ReturnType<typeof detectChopVeto>; confirmation: boolean; setConfirmation: (v: boolean) => void; timing: ReturnType<typeof getTimingOutput> };
function PaperDesk({ positions, halted, setHalted, onEntry, onClose, riskPct, setRiskPct, drawdownPct, setDrawdownPct, daysToExpiry, setDaysToExpiry, highGamma, setHighGamma, snapshot, riskLog, sessionTime, setSessionTime, newsEvent, simulateSweep, setSimulateSweep, zonesCrossed, setZonesCrossed, chopVeto, confirmation, setConfirmation, timing }: PaperDeskProps) {
  return <>
    <PageHeading eyebrow="RESEARCH / EXECUTION SIMULATOR" title="Paper desk" detail="The only execution path in this prototype is a local simulated paper ledger." actions={<button className={`button ${halted ? 'button-primary' : 'button-danger'}`} onClick={() => setHalted(!halted)}>{halted ? <Play size={14}/> : <Pause size={14}/>} {halted ? 'Resume simulation' : 'Halt simulation'}</button>}/>
    {halted && <div className="halt-banner"><ShieldAlert size={17}/><b>SIMULATION HALTED</b><span>Further synthetic entries are blocked until resumed.</span></div>}
    <section className="panel overlays-panel"><div className="panel-header"><div><div className="panel-overline"><ShieldAlert size={13}/> SYNTHETIC OVERLAYS · PAPER GATE</div><h2>Calendar, liquidity and zone checks</h2></div><span className="tiny-badge">NO LIVE INPUTS</span></div><div className="overlay-controls"><label>Mock session time<input type="time" value={sessionTime} onChange={(e)=>setSessionTime(e.target.value)}/></label><label><input type="checkbox" checked={simulateSweep} onChange={(e)=>setSimulateSweep(e.target.checked)}/> Simulate 15-point liquidity sweep</label><label>Support/resistance zones crossed today<input type="number" min="0" max="8" value={zonesCrossed} onChange={(e)=>setZonesCrossed(Math.max(0,Number(e.target.value)))}/></label><label><input type="checkbox" checked={confirmation} onChange={(e)=>setConfirmation(e.target.checked)}/> Synthetic 15-minute close confirmed beyond Square of Nine</label></div><div className="overlay-status-grid"><div><b>NEWS BLACKOUT</b><small>{newsEvent ? `ACTIVE · ${newsEvent.label} · entries halted` : 'Clear at selected fixture time'}</small></div><div><b>LIQUIDITY SWEEP</b><small>{simulateSweep ? 'ACTIVE · breakout entries vetoed · mean-reversion override' : 'Not detected in selected fixture'}</small></div><div><b>CHOP VETO</b><small>{chopVeto.veto ? `ACTIVE · ${chopVeto.reason}` : `${zonesCrossed}/3 synthetic zones crossed · cooldown clear`}</small></div><div><b>TIME CYCLE</b><small>{timing.timing_alert.toUpperCase()} · {timing.reason}</small></div></div><div className="overlay-calendar"><b>Mock event calendar · Synthetic / Illustrative</b><span>2026-11-28 11:45 RBI Policy</span><span>2026-11-28 14:00 US CPI</span><span>2026-12-01 12:00 Union Budget</span>{SYNTHETIC_PLANETARY_EVENTS.map((event,i)=><span key={`${event.label}-${i}`}>{event.label} · {event.startDate ? `${event.startDate}–${event.endDate}` : `${event.date} · ${event.phase}`}</span>)}</div>{riskLog.length>0&&<div className="veto-log"><b>RISK AGENT VETO LOG</b>{riskLog.map((entry,i)=><span key={`${entry}-${i}`}>{entry}</span>)}</div>}</section>
    <section className="panel aco-panel"><div className="panel-header"><div><div className="panel-overline"><Layers3 size={13}/> SYNTHETIC EXECUTION RESEARCH</div><h2>{snapshot.aco.label}</h2></div><span className="tiny-badge">NO ORDERS SENT</span></div><div className="table-wrap"><table><thead><tr><th>SLICE</th><th>CHILD SIZE</th><th>SYNTHETIC BID</th><th>SYNTHETIC ASK</th><th>EST. SLIPPAGE</th><th>DELAY</th></tr></thead><tbody>{snapshot.aco.children.map((slice)=><tr key={slice.sliceNumber}><td>{slice.sliceNumber}</td><td>{slice.size}</td><td>{slice.syntheticBid.toFixed(2)}</td><td>{slice.syntheticAsk.toFixed(2)}</td><td>{slice.estimatedSlippage.toFixed(4)}</td><td>{slice.delayMs} ms</td></tr>)}</tbody></table></div><div className="small-boundary">{snapshot.aco.disclaimer}</div></section>
    <div className="desk-columns"><section className="panel desk-config"><div className="panel-header"><div><div className="panel-overline"><SlidersHorizontal size={13}/> PAPER CONTROLS</div><h2>Simulated entry</h2></div><Badge kind={halted ? 'bad' : 'good'}>{halted ? 'HALTED' : 'PAPER ONLY'}</Badge></div><label className="slider-label">Capital at risk per trade <b>{riskPct.toFixed(2)}%</b></label><input className="range-input" type="range" min="0.25" max="2.5" step="0.05" value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))}/><div className="slider-label muted-label"><span>0.25%</span><span>HARD CAP · 2.00%</span><span>2.50%</span></div>{riskPct > 2 && <div className="inline-error"><ShieldAlert size={13}/> Risk exceeds approved 2% cap; entry will be blocked.</div>}<div className="entry-spec"><div><span>SIMULATED DRAWDOWN</span><input type="number" min="0" max="15" step="0.1" value={drawdownPct} onChange={(e) => setDrawdownPct(Number(e.target.value))}/></div><div><span>DAYS TO EXPIRY</span><input type="number" min="0" max="30" value={daysToExpiry} onChange={(e) => setDaysToExpiry(Number(e.target.value))}/></div></div><label className="gamma-toggle"><input type="checkbox" checked={highGamma} onChange={(e) => setHighGamma(e.target.checked)}/> Simulate high gamma exposure <small>Expiry guard blocks entry at T−2</small></label><div className="entry-spec"><div><span>PROPOSED STRATEGY</span><b>Iron condor</b></div><div><span>SIMULATED SYMBOL</span><b>NIFTY · SAMPLE STRIKES</b></div><div><span>CAPITAL BASE</span><b>₹2,50,000</b></div><div><span>APPROX RISK</span><b>₹{Math.round(250000 * riskPct / 100).toLocaleString('en-IN')}</b></div></div><button className="button button-primary full-button" disabled={halted} onClick={onEntry}><Play size={13} fill="currentColor"/> {halted ? 'Simulation halted' : 'Create simulated entry'}</button><div className="small-boundary">This action creates a local in-memory paper record only. No API call, broker, exchange, or real funds.</div></section>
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

export default App;
