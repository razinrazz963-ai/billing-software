import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { usePrint } from './print'
import Receipt from './Receipt'

const PAGE_CSS = {
  58: '@page { size: 58mm auto; margin: 0 }',
  80: '@page { size: 80mm auto; margin: 0 }',
  a4: '@page { size: A4; margin: 12mm }',
}

export default function PrintHost() {
  const { job, clear } = usePrint()

  useEffect(() => {
    if (!job) return
    const style = document.createElement('style')
    style.textContent = PAGE_CSS[job.paper] || PAGE_CSS[80]
    document.head.appendChild(style)
    const done = () => {
      style.remove()
      clear()
    }
    window.addEventListener('afterprint', done, { once: true })
    // wait for the receipt (and logo) to render before opening the print dialog
    const t = setTimeout(() => window.print(), 150)
    return () => {
      clearTimeout(t)
      window.removeEventListener('afterprint', done)
      style.remove()
    }
  }, [job?.ts]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!job) return null
  const root = document.getElementById('print-root')
  return root ? createPortal(<Receipt {...job} />, root) : null
}
