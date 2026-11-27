import { useEffect, useState } from 'react'
import { Catalog, Inventory } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { hasModule, useSession } from '../store/session'
import { Button, ErrorBox, Field, Input, Modal, Select, Toggle } from './ui'
import { toast } from './ui/toast'

const EMPTY = {
  name: '', sku: '', barcode: '', category_id: '', description: '', unit: 'pcs', price: '', cost_price: '', tax_rate: '',
  track_inventory: true, allow_fractional_qty: false, is_active: true, opening_stock: '',
}

/** Create/edit product dialog, shared by the Products page and the POS. `onSaved(product)` receives the saved product. */
export default function ProductForm({ open, product, initial, categories, onClose, onSaved }) {
  const { user, settings, branchId } = useSession()
  const [f, setF] = useState(EMPTY)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const stockModule = hasModule(user, 'inventory')

  useEffect(() => {
    if (!open) return
    setErr('')
    setF(
      product
        ? { ...EMPTY, ...product, barcode: product.barcode || '', category_id: product.category_id ?? '', description: product.description || '', cost_price: product.cost_price ?? '' }
        : { ...EMPTY, tax_rate: settings?.default_tax_rate ?? '', ...initial },
    )
  }, [open, product]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })
  const dec = (k, dp) => (e) => new RegExp(`^\\d*(\\.\\d{0,${dp}})?$`).test(e.target.value) && setF({ ...f, [k]: e.target.value })

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    const body = {
      name: f.name.trim(), sku: f.sku.trim(), barcode: f.barcode.trim() || null, category_id: f.category_id ? Number(f.category_id) : null,
      description: f.description.trim() || null, unit: f.unit.trim() || 'pcs', price: f.price || '0', cost_price: f.cost_price === '' ? null : f.cost_price,
      tax_rate: f.tax_rate === '' ? null : f.tax_rate, track_inventory: f.track_inventory, allow_fractional_qty: f.allow_fractional_qty,
    }
    try {
      let saved
      if (product) saved = await Catalog.updateProduct(product.id, { ...body, tax_rate: body.tax_rate ?? '0', is_active: f.is_active })
      else {
        saved = await Catalog.createProduct(body)
        if (stockModule && f.track_inventory && Number(f.opening_stock) > 0) {
          try {
            await Inventory.adjust({ branch_id: branchId, product_id: saved.id, movement_type: 'opening', quantity: f.opening_stock })
          } catch (e2) {
            toast.error(`Product saved, but opening stock failed: ${errorMessage(e2)}`)
          }
        }
      }
      toast.success(product ? 'Product updated' : 'Product created')
      onSaved(saved)
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={product ? 'Edit product' : 'New product'} size="lg">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox message={err} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2"><Input required maxLength={200} value={f.name} onChange={set('name')} data-autofocus /></Field>
          <Field label="SKU / item code" required><Input required maxLength={64} value={f.sku} onChange={set('sku')} /></Field>
          <Field label="Barcode"><Input maxLength={64} value={f.barcode} onChange={set('barcode')} placeholder="Scan or type" /></Field>
          <Field label="Category">
            <Select value={f.category_id} onChange={set('category_id')}>
              <option value="">— None —</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Unit" hint="pcs, kg, ltr…"><Input maxLength={20} value={f.unit} onChange={set('unit')} /></Field>
          <Field label="Selling price" required><Input required inputMode="decimal" value={f.price} onChange={dec('price', 2)} /></Field>
          <Field label="Cost price"><Input inputMode="decimal" value={f.cost_price} onChange={dec('cost_price', 2)} /></Field>
          <Field label="Tax rate (%)"><Input inputMode="decimal" value={f.tax_rate} onChange={dec('tax_rate', 4)} /></Field>
          {!product && stockModule && f.track_inventory && (
            <Field label="Opening stock" hint="Quantity in this branch now"><Input inputMode="decimal" value={f.opening_stock} onChange={dec('opening_stock', 3)} /></Field>
          )}
          <Field label="Description" className="sm:col-span-2"><Input value={f.description} onChange={set('description')} /></Field>
        </div>
        <div className="grid gap-1 sm:grid-cols-2">
          <Toggle checked={f.track_inventory} onChange={set('track_inventory')} label="Track stock" />
          <Toggle checked={f.allow_fractional_qty} onChange={set('allow_fractional_qty')} label="Allow decimal quantity" description="For weighed or measured items" />
          {product && <Toggle checked={f.is_active} onChange={set('is_active')} label="Active" description="Inactive products cannot be sold" />}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  )
}
