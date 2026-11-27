import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { Catalog } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { useAsync } from '../lib/hooks'
import { Badge, Button, ErrorBox, Field, Input, Modal, PageHeader, Panel, Select, Table, Toggle } from '../components/ui'
import { toast } from '../components/ui/toast'

function CategoryForm({ open, category, categories, onClose, onSaved }) {
  const [f, setF] = useState({ name: '', parent_id: '', is_active: true })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setErr('')
      setF(category ? { name: category.name, parent_id: category.parent_id ?? '', is_active: category.is_active } : { name: '', parent_id: '', is_active: true })
    }
  }, [open, category])
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const body = { name: f.name.trim(), parent_id: f.parent_id ? Number(f.parent_id) : null }
      if (category) await Catalog.updateCategory(category.id, { ...body, is_active: f.is_active })
      else await Catalog.createCategory(body)
      toast.success('Category saved')
      onSaved()
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={category ? 'Edit category' : 'New category'} size="sm">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox message={err} />
        <Field label="Name" required><Input required maxLength={150} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Parent category">
          <Select value={f.parent_id} onChange={(e) => setF({ ...f, parent_id: e.target.value })}>
            <option value="">— None —</option>
            {categories.filter((c) => c.id !== category?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        {category && <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  )
}

export default function Categories() {
  const list = useAsync(() => Catalog.categories(true), [])
  const [editing, setEditing] = useState(null)
  const byId = new Map((list.data || []).map((c) => [c.id, c.name]))
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Categories" actions={<Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>New category</Button>} />
      <Panel bodyClass="p-0">
        <ErrorBox message={list.error} onRetry={list.reload} />
        <Table loading={list.loading} rows={list.data} empty="No categories yet" onRowClick={setEditing}
          columns={[
            { key: 'name', title: 'Name', render: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
            { key: 'parent', title: 'Parent', render: (r) => <span className="text-slate-500">{byId.get(r.parent_id) || '—'}</span> },
            { key: 'is_active', title: 'Status', render: (r) => <Badge color={r.is_active ? 'green' : 'slate'}>{r.is_active ? 'Active' : 'Inactive'}</Badge> },
          ]} />
      </Panel>
      <CategoryForm open={!!editing} category={editing === 'new' ? null : editing} categories={list.data || []}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload() }} />
    </div>
  )
}
