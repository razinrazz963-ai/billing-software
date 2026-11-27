import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { History, LayoutGrid, List, PackagePlus, ScanBarcode, Search, Star } from 'lucide-react'
import { Catalog } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { money, num } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { cx, Empty, ErrorBox, Loading } from '../components/ui'
import { toast } from '../components/ui/toast'

const ProductTile = memo(function ProductTile({ p, stock, active, onPick, list, currency, dp }) {
  const tracked = p.track_inventory && stock !== undefined
  const qty = tracked ? Number(stock ?? 0) : null
  const out = tracked && qty <= 0
  return (
    <button
      type="button"
      onClick={() => onPick(p)}
      className={cx(
        'group rounded-lg border bg-white text-left transition-colors hover:border-brand-500 hover:bg-brand-50/40 focus-visible:outline-2 focus-visible:outline-brand-600',
        active ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200',
        list ? 'flex items-center gap-3 px-3 py-2' : 'flex min-h-[88px] flex-col justify-between p-3',
      )}
    >
      <div className={cx('min-w-0', list && 'flex-1')}>
        <div className="line-clamp-2 text-sm font-medium leading-snug text-slate-800">{p.name}</div>
        <div className="truncate text-[11px] text-slate-400">{p.sku}</div>
      </div>
      <div className={cx('flex items-end justify-between gap-2', list ? 'shrink-0' : 'mt-2')}>
        <span className="text-sm font-semibold text-slate-900 tabular">{money(p.price, currency, dp)}</span>
        {tracked && (
          <span className={cx('text-[11px] tabular', out ? 'font-medium text-rose-600' : qty <= 5 ? 'text-amber-600' : 'text-slate-400')}>
            {out ? 'Out' : `${num(qty)} ${p.unit}`}
          </span>
        )}
      </div>
    </button>
  )
})

/** Left POS panel: search/scan, categories, product grid/list. Exposes focus() via ref. */
const ProductPanel = forwardRef(function ProductPanel({ catalog, recent, onAdd, settings, onNewProduct }, ref) {
  const inputRef = useRef(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [view, setView] = useState(() => localStorage.getItem('pos.view') || 'grid')
  const [active, setActive] = useState(0)
  const [remote, setRemote] = useState(null)
  const dq = useDebounced(q.trim(), 200)
  const currency = settings?.currency
  const dp = settings?.currency_decimals ?? 2

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }))
  useEffect(() => inputRef.current?.focus(), [])

  const partial = catalog.total > catalog.products.length
  // Large catalogs: fall back to server-side search for products not loaded locally.
  useEffect(() => {
    if (!partial || dq.length < 2) return setRemote(null)
    let off = false
    Catalog.products({ q: dq, limit: 50 }).then((p) => !off && setRemote(p.items)).catch(() => {})
    return () => (off = true)
  }, [dq, partial])

  const top = useMemo(() => {
    const byId = new Map(catalog.products.map((p) => [p.id, p]))
    return catalog.top.map((t) => byId.get(t.product_id)).filter(Boolean)
  }, [catalog.products, catalog.top])

  const list = useMemo(() => {
    let items = catalog.products
    if (cat === 'recent') items = recent
    else if (cat === 'top') items = top
    else if (cat !== 'all') items = items.filter((p) => p.category_id === Number(cat))
    if (dq) {
      const s = dq.toLowerCase()
      items = (remote || items).filter(
        (p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || p.barcode === dq,
      )
    }
    return items.slice(0, 300)
  }, [catalog.products, cat, dq, recent, top, remote])

  useEffect(() => setActive(0), [dq, cat])

  const pick = (p) => {
    onAdd(p)
    setQ('')
    inputRef.current?.focus()
  }

  // Enter: exact barcode/SKU (scanner) first, else highlighted result.
  const onEnter = async () => {
    const code = q.trim()
    if (!code) return
    const local = catalog.products.find((p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase())
    if (local) return pick(local)
    if (list[active] && (list.length === 1 || active > 0)) return pick(list[active])
    try {
      pick(await Catalog.lookup(code))
    } catch (e) {
      if (list[active]) return pick(list[active])
      if (e.response?.status === 404 && onNewProduct) onNewProduct(code)
      else toast.error(e.response?.status === 404 ? `No product found for "${code}"` : errorMessage(e))
      setQ('')
    }
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      onEnter()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, list.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Escape' && q) {
      e.stopPropagation()
      setQ('')
    }
  }

  const setV = (v) => {
    localStorage.setItem('pos.view', v)
    setView(v)
  }

  const chips = [
    { key: 'all', label: 'All' },
    recent.length ? { key: 'recent', label: 'Recent', icon: History } : null,
    top.length ? { key: 'top', label: 'Best sellers', icon: Star } : null,
    ...catalog.categories.map((c) => ({ key: String(c.id), label: c.name })),
  ].filter(Boolean)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-slate-200 bg-white p-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search name or SKU, or scan barcode"
              aria-label="Search products or scan barcode"
              className="h-12 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-20 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="pointer-events-none absolute right-3 top-3.5 flex items-center gap-1 text-slate-400">
              <ScanBarcode className="h-5 w-5" /> <kbd>F2</kbd>
            </span>
          </div>
          {onNewProduct && (
            <button type="button" onClick={() => onNewProduct('')} title="Add a new product"
              className="flex h-12 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:border-brand-500 hover:text-brand-700">
              <PackagePlus className="h-5 w-5" /> <span className="hidden lg:inline">New product</span>
            </button>
          )}
          <div className="hidden rounded-lg border border-slate-300 p-0.5 sm:flex">
            {[['grid', LayoutGrid], ['list', List]].map(([v, I]) => (
              <button key={v} onClick={() => setV(v)} aria-label={`${v} view`} className={cx('flex w-10 items-center justify-center rounded-md', view === v ? 'bg-slate-100 text-slate-800' : 'text-slate-400')}>
                <I className="h-5 w-5" />
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto scroll-thin pb-0.5">
          {chips.map((c) => (
            <button
              key={c.key}
              onClick={() => setCat(c.key)}
              className={cx(
                'flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-medium',
                cat === c.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
              )}
            >
              {c.icon && <c.icon className="h-3.5 w-3.5" />}
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin p-3">
        <ErrorBox message={catalog.error} onRetry={catalog.reload} />
        {catalog.loading && !catalog.products.length ? (
          <Loading label="Loading products…" />
        ) : !list.length ? (
          <Empty title={dq ? `No match for "${dq}"` : 'No products yet'}>
            {dq ? 'Press Enter to look up the exact barcode.' : onNewProduct ? 'Use "New product" above to add your first product.' : 'Ask a manager to add products.'}
            {onNewProduct && (
              <div className="mt-3">
                <button type="button" onClick={() => onNewProduct(dq)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700">
                  <PackagePlus className="h-4 w-4" /> {dq ? `Add "${dq}" as new product` : 'New product'}
                </button>
              </div>
            )}
          </Empty>
        ) : (
          <div className={view === 'grid' ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5' : 'flex flex-col gap-1.5'}>
            {list.map((p, i) => (
              <ProductTile key={p.id} p={p} stock={catalog.stock ? catalog.stock.get(p.id) ?? '0' : undefined} active={dq && i === active} onPick={pick} list={view === 'list'} currency={currency} dp={dp} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

export default ProductPanel
