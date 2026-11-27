// Small in-process rate limiter (enough for a single-instance demo; use a shared store when scaling out).
import { AppError } from '../lib/errors.js'

export function rateLimit({ windowMs, max, key = (req) => req.ip, message = 'Too many attempts. Please wait and try again.' }) {
  const hits = new Map()
  setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
  }, windowMs).unref()
  return (req, res, next) => {
    const now = Date.now()
    const k = key(req)
    let h = hits.get(k)
    if (!h || h.reset <= now) {
      h = { count: 0, reset: now + windowMs }
      hits.set(k, h)
    }
    h.count += 1
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)))
      throw new AppError(429, 'too_many_attempts', message)
    }
    next()
  }
}
