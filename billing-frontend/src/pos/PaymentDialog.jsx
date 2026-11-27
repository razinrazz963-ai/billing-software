import { useEffect, useMemo, useRef, useState } from 'react'
import { Banknote, CheckCircle2, CreditCard, Plus, Printer, Smartphone, Trash2, Wallet } from 'lucide-react'
import { fromMinor, label, money, toMinor } from '../lib/format'
import { Button, cx, ErrorBox, Input, Modal } from '../components/ui'

const ICONS = { cash: Banknote, card: CreditCard, upi: Smartphone }

/** Quick cash amounts: exact plus the next round notes above the total. */
function quickCash(totalMinor, dp) {
  const unit = 10n ** BigInt(dp)
  const out = [totalMinor]
  for (const n of [10n, 20n, 50n, 100n, 500n, 1000n, 2000n]) {
    const step = n * unit
    const v = ((totalMinor + step - 1n) / step) * step
    if (v > totalMinor && !out.includes(v)) out.push(v)
    if (out.length >= 5) break
  }
  return out
}

export default function PaymentDialog({ open, total, currency, dp, methods, hasCustomer, onClose, onSubmit, result, onPrint, onNewBill, error, submitting }) {
  const totalMinor = toMinor(total)
  // rows: { method, amount, reference, auto }. After "Split", the last row has auto=true and
  // automatically takes whatever is left of the total, so split payments always tally.
  const [rows, setRows] = useState([])
  const [active, setActive] = useState(0)
  const amountRefs = useRef([])
  const m = (v) => money(v, currency, dp)

  useEffect(() => {
    if (open && !result) {
      setRows([{ method: methods.includes('cash') ? 'cash' : methods[0], amount: total, reference: '', auto: false }])
      setActive(0)
    }
  }, [open, total]) // eslint-disable-line react-hooks/exhaustive-deps

  const paidMinor = useMemo(() => rows.reduce((acc, r) => acc + toMinor(r.amount), 0n), [rows])
  const cashMinor = rows.filter((r) => r.method === 'cash').reduce((acc, r) => acc + toMinor(r.amount), 0n)
  const diff = paidMinor - totalMinor
  const change = diff > 0n ? diff : 0n
  const due = diff < 0n ? -diff : 0n
  const invalidOver = change > 0n && change >= cashMinor
  const canSubmit = !submitting && paidMinor > 0n && !invalidOver && (due === 0n || hasCustomer)

  /** Re-fill the auto (last) row with the remaining amount. */
  const balance = (rs) => {
    const last = rs.length - 1
    if (last < 1 || !rs[last].auto) return rs
    const others = rs.slice(0, last).reduce((acc, r) => acc + toMinor(r.amount), 0n)
    const rest = totalMinor - others
    return rs.map((r, j) => (j === last ? { ...r, amount: fromMinor(rest > 0n ? rest : 0n) } : r))
  }
  const focusAmount = (i) => setTimeout(() => amountRefs.current[i]?.select(), 0)

  const setAmount = (i, v) => {
    if (!/^\d*(\.\d{0,2})?$/.test(v)) return
    setRows((rs) => {
      const last = rs.length - 1
      const next = rs.map((r, j) => (j === i ? { ...r, amount: v, auto: i === last && last > 0 ? false : r.auto } : r))
      return i === last ? next : balance(next)
    })
  }
  const setMethod = (i, method) =>
    setRows((rs) =>
      rs.map((r, j) => {
        if (j !== i) return r
        // a single non-cash payment is exactly the total (it cannot be overpaid)
        if (rs.length === 1 && method !== 'cash') return { ...r, method, amount: total }
        return { ...r, method }
      }),
    )
  const pickMethod = (method) => {
    setMethod(active, method)
    focusAmount(active)
  }
  const split = () => {
    setRows((rs) => {
      const used = new Set(rs.map((r) => r.method))
      const method = methods.find((x) => !used.has(x)) || methods[0]
      const fixed = rs.map((r) => ({ ...r, auto: false }))
      return balance([...fixed, { method, amount: '0', reference: '', auto: true }])
    })
    // edit the first amount; the new last row fills itself with the rest
    setActive(0)
    focusAmount(0)
  }
  const removeRow = (i) => {
    setRows((rs) => {
      const next = rs.filter((_, j) => j !== i)
      if (next.length === 1) {
        const only = next[0]
        const keep = only.method === 'cash' && toMinor(only.amount) >= totalMinor
        return [{ ...only, auto: false, amount: keep ? only.amount : total }]
      }
      next[next.length - 1] = { ...next[next.length - 1], auto: true }
      return balance(next)
    })
    setActive(0)
  }
  const setReference = (i, v) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, reference: v } : x)))

  const submit = () => {
    if (!canSubmit) return
    onSubmit(
      rows
        .filter((r) => toMinor(r.amount) > 0n)
        .map((r) => ({ method: r.method, amount: fromMinor(toMinor(r.amount)), ...(r.reference.trim() ? { reference: r.reference.trim() } : {}) })),
    )
  }

  // ---------- success ----------
  if (result) {
    return (
      <Modal key="done" open={open} onClose={onNewBill} title="Payment complete" size="sm">
        <div className="space-y-4 text-center" onKeyDown={(e) => e.key === 'Enter' && onNewBill()}>
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <div>
            <div className="text-xs text-slate-500">Invoice</div>
            <div className="text-lg font-semibold text-slate-900">{result.invoice_number}</div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-left">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="text-xs text-slate-500">Total</div>
              <div className="text-lg font-semibold tabular">{m(result.grand_total)}</div>
            </div>
            <div className={cx('rounded-lg px-3 py-2', Number(result.change_due) > 0 ? 'bg-amber-50' : 'bg-slate-50')}>
              <div className="text-xs text-slate-500">{Number(result.balance_due) > 0 ? 'Balance due' : 'Change'}</div>
              <div className="text-lg font-semibold tabular">{m(Number(result.balance_due) > 0 ? result.balance_due : result.change_due)}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="lg" icon={Printer} className="flex-1 justify-center" onClick={onPrint}>Print</Button>
            <Button size="lg" variant="primary" className="flex-1 justify-center" onClick={onNewBill} data-autofocus>
              New bill <kbd className="border-white/30 bg-white/10 text-white">Enter</kbd>
            </Button>
          </div>
        </div>
      </Modal>
    )
  }

  // ---------- entry ----------
  const activeMethod = rows[active]?.method
  return (
    <Modal key="entry" open={open} onClose={submitting ? undefined : onClose} title="Payment" size="md">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="space-y-4"
      >
        <div className="flex items-baseline justify-between rounded-lg bg-slate-900 px-4 py-3 text-white">
          <span className="text-sm text-slate-300">Amount to pay</span>
          <span className="text-3xl font-bold tabular">{m(total)}</span>
        </div>

        <div>
          {rows.length > 1 && <div className="mb-1 text-xs text-slate-500">Method for payment {active + 1}</div>}
          <div className="grid grid-cols-3 gap-2">
            {methods.map((mt) => {
              const I = ICONS[mt] || Wallet
              const on = activeMethod === mt
              return (
                <button type="button" key={mt} onClick={() => pickMethod(mt)} disabled={submitting}
                  className={cx('flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm font-medium', on ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50')}>
                  <I className="h-5 w-5" /> {label(mt)}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} onClick={() => setActive(i)}
              className={cx('flex flex-wrap items-center gap-2 rounded-lg', rows.length > 1 && 'border p-2', rows.length > 1 && (active === i ? 'border-brand-500 bg-brand-50/40' : 'border-slate-200'))}>
              {rows.length > 1 && <span className="w-5 text-center text-xs font-semibold text-slate-400">{i + 1}</span>}
              <select value={r.method} onChange={(e) => setMethod(i, e.target.value)} onFocus={() => setActive(i)} disabled={submitting} aria-label={'Payment ' + (i + 1) + ' method'}
                className="h-11 w-32 rounded-lg border border-slate-300 bg-white px-2 text-sm">
                {methods.map((mt) => <option key={mt} value={mt}>{label(mt)}</option>)}
              </select>
              <div className="relative min-w-28 flex-1">
                <Input ref={(el) => (amountRefs.current[i] = el)} value={r.amount} inputMode="decimal" aria-label={'Payment ' + (i + 1) + ' amount'}
                  onChange={(e) => setAmount(i, e.target.value)}
                  onFocus={(e) => { setActive(i); e.target.select() }} disabled={submitting} className="h-11 text-right text-lg font-semibold tabular" />
                {r.auto && <span className="pointer-events-none absolute left-2 top-1 text-[10px] font-medium text-brand-700">REST</span>}
              </div>
              {r.method !== 'cash' && (
                <Input value={r.reference} placeholder="Ref / UTR (optional)" maxLength={100} onChange={(e) => setReference(i, e.target.value)}
                  onFocus={() => setActive(i)} disabled={submitting} className="h-11 w-40" />
              )}
              {rows.length > 1 && (
                <button type="button" onClick={(e) => { e.stopPropagation(); removeRow(i) }} className="p-2 text-slate-400 hover:text-rose-600" aria-label={'Remove payment ' + (i + 1)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {rows.length === 1 && rows[0].method === 'cash' && (
            <div className="flex flex-wrap gap-1.5">
              {quickCash(totalMinor, Math.min(dp, 2)).map((v) => (
                <button type="button" key={String(v)} onClick={() => setAmount(0, fromMinor(v))}
                  className="h-9 rounded-md border border-slate-300 px-3 text-sm tabular hover:bg-slate-50">
                  {v === totalMinor ? 'Exact' : m(fromMinor(v))}
                </button>
              ))}
            </div>
          )}
          {methods.length > 1 && rows.length < 4 && (
            <Button size="sm" variant="ghost" icon={Plus} onClick={split} disabled={submitting}>
              {rows.length === 1 ? 'Split payment' : 'Add another payment'}
            </Button>
          )}
          {rows.length > 1 && <p className="text-xs text-slate-500">Type the first amount; the last payment (REST) fills in the remainder automatically.</p>}
        </div>

        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <div className="text-xs text-slate-500">Received</div>
            <div className="text-lg font-semibold tabular">{m(fromMinor(paidMinor))}</div>
          </div>
          <div className={cx('rounded-lg px-3 py-2', due > 0n ? 'bg-rose-50' : change > 0n ? 'bg-amber-50' : 'bg-emerald-50')}>
            <div className="text-xs text-slate-500">{due > 0n ? 'Still due' : 'Change to return'}</div>
            <div className="text-lg font-semibold tabular">{m(fromMinor(due > 0n ? due : change))}</div>
          </div>
        </div>
        {invalidOver && <ErrorBox message="Only cash can be overpaid. Reduce the card/UPI amount." />}
        {due > 0n && !invalidOver && (
          <p className="text-xs text-slate-500">
            {hasCustomer
              ? "The remaining amount will be saved as credit on the customer's account."
              : 'Collect the full amount to complete. (To let a customer pay later, add the customer to the bill first.)'}
          </p>
        )}
        <ErrorBox message={error} />

        <Button type="submit" variant="primary" size="lg" loading={submitting} disabled={!canSubmit} className="h-14 w-full justify-center text-lg">
          {submitting ? 'Recording payment…' : due > 0n && hasCustomer ? 'Complete (pay rest later)' : 'Complete payment'}
        </Button>
      </form>
    </Modal>
  )
}
