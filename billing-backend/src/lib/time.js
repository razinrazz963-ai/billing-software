// Timezone helpers without external deps (business-local day boundaries for filters and reports).

export function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

const dtfCache = new Map()
function partsFormatter(tz) {
  let f = dtfCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    dtfCache.set(tz, f)
  }
  return f
}

/** Offset (ms) of `tz` from UTC at instant `ts`. */
function tzOffset(ts, tz) {
  const p = Object.fromEntries(partsFormatter(tz).formatToParts(new Date(ts)).map((x) => [x.type, x.value]))
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return asUtc - (ts - (ts % 1000))
}

/** UTC instant of local midnight for 'YYYY-MM-DD' in tz. */
export function localMidnightUtc(isoDate, tz) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  let ts = guess - tzOffset(guess, tz)
  const off2 = tzOffset(ts, tz)
  ts = guess - off2
  return new Date(ts)
}

/** 'YYYY-MM-DD' of instant in tz. */
export function localDate(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(date)
}

export function addDays(isoDate, n) {
  const dt = new Date(isoDate + 'T00:00:00Z')
  dt.setUTCDate(dt.getUTCDate() + n)
  return dt.toISOString().slice(0, 10)
}

export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400_000)

export function weekday(isoDate) {
  return (new Date(isoDate + 'T00:00:00Z').getUTCDay() + 6) % 7 // Monday = 0
}
