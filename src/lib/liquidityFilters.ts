import type { SquareOfNineLevels } from './models/gannCycles';
export interface LiquiditySweepInput { spot: number; support: number; resistance: number; breachPoints: number; sustainedFiveMinuteCandles: number; volumeNow: number; volumePrior: number; }
export interface LiquiditySweepResult { detected: boolean; side: 'support' | 'resistance' | null; meanReversionOverride: boolean; breakoutVeto: boolean; explanation: string; simulated: true; }
export function detectLiquiditySweep(input: LiquiditySweepInput): LiquiditySweepResult {
  const zone = input.spot < input.support ? 'support' : input.spot > input.resistance ? 'resistance' : null;
  const breach = zone === 'support' ? input.support - input.spot : zone === 'resistance' ? input.spot - input.resistance : 0;
  const breachPct = input.spot > 0 ? breach / input.spot : 0;
  const withinSmallMargin = (breach >= 10 && breach <= 20) || (breachPct >= 0.001 && breachPct <= 0.003);
  const failedToSustain = input.sustainedFiveMinuteCandles <= 2;
  const volumeDropping = input.volumeNow < input.volumePrior;
  const detected = Boolean(zone && withinSmallMargin && failedToSustain && volumeDropping);
  return { detected, side: detected ? zone : null, meanReversionOverride: detected, breakoutVeto: detected, explanation: detected ? `Synthetic ${zone} liquidity sweep: ${breach.toFixed(1)}-point breach, ≤2 five-minute candles, and falling fixture volume.` : 'No synthetic sweep detected.', simulated: true };
}
export function detectChopVeto(distinctZonesCrossed: number, currentMinute?: number, startedAtMinute?: number | null): { veto: boolean; cooldownMinutes: 30 | 0; reason: string; simulated: true } {
  const elapsed = currentMinute !== undefined && startedAtMinute !== undefined && startedAtMinute !== null
    ? (currentMinute - startedAtMinute + 1440) % 1440
    : 0;
  const veto = distinctZonesCrossed >= 3 && elapsed < 30;
  const remaining = Math.max(0, 30 - elapsed);
  return { veto, cooldownMinutes: veto ? 30 : 0, reason: veto ? `Chop veto: ${distinctZonesCrossed} synthetic support/resistance zones crossed; no entries for ${remaining} simulated minute(s).` : `${distinctZonesCrossed} synthetic zone(s) crossed; chop threshold is 3.`, simulated: true };
}
export function syntheticZones(levels: SquareOfNineLevels, oiWall: number): { support: number; resistance: number } {
  return { support: Math.max(levels.degrees90.down, oiWall - 25), resistance: Math.min(levels.degrees90.up, oiWall + 25) };
}
export function syntheticRangeRegime(atr: number, garchVolatility: number, atrThreshold = 0.0015, volatilityThreshold = 0.18): 'Consolidation' | 'Normal' { return atr < atrThreshold && garchVolatility < volatilityThreshold ? 'Consolidation' : 'Normal'; }
