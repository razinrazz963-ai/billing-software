/*
 * DEVELOPMENT-ONLY in-memory data store.
 *
 * Implements the subset of the Prisma Client API used by the services, driven by the Prisma schema
 * metadata (DMMF): defaults, autoincrement ids, unique constraints, Decimal scale, relations.
 * All data is lost when the process stops. It is refused in production (see config/env.js).
 *
 * Concurrency: every top-level operation and every $transaction runs under one async mutex, so
 * transactions are serialized and atomic (snapshot + rollback on error).
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { Prisma } from '@prisma/client'

const { Decimal } = Prisma
const MODELS = Prisma.dmmf.datamodel.models
const byName = new Map(MODELS.map((m) => [m.name, m]))
const accessor = (name) => name[0].toLowerCase() + name.slice(1)

class UniqueViolation extends Error {
  constructor(model, fields) {
    super(`Unique constraint failed on ${model} (${fields.join(', ')})`)
    this.code = 'P2002'
    this.meta = { target: fields }
  }
}

// ---------- value conversion ----------
function toStored(field, v) {
  if (v === undefined) return undefined
  if (v === null) return null
  if (field.type === 'Decimal') {
    const scale = field.nativeType?.[1]?.[1]
    const d = new Decimal(v)
    return (scale !== undefined ? d.toDecimalPlaces(Number(scale), Decimal.ROUND_HALF_UP) : d).toFixed()
  }
  if (field.type === 'DateTime') return new Date(v)
  if (field.type === 'Json') return structuredClone(v)
  if (field.type === 'Int') return Number(v)
  return v
}

function toPublic(model, row) {
  const out = {}
  for (const f of model.fields) {
    if (f.kind !== 'scalar') continue
    const v = row[f.name]
    if (v === null || v === undefined) out[f.name] = v ?? null
    else if (f.type === 'Decimal') out[f.name] = new Decimal(v)
    else if (f.type === 'DateTime') out[f.name] = new Date(v)
    else if (f.type === 'Json') out[f.name] = structuredClone(v)
    else out[f.name] = v
  }
  return out
}

function defaultFor(f, store, model) {
  const d = f.default
  if (d === undefined) return f.isUpdatedAt ? new Date() : null
  if (typeof d === 'object' && d !== null && d.name === 'autoincrement') return ++store.seq[model.name]
  if (typeof d === 'object' && d !== null && d.name === 'now') return new Date()
  if (f.type === 'Json') return typeof d === 'string' ? JSON.parse(d) : structuredClone(d)
  return toStored(f, d)
}

// ---------- comparison helpers ----------
const norm = (v) => (v instanceof Decimal ? Number(v) : v instanceof Date ? v.getTime() : v)
function cmp(a, b) {
  if (a === b) return 0
  if (a === null || a === undefined) return -1
  if (b === null || b === undefined) return 1
  if (typeof a === 'string' && typeof b === 'string' && isNaN(Number(a))) return a.localeCompare(b)
  return norm(a) < norm(b) ? -1 : norm(a) > norm(b) ? 1 : 0
}
function scalarValue(field, raw) {
  if (raw === null || raw === undefined) return null
  if (field?.type === 'Decimal') return Number(raw)
  if (field?.type === 'DateTime') return new Date(raw).getTime()
  return raw
}
function cond(field, raw, c) {
  const v = scalarValue(field, raw)
  const val = (x) => scalarValue(field, x instanceof Decimal ? x.toFixed() : x)
  if (c === null || typeof c !== 'object' || c instanceof Date || c instanceof Decimal) return v === val(c)
  for (const [op, arg] of Object.entries(c)) {
    if (op === 'mode') continue
    if (op === 'equals' && v !== val(arg)) return false
    if (op === 'in' && !arg.map(val).includes(v)) return false
    if (op === 'notIn' && arg.map(val).includes(v)) return false
    if (op === 'not' && (arg !== null && typeof arg === 'object' ? cond(field, raw, arg) : v === val(arg))) return false
    if (op === 'gt' && !(v !== null && v > val(arg))) return false
    if (op === 'gte' && !(v !== null && v >= val(arg))) return false
    if (op === 'lt' && !(v !== null && v < val(arg))) return false
    if (op === 'lte' && !(v !== null && v <= val(arg))) return false
    if (op === 'contains') {
      if (v === null) return false
      const ins = c.mode === 'insensitive'
      if (!(ins ? String(v).toLowerCase().includes(String(arg).toLowerCase()) : String(v).includes(arg))) return false
    }
  }
  return true
}

export function createMemoryClient() {
  const store = { tables: {}, seq: {} }
  const reset = () => {
    for (const m of MODELS) {
      store.tables[m.name] = []
      store.seq[m.name] = 0
    }
  }
  reset()

  // ---------- mutex ----------
  let chain = Promise.resolve()
  const txContext = new AsyncLocalStorage()
  const lock = (fn) => {
    if (txContext.getStore()) return Promise.resolve().then(fn) // already inside the running transaction
    const run = chain.then(fn, fn)
    chain = run.catch(() => {})
    return run
  }

  // ---------- relations ----------
  function relationInfo(model, field) {
    const target = byName.get(field.type)
    if (field.relationFromFields?.length) {
      return { target, local: field.relationFromFields[0], remote: field.relationToFields[0], many: false }
    }
    const back = target.fields.find((f) => f.relationName === field.relationName && f.relationFromFields?.length)
    return { target, local: back.relationToFields[0], remote: back.relationFromFields[0], many: field.isList }
  }
  const related = (model, field, row) => {
    const { target, local, remote } = relationInfo(model, field)
    return store.tables[target.name].filter((r) => r[remote] === row[local])
  }

  function matches(model, row, where) {
    if (!where) return true
    for (const [k, c] of Object.entries(where)) {
      if (c === undefined) continue
      if (k === 'OR') { if (!c.some((w) => matches(model, row, w))) return false; continue }
      if (k === 'AND') { if (!(Array.isArray(c) ? c : [c]).every((w) => matches(model, row, w))) return false; continue }
      if (k === 'NOT') { if (matches(model, row, c)) return false; continue }
      const f = model.fields.find((x) => x.name === k)
      if (!f) throw new Error(`[memory] unknown field ${model.name}.${k}`)
      if (f.kind === 'object') {
        const rel = related(model, f, row)
        const info = relationInfo(model, f)
        if (info.many) {
          if (c.some && !rel.some((r) => matches(info.target, r, c.some))) return false
          if (c.every && !rel.every((r) => matches(info.target, r, c.every))) return false
          if (c.none && rel.some((r) => matches(info.target, r, c.none))) return false
        } else if (!rel[0] || !matches(info.target, rel[0], c.is ?? c)) return false
        continue
      }
      if (!cond(f, row[k], c)) return false
    }
    return true
  }

  function sortRows(model, rows, orderBy) {
    if (!orderBy) return rows
    const specs = Array.isArray(orderBy) ? orderBy : [orderBy]
    const keyOf = (row, spec) => {
      const [k, dir] = Object.entries(spec)[0]
      const f = model.fields.find((x) => x.name === k)
      if (f?.kind === 'object') {
        const rel = related(model, f, row)[0]
        const [k2, d2] = Object.entries(dir)[0]
        return [rel ? scalarValue(relationInfo(model, f).target.fields.find((x) => x.name === k2), rel[k2]) : null, d2]
      }
      return [scalarValue(f, row[k]), dir]
    }
    return [...rows].sort((a, b) => {
      for (const s of specs) {
        const [va, dir] = keyOf(a, s)
        const [vb] = keyOf(b, s)
        const r = cmp(va, vb)
        if (r) return dir === 'desc' ? -r : r
      }
      return 0
    })
  }

  function shape(model, row, { include, select } = {}) {
    const base = toPublic(model, row)
    if (select) {
      const out = {}
      for (const [k, v] of Object.entries(select)) if (v) out[k] = base[k]
      return out
    }
    if (include) {
      for (const [k, opt] of Object.entries(include)) {
        if (!opt) continue
        const f = model.fields.find((x) => x.name === k)
        const info = relationInfo(model, f)
        let rows = related(model, f, row)
        if (info.many) {
          if (opt.where) rows = rows.filter((r) => matches(info.target, r, opt.where))
          rows = sortRows(info.target, rows, opt.orderBy)
          base[k] = rows.map((r) => shape(info.target, r, typeof opt === 'object' ? opt : {}))
        } else base[k] = rows[0] ? shape(info.target, rows[0], typeof opt === 'object' ? opt : {}) : null
      }
    }
    return base
  }

  function checkUnique(model, row, selfId) {
    const sets = [
      ...model.fields.filter((f) => f.isUnique || f.isId).map((f) => [f.name]),
      ...model.uniqueFields,
    ]
    for (const fields of sets) {
      if (fields.some((k) => row[k] === null || row[k] === undefined)) continue
      const clash = store.tables[model.name].some((r) => r.id !== selfId && fields.every((k) => r[k] === row[k]))
      if (clash) throw new UniqueViolation(model.name, fields)
    }
  }

  function writeData(model, data, current) {
    const row = current ? { ...current } : {}
    for (const f of model.fields) {
      if (f.kind !== 'scalar') continue
      if (f.name in data) {
        let v = data[f.name]
        if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Decimal) && f.type !== 'Json') {
          if ('increment' in v) v = new Decimal(row[f.name] ?? 0).plus(v.increment).toFixed()
          else if ('set' in v) v = v.set
        }
        row[f.name] = toStored(f, v)
      } else if (!current) row[f.name] = defaultFor(f, store, model)
      else if (f.isUpdatedAt) row[f.name] = new Date()
    }
    return row
  }

  // single-record `where` (findUnique/update): unique fields
  const findOneRaw = (model, where) => store.tables[model.name].find((r) => matches(model, r, where))

  function delegate(model) {
    const t = () => store.tables[model.name]
    const notFound = () => {
      const e = new Error(`[memory] ${model.name} record not found`)
      e.code = 'P2025'
      return e
    }
    return {
      findUnique: async ({ where, include, select }) => {
        const r = findOneRaw(model, where)
        return r ? shape(model, r, { include, select }) : null
      },
      findFirst: async ({ where, include, select, orderBy } = {}) => {
        const r = sortRows(model, t().filter((x) => matches(model, x, where)), orderBy)[0]
        return r ? shape(model, r, { include, select }) : null
      },
      findMany: async ({ where, include, select, orderBy, take, skip = 0 } = {}) => {
        let rows = sortRows(model, t().filter((x) => matches(model, x, where)), orderBy ?? { id: 'asc' })
        rows = rows.slice(skip, take !== undefined ? skip + take : undefined)
        return rows.map((r) => shape(model, r, { include, select }))
      },
      count: async ({ where } = {}) => t().filter((x) => matches(model, x, where)).length,
      create: async ({ data, include, select }) => {
        const row = writeData(model, data)
        checkUnique(model, row, null)
        t().push(row)
        return shape(model, row, { include, select })
      },
      createMany: async ({ data }) => {
        for (const d of data) {
          const row = writeData(model, d)
          checkUnique(model, row, null)
          t().push(row)
        }
        return { count: data.length }
      },
      update: async ({ where, data, include, select }) => {
        const cur = findOneRaw(model, where)
        if (!cur) throw notFound()
        const row = writeData(model, data, cur)
        checkUnique(model, row, cur.id)
        t()[t().indexOf(cur)] = row
        return shape(model, row, { include, select })
      },
      updateMany: async ({ where, data }) => {
        let count = 0
        for (const cur of t().filter((x) => matches(model, x, where))) {
          const row = writeData(model, data, cur)
          checkUnique(model, row, cur.id)
          t()[t().indexOf(cur)] = row
          count++
        }
        return { count }
      },
      upsert: async ({ where, create, update }) => {
        const cur = findOneRaw(model, where)
        if (!cur) return delegate(model).create({ data: create })
        return delegate(model).update({ where: { id: cur.id }, data: update })
      },
      aggregate: async ({ where, _count, _sum }) => {
        const rows = t().filter((x) => matches(model, x, where))
        const out = {}
        if (_count) out._count = Object.fromEntries(Object.keys(_count).map((k) => [k, rows.length]))
        if (_sum) out._sum = Object.fromEntries(Object.keys(_sum).map((k) => [k, rows.length ? rows.reduce((a, r) => a.plus(r[k] ?? 0), new Decimal(0)) : null]))
        return out
      },
      groupBy: async ({ by, where, _sum, _count, orderBy, take }) => {
        const groups = new Map()
        for (const r of t().filter((x) => matches(model, x, where))) {
          const key = JSON.stringify(by.map((k) => r[k]))
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key).push(r)
        }
        let out = [...groups.values()].map((rows) => {
          const g = Object.fromEntries(by.map((k) => [k, toPublic(model, rows[0])[k]]))
          if (_sum) g._sum = Object.fromEntries(Object.keys(_sum).map((k) => [k, rows.reduce((a, r) => a.plus(r[k] ?? 0), new Decimal(0))]))
          if (_count) g._count = Object.fromEntries(Object.keys(_count).map((k) => [k, rows.length]))
          return g
        })
        if (orderBy) {
          const [agg, spec] = Object.entries(orderBy)[0]
          const [k, dir] = Object.entries(spec)[0]
          out.sort((a, b) => (dir === 'desc' ? -1 : 1) * cmp(Number(a[agg][k]), Number(b[agg][k])))
        }
        return take !== undefined ? out.slice(0, take) : out
      },
    }
  }

  function makeClient(inTx) {
    const client = { isMemory: true }
    for (const m of MODELS) {
      const d = delegate(m)
      client[accessor(m.name)] = Object.fromEntries(
        Object.entries(d).map(([k, fn]) => [k, inTx ? fn : (args) => lock(() => fn(args))]),
      )
    }
    client.$transaction = async (arg) => {
      if (Array.isArray(arg)) return Promise.all(arg)
      if (inTx) return arg(client)
      return lock(async () => {
        const snapshot = Object.fromEntries(Object.entries(store.tables).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]))
        const seq = { ...store.seq }
        try {
          return await txContext.run(true, () => arg(txClient))
        } catch (e) {
          store.tables = snapshot
          store.seq = seq
          throw e
        }
      })
    }
    client.$connect = async () => {}
    client.$disconnect = async () => {}
    client.$reset = () => lock(async () => reset())
    return client
  }
  const txClient = makeClient(true)
  return makeClient(false)
}
