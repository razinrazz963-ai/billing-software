import { useEffect, useRef, useState } from 'react'
import { Billing, Catalog, Inventory, Reports } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { addDays, todayISO } from '../lib/format'
import { cartPayload } from '../store/cart'
import { hasModule } from '../store/session'

const MAX_PRODUCTS = 2000

/** Catalog, categories, stock and best sellers for the POS (cached per business/branch). */
export function useCatalog(user, branchId, settings) {
  const [state, setState] = useState({ products: [], total: 0, categories: [], stock: null, top: [], loading: true, error: '' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!branchId) return
    let cancelled = false
    ;(async () => {
      setState((s) => ({ ...s, loading: true, error: '' }))
      try {
        const products = []
        let total = 0
        for (let offset = 0; offset < MAX_PRODUCTS; offset += 500) {
          const page = await Catalog.products({ limit: 500, offset })
          products.push(...page.items)
          total = page.total
          if (products.length >= total) break
        }
        const categories = await Catalog.categories()
        let stock = null
        if (hasModule(user, 'inventory')) {
          stock = new Map()
          for (let offset = 0; offset < MAX_PRODUCTS; offset += 500) {
            const page = await Inventory.stock({ branch_id: branchId, limit: 500, offset })
            page.items.forEach((x) => stock.set(x.product_id, x.quantity))
            if (offset + 500 >= page.total) break
          }
        }
        let top = []
        if (['owner', 'manager'].includes(user.role) && hasModule(user, 'reports')) {
          const today = todayISO(settings?.timezone)
          top = await Reports.topProducts({ date_from: addDays(today, -29), date_to: today, branch_id: branchId, limit: 12 }).catch(() => [])
        }
        if (!cancelled) setState({ products, total, categories, stock, top, loading: false, error: '' })
      } catch (e) {
        if (!cancelled) setState((s) => ({ ...s, loading: false, error: errorMessage(e) }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user?.business_id, branchId, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Reflect a completed sale in the local stock map (server already deducted it). */
  const applySale = (invoice) =>
    setState((s) => {
      if (!s.stock) return s
      const stock = new Map(s.stock)
      for (const it of invoice.items) {
        if (it.product_id == null || !stock.has(it.product_id)) continue
        const next = (Number(stock.get(it.product_id)) * 1000 - Number(it.quantity) * 1000) / 1000
        stock.set(it.product_id, String(next))
      }
      return { ...s, stock }
    })

  return { ...state, applySale, reload: () => setTick((t) => t + 1) }
}

/**
 * Debounced server-side quote for the current cart. Totals shown to the cashier always come from here.
 * `stale` is true while the displayed quote does not match the current cart.
 */
export function useQuote(cart, branchId) {
  const [state, setState] = useState({ quote: null, error: '', errorCode: '', loading: false, forKey: null })
  const ctrl = useRef(null)
  const key = cart.idemKey

  useEffect(() => {
    if (!cart.items.length) {
      ctrl.current?.abort()
      setState({ quote: null, error: '', errorCode: '', loading: false, forKey: key })
      return
    }
    setState((s) => ({ ...s, loading: true }))
    const t = setTimeout(async () => {
      ctrl.current?.abort()
      const c = new AbortController()
      ctrl.current = c
      try {
        const quote = await Billing.quote({ branch_id: branchId, ...cartPayload(cart) }, { signal: c.signal })
        if (!c.signal.aborted) setState({ quote, error: '', errorCode: '', loading: false, forKey: key })
      } catch (e) {
        if (c.signal.aborted || e.code === 'ERR_CANCELED') return
        setState({ quote: null, error: errorMessage(e), errorCode: e.response?.data?.detail?.code || '', loading: false, forKey: key })
      }
    }, 200)
    return () => clearTimeout(t)
  }, [key, branchId]) // eslint-disable-line react-hooks/exhaustive-deps

  return { ...state, stale: state.loading || state.forKey !== key }
}
