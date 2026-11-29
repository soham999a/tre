/**
 * Illustrative ACO execution plan — uses a synthetic order book only.
 *
 * This is deterministic educational/demo logic, not a market simulator. Its
 * estimated slippage is synthetic and must never be interpreted as real-world
 * slippage or as a guarantee of slippage minimization. No broker, network, or
 * order-submission functionality is provided.
 */

export interface AcoSlicerInput {
  /** Total quantity to divide into child slices. */
  quantity: number;
  /** Number of child slices to produce. */
  slices: number;
  /** Reference/mid price for the synthetic ladder. */
  midPrice: number;
  /** Synthetic depth available at each ladder level. Defaults to 100. */
  depthPerLevel?: number;
  /** Synthetic price increment. Defaults to 0.01. */
  tickSize?: number;
  /** Base delay between children, in milliseconds. Defaults to 250. */
  baseDelayMs?: number;
  /** Initial deterministic pheromone intensity. Defaults to 1. */
  initialPheromone?: number;
}

export interface AcoSliceChild {
  sliceNumber: number;
  size: number;
  syntheticBid: number;
  syntheticAsk: number;
  estimatedSlippage: number;
  delayMs: number;
  pheromone: number;
}

export interface AcoSlicerPlan {
  label: 'Illustrative ACO execution plan — synthetic order book';
  disclaimer: string;
  side: 'buy' | 'sell';
  referencePrice: number;
  totalQuantity: number;
  children: AcoSliceChild[];
}

/**
 * Builds a reproducible, synthetic child-slice plan. Pheromone rises as a
 * deterministic function of lower synthetic slippage; no randomness or
 * external execution actions are involved.
 */
export function createAcoSlicePlan(
  input: AcoSlicerInput,
  side: 'buy' | 'sell' = 'buy',
): AcoSlicerPlan {
  const quantity = finitePositive(input.quantity, 'quantity');
  const slices = Math.floor(finitePositive(input.slices, 'slices'));
  if (slices < 1) throw new RangeError('slices must be at least 1');
  const midPrice = finitePositive(input.midPrice, 'midPrice');
  const depth = finitePositive(input.depthPerLevel ?? 100, 'depthPerLevel');
  const tick = finitePositive(input.tickSize ?? 0.01, 'tickSize');
  const baseDelay = finiteNonNegative(input.baseDelayMs ?? 250, 'baseDelayMs');
  const startingPheromone = finitePositive(input.initialPheromone ?? 1, 'initialPheromone');

  const children: AcoSliceChild[] = [];
  let remaining = quantity;
  let pheromone = startingPheromone;

  for (let index = 0; index < slices; index += 1) {
    const countLeft = slices - index;
    const size = index === slices - 1 ? remaining : quantity / slices;
    remaining -= size;

    // A synthetic ladder level is selected deterministically from current
    // pheromone. Higher pheromone modestly favors nearer, shallower levels.
    const level = Math.max(0, Math.floor((index + 1) / Math.max(pheromone, 0.25)) - 1);
    const bid = roundPrice(midPrice - (level + 0.5) * tick);
    const ask = roundPrice(midPrice + (level + 0.5) * tick);
    const syntheticExecutionPrice = side === 'buy' ? ask : bid;
    const rawSlippage = side === 'buy'
      ? Math.max(0, syntheticExecutionPrice - midPrice)
      : Math.max(0, midPrice - syntheticExecutionPrice);
    const depthPressure = size / (depth * countLeft);
    const estimatedSlippage = roundPrice(rawSlippage + depthPressure * tick);

    // Deterministic evaporation/deposition: lower synthetic slippage deposits
    // more pheromone. This is illustrative and not an optimization claim.
    const lowSlipScore = 1 / (1 + estimatedSlippage / tick);
    pheromone = Math.max(0.25, pheromone * 0.8 + lowSlipScore * 0.2);

    children.push({
      sliceNumber: index + 1,
      size: roundQuantity(size),
      syntheticBid: bid,
      syntheticAsk: ask,
      estimatedSlippage,
      delayMs: Math.round(baseDelay * index),
      pheromone: roundQuantity(pheromone),
    });
  }

  return {
    label: 'Illustrative ACO execution plan — synthetic order book',
    disclaimer: 'Synthetic educational illustration only. Estimated slippage is not real slippage; this plan does not execute orders and does not claim to minimize real slippage.',
    side,
    referencePrice: roundPrice(midPrice),
    totalQuantity: roundQuantity(quantity),
    children,
  };
}

function finitePositive(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a finite positive number`);
  return value;
}

function finiteNonNegative(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a finite non-negative number`);
  return value;
}

function roundPrice(value: number): number {
  return Number(value.toFixed(8));
}

function roundQuantity(value: number): number {
  return Number(value.toFixed(8));
}
