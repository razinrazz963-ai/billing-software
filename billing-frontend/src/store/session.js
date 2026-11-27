import { create } from 'zustand'
import { Auth, Biz, Registers } from '../api/endpoints'
import { tokenStore } from '../api/client'

const selKey = (userId) => `ui.sel.${userId}`
const readSel = (userId) => {
  try {
    return JSON.parse(localStorage.getItem(selKey(userId))) || {}
  } catch {
    return {}
  }
}

const listeners = new Set()
/** Register a callback that clears tenant-scoped state (cart, caches) on logout. */
export const onTenantReset = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const empty = {
  status: 'idle', // idle | loading | ready | anonymous
  user: null,
  settings: null,
  branches: [],
  counters: [],
  branchId: null,
  counterId: null,
  register: null, // open RegisterSession for the selected counter, or null
  expiredMessage: '',
}

export const useSession = create((set, get) => ({
  ...empty,

  async bootstrap() {
    if (!tokenStore.get()) return set({ ...empty, status: 'anonymous' })
    set({ status: 'loading' })
    try {
      const user = await Auth.me()
      if (user.role === 'super_admin') return set({ ...empty, user, status: 'ready' })
      const [settings, branches] = await Promise.all([Biz.settings(), Biz.branches()])
      const sel = readSel(user.id)
      const active = branches.filter((b) => b.is_active)
      const branchId =
        user.branch_id ?? (active.find((b) => b.id === sel.branchId)?.id || active[0]?.id || branches[0]?.id || null)
      set({ user, settings, branches, branchId, status: 'ready', expiredMessage: '' })
      await get().loadCounters(sel.counterId)
    } catch {
      // interceptor handles 401 -> expire; anything else: fall back to login
      if (!tokenStore.get()) return
      set({ ...empty, status: 'anonymous', expiredMessage: 'Could not load your account. Please sign in again.' })
      tokenStore.clear()
    }
  },

  async loadCounters(preferredCounterId) {
    const { branchId, user } = get()
    if (!branchId) return set({ counters: [], counterId: null, register: null })
    const counters = await Biz.counters(branchId).catch(() => [])
    const active = counters.filter((c) => c.is_active)
    const counterId = active.find((c) => c.id === preferredCounterId)?.id || active[0]?.id || null
    set({ counters, counterId })
    localStorage.setItem(selKey(user.id), JSON.stringify({ branchId, counterId }))
    await get().refreshRegister()
  },

  async selectBranch(branchId) {
    if (branchId === get().branchId) return
    listeners.forEach((fn) => fn('branch'))
    set({ branchId, register: null })
    await get().loadCounters(null)
  },

  async selectCounter(counterId) {
    const { user, branchId } = get()
    set({ counterId })
    localStorage.setItem(selKey(user.id), JSON.stringify({ branchId, counterId }))
    await get().refreshRegister()
  },

  async refreshRegister() {
    const { counterId, user } = get()
    if (!counterId || !user?.enabled_modules?.includes('register')) return set({ register: null })
    try {
      const page = await Registers.list({ counter_id: counterId, status: 'open', limit: 1 })
      set({ register: page.items[0] || null })
    } catch {
      set({ register: null })
    }
  },

  setSettings(settings) {
    set({ settings })
  },

  async refreshBranches() {
    const branches = await Biz.branches()
    set({ branches })
  },

  async logout(message = '') {
    const t = tokenStore.get()
    tokenStore.clear()
    listeners.forEach((fn) => fn('logout'))
    set({ ...empty, status: 'anonymous', expiredMessage: message })
    if (t?.refresh && !message) Auth.logout(t.refresh).catch(() => {})
  },
}))

// ---- access helpers ----
export const ROLE_LABEL = { super_admin: 'Platform Admin', owner: 'Owner', manager: 'Manager', cashier: 'Cashier' }

export function hasModule(user, module) {
  return !!user?.enabled_modules?.includes(module)
}

/** Owners/managers always; cashiers when the business allows it (settings.cashier_can_manage_catalog). */
export function canEditCatalog(user, settings) {
  if (!user) return false
  return user.role === 'owner' || user.role === 'manager' || (user.role === 'cashier' && !!settings?.cashier_can_manage_catalog)
}

export function allowed(user, { roles, module, catalog } = {}, settings) {
  if (!user) return false
  if (catalog && !canEditCatalog(user, settings)) return false
  if (roles && !roles.includes(user.role)) return false
  if (module && !hasModule(user, module)) return false
  return true
}
