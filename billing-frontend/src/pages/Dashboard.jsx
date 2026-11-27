import { useNavigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, IndianRupee, Receipt, ShoppingCart, TrendingUp } from 'lucide-react'
import { Billing, Inventory, Reports } from '../api/endpoints'
import { addDays, dateTime, fromMinor, label, money, num, todayISO, toMinor } from '../lib/format'
import { useAsync } from '../lib/hooks'
import { hasModule, useSession } from '../store/session'
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader, Panel, Stat, Table } from '../components/ui'

export const STATUS_BADGE = {
  paid: 'green', partial: 'amber', unpaid: 'red', completed: 'green', cancelled: 'red',
}

export default function Dashboard() {
  const { user, settings, branchId } = useSession()
  const navigate = useNavigate()
  const tz = settings?.timezone
  const today = todayISO(tz)
  const cur = settings?.currency
  const dp = settings?.currency_decimals ?? 2
  const m = (v) => money(v, cur, dp)
  const canReports = ['owner', 'manager'].includes(user.role) && hasModule(user, 'reports')
  const canStock = hasModule(user, 'inventory')

  const report = useAsync(
    async () => {
      const [day, week] = await Promise.all([
        Reports.sales({ period: 'daily', date_from: today, date_to: today, branch_id: branchId }),
        Reports.sales({ period: 'daily', date_from: addDays(today, -6), date_to: today, branch_id: branchId }),
      ])
      return { day, week }
    },
    [branchId, today],
    { enabled: canReports && !!branchId },
  )
  const recent = useAsync(() => Billing.invoices({ branch_id: branchId, limit: 8 }), [branchId], { enabled: !!branchId })
  const low = useAsync(() => Inventory.stock({ branch_id: branchId, low_only: true, limit: 8 }), [branchId], { enabled: canStock && !!branchId })

  const day = report.data?.day
  const count = day?.totals.invoice_count || 0
  const avg = count ? fromMinor(toMinor(day.totals.grand_total) / BigInt(count)) : '0.00'
  const chart = (() => {
    if (!report.data) return []
    const byDay = new Map(report.data.week.buckets.map((b) => [b.period_start, b]))
    return [...Array(7).keys()].map((i) => {
      const d = addDays(today, i - 6)
      return { day: new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }), total: Number(byDay.get(d)?.grand_total || 0) }
    })
  })()
  const methods = Object.entries(day?.payments_by_method || {})
  const methodTotal = methods.reduce((a, [, v]) => a + toMinor(v), 0n)

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={`Welcome, ${user.full_name.split(' ')[0]}`}
        subtitle={new Date().toLocaleDateString(undefined, { dateStyle: 'full', timeZone: tz })}
        actions={<Button variant="primary" icon={ShoppingCart} onClick={() => navigate('/pos')}>Start billing</Button>}
      />

      {canReports && (
        <>
          <ErrorBox message={report.error} onRetry={report.reload} />
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Today's sales" value={report.loading && !day ? '…' : m(day?.totals.grand_total || 0)} icon={cur === 'INR' ? IndianRupee : TrendingUp} />
            <Stat label="Invoices" value={report.loading && !day ? '…' : count} icon={Receipt} sub={day?.cancelled_count ? `${day.cancelled_count} cancelled` : undefined} />
            <Stat label="Average bill" value={report.loading && !day ? '…' : m(avg)} icon={TrendingUp} />
            <Stat label="Tax collected" value={report.loading && !day ? '…' : m(day?.totals.tax_total || 0)} icon={Receipt} />
          </div>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Panel title="Sales — last 7 days" className="lg:col-span-2">
              {report.loading && !report.data ? <Loading /> : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" />
                      <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="#64748b" width={56} tickFormatter={(v) => num(v, 0)} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(v) => [m(v), 'Sales']} />
                      <Bar dataKey="total" fill="var(--brand-600)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title="Payments today">
              {!methods.length ? <Empty title="No payments yet today" /> : (
                <ul className="space-y-3">
                  {methods.map(([k, v]) => {
                    const pct = methodTotal ? Number((toMinor(v) * 1000n) / methodTotal) / 10 : 0
                    return (
                      <li key={k}>
                        <div className="mb-1 flex justify-between text-sm"><span className="text-slate-600">{label(k)}</span><span className="font-medium tabular">{m(v)}</span></div>
                        <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${pct}%` }} /></div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Recent transactions" className="lg:col-span-2" bodyClass="p-0" actions={<Button size="sm" variant="ghost" onClick={() => navigate('/sales')}>View all</Button>}>
          <ErrorBox message={recent.error} onRetry={recent.reload} />
          <Table
            loading={recent.loading}
            rows={recent.data?.items}
            empty="No invoices yet"
            onRowClick={(r) => navigate(`/sales/${r.id}`)}
            columns={[
              { key: 'invoice_number', title: 'Invoice', render: (r) => <span className="font-medium text-slate-800">{r.invoice_number}</span> },
              { key: 'created_at', title: 'Time', render: (r) => <span className="text-slate-500">{dateTime(r.created_at, tz)}</span> },
              { key: 'status', title: 'Status', render: (r) => <Badge color={STATUS_BADGE[r.status === 'cancelled' ? 'cancelled' : r.payment_status]}>{r.status === 'cancelled' ? 'Cancelled' : label(r.payment_status)}</Badge> },
              { key: 'grand_total', title: 'Total', align: 'right', render: (r) => m(r.grand_total) },
            ]}
          />
        </Panel>
        {canStock && (
          <Panel title="Low stock" bodyClass="p-0">
            <ErrorBox message={low.error} />
            {low.loading ? <Loading /> : !low.data?.items.length ? (
              <Empty icon={AlertTriangle} title="No low-stock items">Set reorder levels to get alerts.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {low.data.items.map((s) => (
                  <li key={s.product_id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="truncate text-slate-700">{s.product_name}</span>
                    <span className="font-medium text-amber-700 tabular">{num(s.quantity)} {s.unit}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </div>
  )
}
