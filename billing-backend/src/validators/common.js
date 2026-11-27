import { z } from 'zod'
import { ValidationError } from '../lib/errors.js'
import { D } from '../lib/money.js'
import { isValidTimezone } from '../lib/time.js'

/**
 * Decimal input accepted as string or number, returned as a normalized string (never a float).
 * maxDigits/dp mirror NUMERIC(p, s) limits.
 */
export function decimal({ dp = 2, maxDigits = 14, min, gt, max, allowNegative = false } = {}) {
  const re = allowNegative ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/
  return z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .superRefine((s, ctx) => {
      if (!re.test(s)) return ctx.addIssue({ code: 'custom', message: 'Input should be a valid decimal' })
      const [i, f = ''] = s.replace('-', '').split('.')
      if (f.length > dp) ctx.addIssue({ code: 'custom', message: `Decimal input should have no more than ${dp} decimal places` })
      if (i.replace(/^0+/, '').length > maxDigits - dp) ctx.addIssue({ code: 'custom', message: `Decimal input should have no more than ${maxDigits} digits in total` })
      const n = D(s)
      if (min !== undefined && n.lt(min)) ctx.addIssue({ code: 'custom', message: `Input should be greater than or equal to ${min}` })
      if (gt !== undefined && n.lte(gt)) ctx.addIssue({ code: 'custom', message: `Input should be greater than ${gt}` })
      if (max !== undefined && n.gt(max)) ctx.addIssue({ code: 'custom', message: `Input should be less than or equal to ${max}` })
    })
}

export const money = () => decimal({ dp: 2, min: 0 })
export const positiveMoney = () => decimal({ dp: 2, gt: 0 })
export const qty = () => decimal({ dp: 3, gt: 0 })
export const signedQty = () => decimal({ dp: 3, allowNegative: true })
export const rate = () => decimal({ dp: 4, maxDigits: 7, min: 0, max: 100 })

export const str = (min, max) => z.string().min(min).max(max)
export const email = () => z.string().min(3).max(255).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Invalid email')
export const id = () => z.number().int().positive()
export const timezone = () => z.string().refine(isValidTimezone, 'Unknown timezone')
export const opt = (schema) => schema.nullish()

/** Query-string helpers (all query values arrive as strings). */
export const qInt = (def, { min = 0, max } = {}) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return def
      if (!/^-?\d+$/.test(v)) {
        ctx.addIssue({ code: 'custom', message: 'Input should be a valid integer' })
        return z.NEVER
      }
      const n = Number(v)
      if (n < min || (max !== undefined && n > max)) {
        ctx.addIssue({ code: 'custom', message: `Input should be between ${min} and ${max ?? '∞'}` })
        return z.NEVER
      }
      return n
    })
export const qBool = (def) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? def : v === 'true' || v === '1'))
export const qDate = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Input should be a valid date (YYYY-MM-DD)').optional()
export const qId = () => qInt(undefined, { min: 1 })
export const qStr = (max = 200) => z.string().max(max).optional()

export const page = (defLimit = 50, maxLimit = 200) => ({
  limit: qInt(defLimit, { min: 1, max: maxLimit }),
  offset: qInt(0, { min: 0 }),
})

function toDetail(error, source) {
  return error.issues.map((i) => ({ loc: [source, ...i.path], msg: i.message, type: i.code }))
}

/** Express middleware: validates req[source] and stores the parsed value on req.valid[source]. */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const input = source === 'body' ? req.body ?? {} : req[source]
    const r = schema.safeParse(input)
    if (!r.success) throw new ValidationError(toDetail(r.error, source))
    req.valid = { ...(req.valid || {}), [source]: r.data }
    next()
  }
}

/** Validates a positive integer path parameter. */
export function intParam(name) {
  return (req, _res, next) => {
    const v = req.params[name]
    if (!/^\d+$/.test(v)) throw new ValidationError([{ loc: ['path', name], msg: 'Input should be a valid integer', type: 'int_parsing' }])
    req.params[name] = Number(v)
    next()
  }
}
