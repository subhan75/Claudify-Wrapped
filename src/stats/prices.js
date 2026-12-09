// Public API prices in US dollars per million tokens.
// Source: https://platform.claude.com/docs/en/about-claude/pricing

export const PRICES_CHECKED = '2026-12-08';

const price = (input, output, cacheRead, fast = 1) => ({
  input,
  output,
  cacheWrite5m: input * 1.25,
  cacheWrite1h: input * 2,
  cacheRead,
  fast, // multiplier for fast mode, where it is offered
});

const PRICES = {
  'claude-fable-5-2': price(8, 40, 0.2, 2),
  'claude-fable-5-1': price(10, 50, 0.25),
  'claude-fable-5': price(10, 50, 1),
  'claude-opus-5-5': price(4, 20, 0.2, 2),
  'claude-opus-5': price(5, 25, 0.5, 2),
  'claude-opus-4-8': price(5, 25, 0.5),
  'claude-opus-4-7': price(5, 25, 0.5),
  'claude-opus-4-6': price(5, 25, 0.5),
  'claude-opus-4-5': price(5, 25, 0.5),
  'claude-opus-4-1': price(15, 75, 1.5),
  'claude-opus-4': price(15, 75, 1.5),
  'claude-sonnet-5-5': price(2, 10, 0.1),
  'claude-sonnet-5': price(2, 10, 0.2),
  'claude-sonnet-4-6': price(3, 15, 0.3),
  'claude-sonnet-4-5': price(3, 15, 0.3),
  'claude-sonnet-4': price(3, 15, 0.3),
  'claude-haiku-5-5': price(0.1, 0.5, 0.01),
  'claude-haiku-4-5': price(1, 5, 0.1),
};

// Haiku 5.5 charges more when a single prompt is longer than this.
const HAIKU_LONG_ABOVE = 100_000;
const HAIKU_LONG = price(0.5, 2.5, 0.05);

export function priceFor(model, promptTokens = 0) {
  const id = String(model ?? '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
  if (id === 'claude-haiku-5-5' && promptTokens > HAIKU_LONG_ABOVE) return HAIKU_LONG;
  return PRICES[id] ?? null;
}
