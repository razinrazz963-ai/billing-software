import { useState } from 'react'
import { LogIn } from 'lucide-react'
import { Auth } from '../api/endpoints'
import { errorMessage, tokenStore } from '../api/client'
import { useSession } from '../store/session'
import { Button, ErrorBox, Field, Input } from '../components/ui'

export default function Login() {
  const { bootstrap, expiredMessage } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const t = await Auth.login(email.trim(), password)
      tokenStore.set(t)
      await bootstrap()
    } catch (e2) {
      setErr(e2.response?.status === 401 ? 'Incorrect email or password.' : errorMessage(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <img src="/favicon.svg" alt="" className="h-9 w-9" />
          <span className="text-lg font-semibold text-slate-900">Billing POS</span>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h1 className="text-base font-semibold text-slate-900">Sign in</h1>
            <p className="text-xs text-slate-500">Use the account given by your administrator.</p>
          </div>
          {expiredMessage && !err && <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{expiredMessage}</div>}
          <ErrorBox message={err} />
          <Field label="Email">
            <Input type="email" autoFocus required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />
          </Field>
          <Field label="Password">
            <Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
          </Field>
          <Button type="submit" variant="primary" size="lg" icon={LogIn} loading={busy} className="w-full justify-center">
            Sign in
          </Button>
        </form>
      </div>
    </div>
  )
}
