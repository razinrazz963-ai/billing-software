import axios from 'axios'

export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1'

const TOKENS = 'auth.tokens'

export const tokenStore = {
  get() {
    try {
      return JSON.parse(localStorage.getItem(TOKENS)) || null
    } catch {
      return null
    }
  },
  set(t) {
    localStorage.setItem(TOKENS, JSON.stringify({ access: t.access_token, refresh: t.refresh_token }))
  },
  clear() {
    localStorage.removeItem(TOKENS)
  },
}

export const api = axios.create({ baseURL: API_BASE, timeout: 20000 })

let onSessionExpired = () => {}
export const setSessionExpiredHandler = (fn) => (onSessionExpired = fn)

api.interceptors.request.use((config) => {
  const t = tokenStore.get()
  if (t?.access) config.headers.Authorization = `Bearer ${t.access}`
  return config
})

// Single-flight refresh: concurrent 401s wait for one refresh call.
let refreshing = null
async function refreshTokens() {
  const t = tokenStore.get()
  if (!t?.refresh) throw new Error('no refresh token')
  const { data } = await axios.post(`${API_BASE}/auth/refresh`, { refresh_token: t.refresh }, { timeout: 15000 })
  tokenStore.set(data)
  return data.access_token
}

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const { config, response } = error
    const isAuthCall = config?.url?.startsWith('/auth/login') || config?.url?.startsWith('/auth/refresh')
    if (response?.status === 401 && config && !config._retried && !isAuthCall && tokenStore.get()?.refresh) {
      config._retried = true
      try {
        refreshing = refreshing || refreshTokens().finally(() => (refreshing = null))
        const access = await refreshing
        config.headers.Authorization = `Bearer ${access}`
        return api(config)
      } catch {
        tokenStore.clear()
        onSessionExpired('Your session has expired. Please sign in again.')
      }
    } else if (response?.status === 401 && !isAuthCall) {
      tokenStore.clear()
      onSessionExpired('Your session has expired. Please sign in again.')
    } else if (response?.status === 403 && response.data?.detail?.code === 'business_inactive') {
      tokenStore.clear()
      onSessionExpired('This business has been deactivated. Contact your administrator.')
    }
    return Promise.reject(error)
  },
)

/** Human-readable message from any API error. */
export function errorMessage(err, fallback = 'Something went wrong') {
  if (!err) return fallback
  if (!err.response) return err.code === 'ECONNABORTED' ? 'Request timed out. Check your connection.' : 'Cannot reach the server. Check your connection.'
  const d = err.response.data?.detail
  if (typeof d === 'string') return d
  if (d?.message) return d.message
  if (Array.isArray(d) && d.length) {
    return d.map((x) => `${(x.loc || []).filter((p) => p !== 'body').join('.')}: ${x.msg}`).join('; ')
  }
  return fallback
}

export const errorCode = (err) => err?.response?.data?.detail?.code
