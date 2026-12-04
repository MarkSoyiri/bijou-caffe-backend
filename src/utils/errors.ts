export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly expose: boolean;

  constructor(opts: { statusCode: number; code: string; message: string; details?: unknown; expose?: boolean }) {
    super(opts.message);
    this.name = "AppError";
    this.statusCode = opts.statusCode;
    this.code = opts.code;
    this.details = opts.details;
    this.expose = opts.expose ?? opts.statusCode < 500;
  }
}

export function badRequest(message: string, details?: unknown) {
  return new AppError({ statusCode: 400, code: "BAD_REQUEST", message, details });
}
export function unauthorized(message = "Authentication required") {
  return new AppError({ statusCode: 401, code: "UNAUTHORIZED", message });
}
export function forbidden(message = "You do not have permission to perform this action") {
  return new AppError({ statusCode: 403, code: "FORBIDDEN", message });
}
export function notFound(message = "Resource not found") {
  return new AppError({ statusCode: 404, code: "NOT_FOUND", message });
}
export function conflict(message: string, details?: unknown) {
  return new AppError({ statusCode: 409, code: "CONFLICT", message, details });
}
