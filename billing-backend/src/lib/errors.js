/** Domain error rendered as {"detail": {"code", "message"}} (same shape as the original API). */
export class AppError extends Error {
  constructor(status, code, message, headers) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

export const notFound = (entity) => new AppError(404, 'not_found', `${entity} not found`)
export const badRequest = (code, message) => new AppError(400, code, message)
export const conflict = (code, message) => new AppError(409, code, message)
export const forbidden = (message = 'Not allowed', code = 'forbidden') => new AppError(403, code, message)
export const unauthorized = (message = 'Not authenticated') =>
  new AppError(401, 'unauthorized', message, { 'WWW-Authenticate': 'Bearer' })

/** Validation error rendered as {"detail": [{loc, msg, type}]} with HTTP 422. */
export class ValidationError extends Error {
  constructor(detail) {
    super('Validation error')
    this.status = 422
    this.detail = detail
  }
}
