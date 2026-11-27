"""Business types, module (feature-flag) keys and per-type presets.

`IMPLEMENTED_MODULES` lists modules that have working endpoints. Other keys are
reserved extension points: they can be stored on a tenant, but no endpoints exist yet.
"""

from enum import StrEnum


class BusinessType(StrEnum):
    RESTAURANT = "restaurant"
    CAFE = "cafe"
    BAKERY = "bakery"
    SUPERMARKET = "supermarket"
    GROCERY = "grocery"
    HOTEL = "hotel"
    RETAIL = "retail"


class Module(StrEnum):
    # core (MVP, implemented)
    INVENTORY = "inventory"
    CUSTOMERS = "customers"
    DISCOUNTS = "discounts"
    REGISTER = "register"
    REPORTS = "reports"
    # core (planned)
    SUPPLIERS = "suppliers"
    HOLD_BILLS = "hold_bills"
    REFUNDS = "refunds"
    EXPENSES = "expenses"
    VARIANTS = "variants"
    # industry (planned)
    TABLES = "tables"
    KOT = "kot"
    SPLIT_BILLS = "split_bills"
    MODIFIERS = "modifiers"
    ORDER_TYPES = "order_types"
    WEIGHTED_PRODUCTS = "weighted_products"
    BATCH_EXPIRY = "batch_expiry"
    PURCHASES = "purchases"
    ROOMS = "rooms"
    FOLIO = "folio"
    EXCHANGES = "exchanges"


IMPLEMENTED_MODULES = {Module.INVENTORY, Module.CUSTOMERS, Module.DISCOUNTS, Module.REGISTER, Module.REPORTS}

_CORE = [Module.INVENTORY, Module.CUSTOMERS, Module.DISCOUNTS, Module.REGISTER, Module.REPORTS]

PRESETS: dict[BusinessType, list[Module]] = {
    BusinessType.RESTAURANT: _CORE + [Module.TABLES, Module.KOT, Module.SPLIT_BILLS, Module.MODIFIERS, Module.ORDER_TYPES],
    BusinessType.CAFE: _CORE + [Module.VARIANTS, Module.MODIFIERS, Module.ORDER_TYPES],
    BusinessType.BAKERY: _CORE + [Module.VARIANTS, Module.MODIFIERS, Module.ORDER_TYPES, Module.BATCH_EXPIRY],
    BusinessType.SUPERMARKET: _CORE + [Module.WEIGHTED_PRODUCTS, Module.BATCH_EXPIRY, Module.PURCHASES, Module.SUPPLIERS],
    BusinessType.GROCERY: _CORE + [Module.WEIGHTED_PRODUCTS, Module.BATCH_EXPIRY, Module.PURCHASES, Module.SUPPLIERS],
    BusinessType.HOTEL: _CORE + [Module.ROOMS, Module.FOLIO],
    BusinessType.RETAIL: _CORE + [Module.VARIANTS, Module.EXCHANGES, Module.REFUNDS],
}


def preset_modules(business_type: BusinessType) -> list[str]:
    return [m.value for m in PRESETS[business_type]]
