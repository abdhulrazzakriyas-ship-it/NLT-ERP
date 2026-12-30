-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 5: Customers, Sales Orders, Invoices & Returns
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0004_phase4_inventory_pricing.sql.

-- ----------------------------------------------------------------------------
-- 1. Customers
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  business_name text,
  contact_person text,
  phone text,
  whatsapp_number text,
  email text,
  address text,
  customer_type text not null default 'retail' check (
    customer_type in ('wholesale', 'retail', 'business', 'online', 'other')
  ),
  price_level text not null default 'retail' check (
    price_level in ('wholesale', 'retail', 'online', 'bulk')
  ),
  credit_limit numeric(18,2) not null default 0,
  payment_terms text default 'Cash',
  notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_customers_name on public.customers (customer_name);

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Sales Orders & Items
-- ----------------------------------------------------------------------------
create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  sales_channel text not null default 'retail' check (
    sales_channel in ('wholesale', 'retail', 'online', 'b2b')
  ),
  order_date date not null default current_date,
  delivery_date date,
  delivery_address text,
  status text not null default 'draft' check (
    status in ('draft', 'confirmed', 'processing', 'ready_for_delivery', 'dispatched', 'completed', 'cancelled')
  ),
  discount_type text not null default 'fixed' check (discount_type in ('fixed', 'percentage')),
  discount_value numeric(18,2) not null default 0,
  subtotal_lkr numeric(18,2) not null default 0,
  discount_amount_lkr numeric(18,2) not null default 0,
  total_lkr numeric(18,2) not null default 0,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_sales_orders_updated_at on public.sales_orders;
create trigger trg_sales_orders_updated_at
  before update on public.sales_orders
  for each row execute function public.set_updated_at();

create table if not exists public.sales_order_items (
  id uuid primary key default gen_random_uuid(),
  sales_order_id uuid not null references public.sales_orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity numeric(18,3) not null check (quantity > 0),
  unit_price_lkr numeric(18,2) not null check (unit_price_lkr >= 0),
  discount_lkr numeric(18,2) not null default 0,
  line_total_lkr numeric(18,2) not null default 0
);

-- ----------------------------------------------------------------------------
-- 3. Sales Invoices & Items (with Idempotency Key & COGS tracking)
-- ----------------------------------------------------------------------------
create table if not exists public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  idempotency_key text unique,
  sales_order_id uuid references public.sales_orders(id) on delete set null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  sales_channel text not null default 'retail' check (
    sales_channel in ('wholesale', 'retail', 'online', 'b2b')
  ),
  invoice_date date not null default current_date,
  due_date date,
  subtotal_lkr numeric(18,2) not null default 0,
  discount_amount_lkr numeric(18,2) not null default 0,
  tax_amount_lkr numeric(18,2) not null default 0,
  total_lkr numeric(18,2) not null default 0,
  amount_paid_lkr numeric(18,2) not null default 0,
  balance_due_lkr numeric(18,2) generated always as (greatest(0, total_lkr - amount_paid_lkr)) stored,
  total_cogs_lkr numeric(18,2) not null default 0,
  status text not null default 'issued' check (
    status in ('issued', 'partial', 'paid', 'cancelled')
  ),
  cancel_reason text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_sales_invoices_customer on public.sales_invoices (customer_id, invoice_date desc);
create index if not exists idx_sales_invoices_date on public.sales_invoices (invoice_date desc);

drop trigger if exists trg_sales_invoices_updated_at on public.sales_invoices;
create trigger trg_sales_invoices_updated_at
  before update on public.sales_invoices
  for each row execute function public.set_updated_at();

create table if not exists public.sales_invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.sales_invoices(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  batch_id uuid references public.stock_batches(id) on delete set null,
  quantity numeric(18,3) not null check (quantity > 0),
  unit_price_lkr numeric(18,2) not null check (unit_price_lkr >= 0),
  discount_lkr numeric(18,2) not null default 0,
  line_total_lkr numeric(18,2) not null default 0,
  unit_cost_lkr numeric(18,4) not null default 0,
  line_cogs_lkr numeric(18,2) not null default 0
);

-- ----------------------------------------------------------------------------
-- 4. Sales Returns & Credit Notes
-- ----------------------------------------------------------------------------
create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  return_number text not null unique,
  invoice_id uuid not null references public.sales_invoices(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity numeric(18,3) not null check (quantity > 0),
  refund_amount_lkr numeric(18,2) not null default 0,
  condition text not null check (condition in ('good_resellable', 'damaged', 'unsellable')),
  reason text not null,
  return_date date not null default current_date,
  status text not null default 'pending_inspection' check (
    status in ('pending_inspection', 'approved_restocked', 'approved_damaged', 'rejected')
  ),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 5. Atomic Sales Invoice Creation RPC (FIFO + Row Locking + Idempotency)
-- ----------------------------------------------------------------------------
create or replace function public.create_sales_invoice_atomic(
  p_invoice_number text,
  p_idempotency_key text,
  p_customer_id uuid,
  p_warehouse_id uuid,
  p_sales_channel text,
  p_invoice_date date,
  p_discount_amount numeric,
  p_tax_amount numeric,
  p_notes text,
  p_items jsonb,
  p_sales_order_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_id uuid;
  v_inv_id uuid;
  v_item jsonb;
  v_prod_id uuid;
  v_req_qty numeric(18,3);
  v_unit_price numeric(18,2);
  v_line_disc numeric(18,2);
  v_rem_to_deduct numeric(18,3);
  v_batch record;
  v_take numeric(18,3);
  v_avail numeric(18,3);
  v_subtotal numeric(18,2) := 0;
  v_total_cogs numeric(18,2) := 0;
  v_allow_neg boolean := false;
  v_total numeric(18,2);
begin
  if not public.has_permission('sales', 'create') then
    raise exception 'Permission denied: cannot create sales invoices';
  end if;

  if p_idempotency_key is not null then
    select id into v_existing_id from public.sales_invoices where idempotency_key = p_idempotency_key;
    if v_existing_id is not null then
      return v_existing_id;
    end if;
  end if;

  select allow_negative_stock into v_allow_neg from public.business_settings where id = 1;

  insert into public.sales_invoices (
    invoice_number, idempotency_key, sales_order_id, customer_id, warehouse_id,
    sales_channel, invoice_date, discount_amount_lkr, tax_amount_lkr, notes, created_by
  ) values (
    p_invoice_number, p_idempotency_key, p_sales_order_id, p_customer_id, p_warehouse_id,
    p_sales_channel, coalesce(p_invoice_date, current_date), coalesce(p_discount_amount, 0),
    coalesce(p_tax_amount, 0), p_notes, auth.uid()
  ) returning id into v_inv_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_prod_id := (v_item->>'product_id')::uuid;
    v_req_qty := (v_item->>'quantity')::numeric;
    v_unit_price := (v_item->>'unit_price_lkr')::numeric;
    v_line_disc := coalesce((v_item->>'discount_lkr')::numeric, 0);

    if v_req_qty <= 0 then
      raise exception 'Quantity must be greater than zero';
    end if;

    v_subtotal := v_subtotal + round((v_req_qty * v_unit_price) - v_line_disc, 2);
    v_rem_to_deduct := v_req_qty;

    -- Lock FIFO batches for this product & warehouse
    for v_batch in
      select * from public.stock_batches
      where product_id = v_prod_id
        and warehouse_id = p_warehouse_id
        and (qty_remaining - qty_reserved) > 0
      order by arrival_date asc, created_at asc
      for update
    loop
      exit when v_rem_to_deduct <= 0;
      v_avail := v_batch.qty_remaining - v_batch.qty_reserved;
      v_take := least(v_rem_to_deduct, v_avail);

      update public.stock_batches
      set qty_remaining = qty_remaining - v_take
      where id = v_batch.id;

      insert into public.sales_invoice_items (
        invoice_id, product_id, batch_id, quantity, unit_price_lkr, discount_lkr,
        line_total_lkr, unit_cost_lkr, line_cogs_lkr
      ) values (
        v_inv_id, v_prod_id, v_batch.id, v_take, v_unit_price,
        round(v_line_disc * (v_take / v_req_qty), 2),
        round((v_take * v_unit_price) - (v_line_disc * (v_take / v_req_qty)), 2),
        v_batch.unit_landed_cost_lkr,
        round(v_take * v_batch.unit_landed_cost_lkr, 2)
      );

      insert into public.stock_movements (
        product_id, warehouse_id, batch_id, movement_type, qty_change,
        unit_cost_lkr, reference_type, reference_id, reason, created_by
      ) values (
        v_prod_id, p_warehouse_id, v_batch.id, 'sale', -v_take,
        v_batch.unit_landed_cost_lkr, 'sales_invoice', v_inv_id::text,
        'Sale ' || p_invoice_number, auth.uid()
      );

      v_total_cogs := v_total_cogs + round(v_take * v_batch.unit_landed_cost_lkr, 2);
      v_rem_to_deduct := v_rem_to_deduct - v_take;
    end loop;

    if v_rem_to_deduct > 0 then
      if not v_allow_neg then
        raise exception 'Insufficient available stock in selected warehouse for product % (short by %)', v_prod_id, v_rem_to_deduct;
      else
        insert into public.sales_invoice_items (
          invoice_id, product_id, batch_id, quantity, unit_price_lkr, discount_lkr,
          line_total_lkr, unit_cost_lkr, line_cogs_lkr
        ) values (
          v_inv_id, v_prod_id, null, v_rem_to_deduct, v_unit_price, 0,
          round(v_rem_to_deduct * v_unit_price, 2), 0, 0
        );
      end if;
    end if;
  end loop;

  v_total := greatest(0, v_subtotal - coalesce(p_discount_amount, 0) + coalesce(p_tax_amount, 0));

  update public.sales_invoices
  set subtotal_lkr = v_subtotal,
      total_lkr = v_total,
      total_cogs_lkr = v_total_cogs
  where id = v_inv_id;

  if p_sales_order_id is not null then
    update public.sales_orders set status = 'completed' where id = p_sales_order_id;
  end if;

  perform public.log_audit_event('sales', 'create_invoice', v_inv_id::text, p_invoice_number, null, jsonb_build_object('total_lkr', v_total, 'cogs_lkr', v_total_cogs));
  return v_inv_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Atomic Invoice Cancellation & Stock Reversal RPC
-- ----------------------------------------------------------------------------
create or replace function public.cancel_sales_invoice_atomic(
  p_invoice_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv record;
  v_item record;
begin
  if not public.has_permission('sales', 'cancel') then
    raise exception 'Permission denied: cannot cancel invoices';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Cancellation reason is required';
  end if;

  select * into v_inv from public.sales_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  if v_inv.status = 'cancelled' then
    raise exception 'Invoice is already cancelled';
  end if;

  for v_item in select * from public.sales_invoice_items where invoice_id = p_invoice_id loop
    if v_item.batch_id is not null then
      update public.stock_batches
      set qty_remaining = qty_remaining + v_item.quantity
      where id = v_item.batch_id;

      insert into public.stock_movements (
        product_id, warehouse_id, batch_id, movement_type, qty_change,
        unit_cost_lkr, reference_type, reference_id, reason, created_by
      ) values (
        v_item.product_id, v_inv.warehouse_id, v_item.batch_id, 'sale_return', v_item.quantity,
        v_item.unit_cost_lkr, 'invoice_cancel', p_invoice_id::text,
        'Cancelled ' || v_inv.invoice_number || ': ' || p_reason, auth.uid()
      );
    end if;
  end loop;

  update public.sales_invoices
  set status = 'cancelled',
      cancel_reason = p_reason
  where id = p_invoice_id;

  perform public.log_audit_event('sales', 'cancel_invoice', p_invoice_id::text, v_inv.invoice_number, null, null, p_reason);
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_order_items enable row level security;
alter table public.sales_invoices enable row level security;
alter table public.sales_invoice_items enable row level security;
alter table public.sales_returns enable row level security;

drop policy if exists "customers_select" on public.customers;
create policy "customers_select" on public.customers for select
  to authenticated using (public.has_permission('customers', 'view') or public.has_permission('sales', 'view'));
drop policy if exists "customers_manage" on public.customers;
create policy "customers_manage" on public.customers for all
  to authenticated using (public.has_permission('customers', 'create') or public.has_permission('customers', 'edit'))
  with check (public.has_permission('customers', 'create') or public.has_permission('customers', 'edit'));

drop policy if exists "sales_orders_select" on public.sales_orders;
create policy "sales_orders_select" on public.sales_orders for select
  to authenticated using (public.has_permission('sales', 'view'));
drop policy if exists "sales_orders_manage" on public.sales_orders;
create policy "sales_orders_manage" on public.sales_orders for all
  to authenticated using (public.has_permission('sales', 'create') or public.has_permission('sales', 'edit'))
  with check (public.has_permission('sales', 'create') or public.has_permission('sales', 'edit'));

drop policy if exists "sales_order_items_select" on public.sales_order_items;
create policy "sales_order_items_select" on public.sales_order_items for select
  to authenticated using (public.has_permission('sales', 'view'));
drop policy if exists "sales_order_items_manage" on public.sales_order_items;
create policy "sales_order_items_manage" on public.sales_order_items for all
  to authenticated using (public.has_permission('sales', 'create') or public.has_permission('sales', 'edit'))
  with check (public.has_permission('sales', 'create') or public.has_permission('sales', 'edit'));

drop policy if exists "sales_invoices_select" on public.sales_invoices;
create policy "sales_invoices_select" on public.sales_invoices for select
  to authenticated using (public.has_permission('sales', 'view') or public.has_permission('finance', 'view'));
drop policy if exists "sales_invoices_update" on public.sales_invoices;
create policy "sales_invoices_update" on public.sales_invoices for update
  to authenticated using (public.has_permission('sales', 'edit') or public.has_permission('finance', 'create'))
  with check (public.has_permission('sales', 'edit') or public.has_permission('finance', 'create'));

drop policy if exists "sales_invoice_items_select" on public.sales_invoice_items;
create policy "sales_invoice_items_select" on public.sales_invoice_items for select
  to authenticated using (public.has_permission('sales', 'view') or public.has_permission('finance', 'view'));

drop policy if exists "sales_returns_select" on public.sales_returns;
create policy "sales_returns_select" on public.sales_returns for select
  to authenticated using (public.has_permission('sales', 'view') or public.has_permission('inventory', 'view'));
drop policy if exists "sales_returns_manage" on public.sales_returns;
create policy "sales_returns_manage" on public.sales_returns for all
  to authenticated using (public.has_permission('sales', 'create') or public.has_permission('inventory', 'approve'))
  with check (public.has_permission('sales', 'create') or public.has_permission('inventory', 'approve'));
