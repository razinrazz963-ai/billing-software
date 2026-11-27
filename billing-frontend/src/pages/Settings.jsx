import { useEffect, useState } from 'react'
import { Biz } from '../api/endpoints'
import { errorMessage } from '../api/client'
import { ACCENTS, getAccent, setAccent } from '../lib/theme'
import { PAPER_SIZES, getAutoPrint, getPaper, setAutoPrint, setPaper } from '../receipt/print'
import { useSession } from '../store/session'
import { Button, ErrorBox, Field, Input, PageHeader, Panel, Select, Textarea, Toggle, cx } from '../components/ui'
import { toast } from '../components/ui/toast'

const TEXT = ['legal_name', 'address', 'phone', 'email', 'logo_url', 'tax_label', 'tax_registration_no', 'invoice_prefix', 'invoice_footer', 'currency', 'timezone']

function DeviceSettings() {
  const [paper, setP] = useState(getPaper())
  const [auto, setA] = useState(getAutoPrint())
  const [accent, setAc] = useState(getAccent())
  return (
    <Panel title="This device">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Receipt paper">
          <Select value={paper} onChange={(e) => { setP(e.target.value); setPaper(e.target.value) }}>
            {PAPER_SIZES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
        <div className="pt-5"><Toggle checked={auto} onChange={(v) => { setA(v); setAutoPrint(v) }} label="Print receipt automatically after payment" /></div>
        <Field label="Accent colour" className="sm:col-span-2">
          <div className="flex gap-2">
            {Object.entries(ACCENTS).map(([k, pal]) => (
              <button key={k} type="button" onClick={() => { setAc(k); setAccent(k) }} aria-label={k} title={k}
                className={cx('h-9 w-9 rounded-full ring-offset-2', accent === k && 'ring-2 ring-slate-800')} style={{ background: pal[4] }} />
            ))}
          </div>
        </Field>
      </div>
    </Panel>
  )
}

function BusinessSettings() {
  const { settings, setSettings, user } = useSession()
  const readOnly = user.role !== 'owner'
  const [f, setF] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (settings) setF({ ...settings, payment_methods: settings.payment_methods.join(', ') })
  }, [settings])
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })
  const dec = (k) => (e) => /^\d*(\.\d{0,4})?$/.test(e.target.value) && setF({ ...f, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    const body = {
      prices_include_tax: f.prices_include_tax, round_off_total: f.round_off_total, allow_negative_stock: f.allow_negative_stock,
      require_open_register: f.require_open_register, cashier_can_manage_catalog: !!f.cashier_can_manage_catalog, currency_decimals: Number(f.currency_decimals),
      default_tax_rate: f.default_tax_rate || '0', max_cashier_discount_percent: f.max_cashier_discount_percent || '0',
      payment_methods: f.payment_methods.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    }
    for (const k of TEXT) {
      const v = (f[k] ?? '').trim()
      if (v || ['legal_name', 'address', 'phone', 'email', 'logo_url', 'tax_registration_no', 'invoice_footer'].includes(k)) body[k] = v
    }
    // backend ignores nulls; empty optional strings are sent as '' to clear them
    body.currency = body.currency?.toUpperCase()
    try {
      setSettings(await Biz.updateSettings(body))
      toast.success('Settings saved')
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <ErrorBox message={err} />
      {readOnly && <p className="text-xs text-slate-500">Only the business owner can change these settings.</p>}
      <fieldset disabled={readOnly} className="space-y-4">
        <Panel title="Business & receipt">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business name on receipts"><Input maxLength={200} value={f.legal_name || ''} onChange={set('legal_name')} /></Field>
            <Field label="Logo URL" hint="Shown on receipts"><Input maxLength={500} value={f.logo_url || ''} onChange={set('logo_url')} /></Field>
            <Field label="Phone"><Input maxLength={30} value={f.phone || ''} onChange={set('phone')} /></Field>
            <Field label="Email"><Input maxLength={200} value={f.email || ''} onChange={set('email')} /></Field>
            <Field label="Address" className="sm:col-span-2"><Textarea value={f.address || ''} onChange={set('address')} rows={2} /></Field>
            <Field label="Invoice prefix" hint="Letters, numbers, / _ -"><Input maxLength={20} value={f.invoice_prefix} onChange={set('invoice_prefix')} /></Field>
            <Field label="Receipt footer"><Input value={f.invoice_footer || ''} onChange={set('invoice_footer')} /></Field>
          </div>
        </Panel>
        <Panel title="Currency & tax">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Currency" hint="ISO code, e.g. INR, AED"><Input maxLength={3} value={f.currency} onChange={set('currency')} /></Field>
            <Field label="Decimals"><Select value={f.currency_decimals} onChange={set('currency_decimals')}>{[0, 1, 2].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field>
            <Field label="Time zone" hint="e.g. Asia/Kolkata"><Input value={f.timezone} onChange={set('timezone')} /></Field>
            <Field label="Tax name" hint="GST, VAT…"><Input maxLength={20} value={f.tax_label} onChange={set('tax_label')} /></Field>
            <Field label="Tax registration no."><Input maxLength={50} value={f.tax_registration_no || ''} onChange={set('tax_registration_no')} /></Field>
            <Field label="Default tax rate (%)"><Input inputMode="decimal" value={f.default_tax_rate} onChange={dec('default_tax_rate')} /></Field>
          </div>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            <Toggle checked={f.prices_include_tax} onChange={set('prices_include_tax')} label="Prices include tax" />
            <Toggle checked={f.round_off_total} onChange={set('round_off_total')} label="Round bill total to whole amount" />
          </div>
        </Panel>
        <Panel title="Billing rules">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Payment methods" hint="Comma separated, e.g. cash, card, upi"><Input value={f.payment_methods} onChange={set('payment_methods')} /></Field>
            <Field label="Max cashier discount (%)"><Input inputMode="decimal" value={f.max_cashier_discount_percent} onChange={dec('max_cashier_discount_percent')} /></Field>
          </div>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            <Toggle checked={f.require_open_register} onChange={set('require_open_register')} label="Require open register to bill" />
            <Toggle checked={f.allow_negative_stock} onChange={set('allow_negative_stock')} label="Allow selling below zero stock" />
            <Toggle checked={!!f.cashier_can_manage_catalog} onChange={set('cashier_can_manage_catalog')} label="Cashiers can manage products, categories & stock" description="Add and edit products, prices and stock from the POS or Products page" />
          </div>
        </Panel>
      </fieldset>
      {!readOnly && <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy}>Save settings</Button></div>}
    </form>
  )
}

export default function Settings() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Settings" />
      <DeviceSettings />
      <BusinessSettings />
    </div>
  )
}
