(function () {
  if (!window.NLT) return;
  const { sb, state } = window.NLT;

  // Targeted Supabase Realtime Sync (PC <-> Laptop <-> iPhone)
  // Refreshes only the currently active route when relevant tables change.
  const ROUTE_TABLES = {
    dashboard: ['sales_invoices', 'expenses', 'cash_accounts', 'stock_batches'],
    sales: ['sales_invoices', 'customer_receipts', 'stock_batches'],
    inventory: ['stock_batches'],
    pricing: ['product_pricing', 'stock_batches'],
    cargo: ['shipments'],
    finance: ['cash_accounts', 'customer_receipts', 'supplier_payments', 'expenses'],
    expenses: ['expenses', 'cash_accounts'],
  };

  let refreshTimer = null;
  function scheduleRouteRefresh(tableName) {
    const watched = ROUTE_TABLES[state.route];
    if (!watched || !watched.includes(tableName)) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (window.location.hash.replace('#', '') === state.route) {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    }, 600);
  }

  const channel = sb.channel('nlt-erp-sync');
  [
    'sales_invoices',
    'stock_batches',
    'product_pricing',
    'customer_receipts',
    'shipments',
    'expenses',
    'supplier_payments',
    'cash_accounts',
  ].forEach((tbl) => {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: tbl },
      () => scheduleRouteRefresh(tbl)
    );
  });

  channel.subscribe();
})();
