export interface PaperOrderRequest { symbol: string; side: 'BUY' | 'SELL'; quantity: number; limitPrice: number; }
export interface PaperOrder { id: string; request: PaperOrderRequest; state: 'simulated-filled' | 'cancelled'; simulated: true; }
export interface SyntheticQuote { symbol: string; bid: number; ask: number; timestamp: 'SYNTHETIC FIXTURE'; }
/** Future contract only. Any future implementation still must be called after the risk-agent veto. */
export interface BrokerAdapter {
  placeOrder(order: PaperOrderRequest): PaperOrder;
  cancelOrder(orderId: string): boolean;
  getPositions(): readonly PaperOrder[];
  getOrderBook(symbol: string): { bids: { price: number; size: number }[]; asks: { price: number; size: number }[] };
  subscribeQuotes(symbols: readonly string[], listener: (quote: SyntheticQuote) => void): () => void;
}
