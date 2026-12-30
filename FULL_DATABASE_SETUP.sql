-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 1: Foundation Schema, RBAC, Settings & Audit
-- ============================================================================
-- Safe to run in Supabase SQL Editor. Uses numeric types for financial values,
-- timezone-aware timestamps, and strict Row Level Security (RLS).

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Utility: updated_at trigger function
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Roles & Permissions (RBAC)
-- ----------------------------------------------------------------------------
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text,
  is_system boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_roles_updated_at on public.roles;
create trigger trg_roles_updated_at
  before update on public.roles
  for each row execute function public.set_updated_at();

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  module text not null,
  action text not null check (
    action in ('view', 'create', 'edit', 'delete', 'approve', 'cancel', 'export', 'print', 'share')
  ),
  allowed boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (role_id, module, action)
);

create index if not exists idx_role_permissions_role_module
  on public.role_permissions (role_id, module);

drop trigger if exists trg_role_permissions_updated_at on public.role_permissions;
create trigger trg_role_permissions_updated_at
  before update on public.role_permissions
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. User Profiles (linked to auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text,
  whatsapp_number text,
  avatar_url text,
  role_id uuid references public.roles(id) on delete set null,
  is_active boolean not null default false,
  theme_mode text not null default 'system' check (theme_mode in ('light', 'dark', 'system')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_user_profiles_role on public.user_profiles (role_id);

drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Security Helper Functions (used by RLS & Server Checks)
-- ----------------------------------------------------------------------------
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles up
    join public.roles r on r.id = up.role_id
    where up.id = auth.uid()
      and up.is_active = true
      and r.slug = 'owner'
  );
$$;

create or replace function public.has_permission(p_module text, p_action text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.user_profiles up
      join public.role_permissions rp on rp.role_id = up.role_id
      where up.id = auth.uid()
        and up.is_active = true
        and rp.module = p_module
        and rp.action = p_action
        and rp.allowed = true
    );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_profiles up
    where up.id = auth.uid()
      and up.is_active = true
  );
$$;

-- ----------------------------------------------------------------------------
-- 5. Audit Logs (Immutable to ordinary users)
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_email text,
  module text not null,
  action text not null,
  record_id text,
  record_label text,
  previous_values jsonb,
  new_values jsonb,
  reason text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_module on public.audit_logs (module, created_at desc);

create or replace function public.log_audit_event(
  p_module text,
  p_action text,
  p_record_id text default null,
  p_record_label text default null,
  p_previous_values jsonb default null,
  p_new_values jsonb default null,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_id uuid;
begin
  select email into v_email from auth.users where id = auth.uid();

  insert into public.audit_logs (
    user_id, user_email, module, action, record_id, record_label,
    previous_values, new_values, reason
  ) values (
    auth.uid(), v_email, p_module, p_action, p_record_id, p_record_label,
    p_previous_values, p_new_values, p_reason
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Business Settings (Singleton)
-- ----------------------------------------------------------------------------
create table if not exists public.business_settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'NEXUZ LANKA TRADING',
  legal_name text not null default 'NEXUZ LANKA TRADING',
  logo_url text,
  address text default 'Colombo, Sri Lanka',
  phone text,
  whatsapp text,
  email text,
  website text,
  tax_reg_no text,
  base_currency text not null default 'LKR',
  supported_currencies text[] not null default array['LKR', 'USD', 'CNY'],
  financial_year_start_month integer not null default 4 check (financial_year_start_month between 1 and 12),
  financial_year_start_day integer not null default 1 check (financial_year_start_day between 1 and 31),
  inventory_valuation_method text not null default 'FIFO' check (inventory_valuation_method in ('FIFO', 'WEIGHTED_AVERAGE')),
  allow_negative_stock boolean not null default false,
  default_tax_rate numeric(6,4) not null default 0,
  invoice_prefix text not null default 'INV-',
  po_prefix text not null default 'PO-',
  shipment_prefix text not null default 'SHP-',
  delivery_note_prefix text not null default 'DN-',
  receipt_prefix text not null default 'REC-',
  expense_prefix text not null default 'EXP-',
  credit_note_prefix text not null default 'CN-',
  whatsapp_enabled boolean not null default false,
  whatsapp_business_phone_id text,
  whatsapp_waba_id text,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_business_settings_updated_at on public.business_settings;
create trigger trg_business_settings_updated_at
  before update on public.business_settings
  for each row execute function public.set_updated_at();

insert into public.business_settings (id) values (1) on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 7. Foundational Reference Tables (Settings-managed)
-- ----------------------------------------------------------------------------
create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  from_currency text not null,
  to_currency text not null default 'LKR',
  rate numeric(18,6) not null check (rate > 0),
  effective_date date not null default current_date,
  source text default 'Manual',
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_exchange_rates_pair_date
  on public.exchange_rates (from_currency, to_currency, effective_date desc);

create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  address text,
  phone text,
  manager_name text,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_warehouses_updated_at on public.warehouses;
create trigger trg_warehouses_updated_at
  before update on public.warehouses
  for each row execute function public.set_updated_at();

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  parent_id uuid references public.product_categories(id) on delete set null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_product_categories_updated_at on public.product_categories;
create trigger trg_product_categories_updated_at
  before update on public.product_categories
  for each row execute function public.set_updated_at();

create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  expense_group text not null default 'operating' check (
    expense_group in ('import', 'operating', 'capital', 'owner')
  ),
  description text,
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_expense_categories_updated_at on public.expense_categories;
create trigger trg_expense_categories_updated_at
  before update on public.expense_categories
  for each row execute function public.set_updated_at();

create table if not exists public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  account_type text not null check (account_type in ('cash', 'bank', 'mobile_wallet', 'other')),
  bank_name text,
  account_number text,
  branch text,
  currency text not null default 'LKR',
  opening_balance numeric(18,2) not null default 0,
  current_balance numeric(18,2) not null default 0,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_cash_accounts_updated_at on public.cash_accounts;
create trigger trg_cash_accounts_updated_at
  before update on public.cash_accounts
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Seed Built-in Roles, Default Permissions & Reference Data
-- ----------------------------------------------------------------------------
insert into public.roles (name, slug, description, is_system) values
  ('Owner / Super Admin', 'owner', 'Full unrestricted access across all ERP modules and settings', true),
  ('Manager', 'manager', 'Operational oversight across imports, inventory, sales, and reports', true),
  ('Import Officer', 'import_officer', 'Manage suppliers, purchase orders, cargo agents, shipments, and landed costs', true),
  ('Inventory Officer', 'inventory_officer', 'Manage products, warehouses, stock movements, adjustments, and stocktaking', true),
  ('Salesperson', 'salesperson', 'Manage customers, sales orders, invoices, delivery notes, and receipts', true),
  ('Accountant', 'accountant', 'Manage finance, cashbook, expenses, payments, bank reconciliation, and P&L reports', true)
on conflict (slug) do nothing;

-- Seed default permissions for non-owner roles (Owner always passes via is_owner())
do $$
declare
  v_role_id uuid;
  v_modules text[] := array[
    'dashboard', 'suppliers', 'purchases', 'cargo', 'landed_cost',
    'inventory', 'pricing', 'sales', 'customers', 'finance',
    'expenses', 'reports', 'documents', 'whatsapp', 'settings', 'users', 'audit_logs'
  ];
  v_actions text[] := array['view', 'create', 'edit', 'delete', 'approve', 'cancel', 'export', 'print', 'share'];
  m text;
  a text;
begin
  -- Manager: view/create/edit/approve/export/print/share on operational modules, view audit_logs
  select id into v_role_id from public.roles where slug = 'manager';
  if v_role_id is not null then
    foreach m in array v_modules loop
      foreach a in array v_actions loop
        insert into public.role_permissions (role_id, module, action, allowed)
        values (
          v_role_id, m, a,
          case
            when m in ('users', 'settings') then a = 'view'
            when m = 'audit_logs' then a = 'view'
            when a = 'delete' then false
            else true
          end
        )
        on conflict (role_id, module, action) do nothing;
      end loop;
    end loop;
  end if;

  -- Import Officer
  select id into v_role_id from public.roles where slug = 'import_officer';
  if v_role_id is not null then
    foreach m in array v_modules loop
      foreach a in array v_actions loop
        insert into public.role_permissions (role_id, module, action, allowed)
        values (
          v_role_id, m, a,
          (m in ('dashboard', 'suppliers', 'purchases', 'cargo', 'landed_cost', 'documents', 'whatsapp')
            and a in ('view', 'create', 'edit', 'export', 'print', 'share'))
          or (m in ('inventory', 'reports') and a = 'view')
        )
        on conflict (role_id, module, action) do nothing;
      end loop;
    end loop;
  end if;

  -- Inventory Officer
  select id into v_role_id from public.roles where slug = 'inventory_officer';
  if v_role_id is not null then
    foreach m in array v_modules loop
      foreach a in array v_actions loop
        insert into public.role_permissions (role_id, module, action, allowed)
        values (
          v_role_id, m, a,
          (m in ('inventory', 'documents') and a in ('view', 'create', 'edit', 'export', 'print'))
          or (m in ('dashboard', 'reports') and a = 'view')
        )
        on conflict (role_id, module, action) do nothing;
      end loop;
    end loop;
  end if;

  -- Salesperson
  select id into v_role_id from public.roles where slug = 'salesperson';
  if v_role_id is not null then
    foreach m in array v_modules loop
      foreach a in array v_actions loop
        insert into public.role_permissions (role_id, module, action, allowed)
        values (
          v_role_id, m, a,
          (m in ('sales', 'customers', 'whatsapp') and a in ('view', 'create', 'edit', 'print', 'share'))
          or (m in ('dashboard', 'inventory', 'pricing') and a = 'view')
        )
        on conflict (role_id, module, action) do nothing;
      end loop;
    end loop;
  end if;

  -- Accountant
  select id into v_role_id from public.roles where slug = 'accountant';
  if v_role_id is not null then
    foreach m in array v_modules loop
      foreach a in array v_actions loop
        insert into public.role_permissions (role_id, module, action, allowed)
        values (
          v_role_id, m, a,
          (m in ('finance', 'expenses', 'reports', 'documents') and a in ('view', 'create', 'edit', 'approve', 'export', 'print'))
          or (m in ('dashboard', 'suppliers', 'purchases', 'cargo', 'landed_cost', 'sales', 'customers', 'audit_logs') and a = 'view')
        )
        on conflict (role_id, module, action) do nothing;
      end loop;
    end loop;
  end if;
end $$;

insert into public.warehouses (code, name, address, is_default)
values ('WH-MAIN', 'Main Warehouse', 'Colombo, Sri Lanka', true)
on conflict (code) do nothing;

insert into public.cash_accounts (name, account_type, currency, opening_balance, current_balance)
values ('Main Cash Account', 'cash', 'LKR', 0, 0)
on conflict (name) do nothing;

insert into public.expense_categories (name, expense_group, is_system) values
  ('Local Transportation', 'operating', true),
  ('Lorry Charges', 'operating', true),
  ('Fuel', 'operating', true),
  ('Warehouse Rent', 'operating', true),
  ('Electricity', 'operating', true),
  ('Water', 'operating', true),
  ('Maintenance', 'operating', true),
  ('Office Expenses', 'operating', true),
  ('Salaries', 'operating', true),
  ('Allowances', 'operating', true),
  ('Bank Charges', 'operating', true),
  ('Telephone & Internet', 'operating', true),
  ('Packaging', 'operating', true),
  ('Marketing', 'operating', true),
  ('Other Expenses', 'operating', true)
on conflict (name) do nothing;

-- ----------------------------------------------------------------------------
-- 9. Auth Signup Bootstrap Trigger (First user becomes Owner / Super Admin)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_exists boolean;
  v_owner_role_id uuid;
begin
  select exists (
    select 1
    from public.user_profiles up
    join public.roles r on r.id = up.role_id
    where r.slug = 'owner'
  ) into v_owner_exists;

  if not v_owner_exists then
    select id into v_owner_role_id from public.roles where slug = 'owner' limit 1;
    insert into public.user_profiles (id, email, full_name, role_id, is_active)
    values (
      new.id,
      coalesce(new.email, ''),
      coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
      v_owner_role_id,
      true
    )
    on conflict (id) do nothing;
  else
    insert into public.user_profiles (id, email, full_name, role_id, is_active)
    values (
      new.id,
      coalesce(new.email, ''),
      coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
      null,
      false
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.bootstrap_my_profile()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_owner_exists boolean;
  v_owner_role_id uuid;
begin
  if v_uid is null then return; end if;
  if exists (select 1 from public.user_profiles where id = v_uid) then return; end if;

  select email into v_email from auth.users where id = v_uid;
  select exists (
    select 1 from public.user_profiles up join public.roles r on r.id = up.role_id where r.slug = 'owner'
  ) into v_owner_exists;

  if not v_owner_exists then
    select id into v_owner_role_id from public.roles where slug = 'owner' limit 1;
    insert into public.user_profiles (id, email, full_name, role_id, is_active)
    values (v_uid, coalesce(v_email, ''), split_part(coalesce(v_email, ''), '@', 1), v_owner_role_id, true)
    on conflict (id) do nothing;
  else
    insert into public.user_profiles (id, email, full_name, role_id, is_active)
    values (v_uid, coalesce(v_email, ''), split_part(coalesce(v_email, ''), '@', 1), null, false)
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_profiles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.business_settings enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.warehouses enable row level security;
alter table public.product_categories enable row level security;
alter table public.expense_categories enable row level security;
alter table public.cash_accounts enable row level security;

-- roles
drop policy if exists "roles_select" on public.roles;
create policy "roles_select" on public.roles for select
  to authenticated using (public.is_active_user());

drop policy if exists "roles_manage" on public.roles;
create policy "roles_manage" on public.roles for all
  to authenticated using (public.has_permission('users', 'edit') or public.is_owner())
  with check (public.has_permission('users', 'edit') or public.is_owner());

-- role_permissions
drop policy if exists "role_permissions_select" on public.role_permissions;
create policy "role_permissions_select" on public.role_permissions for select
  to authenticated using (public.is_active_user());

drop policy if exists "role_permissions_manage" on public.role_permissions;
create policy "role_permissions_manage" on public.role_permissions for all
  to authenticated using (public.has_permission('users', 'edit') or public.is_owner())
  with check (public.has_permission('users', 'edit') or public.is_owner());

-- user_profiles: users can always read & update their own profile (except role_id/is_active);
-- user managers can read/update all profiles.
drop policy if exists "user_profiles_select_self_or_manager" on public.user_profiles;
create policy "user_profiles_select_self_or_manager" on public.user_profiles for select
  to authenticated using (id = auth.uid() or public.has_permission('users', 'view'));

drop policy if exists "user_profiles_update_manager" on public.user_profiles;
create policy "user_profiles_update_manager" on public.user_profiles for update
  to authenticated using (id = auth.uid() or public.has_permission('users', 'edit'))
  with check (id = auth.uid() or public.has_permission('users', 'edit'));

-- Prevent non-admins from escalating their own role_id or is_active
create or replace function public.protect_user_profile_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_owner() or public.has_permission('users', 'edit')) then
    if new.role_id is distinct from old.role_id or new.is_active is distinct from old.is_active then
      raise exception 'Only authorised administrators may change user role or active status';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_user_profile_privileges on public.user_profiles;
create trigger trg_protect_user_profile_privileges
  before update on public.user_profiles
  for each row execute function public.protect_user_profile_privilege_columns();

-- audit_logs: read-only for authorised viewers; no direct update/delete
drop policy if exists "audit_logs_select" on public.audit_logs;
create policy "audit_logs_select" on public.audit_logs for select
  to authenticated using (public.has_permission('audit_logs', 'view'));

-- business_settings
drop policy if exists "business_settings_select" on public.business_settings;
create policy "business_settings_select" on public.business_settings for select
  to authenticated using (public.is_active_user());

drop policy if exists "business_settings_update" on public.business_settings;
create policy "business_settings_update" on public.business_settings for update
  to authenticated using (public.has_permission('settings', 'edit'))
  with check (public.has_permission('settings', 'edit'));

-- exchange_rates
drop policy if exists "exchange_rates_select" on public.exchange_rates;
create policy "exchange_rates_select" on public.exchange_rates for select
  to authenticated using (public.is_active_user());

drop policy if exists "exchange_rates_insert" on public.exchange_rates;
create policy "exchange_rates_insert" on public.exchange_rates for insert
  to authenticated with check (public.has_permission('settings', 'create') or public.has_permission('landed_cost', 'create'));

-- warehouses
drop policy if exists "warehouses_select" on public.warehouses;
create policy "warehouses_select" on public.warehouses for select
  to authenticated using (public.is_active_user());

drop policy if exists "warehouses_manage" on public.warehouses;
create policy "warehouses_manage" on public.warehouses for all
  to authenticated using (public.has_permission('settings', 'edit') or public.has_permission('inventory', 'edit'))
  with check (public.has_permission('settings', 'edit') or public.has_permission('inventory', 'edit'));

-- product_categories
drop policy if exists "product_categories_select" on public.product_categories;
create policy "product_categories_select" on public.product_categories for select
  to authenticated using (public.is_active_user());

drop policy if exists "product_categories_manage" on public.product_categories;
create policy "product_categories_manage" on public.product_categories for all
  to authenticated using (public.has_permission('settings', 'edit') or public.has_permission('inventory', 'edit'))
  with check (public.has_permission('settings', 'edit') or public.has_permission('inventory', 'edit'));

-- expense_categories
drop policy if exists "expense_categories_select" on public.expense_categories;
create policy "expense_categories_select" on public.expense_categories for select
  to authenticated using (public.is_active_user());

drop policy if exists "expense_categories_manage" on public.expense_categories;
create policy "expense_categories_manage" on public.expense_categories for all
  to authenticated using (public.has_permission('settings', 'edit') or public.has_permission('expenses', 'edit'))
  with check (public.has_permission('settings', 'edit') or public.has_permission('expenses', 'edit'));

-- cash_accounts
drop policy if exists "cash_accounts_select" on public.cash_accounts;
create policy "cash_accounts_select" on public.cash_accounts for select
  to authenticated using (public.is_active_user());

drop policy if exists "cash_accounts_manage" on public.cash_accounts;
create policy "cash_accounts_manage" on public.cash_accounts for all
  to authenticated using (public.has_permission('settings', 'edit') or public.has_permission('finance', 'edit'))
  with check (public.has_permission('settings', 'edit') or public.has_permission('finance', 'edit'));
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
-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 6: Finance, Cashbook, Expenses & Reconciliation
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0005_phase5_customers_sales.sql.

-- ----------------------------------------------------------------------------
-- 1. Cashbook Transactions (Unified Account Ledger)
-- ----------------------------------------------------------------------------
create table if not exists public.cashbook_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.cash_accounts(id) on delete restrict,
  tx_type text not null check (
    tx_type in (
      'customer_receipt', 'supplier_payment', 'expense',
      'transfer_in', 'transfer_out',
      'owner_contribution', 'owner_withdrawal'
    )
  ),
  direction text not null check (direction in ('in', 'out')),
  amount_lkr numeric(18,2) not null check (amount_lkr > 0),
  currency text not null default 'LKR',
  amount_foreign numeric(18,4),
  exchange_rate numeric(18,6) not null default 1,
  tx_date date not null default current_date,
  payment_method text not null default 'Cash',
  reference_no text,
  party_name text,
  related_table text,
  related_id uuid,
  idempotency_key text unique,
  is_reconciled boolean not null default false,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_cashbook_account_date on public.cashbook_transactions (account_id, tx_date desc);
create index if not exists idx_cashbook_type on public.cashbook_transactions (tx_type, tx_date desc);

-- ----------------------------------------------------------------------------
-- 2. Customer Receipts
-- ----------------------------------------------------------------------------
create table if not exists public.customer_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  idempotency_key text unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  invoice_id uuid references public.sales_invoices(id) on delete restrict,
  account_id uuid not null references public.cash_accounts(id) on delete restrict,
  amount_lkr numeric(18,2) not null check (amount_lkr > 0),
  receipt_date date not null default current_date,
  payment_method text not null default 'Cash',
  reference_no text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 3. Supplier Payments
-- ----------------------------------------------------------------------------
create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  payment_number text not null unique,
  idempotency_key text unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  account_id uuid not null references public.cash_accounts(id) on delete restrict,
  currency text not null default 'LKR',
  amount_foreign numeric(18,4) not null check (amount_foreign > 0),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  amount_lkr numeric(18,2) generated always as (round(amount_foreign * exchange_rate, 2)) stored,
  payment_date date not null default current_date,
  payment_method text not null default 'Bank Transfer',
  reference_no text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 4. Expenses (Operating / Capital / Owner â€” separate from capitalised imports)
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_number text not null unique,
  idempotency_key text unique,
  expense_category_id uuid not null references public.expense_categories(id) on delete restrict,
  expense_group text not null default 'operating' check (
    expense_group in ('import', 'operating', 'capital', 'owner')
  ),
  account_id uuid not null references public.cash_accounts(id) on delete restrict,
  description text not null,
  payee text,
  currency text not null default 'LKR',
  amount_foreign numeric(18,4) not null check (amount_foreign > 0),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  amount_lkr numeric(18,2) generated always as (round(amount_foreign * exchange_rate, 2)) stored,
  expense_date date not null default current_date,
  payment_method text not null default 'Cash',
  reference_no text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_expenses_date_group on public.expenses (expense_date desc, expense_group);

-- ----------------------------------------------------------------------------
-- 5. Bank Statement Lines (for Reconciliation)
-- ----------------------------------------------------------------------------
create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.cash_accounts(id) on delete cascade,
  tx_date date not null,
  description text not null,
  reference_no text,
  amount_lkr numeric(18,2) not null,
  direction text not null check (direction in ('in', 'out')),
  matched_cashbook_id uuid references public.cashbook_transactions(id) on delete set null,
  status text not null default 'unmatched' check (status in ('unmatched', 'matched', 'duplicate')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 6. Atomic Finance RPCs (Idempotent & Balance-Consistent)
-- ----------------------------------------------------------------------------
create or replace function public.record_customer_receipt_atomic(
  p_receipt_number text,
  p_idempotency_key text,
  p_customer_id uuid,
  p_invoice_id uuid,
  p_account_id uuid,
  p_amount_lkr numeric,
  p_receipt_date date,
  p_payment_method text,
  p_reference_no text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_rec_id uuid;
  v_inv record;
  v_new_paid numeric(18,2);
begin
  if not (public.has_permission('finance', 'create') or public.has_permission('sales', 'create')) then
    raise exception 'Permission denied';
  end if;
  if p_idempotency_key is not null then
    select id into v_existing from public.customer_receipts where idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;
  if p_amount_lkr <= 0 then raise exception 'Amount must be greater than zero'; end if;

  if p_invoice_id is not null then
    select * into v_inv from public.sales_invoices where id = p_invoice_id for update;
    if not found then raise exception 'Invoice not found'; end if;
    if v_inv.status = 'cancelled' then raise exception 'Cannot receive payment for cancelled invoice'; end if;
    v_new_paid := v_inv.amount_paid_lkr + p_amount_lkr;
    update public.sales_invoices
    set amount_paid_lkr = v_new_paid,
        status = case when v_new_paid >= total_lkr then 'paid' else 'partial' end
    where id = p_invoice_id;
  end if;

  insert into public.customer_receipts (
    receipt_number, idempotency_key, customer_id, invoice_id, account_id,
    amount_lkr, receipt_date, payment_method, reference_no, notes, created_by
  ) values (
    p_receipt_number, p_idempotency_key, p_customer_id, p_invoice_id, p_account_id,
    p_amount_lkr, coalesce(p_receipt_date, current_date), coalesce(p_payment_method, 'Cash'),
    p_reference_no, p_notes, auth.uid()
  ) returning id into v_rec_id;

  update public.cash_accounts set current_balance = current_balance + p_amount_lkr where id = p_account_id;

  insert into public.cashbook_transactions (
    account_id, tx_type, direction, amount_lkr, tx_date, payment_method,
    reference_no, related_table, related_id, idempotency_key, notes, created_by
  ) values (
    p_account_id, 'customer_receipt', 'in', p_amount_lkr, coalesce(p_receipt_date, current_date),
    coalesce(p_payment_method, 'Cash'), p_reference_no, 'customer_receipts', v_rec_id,
    'CB-' || coalesce(p_idempotency_key, v_rec_id::text), p_notes, auth.uid()
  );

  perform public.log_audit_event('finance', 'customer_receipt', v_rec_id::text, p_receipt_number, null, jsonb_build_object('amount_lkr', p_amount_lkr));
  return v_rec_id;
end;
$$;

create or replace function public.record_supplier_payment_atomic(
  p_payment_number text,
  p_idempotency_key text,
  p_supplier_id uuid,
  p_po_id uuid,
  p_account_id uuid,
  p_currency text,
  p_amount_foreign numeric,
  p_exchange_rate numeric,
  p_payment_date date,
  p_payment_method text,
  p_reference_no text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_pay_id uuid;
  v_lkr numeric(18,2);
begin
  if not public.has_permission('finance', 'create') then raise exception 'Permission denied'; end if;
  if p_idempotency_key is not null then
    select id into v_existing from public.supplier_payments where idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;

  v_lkr := round(p_amount_foreign * p_exchange_rate, 2);

  insert into public.supplier_payments (
    payment_number, idempotency_key, supplier_id, purchase_order_id, account_id,
    currency, amount_foreign, exchange_rate, payment_date, payment_method, reference_no, notes, created_by
  ) values (
    p_payment_number, p_idempotency_key, p_supplier_id, p_po_id, p_account_id,
    p_currency, p_amount_foreign, p_exchange_rate, coalesce(p_payment_date, current_date),
    coalesce(p_payment_method, 'Bank Transfer'), p_reference_no, p_notes, auth.uid()
  ) returning id into v_pay_id;

  update public.cash_accounts set current_balance = current_balance - v_lkr where id = p_account_id;

  insert into public.cashbook_transactions (
    account_id, tx_type, direction, amount_lkr, currency, amount_foreign, exchange_rate,
    tx_date, payment_method, reference_no, related_table, related_id, idempotency_key, notes, created_by
  ) values (
    p_account_id, 'supplier_payment', 'out', v_lkr, p_currency, p_amount_foreign, p_exchange_rate,
    coalesce(p_payment_date, current_date), coalesce(p_payment_method, 'Bank Transfer'), p_reference_no,
    'supplier_payments', v_pay_id, 'CB-' || coalesce(p_idempotency_key, v_pay_id::text), p_notes, auth.uid()
  );

  perform public.log_audit_event('finance', 'supplier_payment', v_pay_id::text, p_payment_number, null, jsonb_build_object('amount_lkr', v_lkr));
  return v_pay_id;
end;
$$;

create or replace function public.record_expense_atomic(
  p_expense_number text,
  p_idempotency_key text,
  p_category_id uuid,
  p_account_id uuid,
  p_description text,
  p_payee text,
  p_currency text,
  p_amount_foreign numeric,
  p_exchange_rate numeric,
  p_expense_date date,
  p_payment_method text,
  p_reference_no text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing uuid;
  v_exp_id uuid;
  v_group text;
  v_lkr numeric(18,2);
begin
  if not (public.has_permission('expenses', 'create') or public.has_permission('finance', 'create')) then
    raise exception 'Permission denied';
  end if;
  if p_idempotency_key is not null then
    select id into v_existing from public.expenses where idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;

  select expense_group into v_group from public.expense_categories where id = p_category_id;
  v_lkr := round(p_amount_foreign * p_exchange_rate, 2);

  insert into public.expenses (
    expense_number, idempotency_key, expense_category_id, expense_group, account_id,
    description, payee, currency, amount_foreign, exchange_rate, expense_date, payment_method, reference_no, notes, created_by
  ) values (
    p_expense_number, p_idempotency_key, p_category_id, coalesce(v_group, 'operating'), p_account_id,
    p_description, p_payee, p_currency, p_amount_foreign, p_exchange_rate, coalesce(p_expense_date, current_date),
    coalesce(p_payment_method, 'Cash'), p_reference_no, p_notes, auth.uid()
  ) returning id into v_exp_id;

  update public.cash_accounts set current_balance = current_balance - v_lkr where id = p_account_id;

  insert into public.cashbook_transactions (
    account_id, tx_type, direction, amount_lkr, currency, amount_foreign, exchange_rate,
    tx_date, payment_method, reference_no, party_name, related_table, related_id, idempotency_key, notes, created_by
  ) values (
    p_account_id, 'expense', 'out', v_lkr, p_currency, p_amount_foreign, p_exchange_rate,
    coalesce(p_expense_date, current_date), coalesce(p_payment_method, 'Cash'), p_reference_no,
    p_payee, 'expenses', v_exp_id, 'CB-' || coalesce(p_idempotency_key, v_exp_id::text), p_description, auth.uid()
  );

  perform public.log_audit_event('expenses', 'create', v_exp_id::text, p_expense_number, null, jsonb_build_object('amount_lkr', v_lkr, 'group', v_group));
  return v_exp_id;
end;
$$;

create or replace function public.record_account_transfer_atomic(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_lkr numeric,
  p_tx_date date,
  p_reference_no text,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('finance', 'create') then raise exception 'Permission denied'; end if;
  if p_from_account_id = p_to_account_id then raise exception 'Source and destination accounts must differ'; end if;
  if p_amount_lkr <= 0 then raise exception 'Transfer amount must be positive'; end if;

  update public.cash_accounts set current_balance = current_balance - p_amount_lkr where id = p_from_account_id;
  update public.cash_accounts set current_balance = current_balance + p_amount_lkr where id = p_to_account_id;

  insert into public.cashbook_transactions (
    account_id, tx_type, direction, amount_lkr, tx_date, payment_method, reference_no, notes, created_by
  ) values
    (p_from_account_id, 'transfer_out', 'out', p_amount_lkr, coalesce(p_tx_date, current_date), 'Transfer', p_reference_no, p_notes, auth.uid()),
    (p_to_account_id, 'transfer_in', 'in', p_amount_lkr, coalesce(p_tx_date, current_date), 'Transfer', p_reference_no, p_notes, auth.uid());

  perform public.log_audit_event('finance', 'account_transfer', p_from_account_id::text, p_reference_no, null, jsonb_build_object('amount_lkr', p_amount_lkr, 'to', p_to_account_id));
end;
$$;

create or replace function public.record_owner_tx_atomic(
  p_account_id uuid,
  p_tx_type text,
  p_amount_lkr numeric,
  p_tx_date date,
  p_reference_no text,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dir text;
begin
  if not public.has_permission('finance', 'create') then raise exception 'Permission denied'; end if;
  if p_tx_type not in ('owner_contribution', 'owner_withdrawal') then
    raise exception 'Invalid owner transaction type';
  end if;
  v_dir := case when p_tx_type = 'owner_contribution' then 'in' else 'out' end;

  update public.cash_accounts
  set current_balance = current_balance + (case when v_dir = 'in' then p_amount_lkr else -p_amount_lkr end)
  where id = p_account_id;

  insert into public.cashbook_transactions (
    account_id, tx_type, direction, amount_lkr, tx_date, payment_method, reference_no, notes, created_by
  ) values (
    p_account_id, p_tx_type, v_dir, p_amount_lkr, coalesce(p_tx_date, current_date), 'Owner', p_reference_no, p_notes, auth.uid()
  );

  perform public.log_audit_event('finance', p_tx_type, p_account_id::text, p_reference_no, null, jsonb_build_object('amount_lkr', p_amount_lkr));
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.cashbook_transactions enable row level security;
alter table public.customer_receipts enable row level security;
alter table public.supplier_payments enable row level security;
alter table public.expenses enable row level security;
alter table public.bank_statement_lines enable row level security;

drop policy if exists "cashbook_select" on public.cashbook_transactions;
create policy "cashbook_select" on public.cashbook_transactions for select
  to authenticated using (public.has_permission('finance', 'view'));

drop policy if exists "receipts_select" on public.customer_receipts;
create policy "receipts_select" on public.customer_receipts for select
  to authenticated using (public.has_permission('finance', 'view') or public.has_permission('sales', 'view'));

drop policy if exists "sup_payments_select" on public.supplier_payments;
create policy "sup_payments_select" on public.supplier_payments for select
  to authenticated using (public.has_permission('finance', 'view') or public.has_permission('suppliers', 'view'));

drop policy if exists "expenses_select" on public.expenses;
create policy "expenses_select" on public.expenses for select
  to authenticated using (public.has_permission('expenses', 'view') or public.has_permission('finance', 'view'));

drop policy if exists "bank_stmt_select" on public.bank_statement_lines;
create policy "bank_stmt_select" on public.bank_statement_lines for select
  to authenticated using (public.has_permission('finance', 'view'));
drop policy if exists "bank_stmt_manage" on public.bank_statement_lines;
create policy "bank_stmt_manage" on public.bank_statement_lines for all
  to authenticated using (public.has_permission('finance', 'create') or public.has_permission('finance', 'edit'))
  with check (public.has_permission('finance', 'create') or public.has_permission('finance', 'edit'));
-- ============================================================================
-- NEXUZ LANKA TRADING ERP - Phase 7: Document Management & WhatsApp Logs
-- ============================================================================
-- Run this in Supabase SQL Editor AFTER 0006_phase6_finance_expenses.sql.

-- ----------------------------------------------------------------------------
-- 1. Supabase Storage Bucket for ERP Documents (Private with RLS)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'erp-documents',
  'erp-documents',
  false,
  10485760, -- 10 MB limit
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
)
on conflict (id) do nothing;

drop policy if exists "erp_docs_storage_select" on storage.objects;
create policy "erp_docs_storage_select" on storage.objects for select
  to authenticated using (bucket_id = 'erp-documents' and public.has_permission('documents', 'view'));

drop policy if exists "erp_docs_storage_insert" on storage.objects;
create policy "erp_docs_storage_insert" on storage.objects for insert
  to authenticated with check (bucket_id = 'erp-documents' and public.has_permission('documents', 'create'));

drop policy if exists "erp_docs_storage_delete" on storage.objects;
create policy "erp_docs_storage_delete" on storage.objects for delete
  to authenticated using (bucket_id = 'erp-documents' and public.has_permission('documents', 'delete'));

-- ----------------------------------------------------------------------------
-- 2. Documents Metadata Table
-- ----------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  document_type text not null check (
    document_type in (
      'supplier_quotation', 'supplier_invoice', 'purchase_order',
      'cargo_invoice', 'freight_bill', 'customs_document',
      'shipping_document', 'payment_receipt', 'customer_invoice',
      'delivery_note', 'bank_statement', 'product_image', 'other'
    )
  ),
  entity_type text check (
    entity_type in ('supplier', 'customer', 'product', 'purchase_order', 'shipment', 'expense', 'payment', 'invoice', 'general')
  ),
  entity_id uuid,
  entity_label text,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  file_size_bytes bigint,
  notes text,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_documents_type on public.documents (document_type, created_at desc);
create index if not exists idx_documents_entity on public.documents (entity_type, entity_id);

-- ----------------------------------------------------------------------------
-- 3. WhatsApp Message Logs (Deliberate Business Communications Only)
-- ----------------------------------------------------------------------------
create table if not exists public.whatsapp_message_logs (
  id uuid primary key default gen_random_uuid(),
  recipient_name text,
  recipient_phone text not null,
  channel_mode text not null default 'quick_share' check (channel_mode in ('quick_share', 'business_api')),
  message_type text not null,
  template_name text,
  message_body text not null,
  related_entity_type text,
  related_entity_id uuid,
  delivery_status text not null default 'opened' check (
    delivery_status in ('opened', 'queued', 'sent', 'delivered', 'read', 'failed')
  ),
  provider_message_id text,
  error_message text,
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_whatsapp_logs_date on public.whatsapp_message_logs (created_at desc);

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.documents enable row level security;
alter table public.whatsapp_message_logs enable row level security;

drop policy if exists "documents_select" on public.documents;
create policy "documents_select" on public.documents for select
  to authenticated using (public.has_permission('documents', 'view'));
drop policy if exists "documents_insert" on public.documents;
create policy "documents_insert" on public.documents for insert
  to authenticated with check (public.has_permission('documents', 'create'));
drop policy if exists "documents_delete" on public.documents;
create policy "documents_delete" on public.documents for delete
  to authenticated using (public.has_permission('documents', 'delete'));

drop policy if exists "whatsapp_logs_select" on public.whatsapp_message_logs;
create policy "whatsapp_logs_select" on public.whatsapp_message_logs for select
  to authenticated using (public.has_permission('whatsapp', 'view'));
drop policy if exists "whatsapp_logs_insert" on public.whatsapp_message_logs;
create policy "whatsapp_logs_insert" on public.whatsapp_message_logs for insert
  to authenticated with check (public.has_permission('whatsapp', 'share') or public.has_permission('whatsapp', 'create'));
drop policy if exists "whatsapp_logs_delete" on public.whatsapp_message_logs;
create policy "whatsapp_logs_delete" on public.whatsapp_message_logs for delete
  to authenticated using (public.has_permission('whatsapp', 'delete'));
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
-- ============================================================================
-- 0009: Yiwu Market (District 3: -1F & 1F) Stationery & Paper Sourcing
-- ============================================================================

create table if not exists public.yiwu_district3_items (
  id uuid primary key default gen_random_uuid(),
  floor text not null default '1F',
  booth_number text,
  shop_name text not null,
  wechat_or_whatsapp text,
  category text not null default 'Office & Stationery',
  product_name text not null,
  yiwugo_url text,
  image_url text,
  unit_price_cny numeric(14,4) not null default 0,
  moq numeric(12,2) not null default 1,
  pcs_per_carton integer not null default 1,
  carton_cbm numeric(10,4) not null default 0,
  carton_weight_kg numeric(10,3) not null default 0,
  notes text,
  supplier_id uuid references public.suppliers(id) on delete set null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.yiwu_district3_items enable row level security;

drop policy if exists "yiwu_d3_auth_all" on public.yiwu_district3_items;
create policy "yiwu_d3_auth_all"
  on public.yiwu_district3_items
  for all
  to authenticated
  using (true)
  with check (true);
