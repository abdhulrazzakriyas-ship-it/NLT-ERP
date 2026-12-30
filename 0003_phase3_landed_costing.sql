-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 3: Landed Cost Calculation Engine & Batches
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0002_phase2_suppliers_imports.sql.

-- ----------------------------------------------------------------------------
-- 1. Seed Import-Specific Expense Categories (if not already present)
-- ----------------------------------------------------------------------------
insert into public.expense_categories (name, expense_group, is_system) values
  ('China Cargo Handling', 'import', true),
  ('International Sea Freight', 'import', true),
  ('International Air Freight', 'import', true),
  ('Shipping Line Charges', 'import', true),
  ('Customs & Clearance', 'import', true),
  ('Port Charges', 'import', true),
  ('Import Local Transportation', 'import', true),
  ('Other Import Expenses', 'import', true)
on conflict (name) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Import Expenses per Shipment (Estimated vs Actual + Allocation Method)
-- ----------------------------------------------------------------------------
create table if not exists public.import_expenses (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  expense_category_id uuid references public.expense_categories(id) on delete set null,
  expense_name text not null,
  cost_stage text not null default 'estimated' check (cost_stage in ('estimated', 'actual')),
  allocation_method text not null default 'cbm' check (
    allocation_method in ('cbm', 'kg', 'quantity', 'value', 'equal', 'manual')
  ),
  currency text not null default 'USD',
  amount_foreign numeric(18,4) not null check (amount_foreign >= 0),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  exchange_rate_date date not null default current_date,
  amount_lkr numeric(18,2) generated always as (round(amount_foreign * exchange_rate, 2)) stored,
  reference_no text,
  expense_date date not null default current_date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_import_expenses_shipment on public.import_expenses (shipment_id, cost_stage);

drop trigger if exists trg_import_expenses_updated_at on public.import_expenses;
create trigger trg_import_expenses_updated_at
  before update on public.import_expenses
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Manual Allocations (used when allocation_method = 'manual')
-- ----------------------------------------------------------------------------
create table if not exists public.import_expense_manual_allocations (
  id uuid primary key default gen_random_uuid(),
  import_expense_id uuid not null references public.import_expenses(id) on delete cascade,
  shipment_item_id uuid not null references public.shipment_items(id) on delete cascade,
  allocated_lkr numeric(18,2) not null check (allocated_lkr >= 0),
  unique (import_expense_id, shipment_item_id)
);

-- ----------------------------------------------------------------------------
-- 4. Landed Cost Calculation Runs (Preserves Estimated vs Actual & Approvals)
-- ----------------------------------------------------------------------------
create table if not exists public.landed_cost_runs (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  cost_stage text not null check (cost_stage in ('estimated', 'actual')),
  total_supplier_lkr numeric(18,2) not null default 0,
  total_delivery_lkr numeric(18,2) not null default 0,
  total_import_expenses_lkr numeric(18,2) not null default 0,
  total_landed_cost_lkr numeric(18,2) not null default 0,
  is_approved boolean not null default false,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  calculated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (shipment_id, cost_stage)
);

create table if not exists public.landed_cost_item_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.landed_cost_runs(id) on delete cascade,
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  shipment_item_id uuid not null references public.shipment_items(id) on delete cascade,
  cost_stage text not null check (cost_stage in ('estimated', 'actual')),
  product_name text not null,
  sku text,
  carton_qty numeric(18,3) not null default 0,
  total_pieces numeric(18,3) not null default 0,
  supplier_cost_lkr numeric(18,2) not null default 0,
  allocated_delivery_lkr numeric(18,2) not null default 0,
  allocated_expenses_lkr numeric(18,2) not null default 0,
  total_landed_cost_lkr numeric(18,2) not null default 0,
  landed_cost_per_carton_lkr numeric(18,4) not null default 0,
  landed_cost_per_piece_lkr numeric(18,4) not null default 0,
  breakdown jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (run_id, shipment_item_id)
);

create index if not exists idx_landed_cost_results_shipment
  on public.landed_cost_item_results (shipment_id, cost_stage);

-- ----------------------------------------------------------------------------
-- 5. Batch-Specific Costing History (Never overwrites prior shipment batches)
-- ----------------------------------------------------------------------------
create table if not exists public.cost_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null unique,
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  shipment_item_id uuid not null references public.shipment_items(id) on delete restrict,
  product_name text not null,
  sku text,
  cost_stage text not null check (cost_stage in ('estimated', 'actual')),
  total_pieces numeric(18,3) not null default 0,
  total_landed_cost_lkr numeric(18,2) not null default 0,
  unit_landed_cost_lkr numeric(18,4) not null default 0,
  batch_date date not null default current_date,
  created_at timestamptz not null default timezone('utc', now()),
  unique (shipment_item_id)
);

create index if not exists idx_cost_batches_product on public.cost_batches (product_name, batch_date desc);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.import_expenses enable row level security;
alter table public.import_expense_manual_allocations enable row level security;
alter table public.landed_cost_runs enable row level security;
alter table public.landed_cost_item_results enable row level security;
alter table public.cost_batches enable row level security;

drop policy if exists "import_expenses_select" on public.import_expenses;
create policy "import_expenses_select" on public.import_expenses for select
  to authenticated using (public.has_permission('landed_cost', 'view') or public.has_permission('cargo', 'view'));
drop policy if exists "import_expenses_manage" on public.import_expenses;
create policy "import_expenses_manage" on public.import_expenses for all
  to authenticated using (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'edit'))
  with check (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'edit'));

drop policy if exists "manual_alloc_select" on public.import_expense_manual_allocations;
create policy "manual_alloc_select" on public.import_expense_manual_allocations for select
  to authenticated using (public.has_permission('landed_cost', 'view'));
drop policy if exists "manual_alloc_manage" on public.import_expense_manual_allocations;
create policy "manual_alloc_manage" on public.import_expense_manual_allocations for all
  to authenticated using (public.has_permission('landed_cost', 'edit') or public.has_permission('landed_cost', 'create'))
  with check (public.has_permission('landed_cost', 'edit') or public.has_permission('landed_cost', 'create'));

drop policy if exists "landed_runs_select" on public.landed_cost_runs;
create policy "landed_runs_select" on public.landed_cost_runs for select
  to authenticated using (public.has_permission('landed_cost', 'view'));
drop policy if exists "landed_runs_manage" on public.landed_cost_runs;
create policy "landed_runs_manage" on public.landed_cost_runs for all
  to authenticated using (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'))
  with check (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'));

drop policy if exists "landed_results_select" on public.landed_cost_item_results;
create policy "landed_results_select" on public.landed_cost_item_results for select
  to authenticated using (public.has_permission('landed_cost', 'view'));
drop policy if exists "landed_results_manage" on public.landed_cost_item_results;
create policy "landed_results_manage" on public.landed_cost_item_results for all
  to authenticated using (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'))
  with check (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'));

drop policy if exists "cost_batches_select" on public.cost_batches;
create policy "cost_batches_select" on public.cost_batches for select
  to authenticated using (public.has_permission('landed_cost', 'view') or public.has_permission('inventory', 'view'));
drop policy if exists "cost_batches_manage" on public.cost_batches;
create policy "cost_batches_manage" on public.cost_batches for all
  to authenticated using (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'))
  with check (public.has_permission('landed_cost', 'create') or public.has_permission('landed_cost', 'approve'));
