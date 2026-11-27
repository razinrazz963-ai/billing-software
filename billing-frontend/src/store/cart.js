import { create } from 'zustand'
import { uuid } from '../lib/format'
import { onTenantReset } from './session'

/*
 * POS cart. Only product ids, quantities and discounts are sent to the backend;
 * all prices and totals come from /billing/quote and /billing/checkout.
 * Draft cart and held bills are kept in localStorage, scoped to business + branch (+ user for the draft).
 */

const draftKey = (s) => `pos.draft.${s.businessId}.${s.branchId}.${s.userId}`
const heldKey = (s) => `pos.held.${s.businessId}.${s.branchId}`
const recentKey = (s) => `pos.recent.${s.businessId}`

const read = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback
  } catch {
    return fallback
  }
}

const blank = () => ({ items: [], invoiceDiscount: null, customer: null, notes: '', idemKey: uuid() })

const snap = (p) => ({
  id: p.id, name: p.name, sku: p.sku, price: p.price, unit: p.unit, tax_rate: p.tax_rate,
  allow_fractional_qty: p.allow_fractional_qty, track_inventory: p.track_inventory, barcode: p.barcode,
})

export function cleanQty(value, fractional) {
  let s = String(value ?? '').trim()
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return null
  let n = Number(s)
  if (!(n > 0)) return null
  if (!fractional) n = Math.round(n)
  if (n <= 0) return null
  return fractional ? String(Math.round(n * 1000) / 1000) : String(n)
}

export const useCart = create((set, get) => ({
  scope: null,
  ...blank(),
  held: [],
  recent: [],

  setScope(scope) {
    const cur = get().scope
    if (cur && draftKey(cur) === draftKey(scope)) return
    const draft = read(draftKey(scope), null)
    set({ scope, ...(draft ? { ...blank(), ...draft } : blank()), held: read(heldKey(scope), []), recent: read(recentKey(scope), []) })
  },

  // Any change to the cart contents invalidates the pending idempotency key.
  _mutate(patch) {
    set({ ...patch, idemKey: uuid() })
  },

  add(product, qty = '1') {
    const items = [...get().items]
    const i = items.findIndex((x) => x.product.id === product.id)
    if (i >= 0) {
      const q = cleanQty(Number(items[i].quantity) + Number(qty), product.allow_fractional_qty)
      items[i] = { ...items[i], quantity: q || items[i].quantity }
      const [line] = items.splice(i, 1)
      items.unshift(line)
    } else {
      items.unshift({ product: snap(product), quantity: cleanQty(qty, product.allow_fractional_qty) || '1', discount: null })
    }
    const recent = [snap(product), ...get().recent.filter((p) => p.id !== product.id)].slice(0, 12)
    if (get().scope) localStorage.setItem(recentKey(get().scope), JSON.stringify(recent))
    get()._mutate({ items, recent })
  },

  setQty(productId, value) {
    const items = get().items.map((x) => {
      if (x.product.id !== productId) return x
      const q = cleanQty(value, x.product.allow_fractional_qty)
      return q ? { ...x, quantity: q } : x
    })
    get()._mutate({ items })
  },

  step(productId, delta) {
    const items = get()
      .items.map((x) => {
        if (x.product.id !== productId) return x
        const n = Math.round((Number(x.quantity) + delta) * 1000) / 1000
        return n > 0 ? { ...x, quantity: String(n) } : null
      })
      .filter(Boolean)
    get()._mutate({ items })
  },

  remove(productId) {
    get()._mutate({ items: get().items.filter((x) => x.product.id !== productId) })
  },

  setLineDiscount(productId, discount) {
    get()._mutate({ items: get().items.map((x) => (x.product.id === productId ? { ...x, discount } : x)) })
  },

  setInvoiceDiscount(invoiceDiscount) {
    get()._mutate({ invoiceDiscount })
  },

  setCustomer(customer) {
    get()._mutate({ customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone } : null })
  },

  setNotes(notes) {
    get()._mutate({ notes })
  },

  newBill() {
    set(blank())
  },

  hold(label) {
    const s = get()
    if (!s.items.length) return false
    const entry = {
      id: uuid(), label: label || s.customer?.name || `Bill ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      heldAt: new Date().toISOString(), items: s.items, invoiceDiscount: s.invoiceDiscount, customer: s.customer, notes: s.notes,
    }
    const held = [entry, ...s.held].slice(0, 30)
    localStorage.setItem(heldKey(s.scope), JSON.stringify(held))
    set({ held, ...blank() })
    return true
  },

  resume(id) {
    const s = get()
    const entry = s.held.find((h) => h.id === id)
    if (!entry) return
    let held = s.held.filter((h) => h.id !== id)
    // park the current bill instead of losing it
    if (s.items.length) {
      held = [{ id: uuid(), label: s.customer?.name || 'Parked bill', heldAt: new Date().toISOString(), items: s.items,
        invoiceDiscount: s.invoiceDiscount, customer: s.customer, notes: s.notes }, ...held]
    }
    localStorage.setItem(heldKey(s.scope), JSON.stringify(held))
    set({ held, ...blank(), items: entry.items, invoiceDiscount: entry.invoiceDiscount, customer: entry.customer, notes: entry.notes || '' })
  },

  dropHeld(id) {
    const held = get().held.filter((h) => h.id !== id)
    localStorage.setItem(heldKey(get().scope), JSON.stringify(held))
    set({ held })
  },
}))

// Persist the draft cart for crash/refresh recovery.
useCart.subscribe((s, prev) => {
  if (!s.scope) return
  if (s.items === prev.items && s.invoiceDiscount === prev.invoiceDiscount && s.customer === prev.customer && s.notes === prev.notes && s.idemKey === prev.idemKey) return
  const k = draftKey(s.scope)
  if (!s.items.length && !s.customer) localStorage.removeItem(k)
  else localStorage.setItem(k, JSON.stringify({ items: s.items, invoiceDiscount: s.invoiceDiscount, customer: s.customer, notes: s.notes, idemKey: s.idemKey }))
})

onTenantReset((reason) => {
  const s = useCart.getState()
  if (reason === 'logout' && s.scope) localStorage.removeItem(draftKey(s.scope))
  useCart.setState({ scope: null, ...blank(), held: [], recent: [] })
})

export function cartPayload(s) {
  const body = {
    items: s.items.map((x) => ({ product_id: x.product.id, quantity: x.quantity, ...(x.discount ? { discount: x.discount } : {}) })),
  }
  if (s.invoiceDiscount) body.invoice_discount = s.invoiceDiscount
  return body
}
