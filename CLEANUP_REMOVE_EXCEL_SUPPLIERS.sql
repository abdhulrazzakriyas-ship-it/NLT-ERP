-- ============================================================================
-- CLEANUP: Remove the Excel-imported Yiwugo suppliers while KEEPING
-- every supplier you added manually in the ERP!
-- Run this once in your Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Delete only the suppliers imported from Yiwugo_ALL_Suppliers_Complete.xlsx
--    (which were tagged with notes starting with 'Yiwu Booth:' and have no POs)
delete from public.suppliers
where notes like 'Yiwu Booth:%'
  and id not in (select distinct supplier_id from public.purchase_orders where supplier_id is not null);

-- 2. Delete the Excel-imported placeholder rows from yiwu_district3_items
--    (rows with unit_price_cny = 0 and yiwugo_url like 'https://en.yiwugo.com/hu/%')
delete from public.yiwu_district3_items
where unit_price_cny = 0
  and yiwugo_url like 'https://en.yiwugo.com/hu/%';
