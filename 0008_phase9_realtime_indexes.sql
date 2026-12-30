-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 9: Realtime Publication & Performance Indexes
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0007_phase7_documents_whatsapp.sql.

-- Enable targeted Realtime broadcasts for multi-device sync (PC <-> iPhone)
do $$
declare
  v_tables text[] := array[
    'sales_invoices', 'stock_batches', 'product_pricing',
    'customer_receipts', 'shipments', 'expenses',
    'supplier_payments', 'cash_accounts'
  ];
  t text;
begin
  foreach t in array v_tables loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- Additional composite indexes for fast reporting & filtering
create index if not exists idx_sales_invoices_channel_date
  on public.sales_invoices (sales_channel, invoice_date desc);
create index if not exists idx_stock_batches_product_rem
  on public.stock_batches (product_id, qty_remaining) where qty_remaining > 0;
create index if not exists idx_expenses_category_date
  on public.expenses (expense_category_id, expense_date desc);
