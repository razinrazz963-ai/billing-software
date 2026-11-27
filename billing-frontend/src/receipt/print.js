import { create } from 'zustand'

export const PAPER_SIZES = [
  { value: '58', label: '58 mm thermal' },
  { value: '80', label: '80 mm thermal' },
  { value: 'a4', label: 'A4 invoice' },
]

export const getPaper = () => localStorage.getItem('ui.paper') || '80'
export const setPaper = (v) => localStorage.setItem('ui.paper', v)
export const getAutoPrint = () => localStorage.getItem('ui.autoprint') === '1'
export const setAutoPrint = (v) => localStorage.setItem('ui.autoprint', v ? '1' : '0')

/** Print job store. PrintHost renders the job into #print-root and calls window.print(). */
export const usePrint = create((set) => ({
  job: null,
  clear: () => set({ job: null }),
}))

/** @param {{invoice, settings, branch, customer?, cashierName?, paper?}} job */
export function printInvoice(job) {
  usePrint.setState({ job: { paper: getPaper(), ...job, ts: Date.now() } })
}
