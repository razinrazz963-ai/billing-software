// Money arrives from the API as decimal strings. Use these helpers for display only;
// authoritative totals always come from the backend.
const fmtCache = new Map()

export function money(value, currency = 'INR', decimals = 2) {
  if (value === null || value === undefined || value === '') return '—'
  const key = `${currency}:${decimals}`
  let f = fmtCache.get(key)
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    } catch {
      f = new Intl.NumberFormat(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    }
    fmtCache.set(key, f)
  }
  return f.format(Number(value))
}

export function num(value, max = 3) {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: max })
}

export function dateTime(iso, timeZone) {
  if (!iso) return '—'
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z')
  try {
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone })
  } catch {
    return d.toLocaleString()
  }
}

export function todayISO(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

export function addDays(isoDate, n) {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const label = (s) => (s ? String(s).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '')

export function uuid() {
  if (crypto?.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

// Exact decimal-string arithmetic for small UI helpers (e.g. change preview) — avoids float drift.
export function toMinor(value, decimals = 2) {
  const s = String(value ?? '0').trim()
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return 0n
  const neg = s.startsWith('-')
  const [i, f = ''] = s.replace('-', '').split('.')
  const frac = (f + '0'.repeat(decimals)).slice(0, decimals)
  const v = BigInt((i || '0') + frac)
  return neg ? -v : v
}

export function fromMinor(minor, decimals = 2) {
  const neg = minor < 0n
  let s = (neg ? -minor : minor).toString().padStart(decimals + 1, '0')
  const out = decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s
  return neg ? `-${out}` : out
}
