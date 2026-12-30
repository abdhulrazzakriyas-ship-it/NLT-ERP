# NEXUZ LANKA TRADING ERP — Backup & Recovery Procedure

## 1. Automated Supabase Backups
- **Database:** Supabase Pro plans include daily automated PostgreSQL backups and Point-in-Time Recovery (PITR).
- **Free Tier Manual Backup:** Run a weekly SQL dump using `pg_dump` or Supabase CLI:
  ```bash
  pg_dump "postgresql://postgres:<DB_PASSWORD>@db.xccbldxtvhkzonosdbbq.supabase.co:5432/postgres" \
    --schema=public --no-owner --no-acl -F c -f nlt_erp_backup_$(date +%F).dump
  ```
- **Storage (`erp-documents`):** Periodically sync/download uploaded invoices, customs docs, and receipts from Supabase Dashboard → Storage.

## 2. Recovery Verification Procedure (Test Quarterly)
1. Create a temporary staging Supabase project (or local PostgreSQL instance).
2. Restore the latest `.dump` file:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl -d "<STAGING_DB_URL>" nlt_erp_backup_YYYY-MM-DD.dump
   ```
3. Verify row counts for `sales_invoices`, `stock_batches`, `cashbook_transactions`, `cost_batches`, and `audit_logs`.
4. Confirm `business_settings` and `roles`/`role_permissions` are intact before switching production traffic.
