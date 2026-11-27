import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { setSessionExpiredHandler } from './api/client'
import AppShell from './components/layout/AppShell'
import { Loading } from './components/ui'
import { Toaster } from './components/ui/toast'
import { allowed, useSession } from './store/session'
import Login from './pages/Login'
import PosPage from './pos/PosPage'
import PrintHost from './receipt/PrintHost'

// Non-billing pages are lazy-loaded; the POS and login ship in the main bundle.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Products = lazy(() => import('./pages/Products'))
const Categories = lazy(() => import('./pages/Categories'))
const Sales = lazy(() => import('./pages/Sales'))
const InvoiceDetail = lazy(() => import('./pages/InvoiceDetail'))
const Register = lazy(() => import('./pages/Register'))
const Settings = lazy(() => import('./pages/Settings'))
const AdminBusinesses = lazy(() => import('./pages/admin/Businesses'))

function Splash() {
  return (
    <div className="flex h-full items-center justify-center">
      <Loading label="Loading your workspace…" />
    </div>
  )
}

function Guard({ children, roles, module, catalog }) {
  const user = useSession((s) => s.user)
  const settings = useSession((s) => s.settings)
  if (!allowed(user, { roles, module, catalog }, settings)) return <Navigate to="/" replace />
  return children
}

export default function App() {
  const { status, user, bootstrap, logout } = useSession()
  const location = useLocation()

  useEffect(() => {
    setSessionExpiredHandler((msg) => logout(msg))
    bootstrap()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  let content
  if (status === 'idle' || status === 'loading') content = <Splash />
  else if (status === 'anonymous' || !user)
    content = (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    )
  else if (user.role === 'super_admin')
    content = (
      <Suspense fallback={<Splash />}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/admin" element={<AdminBusinesses />} />
          </Route>
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </Suspense>
    )
  else {
    content = (
      <Suspense fallback={<Splash />}>
        <Routes>
          <Route path="/pos" element={<PosPage />} />
          <Route element={<AppShell />}>
            <Route index element={<Dashboard />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/sales/:id" element={<InvoiceDetail />} />
            <Route path="/products" element={<Products />} />
            <Route path="/categories" element={<Guard catalog><Categories /></Guard>} />
            <Route path="/register" element={<Guard module="register"><Register /></Guard>} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          <Route path="/login" element={<Navigate to={location.state?.from || '/'} replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    )
  }

  return (
    <>
      {content}
      <PrintHost />
      <Toaster />
    </>
  )
}
