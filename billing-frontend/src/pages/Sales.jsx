import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Billing } from '../api/endpoints'
import { dateTime, label, money } from '../lib/format'
import { useAsync, useDebounced } from '../lib/hooks'
import { useSession } from '../store/session'
import { Badge, ErrorBox, Field, Input, PageHeader, Pager, Panel, Select, Table } from '../components/ui'
import { STATUS_BADGE } from './Dashboard'

export default function Sales() {
  const { settings, branchId } = useSession()
  const navigate = useNavigate()
  const [f, setF] = useState({ invoice_number: '', status: '', payment_status: '', date_from: '', date_to: '' })
  const [offset, setOffset] = useState(0)
  const dnum = useDebounced(f.invoice_number.trim(), 300)
  useEffect(() => setOffset(0), [dnum, f.status, f.payment_status, f.date_from, f.date_to])
  const list = useAsync(
    () => Billing.invoices({ branch_id: branchId, invoice_number: dnum || undefined, status: f.status, payment_status: f.payment_status, date_from: f.date_from, date_to: f.date_to, limit: 50, offset }),
    [branchId, dnum, f.status, f.payment_status, f.date_from, f.date_to, offset],
  )
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const m = (v) => money(v, settings?.currency, settings?.currency_decimals ?? 2)

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Sales history" subtitle={list.data ? `${list.data.total} invoices` : ''} />
      <Panel bodyClass="p-0">
        <div className="grid gap-2 border-b border-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Invoice number">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input value={f.invoice_number} onChange={set('invoice_number')} placeholder="Exact number" className="pl-9" />
            </div>
          </Field>
          <Field label="From"><Input type="date" value={f.date_from} onChange={set('date_from')} /></Field>
          <Field label="To"><Input type="date" value={f.date_to} onChange={set('date_to')} /></Field>
          <Field label="Status">
            <Select value={f.status} onChange={set('status')}>
              <option value="">All</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
            </Select>
          </Field>
          <Field label="Payment">
            <Select value={f.payment_status} onChange={set('payment_status')}>
              <option value="">All</option><option value="paid">Paid</option><option value="partial">Partial</option><option value="unpaid">Unpaid</option>
            </Select>
          </Field>
        </div>
        <ErrorBox message={list.error} onRetry={list.reload} />
        <Table
          loading={list.loading}
          rows={list.data?.items}
          empty="No invoices match these filters"
          onRowClick={(r) => navigate(`/sales/${r.id}`)}
          columns={[
            { key: 'invoice_number', title: 'Invoice', render: (r) => <span className="font-medium text-slate-800">{r.invoice_number}</span> },
            { key: 'created_at', title: 'Date', render: (r) => <span className="text-slate-500">{dateTime(r.created_at, settings?.timezone)}</span> },
            { key: 'status', title: 'Status', render: (r) => <Badge color={STATUS_BADGE[r.status === 'cancelled' ? 'cancelled' : r.payment_status]}>{r.status === 'cancelled' ? 'Cancelled' : label(r.payment_status)}</Badge> },
            { key: 'grand_total', title: 'Total', align: 'right', render: (r) => <span className="font-medium">{m(r.grand_total)}</span> },
            { key: 'balance_due', title: 'Balance', align: 'right', render: (r) => (Number(r.balance_due) > 0 ? <span className="text-rose-600">{m(r.balance_due)}</span> : <span className="text-slate-300">—</span>) },
          ]}
        />
        <Pager page={list.data} onChange={setOffset} />
      </Panel>
    </div>
  )
}
