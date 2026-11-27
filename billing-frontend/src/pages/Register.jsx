import { useState } from 'react'
import { DoorClosed, DoorOpen } from 'lucide-react'
import { Registers } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { dateTime, fromMinor, label, money, toMinor } from '../lib/format'
import { useAsync } from '../lib/hooks'
import { useSession } from '../store/session'
import { Badge, Button, Empty, ErrorBox, Field, Input, Loading, PageHeader, Panel, Stat, Table } from '../components/ui'
import { toast } from '../components/ui/toast'

const decimal = (set) => (e) => /^\d*(\.\d{0,2})?$/.test(e.target.value) && set(e.target.value)

export default function Register() {
  const { settings, counters, counterId, register, refreshRegister, branchId, user } = useSession()
  const counter = counters.find((c) => c.id === counterId)
  const m = (v) => money(v, settings?.currency, settings?.currency_decimals ?? 2)
  const [cash, setCash] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [closed, setClosed] = useState(null)

  const summary = useAsync(() => Registers.summary(register.id), [register?.id], { enabled: !!register })
  const history = useAsync(() => Registers.list({ branch_id: branchId, counter_id: counterId, limit: 10 }), [branchId, counterId, register?.id, closed?.session.id], { enabled: !!counterId })

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      if (register) {
        const out = await Registers.close(register.id, { counted_cash: cash || '0', ...(notes ? { notes } : {}) })
        setClosed(out)
        toast.success('Register closed')
      } else {
        await Registers.open({ counter_id: counterId, opening_cash: cash || '0', ...(notes ? { notes } : {}) })
        setClosed(null)
        toast.success('Register opened')
      }
      setCash('')
      setNotes('')
      await refreshRegister()
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  const s = summary.data
  const diffPreview = register && s && cash !== '' ? fromMinor(toMinor(cash) - toMinor(s.expected_cash)) : null
  const cashierBlocked = register && user.role === 'cashier' && register.opened_by !== user.id

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Register" subtitle={counter ? `Counter: ${counter.name}` : 'No counter selected'} />
      {!counterId ? (
        <Empty title="No active counter in this branch">Ask a manager to add a counter under Branches & counters.</Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          <Panel className="lg:col-span-2" title={register ? 'Close register' : 'Open register'}>
            <form onSubmit={submit} className="space-y-3">
              <div className="flex items-center gap-2 text-sm">
                {register ? <DoorOpen className="h-5 w-5 text-emerald-600" /> : <DoorClosed className="h-5 w-5 text-amber-600" />}
                {register ? <span>Open since {dateTime(register.opened_at, settings?.timezone)}</span> : <span>Register is closed. Count the cash drawer to open.</span>}
              </div>
              <ErrorBox message={err} />
              {cashierBlocked && <ErrorBox message="This session was opened by another user. A manager must close it." />}
              <Field label={register ? 'Counted cash in drawer' : 'Opening cash'} required>
                <Input required inputMode="decimal" value={cash} onChange={decimal(setCash)} className="h-12 text-lg tabular" autoFocus />
              </Field>
              {diffPreview !== null && (
                <p className={`text-sm ${Number(diffPreview) === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                  Difference vs expected: {m(diffPreview)}
                </p>
              )}
              <Field label="Notes"><Input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <Button type="submit" variant={register ? 'danger' : 'primary'} size="lg" loading={busy} disabled={cashierBlocked} className="w-full justify-center">
                {register ? 'Close register' : 'Open register'}
              </Button>
            </form>
          </Panel>
          <div className="space-y-4 lg:col-span-3">
            {register && (
              summary.loading && !s ? <Loading /> : s && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <Stat label="Opening cash" value={m(s.session.opening_cash)} />
                    <Stat label="Invoices" value={s.invoice_count} sub={m(s.sales_total)} />
                    <Stat label="Expected cash" value={m(s.expected_cash)} />
                  </div>
                  <Panel title="Payments this session">
                    {Object.keys(s.payments_by_method).length ? (
                      <ul className="space-y-1 text-sm">
                        {Object.entries(s.payments_by_method).map(([k, v]) => <li key={k} className="flex justify-between"><span>{label(k)}</span><span className="tabular">{m(v)}</span></li>)}
                      </ul>
                    ) : <p className="text-sm text-slate-400">No payments yet.</p>}
                  </Panel>
                </>
              )
            )}
            {closed && (
              <Panel title="Session closed">
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-slate-500">Expected</dt><dd className="font-semibold tabular">{m(closed.expected_cash)}</dd></div>
                  <div><dt className="text-slate-500">Counted</dt><dd className="font-semibold tabular">{m(closed.session.counted_cash)}</dd></div>
                  <div><dt className="text-slate-500">Difference</dt><dd className="font-semibold tabular">{m(closed.session.cash_difference)}</dd></div>
                </dl>
              </Panel>
            )}
            <Panel title="Recent sessions" bodyClass="p-0">
              <Table loading={history.loading} rows={history.data?.items} empty="No sessions yet" columns={[
                { key: 'opened_at', title: 'Opened', render: (r) => dateTime(r.opened_at, settings?.timezone) },
                { key: 'status', title: 'Status', render: (r) => <Badge color={r.status === 'open' ? 'green' : 'slate'}>{label(r.status)}</Badge> },
                { key: 'opening_cash', title: 'Opening', align: 'right', render: (r) => m(r.opening_cash) },
                { key: 'cash_difference', title: 'Difference', align: 'right', render: (r) => (r.cash_difference == null ? '—' : m(r.cash_difference)) },
              ]} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
