// Every failure the API can return has a stable machine-readable code.
// The HTTP layer maps the kind to a status code; clients switch on `code`.

export type ErrorKind = 'validation' | 'not_found' | 'conflict' | 'rejected';

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'COUPON_NOT_FOUND'
  | 'COUPON_ALREADY_EXISTS'
  | 'COUPON_EXPIRED'
  | 'MIN_ORDER_NOT_MET'
  | 'USAGE_LIMIT_REACHED';

export class CouponError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
  }
}

export const invalid = (details: Record<string, string>) =>
  new CouponError('validation', 'INVALID_INPUT', 'The request is not valid.', details);
