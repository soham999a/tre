import { useId, useState } from 'react';

export type MobileChartInstrument = 'NIFTY 50' | 'BANK NIFTY';

export interface MobileChartHeaderProps {
  instrument: MobileChartInstrument;
  setInstrument: (instrument: MobileChartInstrument) => void;
  selectedPoint: number;
  onSelectPoint: (index: number) => void;
}

type SessionPoint = {
  time: string;
  call: number;
  put: number;
};

export const SESSION_POINTS: SessionPoint[] = [
  { time: '09:15', call: 214.5, put: 188.2 },
  { time: '09:45', call: 207.8, put: 192.6 },
  { time: '10:15', call: 199.4, put: 198.1 },
  { time: '10:45', call: 205.2, put: 193.4 },
  { time: '11:15', call: 196.7, put: 201.8 },
  { time: '11:45', call: 190.3, put: 207.2 },
  { time: '12:15', call: 194.8, put: 204.1 },
  { time: '12:45', call: 183.6, put: 213.5 },
  { time: '13:15', call: 188.9, put: 208.7 },
  { time: '13:45', call: 179.2, put: 218.4 },
  { time: '14:15', call: 184.1, put: 212.3 },
  { time: '15:30', call: 176.8, put: 220.6 },
];

const INSTRUMENTS: MobileChartInstrument[] = ['NIFTY 50', 'BANK NIFTY'];
const WIDTH = 360;
const HEIGHT = 132;
const PAD_X = 8;
const PAD_Y = 12;

function linePath(values: number[], min: number, max: number): string {
  const innerWidth = WIDTH - PAD_X * 2;
  const innerHeight = HEIGHT - PAD_Y * 2;
  return values
    .map((value, index) => {
      const x = PAD_X + (index / (values.length - 1)) * innerWidth;
      const y = HEIGHT - PAD_Y - ((value - min) / (max - min)) * innerHeight;
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');
}

function pointPosition(value: number, index: number, min: number, max: number) {
  return {
    x: PAD_X + (index / (SESSION_POINTS.length - 1)) * (WIDTH - PAD_X * 2),
    y: HEIGHT - PAD_Y - ((value - min) / (max - min)) * (HEIGHT - PAD_Y * 2),
  };
}

function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** A static, explicitly simulated options-session header and premium chart. */
export default function MobileChartHeader({
  instrument,
  setInstrument,
  selectedPoint,
  onSelectPoint,
}: MobileChartHeaderProps) {
  const tooltipId = useId();
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const pointIndex = Math.min(SESSION_POINTS.length - 1, Math.max(0, selectedPoint));
  const activeTooltip = hoveredPoint ?? pointIndex;
  const active = SESSION_POINTS[activeTooltip];
  const isBank = instrument === 'BANK NIFTY';
  const spot = isBank ? 48_632.75 : 24_318.40;
  const change = isBank ? -0.42 : 0.36;
  const vix = isBank ? 14.82 : 14.82;
  const atm = isBank ? 48_600 : 24_300;
  const expiryDte = 2;
  const pcr = isBank ? '1.08' : '0.94';
  const maxPain = isBank ? 48_500 : 24_300;
  const values = SESSION_POINTS.flatMap((point) => [point.call, point.put]);
  const min = Math.floor(Math.min(...values) / 10) * 10 - 10;
  const max = Math.ceil(Math.max(...values) / 10) * 10 + 10;
  const callPath = linePath(SESSION_POINTS.map((point) => point.call), min, max);
  const putPath = linePath(SESSION_POINTS.map((point) => point.put), min, max);
  const selectedCall = pointPosition(SESSION_POINTS[pointIndex].call, pointIndex, min, max);
  const selectedPut = pointPosition(SESSION_POINTS[pointIndex].put, pointIndex, min, max);

  return (
    <section className="mobile-chart-header" aria-label={`${instrument} simulated options session`}>
      <header className="mobile-chart-header__top">
        <div className="mobile-chart-header__tabs" role="tablist" aria-label="Select instrument">
          {INSTRUMENTS.map((item) => (
            <button
              className={`mobile-chart-header__tab${instrument === item ? ' is-active' : ''}`}
              type="button"
              role="tab"
              aria-selected={instrument === item}
              key={item}
              onClick={() => setInstrument(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <span className="mobile-chart-header__badge" aria-label="Simulated data">SIMULATED DATA</span>
      </header>

      <div className="mobile-chart-header__market" aria-label="Market summary">
        <div className="mobile-chart-header__spot">
          <span className="mobile-chart-header__spot-value">{formatINR(spot)}</span>
          <span className={`mobile-chart-header__change${change >= 0 ? ' is-positive' : ' is-negative'}`}>
            {change > 0 ? '+' : ''}{change.toFixed(2)}%
          </span>
        </div>
        <div className="mobile-chart-header__vix"><span>INDIA VIX</span><strong>{vix.toFixed(2)}</strong></div>
      </div>

      <div className="mobile-chart-header__chart-wrap">
        <div className="mobile-chart-header__legend" aria-hidden="true">
          <span><i className="mobile-chart-header__swatch is-call" />Call premium</span>
          <span><i className="mobile-chart-header__swatch is-put" />Put premium</span>
        </div>
        <div className="mobile-chart-header__chart" role="group" aria-label="Call and put premium chart; select a session point for details">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Synthetic call and put premiums across 12 session points">
            <title>Simulated call and put premiums, 09:15 to 15:30</title>
            {[0.25, 0.5, 0.75].map((fraction) => {
              const y = PAD_Y + fraction * (HEIGHT - PAD_Y * 2);
              return <line key={fraction} x1={PAD_X} x2={WIDTH - PAD_X} y1={y} y2={y} className="mobile-chart-header__gridline" />;
            })}
            <path d={callPath} className="mobile-chart-header__line is-call" />
            <path d={putPath} className="mobile-chart-header__line is-put" />
            <circle cx={selectedCall.x} cy={selectedCall.y} r="4" className="mobile-chart-header__selected-dot is-call" />
            <circle cx={selectedPut.x} cy={selectedPut.y} r="4" className="mobile-chart-header__selected-dot is-put" />
            {SESSION_POINTS.map((point, index) => {
              const { x } = pointPosition(point.call, index, min, max);
              const selected = index === pointIndex;
              return (
                <circle
                  key={point.time}
                  cx={x}
                  cy={HEIGHT / 2}
                  r="11"
                  className={`mobile-chart-header__hit-area${selected ? ' is-selected' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${point.time}: Call ${formatINR(point.call)}, Put ${formatINR(point.put)}${selected ? ', selected' : ''}`}
                  aria-pressed={selected}
                  aria-describedby={hoveredPoint === index ? tooltipId : undefined}
                  onClick={() => onSelectPoint(index)}
                  onMouseEnter={() => setHoveredPoint(index)}
                  onMouseLeave={() => setHoveredPoint(null)}
                  onFocus={() => setHoveredPoint(index)}
                  onBlur={() => setHoveredPoint(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectPoint(index);
                    }
                  }}
                />
              );
            })}
          </svg>
          <div className="mobile-chart-header__tooltip" id={tooltipId} role="status" aria-live="polite">
            <strong>{active.time}</strong><span className="is-call">Call {formatINR(active.call)}</span><span className="is-put">Put {formatINR(active.put)}</span>
          </div>
        </div>
        <div className="mobile-chart-header__session" aria-label="Synthetic session from 09:15 to 15:30">
          <span>09:15</span><span className="mobile-chart-header__session-track" aria-hidden="true" /><span>15:30</span>
        </div>
      </div>

      <dl className="mobile-chart-header__metrics" aria-label="Simulated options metrics">
        <div><dt>ATM STRIKE</dt><dd>{atm.toLocaleString('en-IN')}</dd></div>
        <div><dt>EXPIRY</dt><dd>{expiryDte} DTE</dd></div>
        <div><dt>CALL LTP</dt><dd className="is-call">{formatINR(SESSION_POINTS[pointIndex].call)}</dd></div>
        <div><dt>PUT LTP</dt><dd className="is-put">{formatINR(SESSION_POINTS[pointIndex].put)}</dd></div>
        <div><dt>PCR</dt><dd>{pcr}</dd></div>
        <div><dt>MAX PAIN</dt><dd>{maxPain.toLocaleString('en-IN')}</dd></div>
      </dl>
    </section>
  );
}
