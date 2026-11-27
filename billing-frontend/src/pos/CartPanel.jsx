import { memo, useState } from 'react'
import { AlertTriangle, Loader2, Minus, PauseCircle, Percent, Plus, ReceiptText, RotateCcw, Trash2, UserPlus, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { fromMinor, money, num, toMinor } from '../lib/format'
import { Button, cx, Empty } from '../components/ui'
import { useCart } from '../store/cart'

const QtyInput = memo(function QtyInput({ value, fractional, onCommit }) {
  const [draft, setDraft] = useState(null)
  return (
    <input
      value={draft ?? value}
      inputMode={fractional ? 'decimal' : 'numeric'}
      aria-label="Quantity"
      onFocus={(e) => {
        setDraft(value)
        setTimeout(() => e.target.select(), 0)
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft)
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setDraft(null)
          e.stopPropagation()
          e.currentTarget.blur()
        }
      }}
      className="h-9 w-14 rounded-md border border-slate-300 text-center text-sm font-medium tabular focus:border-brand-600 focus:outline-none"
    />
  )
})

const Line = memo(function Line({ item, qline, currency, dp, onEdit }) {
  const step = useCart((s) => s.step)
  const setQty = useCart((s) => s.setQty)
  const remove = useCart((s) => s.remove)
  const p = item.product
  return (
    <li className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
      <button className="min-w-0 flex-1 text-left" onClick={() => onEdit(item)} title="Edit quantity or discount">
        <div className="truncate text-sm font-medium text-slate-800">{p.name}</div>
        <div className="flex flex-wrap gap-x-2 text-[11px] text-slate-500">
          <span className="tabular">{money(qline?.unit_price ?? p.price, currency, dp)} / {p.unit}</span>
          {item.discount && (
            <span className="text-brand-700">
              −{item.discount.type === 'percent' ? `${num(item.discount.value, 2)}%` : money(item.discount.value, currency, dp)}
            </span>
          )}
        </div>
      </button>
      <div className="flex items-center gap-1">
        <button onClick={() => step(p.id, -1)} className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50" aria-label="Decrease">
          <Minus className="h-4 w-4" />
        </button>
        <QtyInput value={item.quantity} fractional={p.allow_fractional_qty} onCommit={(v) => setQty(p.id, v)} />
        <button onClick={() => step(p.id, 1)} className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50" aria-label="Increase">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="w-20 text-right text-sm font-semibold tabular text-slate-900">
        {qline ? money(qline.line_total, currency, dp) : <span className="text-slate-300">—</span>}
      </div>
      <button onClick={() => remove(p.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${p.name}`}>
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  )
})

export default function CartPanel({ cart, quote, settings, registerBlocked, actions }) {
  const currency = settings?.currency
  const dp = settings?.currency_decimals ?? 2
  const m = (v) => money(v, currency, dp)
  const q = quote.quote
  const qByProduct = new Map((q?.lines || []).map((l) => [l.product_id, l]))

  const taxGroups = {}
  for (const l of q?.lines || []) {
    if (Number(l.tax_rate) === 0) continue
    const k = num(l.tax_rate, 2)
    taxGroups[k] = (taxGroups[k] || 0n) + toMinor(l.tax_amount)
  }

  const canPay = cart.items.length > 0 && q && !quote.stale && !quote.error && !registerBlocked
  const itemCount = cart.items.length

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <ReceiptText className="h-4 w-4 text-slate-400" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-900">Current bill</div>
          <div className="text-[11px] text-slate-400">Invoice no. assigned on payment · {itemCount} item{itemCount === 1 ? '' : 's'}</div>
        </div>
        <Button size="sm" variant="ghost" icon={RotateCcw} onClick={actions.resume} title="Resume held bill (F6)">
          Held {cart.held.length > 0 && <span className="rounded bg-brand-100 px-1 text-brand-800">{cart.held.length}</span>}
        </Button>
      </div>

      <div className="border-b border-slate-100 px-3 py-2">
        {cart.customer ? (
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-medium text-slate-800">{cart.customer.name}</span>
              {cart.customer.phone && <span className="ml-2 text-xs text-slate-500">{cart.customer.phone}</span>}
            </div>
            <button onClick={() => actions.setCustomer(null)} className="text-slate-400 hover:text-slate-600" aria-label="Remove customer">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : actions.customer ? (
          <button onClick={actions.customer} className="flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-sm text-slate-500 hover:border-brand-500 hover:text-brand-700">
            <UserPlus className="h-4 w-4" /> Add customer <kbd className="ml-auto">F3</kbd>
          </button>
        ) : null}
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto scroll-thin">
        {!cart.items.length ? (
          <Empty icon={ReceiptText} title="No items yet">Scan a barcode or tap a product to start.</Empty>
        ) : (
          cart.items.map((it) => (
            <Line key={it.product.id} item={it} qline={qByProduct.get(it.product.id)} currency={currency} dp={dp} onEdit={actions.editLine} />
          ))
        )}
      </ul>

      <div className="border-t border-slate-200 bg-slate-50/60 px-3 py-2 text-sm">
        {quote.error && (
          <div className="mb-2 flex items-start gap-2 rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-700">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {quote.error}
          </div>
        )}
        {registerBlocked && (
          <div className="mb-2 flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Register is closed for this counter.
            <Link to="/register" className="ml-auto font-medium underline">Open register</Link>
          </div>
        )}
        <div className="space-y-0.5 tabular">
          <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{q ? m(q.gross_total) : '—'}</span></div>
          {q && Number(q.discount_total) > 0 && (
            <div className="flex justify-between text-brand-700"><span>Discount</span><span>−{m(q.discount_total)}</span></div>
          )}
          {Object.entries(taxGroups).map(([rate, minor]) => (
            <div key={rate} className="flex justify-between text-slate-500">
              <span>{q.tax_label} {rate}%{q.prices_include_tax ? ' (incl.)' : ''}</span>
              <span>{m(fromMinor(minor))}</span>
            </div>
          ))}
          {q && Number(q.round_off) !== 0 && <div className="flex justify-between text-slate-500"><span>Round off</span><span>{m(q.round_off)}</span></div>}
        </div>
        <div className="mt-1.5 flex items-baseline justify-between border-t border-slate-200 pt-1.5">
          <span className="text-sm font-semibold text-slate-700">Total</span>
          <span className="flex items-center gap-2 text-2xl font-bold text-slate-900 tabular">
            {quote.stale && cart.items.length > 0 && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            {q ? m(q.grand_total) : m(0)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 border-t border-slate-200 p-2">
        <Button size="sm" className="h-10 flex-col justify-center gap-0 text-[11px]" disabled={!cart.items.length} onClick={actions.hold}>
          <PauseCircle className="h-4 w-4" /> Hold <span className="text-[9px] text-slate-400">F4</span>
        </Button>
        <Button size="sm" className="h-10 flex-col justify-center gap-0 text-[11px]" disabled={!cart.items.length || !actions.discount} onClick={actions.discount}>
          <Percent className="h-4 w-4" /> Discount <span className="text-[9px] text-slate-400">F7</span>
        </Button>
        <Button size="sm" className="col-span-2 h-10 justify-center text-xs" variant="dangerGhost" disabled={!cart.items.length && !cart.customer} onClick={actions.clear}>
          <Trash2 className="h-4 w-4" /> Clear bill
        </Button>
      </div>
      <div className="px-2 pb-2">
        <button
          onClick={actions.pay}
          disabled={!canPay}
          className={cx(
            'flex h-16 w-full items-center justify-between rounded-xl px-5 text-white transition-colors',
            canPay ? 'bg-brand-600 hover:bg-brand-700' : 'cursor-not-allowed bg-slate-300',
          )}
        >
          <span className="text-lg font-semibold">Pay <kbd className="ml-1 border-white/30 bg-white/10 text-white">F8</kbd></span>
          <span className="text-2xl font-bold tabular">{q ? m(q.grand_total) : m(0)}</span>
        </button>
      </div>
    </div>
  )
}
