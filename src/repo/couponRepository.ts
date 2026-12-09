import { DatabaseSync } from 'node:sqlite';
import type { Coupon, NewCoupon } from '../domain/coupon.ts';

export interface CouponRepository {
  /** Returns false if the code already exists. */
  insert(coupon: NewCoupon, createdAt: string): boolean;
  find(code: string): Coupon | null;
  /**
   * Atomically uses one redemption. Returns false when the limit is already reached.
   * The check and the increment are a single SQL statement, so two checkouts can
   * never both take the last use, even from separate processes sharing the database.
   */
  tryConsumeUse(code: string): boolean;
}

interface Row {
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  expires_on: string;
  usage_limit: number;
  used_count: number;
  min_order_cents: number;
  created_at: string;
}

export class SqliteCouponRepository implements CouponRepository {
  private readonly db: DatabaseSync;

  /** Pass ':memory:' for tests, or a file path for a database that survives restarts. */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS coupons (
        code            TEXT PRIMARY KEY,
        discount_type   TEXT    NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
        discount_value  INTEGER NOT NULL CHECK (discount_value > 0),
        expires_on      TEXT    NOT NULL,
        usage_limit     INTEGER NOT NULL CHECK (usage_limit > 0),
        used_count      INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
        min_order_cents INTEGER NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
        created_at      TEXT    NOT NULL,
        CHECK (used_count <= usage_limit)
      );
    `);
  }

  insert(c: NewCoupon, createdAt: string): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO coupons (code, discount_type, discount_value, expires_on, usage_limit, min_order_cents, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (code) DO NOTHING`,
      )
      .run(c.code, c.discountType, c.discountValue, c.expiresOn, c.usageLimit, c.minOrderCents, createdAt);
    return Number(result.changes) === 1;
  }

  find(code: string): Coupon | null {
    const row = this.db.prepare('SELECT * FROM coupons WHERE code = ?').get(code) as Row | undefined;
    if (!row) return null;
    return {
      code: row.code,
      discountType: row.discount_type,
      discountValue: row.discount_value,
      expiresOn: row.expires_on,
      usageLimit: row.usage_limit,
      usedCount: row.used_count,
      minOrderCents: row.min_order_cents,
      createdAt: row.created_at,
    };
  }

  tryConsumeUse(code: string): boolean {
    const result = this.db
      .prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ? AND used_count < usage_limit')
      .run(code);
    return Number(result.changes) === 1;
  }

  close(): void {
    this.db.close();
  }
}
