import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../api/client'

export function useDebounced(value, delay = 250) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

/** Run an async loader with loading/error state. Re-runs when deps change; stale responses are ignored. */
export function useAsync(fn, deps = [], { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: enabled, error: '' })
  const seq = useRef(0)
  const run = useCallback(async () => {
    if (!enabled) return
    const id = ++seq.current
    setState((s) => ({ ...s, loading: true, error: '' }))
    try {
      const data = await fn()
      if (id === seq.current) setState({ data, loading: false, error: '' })
    } catch (e) {
      if (id === seq.current) setState((s) => ({ ...s, loading: false, error: errorMessage(e) }))
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    run()
  }, [run])
  return { ...state, reload: run, setData: (data) => setState((s) => ({ ...s, data })) }
}

/** True when keyboard focus is inside an editable control. */
export function isTyping(target) {
  const el = target || document.activeElement
  if (!el) return false
  const tag = el.tagName
  return el.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'radio', 'button'].includes(el.type))
}

/**
 * Global function-key shortcuts. F-keys always work (they don't type text) and their browser
 * defaults (F3 find, F6 address bar, F7 caret browsing…) are suppressed while the handler is mounted.
 * Other keys are skipped while the user is typing.
 */
export function useHotkeys(map, enabled = true) {
  const ref = useRef(map)
  ref.current = map
  useEffect(() => {
    if (!enabled) return
    const onKey = (e) => {
      const isFKey = /^F\d{1,2}$/.test(e.key)
      const fn = ref.current[e.key]
      if (document.querySelector('[role=dialog]')) {
        if (isFKey && fn) e.preventDefault()
        return
      }
      if (!fn) return
      if (!isFKey && isTyping(e.target)) return
      e.preventDefault()
      fn(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
