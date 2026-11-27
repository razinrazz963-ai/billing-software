import { Link } from 'react-router-dom'
import { Store, Monitor } from 'lucide-react'
import { hasModule, useSession } from '../../store/session'
import { cx } from '../ui'

const sel = 'h-9 rounded-lg border border-slate-300 bg-white pl-8 pr-7 text-xs font-medium text-slate-700 focus:border-brand-600 focus:outline-none'

export function BranchCounterSelect({ compact }) {
  const { user, branches, branchId, counters, counterId, selectBranch, selectCounter } = useSession()
  const canPickBranch = user.role === 'owner' && branches.length > 1
  const activeCounters = counters.filter((c) => c.is_active)
  const branch = branches.find((b) => b.id === branchId)
  return (
    <div className="flex items-center gap-2">
      {canPickBranch ? (
        <div className="relative">
          <Store className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <select aria-label="Branch" className={sel} value={branchId || ''} onChange={(e) => selectBranch(Number(e.target.value))}>
            {branches.filter((b) => b.is_active).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      ) : (
        !compact && branch && (
          <span className="hidden items-center gap-1.5 text-xs text-slate-500 lg:flex">
            <Store className="h-4 w-4" /> {branch.name}
          </span>
        )
      )}
      {activeCounters.length > 1 && (
        <div className="relative">
          <Monitor className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <select aria-label="Counter" className={sel} value={counterId || ''} onChange={(e) => selectCounter(Number(e.target.value))}>
            {activeCounters.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}

export function RegisterBadge({ dark }) {
  const { user, register } = useSession()
  if (!hasModule(user, 'register')) return null
  return (
    <Link
      to="/register"
      className={cx(
        'flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium',
        register ? 'bg-emerald-50 text-emerald-700' : dark ? 'bg-amber-400/15 text-amber-300' : 'bg-amber-50 text-amber-700',
      )}
      title="Register status"
    >
      <span className={cx('h-2 w-2 rounded-full', register ? 'bg-emerald-500' : 'bg-amber-500')} />
      <span className="hidden sm:inline">{register ? 'Register open' : 'Register closed'}</span>
    </Link>
  )
}
