// Business types, module (feature-flag) keys and per-type presets.
// IMPLEMENTED_MODULES lists modules with working endpoints; other keys are reserved extension points.

export const BUSINESS_TYPES = ['restaurant', 'cafe', 'bakery', 'supermarket', 'grocery', 'hotel', 'retail']

export const MODULES = [
  // core (implemented)
  'inventory', 'customers', 'discounts', 'register', 'reports',
  // core (planned)
  'suppliers', 'hold_bills', 'refunds', 'expenses', 'variants',
  // industry (planned)
  'tables', 'kot', 'split_bills', 'modifiers', 'order_types', 'weighted_products', 'batch_expiry',
  'purchases', 'rooms', 'folio', 'exchanges',
]

export const IMPLEMENTED_MODULES = ['inventory', 'customers', 'discounts', 'register', 'reports']

const CORE = ['inventory', 'customers', 'discounts', 'register', 'reports']

export const PRESETS = {
  restaurant: [...CORE, 'tables', 'kot', 'split_bills', 'modifiers', 'order_types'],
  cafe: [...CORE, 'variants', 'modifiers', 'order_types'],
  bakery: [...CORE, 'variants', 'modifiers', 'order_types', 'batch_expiry'],
  supermarket: [...CORE, 'weighted_products', 'batch_expiry', 'purchases', 'suppliers'],
  grocery: [...CORE, 'weighted_products', 'batch_expiry', 'purchases', 'suppliers'],
  hotel: [...CORE, 'rooms', 'folio'],
  retail: [...CORE, 'variants', 'exchanges', 'refunds'],
}

export const ROLES = { SUPER_ADMIN: 'super_admin', OWNER: 'owner', MANAGER: 'manager', CASHIER: 'cashier' }
export const BUSINESS_ROLES = ['owner', 'manager', 'cashier']
export const MANAGEMENT_ROLES = ['owner', 'manager']

export const MOVEMENT_TYPES = ['opening', 'purchase', 'adjustment', 'sale', 'refund', 'cancellation', 'transfer_in', 'transfer_out', 'wastage']
