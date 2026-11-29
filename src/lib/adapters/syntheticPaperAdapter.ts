import type { BrokerAdapter, PaperOrder, PaperOrderRequest, SyntheticQuote } from './brokerAdapter';

/** Only adapter implemented in this prototype. No exchange, broker, credentials or network access. */
export class SyntheticPaperAdapter implements BrokerAdapter {
  private readonly orders = new Map<string, PaperOrder>();
  private nextId = 1;

  placeOrder(order: PaperOrderRequest): PaperOrder {
    const result: PaperOrder = { id: `SIM-${this.nextId++}`, request: { ...order }, state: 'simulated-filled', simulated: true };
    this.orders.set(result.id, result);
    return result;
  }
  cancelOrder(orderId: string): boolean {
    const existing = this.orders.get(orderId);
    if (!existing) return false;
    this.orders.set(orderId, { ...existing, state: 'cancelled' });
    return true;
  }
  getPositions(): readonly PaperOrder[] { return [...this.orders.values()].filter((order) => order.state === 'simulated-filled'); }
  getOrderBook(symbol: string) {
    const base = symbol.includes('BANK') ? 48_600 : 24_300;
    return { bids: [{ price: base - 0.5, size: 100 }, { price: base - 1, size: 200 }], asks: [{ price: base + 0.5, size: 100 }, { price: base + 1, size: 200 }] };
  }
  subscribeQuotes(symbols: readonly string[], listener: (quote: SyntheticQuote) => void): () => void {
    // Static fixture callback only; no timers, websocket or recurring live-like ticks.
    for (const symbol of symbols) {
      const mid = symbol.includes('BANK') ? 48_632.75 : 24_318.4;
      listener({ symbol, bid: mid - 0.5, ask: mid + 0.5, timestamp: 'SYNTHETIC FIXTURE' });
    }
    return () => undefined;
  }
}
