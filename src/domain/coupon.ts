import { invalid } from '../errors.ts';
import { parseMoney, parsePercent } from './money.ts';

export type DiscountType = 'percent' | 'fixed';

export interface Coupon {
  code: string;
  discountType: DiscountType;
  /** Basis points for 'percent' (1500 = 15%), cents for 'fixed'. */
  discountValue: number;
  /** Calendar date YYYY-MM-DD. The coupon is valid through the end of this day, UTC. */
  expiresOn: string;
  usageLimit: number;
  usedCount: number;
  /** Cents. 0 means no minimum. */
  minOrderCents: number;
  createdAt: string;
}

export type NewCoupon = Omit<Coupon, 'usedCount' | 'createdAt'>;

// ---------- Codes ----------

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

/** Codes are case-insensitive: trimmed and uppercased before storing or looking up. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

// ---------- Dates ----------

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Today's calendar date in UTC, as YYYY-MM-DD. */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Expiry is inclusive: a coupon expiring 2026-03-31 still works on 2026-03-31 (UTC). */
export function isExpired(coupon: Pick<Coupon, 'expiresOn'>, now: Date): boolean {
  return utcDate(now) > coupon.expiresOn; // YYYY-MM-DD strings compare correctly as text
}

// ---------- Discount math ----------

/**
 * Returns the discount in cents.
 * - Percent: rounded DOWN to the cent, so we never give more than the stated percentage.
 *   15% of $33.33 = 499.95 cents -> 499 -> total $28.34 (the brief's expected result).
 * - Fixed: capped at the cart total, so the total never goes below $0.00.
 */
export function calculateDiscount(
  coupon: Pick<Coupon, 'discountType' | 'discountValue'>,
  cartCents: number,
): number {
  if (coupon.discountType === 'percent') {
    return Math.floor((cartCents * coupon.discountValue) / 10_000);
  }
  return Math.min(coupon.discountValue, cartCents);
}

// ---------- Validating create input ----------

const MAX_USAGE_LIMIT = 1_000_000_000;

export function parseNewCoupon(body: unknown, now: Date): NewCoupon {
  const input = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const code = normalizeCode(input.code);
  if (!code) errors.code = '3-32 characters: letters, digits and hyphens, starting with a letter or digit.';

  const discountType = input.discountType;
  let discountValue: number | null = null;
  if (discountType === 'percent') {
    discountValue = parsePercent(input.discountValue);
    if (discountValue === null || discountValue <= 0 || discountValue > 10_000) {
      errors.discountValue = 'A percentage above 0 and at most 100, up to 2 decimals.';
    }
  } else if (discountType === 'fixed') {
    discountValue = parseMoney(input.discountValue);
    if (discountValue === null || discountValue <= 0) {
      errors.discountValue = 'An amount above 0, up to 2 decimals.';
    }
  } else {
    errors.discountType = 'Must be "percent" or "fixed".';
  }

  const expiresOn = typeof input.expiresOn === 'string' ? input.expiresOn.trim() : '';
  if (!isRealDate(expiresOn)) {
    errors.expiresOn = 'A date in YYYY-MM-DD format.';
  } else if (isExpired({ expiresOn }, now)) {
    errors.expiresOn = 'The expiry date is already in the past.';
  }

  const usageLimit = input.usageLimit;
  if (typeof usageLimit !== 'number' || !Number.isInteger(usageLimit) || usageLimit < 1 || usageLimit > MAX_USAGE_LIMIT) {
    errors.usageLimit = 'A whole number of at least 1.';
  }

  let minOrderCents = 0;
  if (input.minOrderValue !== undefined && input.minOrderValue !== null && input.minOrderValue !== '') {
    const parsed = parseMoney(input.minOrderValue);
    if (parsed === null) errors.minOrderValue = 'An amount of 0 or more, up to 2 decimals.';
    else minOrderCents = parsed;
  }

  if (Object.keys(errors).length > 0) throw invalid(errors);

  return {
    code: code!,
    discountType: discountType as DiscountType,
    discountValue: discountValue!,
    expiresOn,
    usageLimit: usageLimit as number,
    minOrderCents,
  };
}
