import { useState } from 'react'
import { Auth } from '../../api/endpoints'
import { errorMessage } from '../../api/client'
import { Button, ErrorBox, Field, Input, Modal } from '../ui'
import { toast } from '../ui/toast'

export default function ChangePasswordDialog({ open, onClose }) {
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (f.new_password !== f.confirm) return setErr('New passwords do not match')
    setBusy(true)
    setErr('')
    try {
      await Auth.changePassword({ current_password: f.current_password, new_password: f.new_password })
      toast.success('Password changed')
      setF({ current_password: '', new_password: '', confirm: '' })
      onClose()
    } catch (e2) {
      setErr(errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Change password" size="sm">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox message={err} />
        <Field label="Current password"><Input type="password" required value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="New password" hint="At least 8 characters"><Input type="password" required minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} autoComplete="new-password" /></Field>
        <Field label="Confirm new password"><Input type="password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} autoComplete="new-password" /></Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>Update password</Button>
        </div>
      </form>
    </Modal>
  )
}
