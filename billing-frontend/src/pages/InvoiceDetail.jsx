import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Ban, CreditCard, Printer } from 'lucide-react'
import { Billing, Customers } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { dateTime, fromMinor, label, money, num, toMinor } from '../lib/format'
import { useAsync } from '../lib/hooks'
import { hasModule, useSession } from '../store/session'
import { PAPER_SIZES, getPaper, printInvoice } from '../receipt/print'
import { Badge, Button, ErrorBox, Field, Input, Loading, Modal, PageHeader, Panel, Select, Table, Textarea } from '../components/ui'
import { toast } from '../components/ui/toast'
import { STATUS_BADGE } from './Dashboard'

export default function InvoiceDetail() {
  const { id } = useParams()
  const { user, settings, branches, counterId } = useSession()
  const inv = useAsync(() => Billing.invoice(id), [id])
  const customer = useAsync(
    () => Customers.get(inv.data.customer_id),
    [inv.data?.customer_id],
    { enabled: !!inv.data?.customer_id && hasModule(user, 'customers') },
  )
  const [paper, setPaperState] = useState(getPaper())
  const [dialog, setDialog] = useState(null)
  const [form, setForm] = useState({ method: '', amount: '', reference: '', reason: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  if (inv.loading && !inv.data) return <Loading />
  if (inv.error) return <ErrorBox message={inv.error} onRetry={inv.reload} />
  const d = inv.data
  const m = (v) => money(v, d.currency, settings?.currency_decimals ?? 2)
  const branch = branches.find((b) => b.id === d.branch_id)
  const methods = settings?.payment_methods || ['cash']
  const canCancel = ['owner', 'manager'].includes(user.role) && d.status === 'completed'
  const canPay = d.status === 'completed' && Number(d.balance_due) > 0

  const print = () => printInvoice({ invoice: d, settings, branch, customer: customer.data, cashierName: d.created_by === user.id ? user.full_name : undefined, paper })

  const run = async (fn, ok) => {
    setBusy(true)
    setErr('')
    try {
      inv.setData(await fn())
      toast.success(ok)
      setDialog(null)
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const status = d.status === 'cancelled' ? 'cancelled' : d.payment_status
  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/sales" className="mb-2 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="h-3.5 w-3.5" /> Sales history</Link>
      <PageHeader
        title={d.invoice_number}
        subtitle={`${dateTime(d.created_at, settings?.timezone)}${branch ? ` · ${branch.name}` : ''}`}
        actions={
          <>
            <Badge color={STATUS_BADGE[status]} className="h-8 px-2.5 text-sm">{label(status)}</Badge>
            <Select value={paper} onChange={(e) => setPaperState(e.target.value)} className="h-10 w-36" aria-label="Paper size">
              {PAPER_SIZES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
            <Button icon={Printer} onClick={print}>Print</Button>
            {canPay && <Button variant="primary" icon={CreditCard} onClick={() => { setErr(''); setForm({ ...form, method: methods[0], amount: d.balance_due }); setDialog('pay') }}>Add payment</Button>}
            {canCancel && <Button variant="dangerGhost" icon={Ban} onClick={() => { setErr(''); setForm({ ...form, reason: '' }); setDialog('cancel') }}>Cancel invoice</Button>}
          </>
        }
      />
      {d.status === 'cancelled' && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          Cancelled {dateTime(d.cancelled_at, settings?.timezone)} — {d.cancel_reason}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Items" className="lg:col-span-2" bodyClass="p-0">
          <Table rowKey="id" rows={d.items} columns={[
            { key: 'product_name', title: 'Item', render: (r) => <div><div className="font-medium text-slate-800">{r.product_name}</div><div className="text-xs text-slate-400">{r.sku}</div></div> },
            { key: 'quantity', title: 'Qty', align: 'right', render: (r) => `${num(r.quantity)} ${r.unit}` },
            { key: 'unit_price', title: 'Price', align: 'right', render: (r) => m(r.unit_price) },
            { key: 'discount', title: 'Discount', align: 'right', render: (r) => { const dm = toMinor(r.line_discount) + toMinor(r.invoice_discount_share); return dm > 0n ? `−${m(fromMinor(dm))}` : '—' } },
            { key: 'tax', title: 'Tax', align: 'right', render: (r) => `${m(r.tax_amount)} (${num(r.tax_rate, 2)}%)` },
            { key: 'line_total', title: 'Total', align: 'right', render: (r) => <span className="font-medium">{m(r.line_total)}</span> },
          ]} />
        </Panel>
        <div className="space-y-4">
          <Panel title="Summary">
            <dl className="space-y-1 text-sm tabular">
              {[
                ['Gross', m(d.gross_total)],
                ['Discount', `−${m(d.discount_total)}`],
                [`Taxable${d.prices_include_tax ? ' (incl. tax)' : ''}`, m(d.taxable_total)],
                [d.tax_label, m(d.tax_total)],
                ...(Number(d.round_off) ? [['Round off', m(d.round_off)]] : []),
              ].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd>{v}</dd></div>)}
              <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold"><dt>Total</dt><dd>{m(d.grand_total)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Paid</dt><dd>{m(d.amount_paid)}</dd></div>
              {Number(d.change_due) > 0 && <div className="flex justify-between"><dt className="text-slate-500">Change given</dt><dd>{m(d.change_due)}</dd></div>}
              {Number(d.balance_due) > 0 && <div className="flex justify-between font-medium text-rose-600"><dt>Balance due</dt><dd>{m(d.balance_due)}</dd></div>}
            </dl>
          </Panel>
          <Panel title="Payments" bodyClass="p-0">
            <ul className="divide-y divide-slate-100 text-sm">
              {d.payments.length ? d.payments.map((p) => (
                <li key={p.id} className="flex justify-between px-4 py-2">
                  <span><span className="font-medium">{label(p.method)}</span>{p.reference && <span className="ml-1 text-xs text-slate-400">{p.reference}</span>}<div className="text-xs text-slate-400">{dateTime(p.created_at, settings?.timezone)}</div></span>
                  <span className="tabular">{m(p.amount)}</span>
                </li>
              )) : <li className="px-4 py-3 text-slate-400">No payments</li>}
            </ul>
          </Panel>
          {(customer.data || d.notes) && (
            <Panel title="Details">
              {customer.data && <p className="text-sm"><span className="text-slate-500">Customer:</span> {customer.data.name} {customer.data.phone}</p>}
              {d.notes && <p className="text-sm"><span className="text-slate-500">Notes:</span> {d.notes}</p>}
            </Panel>
          )}
        </div>
      </div>

      <Modal open={dialog === 'pay'} onClose={() => setDialog(null)} title="Add payment" size="sm">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => Billing.addPayment(d.id, { method: form.method, amount: form.amount, ...(form.reference ? { reference: form.reference } : {}), ...(counterId ? { counter_id: counterId } : {}) }), 'Payment recorded') }}>
          <ErrorBox message={err} />
          <Field label="Method"><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{methods.map((x) => <option key={x} value={x}>{label(x)}</option>)}</Select></Field>
          <Field label="Amount" hint={`Balance due ${m(d.balance_due)}`}><Input required inputMode="decimal" value={form.amount} onChange={(e) => /^\d*(\.\d{0,2})?$/.test(e.target.value) && setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Reference"><Input maxLength={100} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button onClick={() => setDialog(null)}>Close</Button><Button type="submit" variant="primary" loading={busy}>Record payment</Button></div>
        </form>
      </Modal>
      <Modal open={dialog === 'cancel'} onClose={() => setDialog(null)} title="Cancel invoice" size="sm">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => Billing.cancel(d.id, form.reason.trim()), 'Invoice cancelled') }}>
          <ErrorBox message={err} />
          <p className="text-sm text-slate-600">The invoice is kept for records and marked cancelled. Stock is returned. Refund any money taken separately.</p>
          <Field label="Reason" required><Textarea required minLength={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button onClick={() => setDialog(null)}>Keep invoice</Button><Button type="submit" variant="danger" loading={busy}>Cancel invoice</Button></div>
        </form>
      </Modal>
    </div>
  )
}
