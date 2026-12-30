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
