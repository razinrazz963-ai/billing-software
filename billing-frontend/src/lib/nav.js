import { Building2, FolderTree, LayoutDashboard, Package, Receipt, Settings, ShoppingCart, Wallet } from 'lucide-react'

const ALL = ['owner', 'manager', 'cashier']

// Navigation is driven by role + enabled module. Only pages that exist in the frontend are listed
// (inventory, customers, reports, users, branches, audit pages are pending — see PROJECT_STATUS.md).
export const BUSINESS_NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ALL, end: true },
  { to: '/pos', label: 'Billing (POS)', icon: ShoppingCart, roles: ALL },
  { to: '/sales', label: 'Sales history', icon: Receipt, roles: ALL },
  { to: '/register', label: 'Register', icon: Wallet, roles: ALL, module: 'register' },
  { section: 'Catalog' },
  { to: '/products', label: 'Products', icon: Package, roles: ALL },
  { to: '/categories', label: 'Categories', icon: FolderTree, roles: ALL, catalog: true },
  { section: 'Business' },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ALL },
]

export const ADMIN_NAV = [{ to: '/admin', label: 'Businesses', icon: Building2, end: true }]
