// Money is handled as integer cents everywhere. Floats never touch an amount:
// 33.33 * 0.85 in floating point is 28.330499999999997, which is how rounding bugs start.

const MONEY_PATTERN = /^\d{1,9}(\.\d{1,2})?$/;

/** Parses "33.33", "50", or the JSON number 49.99 into cents. Returns null if invalid. */
export function parseMoney(input: unknown): number | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const text = String(input).trim();
  if (!MONEY_PATTERN.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function formatMoney(cents: number): string {
  const whole = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${whole}.${rest}`;
}

const PERCENT_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;

/** Parses "15" or "12.5" into basis points (1500, 1250). Returns null if invalid. */
export function parsePercent(input: unknown): number | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const text = String(input).trim();
  if (!PERCENT_PATTERN.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function formatPercent(basisPoints: number): string {
  return basisPoints % 100 === 0 ? String(basisPoints / 100) : (basisPoints / 100).toFixed(2);
}
