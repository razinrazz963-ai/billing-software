// Decimal helpers. All financial math uses Prisma.Decimal (decimal.js) — never JS floats.
import { Prisma } from '@prisma/client'

export const Decimal = Prisma.Decimal
export const D = (v) => new Decimal(v ?? 0)
export const ZERO = D(0)
export const HUNDRED = D(100)

export const roundMoney = (v, dp = 2) => D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP)
export const sum = (list) => list.reduce((a, b) => a.plus(b), ZERO)
export const min = (a, b) => (D(a).lt(b) ? D(a) : D(b))
export const isWhole = (v) => D(v).isInteger()

/** Fixed-scale string for API output (e.g. money 2dp, qty 3dp, rate 4dp). null stays null. */
export const fix = (v, dp) => (v === null || v === undefined ? null : D(v).toFixed(dp))
export const m2 = (v) => fix(v, 2)
export const q3 = (v) => fix(v, 3)
export const r4 = (v) => fix(v, 4)

/** Plain string without trailing zeros, for messages. */
export const plain = (v) => {
  const s = D(v).toFixed()
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}
