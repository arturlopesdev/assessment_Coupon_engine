import {
  calculateDiscount,
  isExpired,
  normalizeCode,
  parseNewCoupon,
  type Coupon,
} from '../domain/coupon.ts';
import { parseMoney } from '../domain/money.ts';
import { CouponError, invalid } from '../errors.ts';
import type { CouponRepository } from '../repo/couponRepository.ts';

/** Injected so tests can control "today" (e.g. applying SPRING on its expiry day). */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

export interface ApplyResult {
  code: string;
  cartCents: number;
  discountCents: number;
  totalCents: number;
}

export class CouponService {
  constructor(
    private readonly repo: CouponRepository,
    private readonly clock: Clock = systemClock,
  ) {}

  create(body: unknown): Coupon {
    const now = this.clock.now();
    const coupon = parseNewCoupon(body, now);
    if (!this.repo.insert(coupon, now.toISOString())) {
      throw new CouponError('conflict', 'COUPON_ALREADY_EXISTS', `Coupon ${coupon.code} already exists.`);
    }
    return this.repo.find(coupon.code)!;
  }

  get(rawCode: unknown): Coupon {
    const code = normalizeCode(rawCode);
    const coupon = code ? this.repo.find(code) : null;
    if (!coupon) throw new CouponError('not_found', 'COUPON_NOT_FOUND', 'No coupon with that code.');
    return coupon;
  }

  /**
   * Checks run cheapest-first and the usage counter is touched LAST, so a rejected
   * attempt (expired, below minimum) never uses up a redemption.
   */
  apply(body: unknown): ApplyResult {
    const input = (body ?? {}) as Record<string, unknown>;
    const cartCents = parseMoney(input.cartTotal);
    const errors: Record<string, string> = {};
    if (cartCents === null) errors.cartTotal = 'An amount of 0 or more, up to 2 decimals.';
    if (typeof input.code !== 'string' || input.code.trim() === '') errors.code = 'Required.';
    if (Object.keys(errors).length > 0) throw invalid(errors);

    const coupon = this.get(input.code);
    const now = this.clock.now();

    if (isExpired(coupon, now)) {
      throw new CouponError('rejected', 'COUPON_EXPIRED', `Coupon expired on ${coupon.expiresOn}.`);
    }
    if (cartCents! < coupon.minOrderCents) {
      throw new CouponError('rejected', 'MIN_ORDER_NOT_MET', 'Cart total is below the minimum order value.', {
        minOrderValue: (coupon.minOrderCents / 100).toFixed(2),
      });
    }
    if (!this.repo.tryConsumeUse(coupon.code)) {
      throw new CouponError('rejected', 'USAGE_LIMIT_REACHED', 'This coupon has reached its usage limit.');
    }

    const discountCents = calculateDiscount(coupon, cartCents!);
    return { code: coupon.code, cartCents: cartCents!, discountCents, totalCents: cartCents! - discountCents };
  }
}
