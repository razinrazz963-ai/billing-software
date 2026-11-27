import { dateTime, fromMinor, label, money, num, toMinor } from '../lib/format'

// Printable receipt / invoice. Rendered only inside #print-root (see index.css print styles).
export default function Receipt({ invoice: inv, settings: s, branch, customer, cashierName, paper = '80' }) {
  const cur = inv.currency
  const dp = s?.currency_decimals ?? 2
  const m = (v) => money(v, cur, dp)
  const thermal = paper !== 'a4'
  const width = paper === '58' ? '54mm' : paper === '80' ? '74mm' : '100%'
  const fs = paper === '58' ? '10px' : paper === '80' ? '11.5px' : '12px'

  const taxGroups = {}
  for (const it of inv.items) {
    const k = Number(it.tax_rate)
    taxGroups[k] = (taxGroups[k] || 0n) + toMinor(it.tax_amount)
  }

  const Row = ({ l, r, bold }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: bold ? 700 : 400 }}>
      <span>{l}</span>
      <span>{r}</span>
    </div>
  )
  const hr = <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />

  return (
    <div style={{ width, padding: thermal ? '2mm 3mm' : 0, fontFamily: thermal ? 'ui-monospace, Menlo, Consolas, monospace' : 'Inter, Segoe UI, sans-serif', fontSize: fs, color: '#000', lineHeight: 1.35 }}>
      <div style={{ textAlign: thermal ? 'center' : 'left', display: thermal ? 'block' : 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          {s?.logo_url && <img src={s.logo_url} alt="" style={{ maxHeight: thermal ? 40 : 56, maxWidth: '60%', margin: thermal ? '0 auto 4px' : '0 0 6px', display: 'block' }} />}
          <div style={{ fontWeight: 700, fontSize: thermal ? '1.2em' : '1.5em' }}>{s?.legal_name || branch?.name || 'Invoice'}</div>
          {s?.address && <div style={{ whiteSpace: 'pre-line' }}>{s.address}</div>}
          {branch && s?.legal_name && <div>{branch.name}{branch.address ? `, ${branch.address}` : ''}</div>}
          {(s?.phone || s?.email) && <div>{[s.phone, s.email].filter(Boolean).join(' · ')}</div>}
          {s?.tax_registration_no && <div>{inv.tax_label} No: {s.tax_registration_no}</div>}
        </div>
        {!thermal && (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 700, fontSize: '1.6em' }}>TAX INVOICE</div>
            <div>No: {inv.invoice_number}</div>
            <div>{dateTime(inv.created_at, s?.timezone)}</div>
          </div>
        )}
      </div>
      {hr}
      {thermal && (
        <>
          <Row l="Invoice" r={inv.invoice_number} />
          <Row l="Date" r={dateTime(inv.created_at, s?.timezone)} />
        </>
      )}
      {customer && <Row l="Customer" r={`${customer.name}${customer.phone ? ` (${customer.phone})` : ''}`} />}
      {cashierName && <Row l="Cashier" r={cashierName} />}
      {inv.status === 'cancelled' && <div style={{ fontWeight: 700, textAlign: 'center', margin: '4px 0' }}>*** CANCELLED ***</div>}
      {hr}

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: fs }}>
        <thead>
          <tr style={{ textAlign: 'left', borderBottom: '1px solid #000' }}>
            <th style={{ padding: '2px 0' }}>Item</th>
            <th style={{ textAlign: 'right' }}>Qty</th>
            {!thermal && <th style={{ textAlign: 'right' }}>Rate</th>}
            {!thermal && <th style={{ textAlign: 'right' }}>Tax %</th>}
            <th style={{ textAlign: 'right' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((it) => (
            <tr key={it.id} style={{ verticalAlign: 'top' }}>
              <td style={{ padding: '2px 0' }}>
                {it.product_name}
                {thermal && <div style={{ fontSize: '0.9em' }}>@ {m(it.unit_price)}</div>}
                {Number(it.line_discount) > 0 && <div style={{ fontSize: '0.9em' }}>Disc -{m(it.line_discount)}</div>}
              </td>
              <td style={{ textAlign: 'right' }}>{num(it.quantity)}</td>
              {!thermal && <td style={{ textAlign: 'right' }}>{m(it.unit_price)}</td>}
              {!thermal && <td style={{ textAlign: 'right' }}>{num(it.tax_rate, 2)}</td>}
              <td style={{ textAlign: 'right' }}>{m(fromMinor(toMinor(it.gross_amount) - toMinor(it.line_discount)))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hr}
      <div style={thermal ? {} : { marginLeft: 'auto', width: '45%' }}>
        <Row l="Subtotal" r={m(inv.gross_total)} />
        {Number(inv.discount_total) > 0 && <Row l="Discount" r={`-${m(inv.discount_total)}`} />}
        <Row l={inv.prices_include_tax ? `Taxable (${inv.tax_label} incl.)` : 'Taxable'} r={m(inv.taxable_total)} />
        {Object.entries(taxGroups)
          .filter(([rate]) => Number(rate) > 0)
          .map(([rate, minor]) => (
            <Row key={rate} l={`${inv.tax_label} ${num(rate, 2)}%`} r={m(fromMinor(minor))} />
          ))}
        {Number(inv.round_off) !== 0 && <Row l="Round off" r={m(inv.round_off)} />}
        <div style={{ borderTop: '1px solid #000', marginTop: 2, paddingTop: 2, fontSize: '1.2em' }}>
          <Row l="TOTAL" r={m(inv.grand_total)} bold />
        </div>
      </div>
      {hr}
      {inv.payments.map((p) => (
        <Row key={p.id} l={`Paid (${label(p.method)})${p.reference ? ` ${p.reference}` : ''}`} r={m(p.amount)} />
      ))}
      {Number(inv.change_due) > 0 && <Row l="Change" r={m(inv.change_due)} />}
      {Number(inv.balance_due) > 0 && <Row l="Balance due" r={m(inv.balance_due)} bold />}
      {inv.notes && <div style={{ marginTop: 4 }}>Note: {inv.notes}</div>}
      {s?.invoice_footer && (
        <>
          {hr}
          <div style={{ textAlign: 'center', whiteSpace: 'pre-line' }}>{s.invoice_footer}</div>
        </>
      )}
      <div style={{ textAlign: 'center', marginTop: 6, fontSize: '0.85em' }}>Thank you!</div>
    </div>
  )
}
