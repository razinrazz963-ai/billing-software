import { AppError, ValidationError } from '../lib/errors.js'
import { env } from '../config/env.js'

export function notFoundHandler(_req, res) {
  res.status(404).json({ detail: 'Not Found' })
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    if (err.headers) res.set(err.headers)
    return res.status(err.status).json({ detail: { code: err.code, message: err.message } })
  }
  if (err instanceof ValidationError) return res.status(422).json({ detail: err.detail })
  if (err?.type === 'entity.parse.failed') {
    return res.status(422).json({ detail: [{ loc: ['body'], msg: 'JSON decode error', type: 'json_invalid' }] })
  }
  if (err?.type === 'entity.too.large') return res.status(413).json({ detail: 'Request body too large' })
  console.error(err)
  res.status(500).json({ detail: env.isProduction ? 'Internal Server Error' : String(err?.message || err) })
}
