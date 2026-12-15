export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "card_locked"
  | "card_not_open"
  | "invalid_stop"
  | "safe_stop_disabled"
  | "profile_incomplete"
  | "rate_limited"
  | "limit_reached"
  | "validation_failed"
  | "internal";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  card_locked: 409,
  card_not_open: 409,
  invalid_stop: 400,
  safe_stop_disabled: 409,
  profile_incomplete: 403,
  rate_limited: 429,
  limit_reached: 409,
  validation_failed: 422,
  internal: 500,
};

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
  get status(): number {
    return STATUS[this.code];
  }
}
