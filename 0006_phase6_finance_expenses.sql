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
-- 4. Expenses (Operating / Capital / Owner — separate from capitalised imports)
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
