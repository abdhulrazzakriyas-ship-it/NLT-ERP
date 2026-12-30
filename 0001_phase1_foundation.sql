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
