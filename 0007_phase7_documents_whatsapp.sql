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
