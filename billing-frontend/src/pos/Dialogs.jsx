import { useEffect, useState } from 'react'
import { RotateCcw, Search, Trash2, UserPlus } from 'lucide-react'
import { Customers } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { dateTime, money } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { Button, Empty, ErrorBox, Field, Input, Modal, Spinner, cx } from '../components/ui'

// ---------- discount editor (shared by line + bill discount) ----------
function DiscountFields({ value, onChange, currency }) {
  return (
    <div className="flex gap-2">
      <div className="flex rounded-lg border border-slate-300 p-0.5">
        {[['percent', '%'], ['amount', currency || 'Amt']].map(([t, l]) => (
          <button type="button" key={t} onClick={() => onChange({ ...value, type: t })}
            className={cx('h-9 rounded-md px-3 text-sm font-medium', value.type === t ? 'bg-brand-600 text-white' : 'text-slate-600')}>
            {l}
          </button>
        ))}
      </div>
      <Input value={value.value} inputMode="decimal" placeholder="0" aria-label="Discount value"
        onChange={(e) => /^\d*(\.\d{0,4})?$/.test(e.target.value) && onChange({ ...value, value: e.target.value })}
        className="h-10 flex-1 text-right text-base tabular" data-autofocus />
    </div>
  )
}

const toDiscount = (d) => (d.value && Number(d.value) > 0 ? { type: d.type, value: d.value } : null)

export function BillDiscountDialog({ open, onClose, current, onApply, currency, limit }) {
  const [d, setD] = useState({ type: 'percent', value: '' })
  useEffect(() => {
    if (open) setD(current ? { ...current } : { type: 'percent', value: '' })
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = d.type === 'percent' && Number(d.value) > 100
  return (
    <Modal open={open} onClose={onClose} title="Bill discount" size="sm"
      footer={<>
        {current && <Button variant="dangerGhost" onClick={() => { onApply(null); onClose() }}>Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={bad} onClick={() => { onApply(toDiscount(d)); onClose() }}>Apply</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (!bad) { onApply(toDiscount(d)); onClose() } }} className="space-y-2">
        <DiscountFields value={d} onChange={setD} currency={currency} />
        {limit && <p className="text-xs text-slate-500">Your discount limit is {limit}% of the bill. The server checks it.</p>}
        {bad && <p className="text-xs text-rose-600">Percent cannot exceed 100.</p>}
      </form>
    </Modal>
  )
}

export function LineDialog({ item, onClose, onSave, onRemove, currency, canDiscount }) {
  const [qty, setQty] = useState('')
  const [d, setD] = useState({ type: 'percent', value: '' })
  useEffect(() => {
    if (item) {
      setQty(item.quantity)
      setD(item.discount ? { ...item.discount } : { type: 'percent', value: '' })
    }
  }, [item])
  if (!item) return null
  const save = () => {
    onSave(item.product.id, qty, canDiscount ? toDiscount(d) : item.discount)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={item.product.name} size="sm"
      footer={<>
        <Button variant="dangerGhost" icon={Trash2} onClick={() => { onRemove(item.product.id); onClose() }}>Remove</Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save}>Save</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); save() }} className="space-y-3">
        <Field label={`Quantity (${item.product.unit})`} hint={item.product.allow_fractional_qty ? 'Decimals allowed (e.g. 0.250)' : 'Whole units'}>
          <Input value={qty} inputMode="decimal" onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.target.select()} className="h-11 text-lg tabular" data-autofocus />
        </Field>
        {canDiscount && (
          <Field label="Item discount">
            <DiscountFields value={d} onChange={setD} currency={currency} />
          </Field>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

export function CustomerDialog({ open, onClose, onSelect }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 250)
  const [list, setList] = useState({ items: [], loading: false, error: '' })
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', email: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!open) return
    setCreating(false)
    setErr('')
  }, [open])

  useEffect(() => {
    if (!open || creating) return
    let off = false
    setList((s) => ({ ...s, loading: true }))
    Customers.list({ q: dq || undefined, limit: 20 })
      .then((p) => !off && setList({ items: p.items, loading: false, error: '' }))
      .catch((e) => !off && setList({ items: [], loading: false, error: errorMessage(e) }))
    return () => (off = true)
  }, [dq, open, creating])

  const create = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const body = { name: form.name.trim() }
      if (form.phone.trim()) body.phone = form.phone.trim()
      if (form.email.trim()) body.email = form.email.trim()
      onSelect(await Customers.create(body))
      onClose()
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={creating ? 'New customer' : 'Select customer'} size="md">
      {creating ? (
        <form onSubmit={create} className="space-y-3">
          <ErrorBox message={err} />
          <Field label="Name" required><Input required maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-autofocus /></Field>
          <Field label="Phone"><Input value={form.phone} inputMode="tel" maxLength={30} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={form.email} maxLength={255} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setCreating(false)}>Back</Button>
            <Button type="submit" variant="primary" loading={busy}>Save & select</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone or email" className="pl-9" data-autofocus />
            </div>
            <Button icon={UserPlus} onClick={() => { setForm({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' }); setCreating(true) }}>New</Button>
          </div>
          <ErrorBox message={list.error} />
          <div className="max-h-72 overflow-y-auto scroll-thin rounded-lg border border-slate-200">
            {list.loading && !list.items.length ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : !list.items.length ? (
              <Empty title="No customers found" />
            ) : (
              list.items.map((c) => (
                <button key={c.id} onClick={() => { onSelect(c); onClose() }} className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-slate-50">
                  <span className="text-sm font-medium text-slate-800">{c.name}</span>
                  <span className="text-xs text-slate-500">{c.phone || c.email || ''}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

export function HeldBillsDialog({ open, onClose, held, onResume, onDrop, currency, dp }) {
  return (
    <Modal open={open} onClose={onClose} title="Held bills (this device)" size="md">
      {!held.length ? (
        <Empty icon={RotateCcw} title="No held bills">Press F4 to hold the current bill.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {held.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-3 py-2.5">
              <button className="min-w-0 flex-1 text-left" onClick={() => { onResume(h.id); onClose() }}>
                <div className="truncate text-sm font-medium text-slate-800">{h.label}</div>
                <div className="text-xs text-slate-500">
                  {h.items.length} item{h.items.length === 1 ? '' : 's'} · est. {money(h.items.reduce((a, x) => a + Number(x.product.price) * Number(x.quantity), 0), currency, dp)} · {dateTime(h.heldAt)}
                </div>
              </button>
              <Button size="sm" variant="primary" onClick={() => { onResume(h.id); onClose() }}>Resume</Button>
              <button onClick={() => onDrop(h.id)} className="p-1.5 text-slate-400 hover:text-rose-600" aria-label="Discard held bill"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
