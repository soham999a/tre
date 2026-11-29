export type OptionType = 'CE' | 'PE';
export type Strategy = 'buy' | 'sell' | 'bull_call_spread' | 'bear_put_spread' | 'bull_put_spread' | 'bear_call_spread' | 'iron_condor' | 'any';
export type RvIvBias = 'underpriced' | 'fair' | 'overpriced';

export interface StrikeSelectorInput {
  capital: 5000 | 10000 | number;
  spot: number;
  iv: number; // annualized percentage, e.g. 18
  dte: number;
  strategy?: Strategy;
  rvIvBias?: RvIvBias;
  maxPain?: number;
  oiConcentration?: number; // 0..1 or percentage 0..100
  underlying?: 'NIFTY' | 'BANKNIFTY';
}

export interface OptionLeg {
  symbol: string;
  strike: number;
  type: OptionType;
  side: 'BUY' | 'SELL';
  quantity: number;
  premium: number;
  lotSize: number;
}

export interface OptionCandidate {
  strategy: string;
  symbol: string;
  strike: number;
  type: OptionType | 'SPREAD' | 'IRON_CONDOR';
  legs: OptionLeg[];
  premium: number; // net credit positive; net debit negative
  lotSize: number;
  capitalRequired: number;
  maxLoss: number;
  maxGain: number;
  breakeven: number | number[];
  marginEstimate: number;
  rationale: string;
  rank: number;
}

export interface StrikeSelectorResult {
  synthetic: true;
  capital: number;
  candidates: OptionCandidate[];
  feasible: boolean;
  insufficientCapital: boolean;
  minimumRequired: number | null;
  message: string;
}

interface Quote { strike: number; type: OptionType; premium: number; delta: number; intrinsic: number; }
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;
const cdf = (x: number): number => {
  const a = Math.abs(x), t = 1 / (1 + 0.2316419 * a);
  const d = 0.3989423 * Math.exp(-a * a / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
};

/** Deterministic fixture-based selector. All prices and risk estimates are illustrative, not live quotes or broker margin. */
export function selectStrikes(input: StrikeSelectorInput): StrikeSelectorResult {
  const capital = Number.isFinite(input.capital) ? Math.max(0, input.capital) : 0;
  const spot = input.spot;
  const iv = input.iv;
  const dte = input.dte;
  if (!(spot > 0) || !(iv > 0) || !(dte >= 0) || !Number.isFinite(spot + iv + dte)) {
    return { synthetic: true, capital, candidates: [], feasible: false, insufficientCapital: true, minimumRequired: null, message: 'Invalid synthetic inputs: spot and IV must be positive and DTE must be non-negative.' };
  }
  const underlying = input.underlying ?? 'NIFTY';
  const lot = underlying === 'BANKNIFTY' ? 15 : 25;
  const step = underlying === 'BANKNIFTY' ? 100 : 50;
  const atm = Math.round(spot / step) * step;
  const tau = Math.max(dte, 0.25) / 365;
  const sigma = clamp(iv, 1, 300) / 100;
  const bias = input.rvIvBias ?? 'fair';
  const timeScale = bias === 'underpriced' ? 0.78 : bias === 'overpriced' ? 1.22 : 1;
  const strikes = Array.from({ length: 13 }, (_, i) => atm + (i - 6) * step);
  const quotes: Quote[] = [];
  for (const strike of strikes) for (const type of ['CE', 'PE'] as const) {
    const root = Math.sqrt(tau), d1 = (Math.log(spot / strike) + 0.5 * sigma * sigma * tau) / (sigma * root);
    const d2 = d1 - sigma * root;
    const intrinsic = type === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    const theoretical = type === 'CE' ? spot * cdf(d1) - strike * cdf(d2) : strike * cdf(-d2) - spot * cdf(-d1);
    const premium = Math.max(step * 0.015, intrinsic + Math.max(0, theoretical - intrinsic) * timeScale);
    quotes.push({ strike, type, premium: round2(premium), delta: type === 'CE' ? cdf(d1) : cdf(d1) - 1, intrinsic });
  }
  const q = (strike: number, type: OptionType) => quotes.find(x => x.strike === strike && x.type === type)!;
  const symbol = (strike: number, type: OptionType) => `${underlying}-SYN-${strike}-${type}`;
  const mkLeg = (x: Quote, side: 'BUY' | 'SELL'): OptionLeg => ({ symbol: symbol(x.strike, x.type), strike: x.strike, type: x.type, side, quantity: lot, premium: x.premium, lotSize: lot });
  const candidates: OptionCandidate[] = [];
  let minimumRequired = Infinity;
  const allowed = (key: string) => !input.strategy || input.strategy === 'any' || input.strategy === key || (input.strategy === 'sell' && key === 'naked_sell') || (input.strategy === 'buy' && key === 'long_option');
  const push = (candidate: Omit<OptionCandidate, 'rank'>) => {
    minimumRequired = Math.min(minimumRequired, candidate.capitalRequired);
    if (candidate.capitalRequired <= capital) candidates.push({ ...candidate, rank: 0 });
  };
  for (const x of quotes) {
    if (allowed('long_option')) {
      const required = x.premium * lot;
      const directional = Math.abs(x.delta) / x.premium;
      const proximity = Math.max(0, 1 - Math.abs(x.strike - atm) / (step * 6));
      const deltaRationale = x.intrinsic > 0 ? 'ITM synthetic delta-per-rupee preference.' : 'ATM/slightly OTM synthetic option.';
      push({ strategy: 'long_option', symbol: symbol(x.strike, x.type), strike: x.strike, type: x.type, legs: [mkLeg(x, 'BUY')], premium: -x.premium, lotSize: lot, capitalRequired: required, maxLoss: required, maxGain: Infinity, breakeven: x.type === 'CE' ? round2(x.strike + x.premium) : round2(x.strike - x.premium), marginEstimate: required, rationale: `${bias === 'underpriced' ? 'IV marked underpriced; ' : ''}${deltaRationale} Synthetic delta/rupee ${round2(directional)}; premium debit capped at capital.`, _score: proximity + directional } as Omit<OptionCandidate, 'rank'> & { _score: number });
    }
    if (allowed('naked_sell')) {
      const margin = spot * lot * 0.12;
      const pain = Number.isFinite(input.maxPain) ? Math.abs(x.strike - input.maxPain!) / step : Math.abs(x.strike - atm) / step;
      const oi = clamp(input.oiConcentration ?? 0.5, 0, 100);
      const oiFactor = oi > 1 ? oi / 100 : oi;
      push({ strategy: 'naked_sell', symbol: symbol(x.strike, x.type), strike: x.strike, type: x.type, legs: [mkLeg(x, 'SELL')], premium: x.premium, lotSize: lot, capitalRequired: margin, maxLoss: Infinity, maxGain: x.premium * lot, breakeven: x.type === 'CE' ? round2(x.strike + x.premium) : round2(x.strike - x.premium), marginEstimate: margin, rationale: `Naked short option; conservative illustrative margin is spot × lot × 12% (₹${round2(margin)}), unlimited loss. Ranked by max-pain proximity (${round2(pain)} strikes) and OI concentration (${round2(oiFactor * 100)}%).` } as Omit<OptionCandidate, 'rank'> & { _score: number });
    }
  }
  const addSpread = (key: Strategy, type: OptionType, buyStrike: number, sellStrike: number) => {
    if (!allowed(key)) return;
    const buy = q(buyStrike, type), sell = q(sellStrike, type);
    const debit = buy.premium - sell.premium;
    const credit = -debit;
    const width = Math.abs(buyStrike - sellStrike);
    const maxLoss = Math.max(0, width - credit) * lot;
    const maxGain = Math.max(0, credit) * lot;
    const required = Math.max(0, maxLoss);
    const be = type === 'CE' ? round2(buyStrike + debit) : round2(buyStrike - debit);
    push({ strategy: key, symbol: `${underlying}-SYN-${key}-${buyStrike}-${sellStrike}-${type}`, strike: buyStrike, type: 'SPREAD', legs: [mkLeg(buy, 'BUY'), mkLeg(sell, 'SELL')], premium: round2(credit), lotSize: lot, capitalRequired: required, maxLoss: round2(maxLoss), maxGain: round2(Math.max(0, maxGain)), breakeven: be, marginEstimate: required, rationale: `Defined-risk ${key.replaceAll('_', ' ')}; required capital is spread-width less net credit, × lot (₹${round2(required)}). Synthetic quotes; loss is capped.` });
  };
  for (let i = 0; i < strikes.length; i++) {
    for (let j = i + 1; j < strikes.length; j++) {
      const low = strikes[i], high = strikes[j];
      addSpread('bull_call_spread', 'CE', low, high);
      addSpread('bear_put_spread', 'PE', high, low);
      addSpread('bull_put_spread', 'PE', low, high);
      addSpread('bear_call_spread', 'CE', high, low);
    }
  }
  if (allowed('iron_condor')) {
    for (let putShortIndex = 4; putShortIndex <= 6; putShortIndex++) {
      for (let callShortIndex = 6; callShortIndex <= 8; callShortIndex++) {
        if (callShortIndex < putShortIndex) continue;
        for (let putWing = 1; putWing <= putShortIndex; putWing++) {
          for (let callWing = 1; callShortIndex + callWing < strikes.length; callWing++) {
            const s1 = strikes[putShortIndex - putWing], s2 = strikes[putShortIndex];
            const s3 = strikes[callShortIndex], s4 = strikes[callShortIndex + callWing];
            const putShort = q(s2, 'PE'), putLong = q(s1, 'PE'), callShort = q(s3, 'CE'), callLong = q(s4, 'CE');
            const credit = putShort.premium + callShort.premium - putLong.premium - callLong.premium;
            const maxLoss = Math.max(0, (s2 - s1) - credit, (s4 - s3) - credit) * lot;
            const required = maxLoss;
            push({ strategy: 'iron_condor', symbol: `${underlying}-SYN-IRON-${s1}-${s2}-${s3}-${s4}`, strike: atm, type: 'IRON_CONDOR', legs: [mkLeg(putLong, 'BUY'), mkLeg(putShort, 'SELL'), mkLeg(callShort, 'SELL'), mkLeg(callLong, 'BUY')], premium: round2(credit), lotSize: lot, capitalRequired: round2(required), maxLoss: round2(required), maxGain: round2(Math.max(0, credit) * lot), breakeven: [round2(s2 - credit), round2(s3 + credit)], marginEstimate: round2(required), rationale: `Defined-risk four-leg iron condor; capital requirement equals worst wing width less net credit, × lot (₹${round2(required)}).` });
          }
        }
      }
    }
  }
  // Scores are deterministic; sell candidates prioritize max-pain proximity and OI concentration.
  const score = (c: OptionCandidate): number => {
    if (c.strategy === 'naked_sell') {
      const distance = Number.isFinite(input.maxPain) ? Math.abs(c.strike - input.maxPain!) / step : Math.abs(c.strike - atm) / step;
      const rawOi = input.oiConcentration ?? 0.5, oi = rawOi > 1 ? rawOi / 100 : rawOi;
      return 10 - distance + clamp(oi, 0, 1) + c.premium / step;
    }
    if (c.strategy === 'long_option') {
      const leg = c.legs[0], quote = q(leg.strike, leg.type);
      return (quote.intrinsic > 0 ? 2 : 1) + Math.abs(quote.delta) / Math.max(quote.premium, 0.01) - Math.abs(c.strike - atm) / (step * 100);
    }
    return c.maxGain / Math.max(c.capitalRequired, 1) - c.capitalRequired / Math.max(capital, 1) * 0.01;
  };
  candidates.sort((a, b) => score(b) - score(a) || a.capitalRequired - b.capitalRequired || a.strike - b.strike);
  candidates.forEach((c, i) => { c.rank = i + 1; });
  const feasible = candidates.length > 0;
  const min = Number.isFinite(minimumRequired) ? round2(minimumRequired) : null;
  return { synthetic: true, capital, candidates, feasible, insufficientCapital: !feasible, minimumRequired: feasible ? null : min, message: feasible ? `${candidates.length} feasible synthetic candidate(s); prices and margins are illustrative, not live market data.` : min === null ? 'No candidate matched the requested strategy.' : `Insufficient capital for every matching synthetic option candidate. Minimum estimated required capital: ₹${min}. No infeasible trade is presented as feasible.` };
}

export const strikeSelector = selectStrikes;
