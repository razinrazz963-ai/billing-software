import { useState } from 'react'
import { Admin } from '../../api/endpoints'
import { errorMessage } from '../../api/client'
import { dateTime, label } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { Badge, Button, ErrorBox, PageHeader, Pager, Panel, Table } from '../../components/ui'
import { toast } from '../../components/ui/toast'

// Minimal super-admin view: list businesses and activate/deactivate. Full admin panel is pending.
export default function Businesses() {
  const [offset, setOffset] = useState(0)
  const list = useAsync(() => Admin.businesses({ limit: 50, offset }), [offset])
  const [busy, setBusy] = useState(null)
  const toggle = async (b) => {
    setBusy(b.id)
    try {
      await Admin.updateBusiness(b.id, { is_active: !b.is_active })
      toast.success(`${b.name} ${b.is_active ? 'deactivated' : 'activated'}`)
      list.reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Businesses" subtitle="Creating businesses, modules and branding from this screen is coming in the next phase." />
      <Panel bodyClass="p-0">
        <ErrorBox message={list.error} onRetry={list.reload} />
        <Table loading={list.loading} rows={list.data?.items} empty="No businesses yet" columns={[
          { key: 'name', title: 'Business', render: (r) => <span className="font-medium text-slate-800">{r.name}</span> },
          { key: 'business_type', title: 'Type', render: (r) => label(r.business_type) },
          { key: 'enabled_modules', title: 'Modules', render: (r) => <span className="text-xs text-slate-500">{r.enabled_modules.length}</span> },
          { key: 'created_at', title: 'Created', render: (r) => dateTime(r.created_at) },
          { key: 'is_active', title: 'Status', render: (r) => <Badge color={r.is_active ? 'green' : 'red'}>{r.is_active ? 'Active' : 'Inactive'}</Badge> },
          { key: 'act', title: '', align: 'right', render: (r) => <Button size="sm" variant={r.is_active ? 'dangerGhost' : 'secondary'} loading={busy === r.id} onClick={() => toggle(r)}>{r.is_active ? 'Deactivate' : 'Activate'}</Button> },
        ]} />
        <Pager page={list.data} onChange={setOffset} />
      </Panel>
    </div>
  )
}
