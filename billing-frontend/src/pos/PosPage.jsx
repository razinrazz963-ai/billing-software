import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { History, LayoutDashboard, Printer } from 'lucide-react'
import { Billing } from '../api/endpoints'
import { errorCode, errorMessage } from '../api/client'
import { Confirm } from '../components/ui'
import { toast } from '../components/ui/toast'
import { BranchCounterSelect, RegisterBadge } from '../components/layout/Selectors'
import { UserMenu } from '../components/layout/AppShell'
import ChangePasswordDialog from '../components/layout/ChangePasswordDialog'
import { useHotkeys } from '../lib/hooks'
import { uuid } from '../lib/format'
import { cartPayload, useCart } from '../store/cart'
import { canEditCatalog, hasModule, useSession } from '../store/session'
import ProductForm from '../components/ProductForm'
import { getAutoPrint, printInvoice } from '../receipt/print'
import CartPanel from './CartPanel'
import { BillDiscountDialog, CustomerDialog, HeldBillsDialog, LineDialog } from './Dialogs'
import PaymentDialog from './PaymentDialog'
import ProductPanel from './ProductPanel'
import { useCatalog, useQuote } from './usePosData'

const HINTS = [['F2', 'Search'], ['F3', 'Customer'], ['F4', 'Hold'], ['F6', 'Resume'], ['F7', 'Discount'], ['F8', 'Pay'], ['F9', 'New bill']]

export default function PosPage() {
  const { user, settings, branchId, branches, counterId, register, logout } = useSession()
  const cart = useCart()
  const searchRef = useRef(null)
  const [dialog, setDialog] = useState(null) // pay | customer | discount | held | clear | newbill
  const [editLine, setEditLine] = useState(null)
  const [pwOpen, setPwOpen] = useState(false)
  const [pay, setPay] = useState({ submitting: false, error: '', result: null })
  const [lastInvoice, setLastInvoice] = useState(null)
  const [newProduct, setNewProduct] = useState(null) // null | { initial }

  useEffect(() => {
    if (user && branchId) cart.setScope({ businessId: user.business_id, branchId, userId: user.id })
  }, [user?.id, branchId]) // eslint-disable-line react-hooks/exhaustive-deps

  const catalog = useCatalog(user, branchId, settings)
  const quote = useQuote(cart, branchId)
  const branch = branches.find((b) => b.id === branchId)
  const currency = settings?.currency
  const dp = settings?.currency_decimals ?? 2
  const canCustomers = hasModule(user, 'customers')
  const canDiscount = hasModule(user, 'discounts')
  const registerBlocked = !!settings?.require_open_register && hasModule(user, 'register') && !register
  const methods = settings?.payment_methods?.length ? settings.payment_methods : ['cash']
  const canCatalog = canEditCatalog(user, settings)
  // A scanned code that looks like a barcode (digits) pre-fills Barcode; anything else pre-fills the name.
  const openNewProduct = (code) =>
    setNewProduct({ initial: !code ? {} : /^d{4,}$/.test(code) ? { barcode: code, sku: code } : { name: code } })

  const close = useCallback(() => {
    setDialog(null)
    setTimeout(() => searchRef.current?.focus(), 0)
  }, [])

  const openPay = () => {
    if (!cart.items.length) return
    if (registerBlocked) return toast.error('Open the register for this counter first.')
    if (quote.stale) return toast.info('Updating totals… try again in a moment.')
    if (quote.error || !quote.quote) return toast.error(quote.error || 'Totals unavailable')
    setPay({ submitting: false, error: '', result: null })
    setDialog('pay')
  }

  const doPrint = (invoice) =>
    printInvoice({ invoice, settings, branch, customer: invoice._customer, cashierName: invoice.created_by === user.id ? user.full_name : undefined })

  const submitPayment = async (payments) => {
    if (pay.submitting) return // guard against double submission
    setPay({ submitting: true, error: '', result: null })
    const body = { branch_id: branchId, ...cartPayload(cart), payments }
    if (counterId) body.counter_id = counterId
    if (cart.customer) body.customer_id = cart.customer.id
    if (cart.notes?.trim()) body.notes = cart.notes.trim()
    try {
      // The cart's idempotency key is reused on retry, so a lost response can never bill twice.
      const invoice = await Billing.checkout(body, cart.idemKey)
      invoice._customer = cart.customer
      setPay({ submitting: false, error: '', result: invoice })
      setLastInvoice(invoice)
      catalog.applySale(invoice)
      cart.newBill()
      if (getAutoPrint()) doPrint(invoice)
    } catch (e) {
      let msg = errorMessage(e)
      const code = errorCode(e)
      if (code === 'idempotency_key_reused') {
        msg = 'This bill was already submitted with different details. Check Recent sales before charging again.'
        useCart.setState({ idemKey: uuid() })
      } else if (!e.response) {
        msg += ' Your bill is safe — retrying will not create a duplicate.'
      }
      setPay({ submitting: false, error: msg, result: null })
    }
  }

  const newBill = () => {
    if (cart.items.length && dialog !== 'pay') return setDialog('newbill')
    cart.newBill()
    setPay({ submitting: false, error: '', result: null })
    close()
  }

  const hold = () => {
    if (!cart.items.length) return
    cart.hold()
    toast.success('Bill held. Press F6 to resume.')
    searchRef.current?.focus()
  }

  useHotkeys({
    F2: () => searchRef.current?.focus(),
    F3: () => canCustomers && setDialog('customer'),
    F4: hold,
    F6: () => setDialog('held'),
    F7: () => canDiscount && cart.items.length && setDialog('discount'),
    F8: openPay,
    F9: newBill,
  })

  const limit = user.role === 'cashier' && settings ? Number(settings.max_cashier_discount_percent) : null

  return (
    <div className="flex h-full flex-col bg-slate-100">
      <header className="flex h-14 shrink-0 items-center gap-2 bg-slate-900 px-3 text-white">
        <Link to="/" className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/10" title="Back to dashboard">
          <LayoutDashboard className="h-5 w-5 text-slate-300" />
          <span className="hidden text-sm font-semibold sm:inline">{settings?.legal_name || 'Billing POS'}</span>
        </Link>
        <div className="ml-2 hidden items-center gap-1 xl:flex">
          {HINTS.map(([k, l]) => (
            <span key={k} className="flex items-center gap-1 text-[11px] text-slate-400"><kbd className="border-slate-600 bg-slate-800 text-slate-300">{k}</kbd>{l}</span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 [&_select]:border-slate-700 [&_select]:bg-slate-800 [&_select]:text-slate-100">
          <BranchCounterSelect compact />
          <RegisterBadge dark />
          {lastInvoice && (
            <button onClick={() => doPrint(lastInvoice)} className="hidden h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs text-slate-300 hover:bg-white/10 md:flex" title="Reprint last receipt">
              <Printer className="h-4 w-4" /> {lastInvoice.invoice_number}
            </button>
          )}
          <Link to="/sales" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs text-slate-300 hover:bg-white/10" title="Recent sales">
            <History className="h-4 w-4" /> <span className="hidden sm:inline">Recent sales</span>
          </Link>
          <div className="[&_.text-slate-800]:text-white [&_button:hover]:bg-white/10">
            <UserMenu user={user} onPassword={() => setPwOpen(true)} onLogout={() => logout()} />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <section className="flex min-h-0 flex-1 flex-col md:border-r md:border-slate-200">
          <ProductPanel ref={searchRef} catalog={catalog} recent={cart.recent} onAdd={(p) => cart.add(p)} settings={settings} onNewProduct={canCatalog ? openNewProduct : undefined} />
        </section>
        <aside className="flex h-[55vh] min-h-0 w-full shrink-0 flex-col md:h-auto md:w-[380px] lg:w-[420px]">
          <CartPanel
            cart={cart}
            quote={quote}
            settings={settings}
            registerBlocked={registerBlocked}
            actions={{
              pay: openPay,
              hold,
              resume: () => setDialog('held'),
              clear: () => setDialog('clear'),
              discount: canDiscount ? () => setDialog('discount') : null,
              customer: canCustomers ? () => setDialog('customer') : null,
              setCustomer: cart.setCustomer,
              editLine: setEditLine,
            }}
          />
        </aside>
      </div>

      <PaymentDialog
        open={dialog === 'pay'}
        total={quote.quote?.grand_total || '0.00'}
        currency={currency}
        dp={dp}
        methods={methods}
        hasCustomer={!!cart.customer}
        submitting={pay.submitting}
        error={pay.error}
        result={pay.result}
        onClose={close}
        onSubmit={submitPayment}
        onPrint={() => pay.result && doPrint(pay.result)}
        onNewBill={() => {
          setPay({ submitting: false, error: '', result: null })
          close()
        }}
      />
      {canCustomers && <CustomerDialog open={dialog === 'customer'} onClose={close} onSelect={cart.setCustomer} />}
      <BillDiscountDialog open={dialog === 'discount'} onClose={close} current={cart.invoiceDiscount} onApply={cart.setInvoiceDiscount} currency={currency} limit={limit} />
      <HeldBillsDialog open={dialog === 'held'} onClose={close} held={cart.held} onResume={cart.resume} onDrop={cart.dropHeld} currency={currency} dp={dp} />
      <LineDialog
        item={editLine}
        onClose={() => { setEditLine(null); searchRef.current?.focus() }}
        currency={currency}
        canDiscount={canDiscount}
        onRemove={cart.remove}
        onSave={(id, qty, discount) => { cart.setQty(id, qty); cart.setLineDiscount(id, discount) }}
      />
      <Confirm open={dialog === 'clear'} title="Clear bill?" message="All items and the selected customer will be removed from this bill." confirmLabel="Clear bill" danger
        onClose={close} onConfirm={() => { cart.newBill(); close() }} />
      <Confirm open={dialog === 'newbill'} title="Start a new bill?" message="The current bill is not paid. Hold it (F4) to keep it, or discard it." confirmLabel="Discard & new bill" danger
        onClose={close} onConfirm={() => { cart.newBill(); close() }} />
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
      {canCatalog && (
        <ProductForm
          open={!!newProduct}
          initial={newProduct?.initial}
          categories={catalog.categories}
          onClose={() => { setNewProduct(null); searchRef.current?.focus() }}
          onSaved={(p) => {
            setNewProduct(null)
            catalog.reload()
            cart.add(p)
            searchRef.current?.focus()
          }}
        />
      )}
    </div>
  )
}
