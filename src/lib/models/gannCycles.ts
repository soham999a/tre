export type TimingAlert = 'High' | 'Medium' | 'Low';
export interface SquareOfNineLevels { degrees45: { up: number; down: number }; degrees90: { up: number; down: number }; degrees180: { up: number; down: number }; }
export interface SyntheticCalendarEvent { date: string; time: string; label: string; source: 'Synthetic / Illustrative'; }
export const PRESSURE_DATES = ['03-21', '06-21', '09-23', '12-21', '02-05', '05-06', '08-08', '11-08'] as const;
export const CYCLE_COUNTS = [7, 9, 14, 21, 30, 45, 90, 144] as const;
export const SYNTHETIC_CALENDAR_EVENTS: SyntheticCalendarEvent[] = [
  { date: '2026-11-28', time: '11:45', label: 'RBI Policy (mock)', source: 'Synthetic / Illustrative' },
  { date: '2026-11-28', time: '14:00', label: 'US CPI (mock)', source: 'Synthetic / Illustrative' },
  { date: '2026-12-01', time: '12:00', label: 'Union Budget (mock)', source: 'Synthetic / Illustrative' },
];
export const SYNTHETIC_PLANETARY_EVENTS = [
  { startDate: '2026-11-09', endDate: '2026-11-29', label: 'Mercury retrograde (stub)', source: 'Synthetic / Illustrative' as const },
  { date: '2026-11-28', label: 'Moon phase fixture', phase: 'Waxing gibbous', source: 'Synthetic / Illustrative' as const },
];
/** Synthetic pivot points are fixture indices, not detected from exchange candles. */
export function getSyntheticSwingCount(chartPoint: number, instrument: 'NIFTY 50' | 'BANK NIFTY'): { swingDays: number; pivotType: 'high' | 'low' } {
  const counts = instrument === 'NIFTY 50' ? [7, 9, 14, 21, 30, 45, 90, 144, 14, 21, 30, 45] : [9, 14, 21, 30, 45, 90, 144, 7, 21, 30, 45, 90];
  const point = Math.max(0, Math.min(counts.length - 1, Math.floor(chartPoint)));
  return { swingDays: counts[point], pivotType: point % 2 === 0 ? 'low' : 'high' };
}
export function squareOfNine(spot: number): SquareOfNineLevels {
  const level = (degrees: number, sign: 1 | -1) => Number(((Math.sqrt(spot) + sign * degrees / 180) ** 2).toFixed(2));
  return { degrees45: { up: level(45, 1), down: level(45, -1) }, degrees90: { up: level(90, 1), down: level(90, -1) }, degrees180: { up: level(180, 1), down: level(180, -1) } };
}
export function getCycleCompletions(swingDays: number): number[] { return CYCLE_COUNTS.filter((count) => count === swingDays); }
export function getTimingOutput(input: { date: string; swingDays: number; pivotType: 'high' | 'low' }): { timing_alert: TimingAlert; reason: string; pressureDate: boolean; cycleCompletions: number[]; pivotType: 'high' | 'low'; swingDays: number; simulated: true } {
  const mmdd = input.date.slice(5);
  const pressureDate = PRESSURE_DATES.includes(mmdd as typeof PRESSURE_DATES[number]);
  const cycleCompletions = getCycleCompletions(input.swingDays);
  const timing_alert: TimingAlert = pressureDate || cycleCompletions.some((day) => day === 45 || day === 90) ? 'High' : cycleCompletions.length ? 'Medium' : 'Low';
  return { timing_alert, reason: pressureDate ? 'Gann seasonal/cardinal pressure date' : cycleCompletions.length ? `${cycleCompletions.join('/')}D synthetic pivot cycle` : 'No selected cycle completion', pressureDate, cycleCompletions, pivotType: input.pivotType, swingDays: input.swingDays, simulated: true };
}
export function isInSyntheticNewsWindow(date: string, time: string, windowMinutes = 30): SyntheticCalendarEvent | null {
  const minute = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  return SYNTHETIC_CALENDAR_EVENTS.find((event) => event.date === date && Math.abs(minute(time) - minute(event.time)) <= windowMinutes) ?? null;
}
export function syntheticMoonPhase(dayOfYear: number): string { const phases = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent']; return phases[Math.floor(((dayOfYear % 29.53) / 29.53) * phases.length)] ?? 'New moon'; }
