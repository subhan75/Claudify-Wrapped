import { priceFor, PRICES_CHECKED } from './prices.js';

// If more of the tokens than this have no known price, there is no honest total.
const MAX_UNPRICED_SHARE = 0.05;

/** What the transcripts' tokens would cost at public API prices, or null. */
export function buildBill(usage) {
  let dollars = 0;
  let tokens = 0;
  let unpriced = 0;
  let from = Infinity;
  let to = -Infinity;
  for (const record of usage) {
    const promptTokens = record.input + record.cacheWrite + record.cacheRead;
    const count = promptTokens + record.output;
    tokens += count;
    from = Math.min(from, record.time);
    to = Math.max(to, record.time);
    const price = priceFor(record.model, promptTokens);
    if (!price) {
      unpriced += count;
      continue;
    }
    const long = record.cacheWrite1h ?? 0;
    const cost =
      record.input * price.input +
      (record.cacheWrite - long) * price.cacheWrite5m +
      long * price.cacheWrite1h +
      record.cacheRead * price.cacheRead +
      record.output * price.output;
    dollars += (cost * (record.speed === 'fast' ? price.fast : 1)) / 1_000_000;
  }
  if (tokens === 0 || unpriced / tokens > MAX_UNPRICED_SHARE) return null;
  return {
    usd: Math.round(dollars * 100) / 100,
    tokens,
    unpricedTokens: unpriced,
    pricesChecked: PRICES_CHECKED,
    from,
    to,
  };
}
