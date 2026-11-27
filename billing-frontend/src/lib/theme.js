// Accent palettes (Tailwind scales). Stored per device in localStorage.
export const ACCENTS = {
  emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#10b981', '#059669', '#047857', '#065f46'],
  teal: ['#f0fdfa', '#ccfbf1', '#99f6e4', '#14b8a6', '#0d9488', '#0f766e', '#115e59'],
  blue: ['#eff6ff', '#dbeafe', '#bfdbfe', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af'],
  indigo: ['#eef2ff', '#e0e7ff', '#c7d2fe', '#6366f1', '#4f46e5', '#4338ca', '#3730a3'],
  rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#f43f5e', '#e11d48', '#be123c', '#9f1239'],
  amber: ['#fffbeb', '#fef3c7', '#fde68a', '#f59e0b', '#d97706', '#b45309', '#92400e'],
}
const KEYS = ['50', '100', '200', '500', '600', '700', '800']
const STORAGE = 'ui.accent'

export function applyAccent(name) {
  const pal = ACCENTS[name] || ACCENTS.emerald
  KEYS.forEach((k, i) => document.documentElement.style.setProperty(`--brand-${k}`, pal[i]))
}

export function getAccent() {
  return localStorage.getItem(STORAGE) || 'emerald'
}

export function setAccent(name) {
  localStorage.setItem(STORAGE, name)
  applyAccent(name)
}
