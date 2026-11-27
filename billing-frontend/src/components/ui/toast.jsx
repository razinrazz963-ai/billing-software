import { create } from 'zustand'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

const useToasts = create((set) => ({
  items: [],
  push: (t) => {
    const id = Math.random().toString(36).slice(2)
    set((s) => ({ items: [...s.items.slice(-3), { id, ...t }] }))
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), t.duration || 3500)
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}))

export const toast = {
  success: (message) => useToasts.getState().push({ type: 'success', message }),
  error: (message) => useToasts.getState().push({ type: 'error', message, duration: 6000 }),
  info: (message) => useToasts.getState().push({ type: 'info', message }),
}

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info }
const COLOR = { success: 'text-emerald-600', error: 'text-rose-600', info: 'text-sky-600' }

export function Toaster() {
  const { items, dismiss } = useToasts()
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {items.map((t) => {
        const I = ICON[t.type]
        return (
          <div key={t.id} className="pointer-events-auto flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-lg">
            <I className={`mt-0.5 h-4 w-4 shrink-0 ${COLOR[t.type]}`} />
            <span className="flex-1 text-slate-700">{t.message}</span>
            <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
