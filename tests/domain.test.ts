import { describe, expect, it } from 'vitest';
import { calculateDiscount, isExpired, normalizeCode, parseNewCoupon } from '../src/domain/coupon.ts';
import { formatMoney, parseMoney, parsePercent } from '../src/domain/money.ts';

const NOW = new Date('2026-12-08T12:00:00Z');

describe('money', () => {
  it('parses amounts into integer cents', () => {
    expect(parseMoney('33.33')).toBe(3333);
    expect(parseMoney('50')).toBe(5000);
    expect(parseMoney('0.5')).toBe(50);
    expect(parseMoney(49.99)).toBe(4999);
    expect(parseMoney(' 8.00 ')).toBe(800);
  });

  it('rejects negatives, more than 2 decimals, and non-numbers', () => {
    for (const bad of ['-1', '1.234', 'abc', '', '1e5', null, undefined, {}, NaN, Infinity]) {
      expect(parseMoney(bad)).toBeNull();
    }
  });

  it('formats cents back to a 2-decimal string', () => {
    expect(formatMoney(0)).toBe('0.00');
    expect(formatMoney(2834)).toBe('28.34');
    expect(formatMoney(5)).toBe('0.05');
  });

  it('parses percentages into basis points', () => {
    expect(parsePercent('15')).toBe(1500);
    expect(parsePercent('12.5')).toBe(1250);
    expect(parsePercent('1.234')).toBeNull();
  });
});

describe('calculateDiscount', () => {
  it('rounds percentage discounts down to the cent (never over-discounts)', () => {
    // 15% of 3333 = 499.95 cents. Half-up rounding would give 500 and a $28.33 total.
    expect(calculateDiscount({ discountType: 'percent', discountValue: 1500 }, 3333)).toBe(499);
    expect(calculateDiscount({ discountType: 'percent', discountValue: 1250 }, 999)).toBe(124); // 124.875
  });

  it('100% off makes the cart free', () => {
    expect(calculateDiscount({ discountType: 'percent', discountValue: 10_000 }, 4321)).toBe(4321);
  });

  it('caps a fixed discount at the cart total', () => {
    expect(calculateDiscount({ discountType: 'fixed', discountValue: 1000 }, 800)).toBe(800);
    expect(calculateDiscount({ discountType: 'fixed', discountValue: 1000 }, 2500)).toBe(1000);
  });

  it('handles an empty cart', () => {
    expect(calculateDiscount({ discountType: 'percent', discountValue: 1000 }, 0)).toBe(0);
    expect(calculateDiscount({ discountType: 'fixed', discountValue: 1000 }, 0)).toBe(0);
  });
});

describe('isExpired (expiry date is inclusive, UTC)', () => {
  const coupon = { expiresOn: '2026-03-31' };
  it('is valid all through the expiry day', () => {
    expect(isExpired(coupon, new Date('2026-03-31T00:00:00Z'))).toBe(false);
    expect(isExpired(coupon, new Date('2026-03-31T23:59:59.999Z'))).toBe(false);
  });
  it('expires at the start of the next day', () => {
    expect(isExpired(coupon, new Date('2026-04-01T00:00:00Z'))).toBe(true);
  });
});

describe('normalizeCode', () => {
  it('trims and uppercases, so codes are case-insensitive', () => {
    expect(normalizeCode('  save10 ')).toBe('SAVE10');
    expect(normalizeCode('Black-Friday-2026')).toBe('BLACK-FRIDAY-2026');
  });

  it('rejects codes that are too short, too long, or use other characters', () => {
    for (const bad of ['AB', 'A'.repeat(33), 'SAVE 10', 'SAVE_10', '-SAVE', 'ÇUPOM', '', 42, null]) {
      expect(normalizeCode(bad)).toBeNull();
    }
  });

  it('accepts the boundary lengths', () => {
    expect(normalizeCode('ABC')).toBe('ABC');
    expect(normalizeCode('A'.repeat(32))).toBe('A'.repeat(32));
  });
});

describe('parseNewCoupon', () => {
  const valid = { code: 'save10', discountType: 'percent', discountValue: '10', expiresOn: '2027-06-30', usageLimit: 5 };

  it('accepts a valid coupon and normalizes it', () => {
    expect(parseNewCoupon(valid, NOW)).toEqual({
      code: 'SAVE10', discountType: 'percent', discountValue: 1000,
      expiresOn: '2027-06-30', usageLimit: 5, minOrderCents: 0,
    });
  });

  it('collects every field error at once', () => {
    try {
      parseNewCoupon({ code: 'x', discountType: 'bogus', expiresOn: '2027-02-30', usageLimit: 0 }, NOW);
      expect.fail('should have thrown');
    } catch (e) {
      expect((e as { details: object }).details).toHaveProperty('code');
      expect((e as { details: object }).details).toHaveProperty('discountType');
      expect((e as { details: object }).details).toHaveProperty('expiresOn'); // Feb 30 does not exist
      expect((e as { details: object }).details).toHaveProperty('usageLimit');
    }
  });

  it.each([
    ['percent above 100', { discountValue: '101' }],
    ['percent of 0', { discountValue: '0' }],
    ['fixed of 0', { discountType: 'fixed', discountValue: '0' }],
    ['expiry in the past', { expiresOn: '2026-12-07' }],
    ['fractional usage limit', { usageLimit: 1.5 }],
    ['usage limit as text', { usageLimit: '5' }],
    ['negative minimum', { minOrderValue: '-1' }],
  ])('rejects %s', (_name, override) => {
    expect(() => parseNewCoupon({ ...valid, ...override }, NOW)).toThrow();
  });

  it('allows a coupon that expires today', () => {
    expect(() => parseNewCoupon({ ...valid, expiresOn: '2026-12-08' }, NOW)).not.toThrow();
  });
});
