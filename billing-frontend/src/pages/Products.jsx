import { useEffect, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Catalog } from '../api/endpoints'
import { money, num } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'
import { canEditCatalog, useSession } from '../store/session'
import { Badge, Button, ErrorBox, Input, PageHeader, Pager, Panel, Select, Table, Toggle } from '../components/ui'
import ProductForm from '../components/ProductForm'

export default function Products() {
  const { user, settings } = useSession()
  const canEdit = canEditCatalog(user, settings)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [inactive, setInactive] = useState(false)
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState(null) // null | 'new' | product
  const dq = useDebounced(q, 250)
  useEffect(() => setOffset(0), [dq, cat, inactive])

  const cats = useAsync(() => Catalog.categories(), [])
  const list = useAsync(() => Catalog.products({ q: dq || undefined, category_id: cat || undefined, include_inactive: inactive, limit: 50, offset }), [dq, cat, inactive, offset])
  const catName = new Map((cats.data || []).map((c) => [c.id, c.name]))
  const m = (v) => money(v, settings?.currency, settings?.currency_decimals ?? 2)

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Products" subtitle={list.data ? `${list.data.total} products` : ''}
        actions={canEdit && <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>New product</Button>} />
      <Panel bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, SKU or barcode" className="pl-9" />
          </div>
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-48">
            <option value="">All categories</option>
            {(cats.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Toggle checked={inactive} onChange={setInactive} label="Show inactive" />
        </div>
        <ErrorBox message={list.error} onRetry={list.reload} />
        <Table
          loading={list.loading}
          rows={list.data?.items}
          empty="No products found"
          onRowClick={canEdit ? (r) => setEditing(r) : undefined}
          columns={[
            { key: 'name', title: 'Product', render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-xs text-slate-400">{r.sku}{r.barcode ? ` · ${r.barcode}` : ''}</div></div> },
            { key: 'category', title: 'Category', render: (r) => <span className="text-slate-500">{catName.get(r.category_id) || '—'}</span> },
            { key: 'unit', title: 'Unit' },
            { key: 'tax_rate', title: 'Tax', align: 'right', render: (r) => `${num(r.tax_rate, 2)}%` },
            { key: 'price', title: 'Price', align: 'right', render: (r) => <span className="font-medium">{m(r.price)}</span> },
            { key: 'is_active', title: '', render: (r) => (!r.is_active ? <Badge>Inactive</Badge> : !r.track_inventory ? <Badge color="blue">No stock tracking</Badge> : null) },
          ]}
        />
        <Pager page={list.data} onChange={setOffset} />
      </Panel>
      <ProductForm open={!!editing} product={editing === 'new' ? null : editing} categories={cats.data || []}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload() }} />
    </div>
  )
}
