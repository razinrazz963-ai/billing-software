-- Owner-controlled permission: cashiers may add/edit products, categories and stock
ALTER TABLE "business_settings" ADD COLUMN "cashier_can_manage_catalog" BOOLEAN NOT NULL DEFAULT true;
