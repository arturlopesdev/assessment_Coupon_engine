import { SqliteCouponRepository } from '../src/repo/couponRepository.ts';
import { CouponService, type Clock } from '../src/service/couponService.ts';

/** A clock the test can move. */
export class FixedClock implements Clock {
  constructor(private current: Date) {}
  now() { return this.current; }
  set(iso: string) { this.current = new Date(iso); }
}

export function makeService(nowIso = '2026-12-08T12:00:00Z') {
  const clock = new FixedClock(new Date(nowIso));
  const repo = new SqliteCouponRepository(':memory:');
  return { service: new CouponService(repo, clock), clock, repo };
}
