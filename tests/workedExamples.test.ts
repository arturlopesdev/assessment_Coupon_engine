import { describe, expect, it } from 'vitest';
import { CouponError } from '../src/errors.ts';
import { formatMoney } from '../src/domain/money.ts';
import { makeService } from './helpers.ts';

// The six rows from the brief, verbatim. Each runs against a fresh service so usage counts don't interact.
const examples = [
  { code: 'SAVE10', type: 'percent', value: '10', min: '50.00', expires: '2027-06-30', cart: '80.00', today: '2026-12-08', expected: '72.00' },
  { code: 'SAVE10', type: 'percent', value: '10', min: '50.00', expires: '2027-06-30', cart: '50.00', today: '2026-12-08', expected: '45.00' },
  { code: 'SAVE10', type: 'percent', value: '10', min: '50.00', expires: '2027-06-30', cart: '49.99', today: '2026-12-08', expected: 'MIN_ORDER_NOT_MET' },
  { code: 'TENOFF', type: 'fixed', value: '10.00', min: undefined, expires: '2027-06-30', cart: '8.00', today: '2026-12-08', expected: '0.00' },
  { code: 'SAVE15', type: 'percent', value: '15', min: undefined, expires: '2027-06-30', cart: '33.33', today: '2026-12-08', expected: '28.34' },
  { code: 'SPRING', type: 'percent', value: '20', min: undefined, expires: '2026-03-31', cart: '100.00', today: '2026-03-31', expected: '80.00' },
] as const;

describe('worked examples from the brief', () => {
  it.each(examples)('$code, cart $cart, applied $today -> $expected', (ex) => {
    // Create the coupon on a date when it is valid, then apply it on the example's date.
    const { service, clock } = makeService(`${ex.today}T00:00:00Z`);
    service.create({
      code: ex.code, discountType: ex.type, discountValue: ex.value,
      expiresOn: ex.expires, usageLimit: 100, minOrderValue: ex.min,
    });

    // For SPRING, test the very last second of the expiry day too.
    clock.set(`${ex.today}T23:59:59Z`);

    if (/^\d/.test(ex.expected)) {
      const result = service.apply({ code: ex.code, cartTotal: ex.cart });
      expect(formatMoney(result.totalCents)).toBe(ex.expected);
    } else {
      expect(() => service.apply({ code: ex.code, cartTotal: ex.cart })).toThrowError(
        expect.objectContaining({ code: ex.expected }) as unknown as CouponError,
      );
    }
  });
});
