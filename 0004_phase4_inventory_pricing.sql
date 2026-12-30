-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 4: Inventory, Batches, Transfers & Pricing
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0003_phase3_landed_costing.sql.

-- ----------------------------------------------------------------------------
-- 1. Products Master
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  product_code text unique,
  sku text not null unique,
  barcode text,
  qr_code text,
  category_id uuid references public.product_categories(id) on delete set null,
  subcategory text,
  brand text,
  image_url text,
  description text,
  specifications text,
  uom text not null default 'pcs',
  pieces_per_carton numeric(18,3) not null default 1,
  cbm numeric(18,6) not null default 0,
  weight_kg numeric(18,3) not null default 0,
  min_stock_level numeric(18,3) not null default 0,
  max_stock_level numeric(18,3) not null default 0,
  default_supplier_id uuid references public.suppliers(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_products_sku on public.products (sku);
create index if not exists idx_products_barcode on public.products (barcode);
create index if not exists idx_products_name on public.products (product_name);

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Stock Batches (Batch-level inventory & landed cost per warehouse)
-- ----------------------------------------------------------------------------
create table if not exists public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null,
  product_id uuid not null references public.products(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  shipment_id uuid references public.shipments(id) on delete set null,
  cost_batch_id uuid references public.cost_batches(id) on delete set null,
  arrival_date date not null default current_date,
  qty_received numeric(18,3) not null check (qty_received >= 0),
  qty_remaining numeric(18,3) not null check (qty_remaining >= 0),
  qty_reserved numeric(18,3) not null default 0 check (qty_reserved >= 0),
  unit_landed_cost_lkr numeric(18,4) not null default 0 check (unit_landed_cost_lkr >= 0),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (batch_code, product_id, warehouse_id)
);

create index if not exists idx_stock_batches_prod_wh
  on public.stock_batches (product_id, warehouse_id, arrival_date asc);

drop trigger if exists trg_stock_batches_updated_at on public.stock_batches;
create trigger trg_stock_batches_updated_at
  before update on public.stock_batches
  for each row execute function public.set_updated_at();

-- Prevent receiving the same cost_batch twice
create unique index if not exists idx_stock_batches_unique_cost_batch
  on public.stock_batches (cost_batch_id)
  where cost_batch_id is not null;

-- ----------------------------------------------------------------------------
-- 3. Stock Movements (Immutable Transaction Ledger)
-- ----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  batch_id uuid references public.stock_batches(id) on delete set null,
  movement_type text not null check (
    movement_type in (
      'opening', 'import_received', 'sale', 'sale_return',
      'transfer_in', 'transfer_out', 'damaged', 'missing',
      'adjustment', 'stocktake'
    )
  ),
  qty_change numeric(18,3) not null,
  unit_cost_lkr numeric(18,4) not null default 0,
  reference_type text,
  reference_id text,
  reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_stock_movements_prod_date
  on public.stock_movements (product_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. Warehouse-to-Warehouse Stock Transfers
-- ----------------------------------------------------------------------------
create table if not exists public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  transfer_number text not null unique,
  from_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  to_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  batch_id uuid references public.stock_batches(id) on delete set null,
  quantity numeric(18,3) not null check (quantity > 0),
  status text not null default 'completed' check (status in ('pending', 'approved', 'completed', 'cancelled')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  check (from_warehouse_id <> to_warehouse_id)
);

-- ----------------------------------------------------------------------------
-- 5. Product Pricing & Price History
-- ----------------------------------------------------------------------------
create table if not exists public.product_pricing (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products(id) on delete cascade,
  cost_basis_lkr numeric(18,4) not null default 0,
  desired_margin_pct numeric(8,2) not null default 25,
  wholesale_price numeric(18,2) not null default 0,
  retail_price numeric(18,2) not null default 0,
  online_price numeric(18,2) not null default 0,
  bulk_price numeric(18,2) not null default 0,
  promo_price numeric(18,2),
  min_selling_price numeric(18,2) not null default 0,
  below_cost_override boolean not null default false,
  below_cost_reason text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_product_pricing_updated_at on public.product_pricing;
create trigger trg_product_pricing_updated_at
  before update on public.product_pricing
  for each row execute function public.set_updated_at();

create table if not exists public.price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  previous_wholesale numeric(18,2),
  new_wholesale numeric(18,2),
  previous_retail numeric(18,2),
  new_retail numeric(18,2),
  previous_online numeric(18,2),
  new_online numeric(18,2),
  effective_date date not null default current_date,
  reason text,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_price_history_product on public.price_history (product_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.stock_batches enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.product_pricing enable row level security;
alter table public.price_history enable row level security;

drop policy if exists "products_select" on public.products;
create policy "products_select" on public.products for select
  to authenticated using (public.has_permission('inventory', 'view') or public.has_permission('sales', 'view') or public.has_permission('pricing', 'view'));
drop policy if exists "products_manage" on public.products;
create policy "products_manage" on public.products for all
  to authenticated using (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit'))
  with check (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit'));

drop policy if exists "stock_batches_select" on public.stock_batches;
create policy "stock_batches_select" on public.stock_batches for select
  to authenticated using (public.has_permission('inventory', 'view') or public.has_permission('sales', 'view') or public.has_permission('pricing', 'view'));
drop policy if exists "stock_batches_manage" on public.stock_batches;
create policy "stock_batches_manage" on public.stock_batches for all
  to authenticated using (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit') or public.has_permission('sales', 'create'))
  with check (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit') or public.has_permission('sales', 'create'));

drop policy if exists "stock_movements_select" on public.stock_movements;
create policy "stock_movements_select" on public.stock_movements for select
  to authenticated using (public.has_permission('inventory', 'view'));
drop policy if exists "stock_movements_insert" on public.stock_movements;
create policy "stock_movements_insert" on public.stock_movements for insert
  to authenticated with check (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit') or public.has_permission('sales', 'create'));

drop policy if exists "stock_transfers_select" on public.stock_transfers;
create policy "stock_transfers_select" on public.stock_transfers for select
  to authenticated using (public.has_permission('inventory', 'view'));
drop policy if exists "stock_transfers_manage" on public.stock_transfers;
create policy "stock_transfers_manage" on public.stock_transfers for all
  to authenticated using (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit'))
  with check (public.has_permission('inventory', 'create') or public.has_permission('inventory', 'edit'));

drop policy if exists "pricing_select" on public.product_pricing;
create policy "pricing_select" on public.product_pricing for select
  to authenticated using (public.has_permission('pricing', 'view') or public.has_permission('sales', 'view'));
drop policy if exists "pricing_manage" on public.product_pricing;
create policy "pricing_manage" on public.product_pricing for all
  to authenticated using (public.has_permission('pricing', 'create') or public.has_permission('pricing', 'edit'))
  with check (public.has_permission('pricing', 'create') or public.has_permission('pricing', 'edit'));

drop policy if exists "price_history_select" on public.price_history;
create policy "price_history_select" on public.price_history for select
  to authenticated using (public.has_permission('pricing', 'view'));
drop policy if exists "price_history_insert" on public.price_history;
create policy "price_history_insert" on public.price_history for insert
  to authenticated with check (public.has_permission('pricing', 'create') or public.has_permission('pricing', 'edit'));
