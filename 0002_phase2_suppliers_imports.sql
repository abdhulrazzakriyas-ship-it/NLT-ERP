-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 2: Suppliers, Quotations, POs, Cargo & Shipments
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0001_phase1_foundation.sql.

-- ----------------------------------------------------------------------------
-- 1. Suppliers
-- ----------------------------------------------------------------------------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  supplier_name text not null,
  company_name text,
  contact_person text,
  phone text,
  whatsapp_number text,
  email text,
  country text default 'China',
  address text,
  payment_terms text,
  bank_details text,
  default_currency text not null default 'CNY',
  notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_suppliers_name on public.suppliers (supplier_name);

drop trigger if exists trg_suppliers_updated_at on public.suppliers;
create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Supplier Quotations (for price comparison)
-- ----------------------------------------------------------------------------
create table if not exists public.supplier_quotations (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  product_name text not null,
  product_spec text,
  quantity numeric(18,3) not null default 1 check (quantity > 0),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  currency text not null default 'CNY',
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  moq numeric(18,3) default 1,
  supplier_delivery_charge numeric(18,4) not null default 0,
  valid_until date,
  production_days integer,
  expected_dispatch_date date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_supplier_quotations_product on public.supplier_quotations (product_name);
create index if not exists idx_supplier_quotations_supplier on public.supplier_quotations (supplier_id);

drop trigger if exists trg_supplier_quotations_updated_at on public.supplier_quotations;
create trigger trg_supplier_quotations_updated_at
  before update on public.supplier_quotations
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Purchase Orders & Items (preserves transaction-specific exchange_rate)
-- ----------------------------------------------------------------------------
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  supplier_ref text,
  currency text not null default 'CNY',
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  exchange_rate_date date not null default current_date,
  order_date date not null default current_date,
  expected_delivery_date date,
  status text not null default 'draft' check (
    status in ('draft', 'approved', 'partially_shipped', 'completed', 'cancelled')
  ),
  subtotal_foreign numeric(18,4) not null default 0,
  subtotal_lkr numeric(18,2) not null default 0,
  notes text,
  cancel_reason text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_purchase_orders_supplier on public.purchase_orders (supplier_id);
create index if not exists idx_purchase_orders_status on public.purchase_orders (status);
create index if not exists idx_purchase_orders_date on public.purchase_orders (order_date desc);

drop trigger if exists trg_purchase_orders_updated_at on public.purchase_orders;
create trigger trg_purchase_orders_updated_at
  before update on public.purchase_orders
  for each row execute function public.set_updated_at();

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_name text not null,
  sku text,
  specification text,
  quantity numeric(18,3) not null check (quantity > 0),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  line_total_foreign numeric(18,4) generated always as (quantity * unit_price) stored,
  notes text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_po_items_po on public.purchase_order_items (purchase_order_id);

-- ----------------------------------------------------------------------------
-- 4. Cargo Agents & Historical Freight Rates
-- ----------------------------------------------------------------------------
create table if not exists public.cargo_agents (
  id uuid primary key default gen_random_uuid(),
  agent_name text not null,
  company_name text,
  contact_person text,
  phone text,
  whatsapp_number text,
  email text,
  country text default 'China',
  address text,
  payment_details text,
  service_notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_cargo_agents_updated_at on public.cargo_agents;
create trigger trg_cargo_agents_updated_at
  before update on public.cargo_agents
  for each row execute function public.set_updated_at();

create table if not exists public.freight_rates (
  id uuid primary key default gen_random_uuid(),
  cargo_agent_id uuid not null references public.cargo_agents(id) on delete cascade,
  freight_category text not null,
  product_name text,
  calculation_method text not null check (
    calculation_method in ('cbm', 'kg', 'quantity', 'product_specific', 'category_based', 'manual')
  ),
  rate_amount numeric(18,4) not null check (rate_amount >= 0),
  currency text not null default 'USD',
  additional_charges numeric(18,4) not null default 0,
  effective_date date not null default current_date,
  expiry_date date,
  notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_freight_rates_agent_date
  on public.freight_rates (cargo_agent_id, effective_date desc);

drop trigger if exists trg_freight_rates_updated_at on public.freight_rates;
create trigger trg_freight_rates_updated_at
  before update on public.freight_rates
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Shipments, Linked POs & Shipment Items
-- ----------------------------------------------------------------------------
create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  shipment_number text not null unique,
  reference_number text,
  cargo_agent_id uuid references public.cargo_agents(id) on delete set null,
  freight_mode text not null default 'sea' check (freight_mode in ('sea', 'air', 'courier', 'land')),
  estimated_arrival date,
  actual_arrival date,
  status text not null default 'preparing' check (
    status in (
      'preparing', 'waiting_for_supplier', 'at_china_warehouse', 'ready_for_shipment',
      'shipped', 'in_transit', 'arrived_in_sri_lanka', 'customs_clearance',
      'released', 'delivered_to_warehouse', 'completed', 'cancelled'
    )
  ),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partial', 'paid')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_shipments_status on public.shipments (status);
create index if not exists idx_shipments_agent on public.shipments (cargo_agent_id);

drop trigger if exists trg_shipments_updated_at on public.shipments;
create trigger trg_shipments_updated_at
  before update on public.shipments
  for each row execute function public.set_updated_at();

-- Many-to-many: one shipment can contain multiple POs, one PO can split across shipments
create table if not exists public.shipment_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  unique (shipment_id, purchase_order_id)
);

-- Shipment items snapshot freight rate & measurements so historical rates are never overwritten
create table if not exists public.shipment_items (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  product_name text not null,
  sku text,
  carton_qty numeric(18,3) not null default 0,
  units_per_carton numeric(18,3) not null default 1,
  total_pieces numeric(18,3) not null default 0,
  length_cm numeric(12,3),
  width_cm numeric(12,3),
  height_cm numeric(12,3),
  cbm numeric(18,6) not null default 0,
  weight_kg numeric(18,3) not null default 0,
  freight_rate_id uuid references public.freight_rates(id) on delete set null,
  freight_method text,
  freight_rate_snapshot numeric(18,4) not null default 0,
  freight_currency text not null default 'USD',
  freight_amount_foreign numeric(18,4) not null default 0,
  purchase_unit_price_foreign numeric(18,4) not null default 0,
  purchase_currency text not null default 'CNY',
  purchase_exchange_rate numeric(18,6) not null default 1,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_shipment_items_shipment on public.shipment_items (shipment_id);

-- ----------------------------------------------------------------------------
-- 6. Supplier-to-Cargo-Agent Delivery Charges (recorded separately, auto-LKR)
-- ----------------------------------------------------------------------------
create table if not exists public.supplier_delivery_charges (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  cargo_agent_id uuid references public.cargo_agents(id) on delete set null,
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  shipment_id uuid references public.shipments(id) on delete set null,
  charge_date date not null default current_date,
  amount numeric(18,4) not null check (amount >= 0),
  currency text not null default 'CNY',
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  amount_lkr numeric(18,2) generated always as (round(amount * exchange_rate, 2)) stored,
  reference_no text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_supplier_delivery_po on public.supplier_delivery_charges (purchase_order_id);
create index if not exists idx_supplier_delivery_shipment on public.supplier_delivery_charges (shipment_id);

drop trigger if exists trg_supplier_delivery_charges_updated_at on public.supplier_delivery_charges;
create trigger trg_supplier_delivery_charges_updated_at
  before update on public.supplier_delivery_charges
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.suppliers enable row level security;
alter table public.supplier_quotations enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.cargo_agents enable row level security;
alter table public.freight_rates enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_purchase_orders enable row level security;
alter table public.shipment_items enable row level security;
alter table public.supplier_delivery_charges enable row level security;

-- Suppliers
drop policy if exists "suppliers_select" on public.suppliers;
create policy "suppliers_select" on public.suppliers for select
  to authenticated using (public.has_permission('suppliers', 'view'));
drop policy if exists "suppliers_insert" on public.suppliers;
create policy "suppliers_insert" on public.suppliers for insert
  to authenticated with check (public.has_permission('suppliers', 'create'));
drop policy if exists "suppliers_update" on public.suppliers;
create policy "suppliers_update" on public.suppliers for update
  to authenticated using (public.has_permission('suppliers', 'edit'))
  with check (public.has_permission('suppliers', 'edit'));
drop policy if exists "suppliers_delete" on public.suppliers;
create policy "suppliers_delete" on public.suppliers for delete
  to authenticated using (public.has_permission('suppliers', 'delete'));

-- Quotations
drop policy if exists "quotations_select" on public.supplier_quotations;
create policy "quotations_select" on public.supplier_quotations for select
  to authenticated using (public.has_permission('suppliers', 'view') or public.has_permission('purchases', 'view'));
drop policy if exists "quotations_manage" on public.supplier_quotations;
create policy "quotations_manage" on public.supplier_quotations for all
  to authenticated using (public.has_permission('suppliers', 'create') or public.has_permission('purchases', 'create'))
  with check (public.has_permission('suppliers', 'create') or public.has_permission('purchases', 'create'));

-- Purchase Orders & Items
drop policy if exists "po_select" on public.purchase_orders;
create policy "po_select" on public.purchase_orders for select
  to authenticated using (public.has_permission('purchases', 'view'));
drop policy if exists "po_insert" on public.purchase_orders;
create policy "po_insert" on public.purchase_orders for insert
  to authenticated with check (public.has_permission('purchases', 'create'));
drop policy if exists "po_update" on public.purchase_orders;
create policy "po_update" on public.purchase_orders for update
  to authenticated using (public.has_permission('purchases', 'edit') or public.has_permission('purchases', 'approve') or public.has_permission('purchases', 'cancel'))
  with check (public.has_permission('purchases', 'edit') or public.has_permission('purchases', 'approve') or public.has_permission('purchases', 'cancel'));
drop policy if exists "po_delete" on public.purchase_orders;
create policy "po_delete" on public.purchase_orders for delete
  to authenticated using (public.has_permission('purchases', 'delete') and status in ('draft', 'cancelled'));

drop policy if exists "po_items_select" on public.purchase_order_items;
create policy "po_items_select" on public.purchase_order_items for select
  to authenticated using (public.has_permission('purchases', 'view'));
drop policy if exists "po_items_manage" on public.purchase_order_items;
create policy "po_items_manage" on public.purchase_order_items for all
  to authenticated using (public.has_permission('purchases', 'create') or public.has_permission('purchases', 'edit'))
  with check (public.has_permission('purchases', 'create') or public.has_permission('purchases', 'edit'));

-- Cargo Agents & Freight Rates
drop policy if exists "cargo_agents_select" on public.cargo_agents;
create policy "cargo_agents_select" on public.cargo_agents for select
  to authenticated using (public.has_permission('cargo', 'view'));
drop policy if exists "cargo_agents_manage" on public.cargo_agents;
create policy "cargo_agents_manage" on public.cargo_agents for all
  to authenticated using (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'))
  with check (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'));

drop policy if exists "freight_rates_select" on public.freight_rates;
create policy "freight_rates_select" on public.freight_rates for select
  to authenticated using (public.has_permission('cargo', 'view'));
drop policy if exists "freight_rates_manage" on public.freight_rates;
create policy "freight_rates_manage" on public.freight_rates for all
  to authenticated using (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'))
  with check (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'));

-- Shipments, Linked POs, Shipment Items
drop policy if exists "shipments_select" on public.shipments;
create policy "shipments_select" on public.shipments for select
  to authenticated using (public.has_permission('cargo', 'view'));
drop policy if exists "shipments_manage" on public.shipments;
create policy "shipments_manage" on public.shipments for all
  to authenticated using (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'))
  with check (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'));

drop policy if exists "shipment_pos_select" on public.shipment_purchase_orders;
create policy "shipment_pos_select" on public.shipment_purchase_orders for select
  to authenticated using (public.has_permission('cargo', 'view'));
drop policy if exists "shipment_pos_manage" on public.shipment_purchase_orders;
create policy "shipment_pos_manage" on public.shipment_purchase_orders for all
  to authenticated using (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'))
  with check (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'));

drop policy if exists "shipment_items_select" on public.shipment_items;
create policy "shipment_items_select" on public.shipment_items for select
  to authenticated using (public.has_permission('cargo', 'view'));
drop policy if exists "shipment_items_manage" on public.shipment_items;
create policy "shipment_items_manage" on public.shipment_items for all
  to authenticated using (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'))
  with check (public.has_permission('cargo', 'create') or public.has_permission('cargo', 'edit'));

-- Supplier Delivery Charges
drop policy if exists "delivery_charges_select" on public.supplier_delivery_charges;
create policy "delivery_charges_select" on public.supplier_delivery_charges for select
  to authenticated using (public.has_permission('purchases', 'view') or public.has_permission('cargo', 'view'));
drop policy if exists "delivery_charges_manage" on public.supplier_delivery_charges;
create policy "delivery_charges_manage" on public.supplier_delivery_charges for all
  to authenticated using (public.has_permission('purchases', 'create') or public.has_permission('cargo', 'create'))
  with check (public.has_permission('purchases', 'create') or public.has_permission('cargo', 'create'));
