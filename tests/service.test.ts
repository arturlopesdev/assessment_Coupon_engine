import { describe, expect, it } from 'vitest';
import { SqliteCouponRepository } from '../src/repo/couponRepository.ts';
import { CouponService } from '../src/service/couponService.ts';
import { FixedClock, makeService } from './helpers.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = { discountType: 'percent', discountValue: '10', expiresOn: '2027-06-30', usageLimit: 2 };

function codeOf(fn: () => unknown): string | undefined {
  try { fn(); } catch (e) { return (e as { code?: string }).code; }
  return undefined;
}

describe('CouponService', () => {
  it('rejects a duplicate code, regardless of case', () => {
    const { service } = makeService();
    service.create({ ...base, code: 'SAVE10' });
    expect(codeOf(() => service.create({ ...base, code: 'save10' }))).toBe('COUPON_ALREADY_EXISTS');
  });

  it('looks up and applies codes case-insensitively', () => {
    const { service } = makeService();
    service.create({ ...base, code: 'SAVE10' });
    expect(service.get('save10').code).toBe('SAVE10');
    expect(service.apply({ code: ' Save10 ', cartTotal: '80' }).totalCents).toBe(7200);
  });

  it('counts each successful use and stops at the limit', () => {
    const { service } = makeService();
    service.create({ ...base, code: 'TWICE' });
    service.apply({ code: 'TWICE', cartTotal: '10' });
    service.apply({ code: 'TWICE', cartTotal: '10' });
    expect(codeOf(() => service.apply({ code: 'TWICE', cartTotal: '10' }))).toBe('USAGE_LIMIT_REACHED');
    expect(service.get('TWICE').usedCount).toBe(2);
  });

  it('does not use up a redemption when the attempt is rejected', () => {
    const { service, clock } = makeService();
    service.create({ ...base, code: 'MIN50', minOrderValue: '50', expiresOn: '2026-12-31' });

    expect(codeOf(() => service.apply({ code: 'MIN50', cartTotal: '49.99' }))).toBe('MIN_ORDER_NOT_MET');
    clock.set('2027-01-01T00:00:00Z');
    expect(codeOf(() => service.apply({ code: 'MIN50', cartTotal: '100' }))).toBe('COUPON_EXPIRED');

    expect(service.get('MIN50').usedCount).toBe(0);
  });

  it('reports an expired coupon before checking the minimum', () => {
    const { service, clock } = makeService();
    service.create({ ...base, code: 'OLD', minOrderValue: '50', expiresOn: '2026-12-31' });
    clock.set('2027-01-01T00:00:00Z');
    expect(codeOf(() => service.apply({ code: 'OLD', cartTotal: '1' }))).toBe('COUPON_EXPIRED');
  });

  it('returns COUPON_NOT_FOUND for unknown or malformed codes', () => {
    const { service } = makeService();
    expect(codeOf(() => service.get('NOPE'))).toBe('COUPON_NOT_FOUND');
    expect(codeOf(() => service.get('x'))).toBe('COUPON_NOT_FOUND');
    expect(codeOf(() => service.apply({ code: 'NOPE', cartTotal: '10' }))).toBe('COUPON_NOT_FOUND');
  });

  it('validates the apply input', () => {
    const { service } = makeService();
    expect(codeOf(() => service.apply({ code: 'SAVE10', cartTotal: '-5' }))).toBe('INVALID_INPUT');
    expect(codeOf(() => service.apply({ code: 'SAVE10', cartTotal: '1.001' }))).toBe('INVALID_INPUT');
    expect(codeOf(() => service.apply({ cartTotal: '10' }))).toBe('INVALID_INPUT');
  });
});

describe('usage limit under concurrency', () => {
  it('two processes sharing the database file can never exceed the limit', () => {
    // Two independent connections to the same SQLite file stand in for two server
    // processes. Interleave their applies: exactly `limit` succeed in total.
    const dir = mkdtempSync(join(tmpdir(), 'coupons-'));
    try {
      const file = join(dir, 'test.db');
      const clock = new FixedClock(new Date('2026-12-08T12:00:00Z'));
      const a = new CouponService(new SqliteCouponRepository(file), clock);
      const b = new CouponService(new SqliteCouponRepository(file), clock);
      a.create({ ...base, code: 'LIMITED', usageLimit: 5 });

      let ok = 0;
      let refused = 0;
      for (let i = 0; i < 10; i++) {
        for (const service of [a, b]) {
          try { service.apply({ code: 'LIMITED', cartTotal: '10' }); ok++; }
          catch { refused++; }
        }
      }
      expect(ok).toBe(5);
      expect(refused).toBe(15);
      expect(b.get('LIMITED').usedCount).toBe(5);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
