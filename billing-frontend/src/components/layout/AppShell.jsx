import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ChevronsLeft, ChevronsRight, KeyRound, LogOut, Menu, ShoppingCart, X } from 'lucide-react'
import { ADMIN_NAV, BUSINESS_NAV } from '../../lib/nav'
import { allowed, ROLE_LABEL, useSession } from '../../store/session'
import { Button, cx } from '../ui'
import { useHotkeys } from '../../lib/hooks'
import { BranchCounterSelect, RegisterBadge } from './Selectors'
import ChangePasswordDialog from './ChangePasswordDialog'

export function Logo({ collapsed }) {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="h-7 w-7" />
      {!collapsed && <span className="text-sm font-semibold tracking-tight text-white">Billing POS</span>}
    </div>
  )
}

function NavItems({ items, user, settings, collapsed, onNavigate }) {
  return items.map((item, i) => {
    if (item.section) return collapsed ? <div key={i} className="my-2 border-t border-white/10" /> : (
      <div key={i} className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{item.section}</div>
    )
    if (user.role !== 'super_admin' && !allowed(user, item, settings)) return null
    const Icon = item.icon
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        title={collapsed ? item.label : undefined}
        className={({ isActive }) =>
          cx(
            'flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors',
            isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
            collapsed && 'justify-center px-0',
          )
        }
      >
        <Icon className="h-[18px] w-[18px] shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </NavLink>
    )
  })
}

export default function AppShell() {
  const { user, settings, logout } = useSession()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('ui.sidebar') === '1')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const isAdmin = user.role === 'super_admin'
  const items = isAdmin ? ADMIN_NAV : BUSINESS_NAV

  useHotkeys({ F9: () => !isAdmin && navigate('/pos') }, !isAdmin)

  const toggle = () => {
    localStorage.setItem('ui.sidebar', collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }

  const sidebar = (isMobile) => (
    <div className="flex h-full flex-col bg-slate-900">
      <div className={cx('flex h-14 items-center border-b border-white/10 px-4', collapsed && !isMobile && 'justify-center px-0')}>
        <Logo collapsed={collapsed && !isMobile} />
        {isMobile && (
          <button className="ml-auto text-slate-400" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto scroll-thin p-2">
        <NavItems items={items} user={user} settings={settings} collapsed={collapsed && !isMobile} onNavigate={() => setMobileOpen(false)} />
      </nav>
      {!isMobile && (
        <button onClick={toggle} className="flex h-10 items-center justify-center border-t border-white/10 text-slate-500 hover:text-slate-300" aria-label="Toggle sidebar">
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      )}
    </div>
  )

  return (
    <div className="flex h-full">
      <aside className={cx('hidden shrink-0 transition-[width] md:block', collapsed ? 'w-16' : 'w-56')}>{sidebar(false)}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64">{sidebar(true)}</div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-4">
          <button className="text-slate-500 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 truncate text-sm font-medium text-slate-700">
            {isAdmin ? 'Platform administration' : settings?.legal_name || user.business_name || ''}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {!isAdmin && (
              <>
                <BranchCounterSelect />
                <RegisterBadge />
                <Button variant="primary" icon={ShoppingCart} onClick={() => navigate('/pos')} className="hidden sm:inline-flex">
                  New sale <kbd className="ml-1 border-white/30 bg-white/10 text-white">F9</kbd>
                </Button>
              </>
            )}
            <UserMenu user={user} onPassword={() => setPwOpen(true)} onLogout={() => logout()} />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto scroll-thin p-3 sm:p-5">
          <Outlet />
        </main>
      </div>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  )
}

export function UserMenu({ user, onPassword, onLogout }) {
  const [open, setOpen] = useState(false)
  const initials = user.full_name.split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-slate-100" aria-haspopup="menu">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">{initials}</span>
        <span className="hidden text-left lg:block">
          <span className="block text-xs font-medium leading-4 text-slate-800">{user.full_name}</span>
          <span className="block text-[11px] leading-4 text-slate-400">{ROLE_LABEL[user.role]}</span>
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 z-40 mt-1 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            <div className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500">{user.email}</div>
            <button className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50" onClick={() => { setOpen(false); onPassword() }}>
              <KeyRound className="h-4 w-4 text-slate-400" /> Change password
            </button>
            <button className="flex w-full items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50" onClick={onLogout}>
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  )
}
