(function () {
  if (!window.NLT) return;
  const { sb, state, esc, $, registerRoute, refreshIcons, openPrintPreview } = window.NLT;

  function getDateRange(preset, customFrom, customTo) {
    const now = new Date();
    const fmt = (d) => d.toISOString().slice(0, 10);
    const today = fmt(now);
    if (preset === 'today') return [today, today];
    if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return [fmt(y), fmt(y)];
    }
    if (preset === 'week') {
      const w = new Date(now);
      w.setDate(w.getDate() - 6);
      return [fmt(w), today];
    }
    if (preset === 'month') return [`${today.slice(0, 7)}-01`, today];
    if (preset === 'last_month') {
      const firstThis = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastPrev = new Date(firstThis - 1);
      const firstPrev = new Date(lastPrev.getFullYear(), lastPrev.getMonth(), 1);
      return [fmt(firstPrev), fmt(lastPrev)];
    }
    if (preset === 'year') return [`${now.getFullYear()}-01-01`, today];
    return [customFrom || `${today.slice(0, 7)}-01`, customTo || today];
  }

  function downloadCsv(filename, headers, rows) {
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(csvCell).join(',')];
    rows.forEach((r) => lines.push(r.map(csvCell).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Smooth KPI count-up on initial dashboard load (respects reduced motion)
  function animateKpiNumbers() {
    if (state.dashAnimatedOnce) return;
    state.dashAnimatedOnce = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    document.querySelectorAll('[data-countup]').forEach((el) => {
      const target = Number(el.getAttribute('data-countup')) || 0;
      const prefix = el.getAttribute('data-prefix') || '';
      const suffix = el.getAttribute('data-suffix') || '';
      if (target === 0) return;
      const start = performance.now();
      const dur = 520;
      const tick = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const ease = 1 - Math.pow(1 - t, 3);
        const val = Math.round(target * ease);
        el.textContent = `${prefix}${val.toLocaleString()}${suffix}`;
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  function renderBarList(title, entries) {
    if (!entries || entries.length === 0) {
      return `<div class="card"><h3 style="margin:0 0 8px;">${esc(title)}</h3><p style="margin:0;font-size:13px;color:var(--text-muted);">No records in selected period.</p></div>`;
    }
    const max = Math.max(...entries.map((e) => e.value), 1);
    return `
      <div class="card">
        <h3 style="margin:0 0 14px;">${esc(title)}</h3>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${entries.map((e) => {
            const pct = Math.max(3, Math.round((e.value / max) * 100));
            return `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;">
                  <span style="font-weight:500;">${esc(e.label)}</span>
                  <strong class="num">LKR ${Math.round(e.value).toLocaleString()}</strong>
                </div>
                <div style="height:8px;border-radius:999px;background:var(--bg-muted);overflow:hidden;">
                  <div style="height:100%;width:${pct}%;background:var(--z-gradient);border-radius:999px;transition:width 0.45s ease;"></div>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  function renderDonutChart(title, entries) {
    const total = entries.reduce((s, e) => s + e.value, 0);
    if (total <= 0) {
      return `<div class="card"><h3 style="margin:0 0 8px;">${esc(title)}</h3><p style="margin:0;font-size:13px;color:var(--text-muted);">No sales channel data in selected period.</p></div>`;
    }
    const colors = ['#111827', '#10b981', '#3b82f6', '#f59e0b'];
    let offset = 0;
    const r = 46;
    const c = 2 * Math.PI * r;
    const segments = entries.map((e, i) => {
      const len = (e.value / total) * c;
      const seg = `<circle cx="60" cy="60" r="${r}" fill="transparent" stroke="${colors[i % colors.length]}" stroke-width="14" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}" />`;
      offset += len;
      return seg;
    }).join('');

    return `
      <div class="card">
        <h3 style="margin:0 0 14px;">${esc(title)}</h3>
        <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
          <svg width="120" height="120" viewBox="0 0 120 120" style="transform:rotate(-90deg);flex-shrink:0;">
            ${segments}
          </svg>
          <div style="flex:1;min-width:160px;display:flex;flex-direction:column;gap:8px;">
            ${entries.map((e, i) => `
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;">
                <span style="display:flex;align-items:center;gap:7px;">
                  <span style="width:10px;height:10px;border-radius:3px;background:${colors[i % colors.length]};display:inline-block;"></span>
                  ${esc(e.label)}
                </span>
                <strong class="num">LKR ${Math.round(e.value).toLocaleString()}</strong>
              </div>`).join('')}
          </div>
        </div>
      </div>`;
  }

  function renderColumnChart(title, points) {
    if (!points || points.length === 0) {
      return `<div class="card"><h3 style="margin:0 0 8px;">${esc(title)}</h3><p style="margin:0;font-size:13px;color:var(--text-muted);">No activity in selected period.</p></div>`;
    }
    const max = Math.max(...points.map((p) => Math.max(p.sales, p.purchases)), 1);
    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;">${esc(title)}</h3>
          <div style="display:flex;gap:12px;font-size:11.5px;color:var(--text-muted);">
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--z-blue);margin-right:4px;"></span>Sales</span>
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:var(--z-cyan);margin-right:4px;"></span>Purchases</span>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(${points.length}, minmax(0,1fr));gap:10px;align-items:end;height:150px;padding-top:10px;">
          ${points.map((p) => {
            const sh = Math.max(4, Math.round((p.sales / max) * 115));
            const ph = Math.max(4, Math.round((p.purchases / max) * 115));
            return `
              <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                <div style="display:flex;align-items:flex-end;gap:4px;height:120px;">
                  <div title="Sales: LKR ${Math.round(p.sales).toLocaleString()}" style="width:14px;height:${sh}px;border-radius:6px 6px 2px 2px;background:var(--z-blue);transition:height 0.4s ease;"></div>
                  <div title="Purchases: LKR ${Math.round(p.purchases).toLocaleString()}" style="width:14px;height:${ph}px;border-radius:6px 6px 2px 2px;background:var(--z-cyan);transition:height 0.4s ease;"></div>
                </div>
                <span style="font-size:11px;color:var(--text-muted);">${esc(p.label)}</span>
              </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  // ==========================================================================
  // 1. ZORVANT MAIN BUSINESS DASHBOARD (10 KPIs + Interactive Charts)
  // ==========================================================================
  async function renderDashboard() {
    const preset = state.dashPreset || 'month';
    const [fromDate, toDate] = getDateRange(preset, state.dashFrom, state.dashTo);
    const todayStr = new Date().toISOString().slice(0, 10);
    const monthStart = `${todayStr.slice(0, 7)}-01`;

    const [invRes, poRes, expRes, accRes, prodRes, batchRes, spayRes, lcRes, shpRes] = await Promise.all([
      sb.from('sales_invoices').select('invoice_number, invoice_date, sales_channel, total_lkr, balance_due_lkr, total_cogs_lkr, status, customer:customers(customer_name)').neq('status', 'cancelled').order('invoice_date', { ascending: false }),
      sb.from('purchase_orders').select('po_number, order_date, subtotal_lkr, status, supplier:suppliers(supplier_name)').neq('status', 'cancelled').order('order_date', { ascending: false }),
      sb.from('expenses').select('expense_date, expense_group, amount_lkr, description, category:expense_categories(name)').order('expense_date', { ascending: false }),
      sb.from('cash_accounts').select('name, account_type, current_balance').eq('is_active', true),
      sb.from('products').select('id, min_stock_level').eq('status', 'active'),
      sb.from('stock_batches').select('product_id, qty_remaining, qty_reserved, unit_landed_cost_lkr'),
      sb.from('supplier_payments').select('amount_lkr'),
      sb.from('landed_cost_runs').select('cost_stage, total_import_expenses_lkr, total_delivery_lkr'),
      sb.from('shipments').select('shipment_number, status, estimated_arrival').not('status', 'in', '("completed","cancelled")'),
    ]);

    const allInvs = invRes.data || [];
    const allPos = poRes.data || [];
    const allExps = expRes.data || [];
    const accounts = accRes.data || [];
    const products = prodRes.data || [];
    const batches = batchRes.data || [];
    const supPayments = spayRes.data || [];
    const lcRuns = lcRes.data || [];
    const activeShipments = shpRes.data || [];

    const inRange = (d) => d >= fromDate && d <= toDate;

    const periodInvs = allInvs.filter((i) => inRange(i.invoice_date));
    const totalSalesPeriod = periodInvs.reduce((s, i) => s + Number(i.total_lkr || 0), 0);
    const todaySales = allInvs.filter((i) => i.invoice_date === todayStr).reduce((s, i) => s + Number(i.total_lkr || 0), 0);
    const monthSales = allInvs.filter((i) => i.invoice_date >= monthStart).reduce((s, i) => s + Number(i.total_lkr || 0), 0);

    const periodCogs = periodInvs.reduce((s, i) => s + Number(i.total_cogs_lkr || 0), 0);
    const grossProfit = totalSalesPeriod - periodCogs;
    const grossMarginPct = totalSalesPeriod > 0 ? ((grossProfit / totalSalesPeriod) * 100).toFixed(1) : '0.0';

    const periodOpExp = allExps.filter((e) => e.expense_group === 'operating' && inRange(e.expense_date)).reduce((s, e) => s + Number(e.amount_lkr || 0), 0);
    const netProfit = grossProfit - periodOpExp;

    const totalPurchasesPeriod = allPos.filter((p) => inRange(p.order_date)).reduce((s, p) => s + Number(p.subtotal_lkr || 0), 0);
    const totalPoAll = allPos.reduce((s, p) => s + Number(p.subtotal_lkr || 0), 0);
    const totalSupPaid = supPayments.reduce((s, p) => s + Number(p.amount_lkr || 0), 0);
    const supplierOutstanding = Math.max(0, totalPoAll - totalSupPaid);
    const customerOutstanding = allInvs.reduce((s, i) => s + Number(i.balance_due_lkr || 0), 0);

    const cashBal = accounts.filter((a) => a.account_type === 'cash').reduce((s, a) => s + Number(a.current_balance || 0), 0);
    const bankBal = accounts.filter((a) => a.account_type === 'bank').reduce((s, a) => s + Number(a.current_balance || 0), 0);
    const confirmedImportCosts = lcRuns.filter((r) => r.cost_stage === 'actual').reduce((s, r) => s + Number(r.total_import_expenses_lkr || 0) + Number(r.total_delivery_lkr || 0), 0);

    let invValue = 0;
    let totalStockUnits = 0;
    const availMap = {};
    batches.forEach((b) => {
      const rem = Number(b.qty_remaining || 0);
      invValue += rem * Number(b.unit_landed_cost_lkr || 0);
      totalStockUnits += rem;
      availMap[b.product_id] = (availMap[b.product_id] || 0) + Math.max(0, rem - Number(b.qty_reserved || 0));
    });
    const lowStock = products.filter((p) => (availMap[p.id] || 0) <= Number(p.min_stock_level || 0)).length;

    const trendMap = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const ym = d.toISOString().slice(0, 7);
      trendMap[ym] = { label: d.toLocaleString('en', { month: 'short' }), sales: 0, purchases: 0 };
    }
    allInvs.forEach((i) => {
      const ym = (i.invoice_date || '').slice(0, 7);
      if (trendMap[ym]) trendMap[ym].sales += Number(i.total_lkr || 0);
    });
    allPos.forEach((p) => {
      const ym = (p.order_date || '').slice(0, 7);
      if (trendMap[ym]) trendMap[ym].purchases += Number(p.subtotal_lkr || 0);
    });

    const channelTotals = {};
    periodInvs.forEach((i) => {
      channelTotals[i.sales_channel] = (channelTotals[i.sales_channel] || 0) + Number(i.total_lkr || 0);
    });
    const channelEntries = Object.entries(channelTotals).map(([k, v]) => ({ label: k.toUpperCase(), value: v }));

    const expCatTotals = {};
    allExps.filter((e) => e.expense_group === 'operating' && inRange(e.expense_date)).forEach((e) => {
      const name = e.category?.name || 'Other';
      expCatTotals[name] = (expCatTotals[name] || 0) + Number(e.amount_lkr || 0);
    });
    const expEntries = Object.entries(expCatTotals).map(([k, v]) => ({ label: k, value: v })).sort((a, b) => b.value - a.value).slice(0, 5);

    const recentActivity = [
      ...allInvs.slice(0, 4).map((i) => ({ date: i.invoice_date, type: 'Invoice', ref: i.invoice_number, party: i.customer?.customer_name || 'Customer', amount: i.total_lkr })),
      ...allPos.slice(0, 3).map((p) => ({ date: p.order_date, type: 'Purchase Order', ref: p.po_number, party: p.supplier?.supplier_name || 'Supplier', amount: p.subtotal_lkr })),
    ].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 6);

    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
    const userFirst = (state.profile?.full_name || state.profile?.email || 'Admin').split(' ')[0];

    const kpis = [
      { hero: true, go: 'sales', label: 'Total Sales', icon: 'trending-up', chip: '', val: Math.round(totalSalesPeriod), prefix: 'LKR ', sub: `Today: ${Math.round(todaySales).toLocaleString()} • Month: ${Math.round(monthSales).toLocaleString()}` },
      { go: 'purchases', label: 'Total Purchases', icon: 'shopping-bag', chip: 'kpi-icon-blue', val: Math.round(totalPurchasesPeriod), prefix: 'LKR ', sub: `Period Purchase Orders` },
      { go: 'inventory', label: 'Inventory Value', icon: 'boxes', chip: 'kpi-icon-emerald', val: Math.round(invValue), prefix: 'LKR ', sub: `${products.length} products • ${totalStockUnits} units • ${lowStock} low` },
      { go: 'reports', label: 'Gross Profit', icon: 'percent', chip: 'kpi-icon-emerald', val: Math.round(grossProfit), prefix: 'LKR ', sub: `Margin: ${grossMarginPct}%` },
      { go: 'finance', label: 'Net Profit', icon: 'wallet', chip: 'kpi-icon-emerald', val: Math.round(netProfit), prefix: 'LKR ', sub: `After LKR ${Math.round(periodOpExp).toLocaleString()} OpEx` },
      { go: 'finance', label: 'Cash & Bank', icon: 'landmark', chip: 'kpi-icon-blue', val: Math.round(cashBal + bankBal), prefix: 'LKR ', sub: `Cash: ${Math.round(cashBal).toLocaleString()} • Bank: ${Math.round(bankBal).toLocaleString()}` },
      { go: 'customers', label: 'Receivables', icon: 'arrow-down-left', chip: 'kpi-icon-amber', val: Math.round(customerOutstanding), prefix: 'LKR ', sub: 'Open customer balances' },
      { go: 'suppliers', label: 'Payables', icon: 'arrow-up-right', chip: 'kpi-icon-coral', val: Math.round(supplierOutstanding), prefix: 'LKR ', sub: 'Outstanding supplier POs' },
      { go: 'landed_cost', label: 'Import Costs', icon: 'calculator', chip: 'kpi-icon-amber', val: Math.round(confirmedImportCosts), prefix: 'LKR ', sub: 'Actual landed expenses' },
      { go: 'cargo', label: 'Active Shipments', icon: 'ship', chip: 'kpi-icon-blue', val: activeShipments.length, prefix: '', sub: activeShipments[0] ? `Next ETA: ${activeShipments[0].estimated_arrival || 'TBD'}` : 'No active shipments' },
    ];

    $('page-content').innerHTML = `
      <div class="card" style="margin-bottom:18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;">
        <div>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);">${esc(state.settings?.business_name || 'NEXUZ LANKA TRADING')} COMMAND CENTER</div>
          <h1 style="margin:2px 0 4px;">${greeting}, ${esc(userFirst)}</h1>
          <p style="margin:0;font-size:12.5px;color:var(--text-muted);">${esc(fromDate)} to ${esc(toDate)} • Confirmed Actuals</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <div class="view-mode-bar" role="group" aria-label="Dashboard Period">
            ${[
              ['today', 'Day'],
              ['week', 'Week'],
              ['month', 'Month'],
              ['year', 'Year'],
              ['custom', 'Custom'],
            ].map(([k, l]) => `<button type="button" class="view-mode-btn ${preset === k ? 'active' : ''}" data-dpreset="${k}">${l}</button>`).join('')}
          </div>
          ${preset === 'custom' ? `<input id="d-from" type="date" value="${esc(fromDate)}" style="width:140px;" /><input id="d-to" type="date" value="${esc(toDate)}" style="width:140px;" />` : ''}
          <button type="button" class="btn btn-primary" data-dash-go="sales">+ New Invoice</button>
          <button type="button" class="btn" data-dash-go="purchases">+ New PO</button>
        </div>
      </div>

      <!-- 10-KPI Staggered Grid (Click any KPI to drill down) -->
      <div class="grid grid-4" style="margin-bottom:18px;">
        ${kpis.slice(0, 8).map((k, idx) => `
          <div class="card ${k.hero ? 'card-hero' : ''} card-interactive kpi-stagger clickable-kpi" data-dash-go="${k.go}" style="animation-delay:${idx * 35}ms;">
            <div class="kpi-head">
              <span class="kpi-label">${esc(k.label)}</span>
              <span class="kpi-icon ${k.chip || ''}"><i data-lucide="${k.icon}" class="icon-xs"></i></span>
            </div>
            <div class="kpi-value" data-countup="${k.val}" data-prefix="${k.prefix}">${k.prefix}${k.val.toLocaleString()}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>`).join('')}
      </div>

      <div class="grid grid-2" style="margin-bottom:18px;">
        ${kpis.slice(8).map((k, idx) => `
          <div class="card card-interactive kpi-stagger clickable-kpi" data-dash-go="${k.go}" style="animation-delay:${(idx + 8) * 35}ms;">
            <div class="kpi-head">
              <span class="kpi-label">${esc(k.label)}</span>
              <span class="kpi-icon ${k.chip || ''}"><i data-lucide="${k.icon}" class="icon-xs"></i></span>
            </div>
            <div class="kpi-value" data-countup="${k.val}" data-prefix="${k.prefix}">${k.prefix}${k.val.toLocaleString()}</div>
            <div class="kpi-sub">${esc(k.sub)}</div>
          </div>`).join('')}
      </div>

      <!-- Charts -->
      <div class="grid grid-2" style="margin-bottom:18px;">
        ${renderColumnChart('6-Month Sales vs Purchases', Object.values(trendMap))}
        ${renderDonutChart('Sales by Channel', channelEntries)}
      </div>

      <div class="grid grid-2">
        <div class="card table-wrap">
          <h3 style="margin:0 0 12px;">Recent Business Activity</h3>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Ref</th><th>Party</th><th>Amount (LKR)</th></tr></thead>
            <tbody>
              ${recentActivity.length === 0 ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No recent activity.</td></tr>` : recentActivity.map((a) => `
                <tr>
                  <td style="font-size:12px;">${esc(a.date)}</td>
                  <td><span class="phase-tag">${esc(a.type)}</span></td>
                  <td><strong>${esc(a.ref)}</strong></td>
                  <td>${esc(a.party)}</td>
                  <td class="num"><strong>${Math.round(Number(a.amount)).toLocaleString()}</strong></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${renderBarList('Operating Expense Breakdown', expEntries)}
      </div>`;

    document.querySelectorAll('[data-dpreset]').forEach((b) => {
      b.onclick = () => { state.dashPreset = b.getAttribute('data-dpreset'); renderDashboard(); };
    });
    if ($('d-from')) $('d-from').onchange = () => { state.dashFrom = $('d-from').value; renderDashboard(); };
    if ($('d-to')) $('d-to').onchange = () => { state.dashTo = $('d-to').value; renderDashboard(); };
    document.querySelectorAll('[data-dash-go]').forEach((b) => {
      b.onclick = () => { window.location.hash = b.getAttribute('data-dash-go'); };
    });
    animateKpiNumbers();
    refreshIcons();
  }

  // ==========================================================================
  // 2. ZORVANT REPORTS & ANALYTICS WORKSPACE
  // ==========================================================================
  async function renderReports() {
    const tab = state.repTab || 'sales';
    const today = new Date().toISOString().slice(0, 10);
    const fromDate = state.repFrom || `${today.slice(0, 7)}-01`;
    const toDate = state.repTo || today;
    state.repFrom = fromDate;
    state.repTo = toDate;

    const [invRes, itemRes, prodRes, batchRes, poRes, cbRes, expRes, custRes, supRes, spayRes] = await Promise.all([
      sb.from('sales_invoices').select('invoice_number, invoice_date, sales_channel, total_lkr, total_cogs_lkr, balance_due_lkr, status, customer_id, customer:customers(customer_name)').neq('status', 'cancelled').order('invoice_date', { ascending: false }),
      sb.from('sales_invoice_items').select('quantity, line_total_lkr, line_cogs_lkr, product:products(product_name, sku)'),
      sb.from('products').select('id, product_name, sku').order('product_name'),
      sb.from('stock_batches').select('product_id, batch_code, qty_remaining, qty_reserved, unit_landed_cost_lkr, warehouse:warehouses(name)'),
      sb.from('purchase_orders').select('po_number, order_date, currency, subtotal_foreign, subtotal_lkr, status, supplier_id, supplier:suppliers(supplier_name)').neq('status', 'cancelled').order('order_date', { ascending: false }),
      sb.from('cost_batches').select('*').order('created_at', { ascending: false }),
      sb.from('expenses').select('expense_date, expense_group, amount_lkr, description, category:expense_categories(name)').order('expense_date', { ascending: false }),
      sb.from('customers').select('id, customer_name'),
      sb.from('suppliers').select('id, supplier_name'),
      sb.from('supplier_payments').select('supplier_id, amount_lkr'),
    ]);

    const invoices = (invRes.data || []).filter((i) => i.invoice_date >= fromDate && i.invoice_date <= toDate);
    const allInvoices = invRes.data || [];
    const invItems = itemRes.data || [];
    const products = prodRes.data || [];
    const batches = batchRes.data || [];
    const pos = (poRes.data || []).filter((p) => p.order_date >= fromDate && p.order_date <= toDate);
    const allPos = poRes.data || [];
    const costBatches = cbRes.data || [];
    const expenses = (expRes.data || []).filter((e) => e.expense_date >= fromDate && e.expense_date <= toDate);
    const customers = custRes.data || [];
    const suppliers = supRes.data || [];
    const supPays = spayRes.data || [];

    const tabs = [
      ['sales', 'Sales'],
      ['purchases', 'Purchases'],
      ['inventory', 'Inventory Valuation'],
      ['profit', 'Profit & Margin'],
      ['imports', 'Import & Landed Cost'],
      ['expenses', 'Expenses'],
      ['balances', 'Customer & Supplier Balances'],
    ];

    let title = '';
    let headers = [];
    let rows = [];
    let chartHtml = '';

    if (tab === 'sales') {
      title = 'Sales Report';
      const byChan = {};
      invoices.forEach((i) => { byChan[i.sales_channel] = (byChan[i.sales_channel] || 0) + Number(i.total_lkr); });
      chartHtml = renderDonutChart('Period Sales by Channel', Object.entries(byChan).map(([k, v]) => ({ label: k.toUpperCase(), value: v })));
      headers = ['Date', 'Invoice #', 'Customer', 'Channel', 'Total (LKR)', 'Balance Due'];
      rows = invoices.map((i) => [i.invoice_date, i.invoice_number, i.customer?.customer_name || '—', i.sales_channel, Number(i.total_lkr).toFixed(2), Number(i.balance_due_lkr).toFixed(2)]);
    } else if (tab === 'purchases') {
      title = 'Purchase Report';
      headers = ['Date', 'PO #', 'Supplier', 'Currency', 'Total (LKR)', 'Status'];
      rows = pos.map((p) => [p.order_date, p.po_number, p.supplier?.supplier_name || '—', p.currency, Number(p.subtotal_lkr).toFixed(2), p.status]);
    } else if (tab === 'inventory') {
      title = 'Inventory Valuation Report';
      headers = ['Batch', 'Warehouse', 'Product', 'Remaining', 'Reserved', 'Unit Cost (LKR)', 'Value (LKR)'];
      rows = batches.map((b) => {
        const prod = products.find((p) => p.id === b.product_id);
        return [b.batch_code, b.warehouse?.name || '—', prod?.product_name || '—', b.qty_remaining, b.qty_reserved, Number(b.unit_landed_cost_lkr).toFixed(2), (Number(b.qty_remaining) * Number(b.unit_landed_cost_lkr)).toFixed(2)];
      });
    } else if (tab === 'profit') {
      title = 'Product Profit & Margin Analysis';
      const pMap = {};
      invItems.forEach((it) => {
        const name = it.product?.product_name || 'Unknown';
        if (!pMap[name]) pMap[name] = { qty: 0, rev: 0, cogs: 0 };
        pMap[name].qty += Number(it.quantity || 0);
        pMap[name].rev += Number(it.line_total_lkr || 0);
        pMap[name].cogs += Number(it.line_cogs_lkr || 0);
      });
      headers = ['Product', 'Qty Sold', 'Revenue (LKR)', 'COGS (LKR)', 'Gross Profit (LKR)', 'Margin %'];
      rows = Object.entries(pMap).map(([name, d]) => {
        const gp = d.rev - d.cogs;
        const m = d.rev > 0 ? ((gp / d.rev) * 100).toFixed(1) + '%' : '0%';
        return [name, d.qty, d.rev.toFixed(2), d.cogs.toFixed(2), gp.toFixed(2), m];
      });
    } else if (tab === 'imports') {
      title = 'Import & Landed Cost Batch Analysis';
      headers = ['Batch Code', 'Product', 'Stage', 'Pieces', 'Unit Landed Cost (LKR)', 'Total Landed (LKR)'];
      rows = costBatches.map((c) => [c.batch_code, c.product_name, c.cost_stage, c.total_pieces, Number(c.unit_landed_cost_lkr).toFixed(2), Number(c.total_landed_cost_lkr).toFixed(2)]);
    } else if (tab === 'expenses') {
      title = 'Expense Summary Report';
      const byCat = {};
      expenses.forEach((e) => { const n = e.category?.name || 'Other'; byCat[n] = (byCat[n] || 0) + Number(e.amount_lkr); });
      chartHtml = renderBarList('Period Expenses by Category', Object.entries(byCat).map(([k, v]) => ({ label: k, value: v })));
      headers = ['Date', 'Category', 'Group', 'Description', 'Amount (LKR)'];
      rows = expenses.map((e) => [e.expense_date, e.category?.name || '—', e.expense_group, e.description, Number(e.amount_lkr).toFixed(2)]);
    } else {
      title = 'Customer Receivables & Supplier Payables';
      headers = ['Party Type', 'Name', 'Total Billed / PO (LKR)', 'Balance Due (LKR)'];
      const cRows = customers.map((c) => {
        const invs = allInvoices.filter((i) => i.customer_id === c.id);
        return ['Customer', c.customer_name, invs.reduce((s, i) => s + Number(i.total_lkr), 0).toFixed(2), invs.reduce((s, i) => s + Number(i.balance_due_lkr), 0).toFixed(2)];
      });
      const sRows = suppliers.map((sp) => {
        const tot = allPos.filter((p) => p.supplier_id === sp.id).reduce((s, p) => s + Number(p.subtotal_lkr), 0);
        const paid = supPays.filter((p) => p.supplier_id === sp.id).reduce((s, p) => s + Number(p.amount_lkr), 0);
        return ['Supplier', sp.supplier_name, tot.toFixed(2), Math.max(0, tot - paid).toFixed(2)];
      });
      rows = [...cRows, ...sRows];
    }

    $('page-content').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;">Reports &amp; Analytics</h1>
          <p style="margin:4px 0 0;font-size:13px;color:var(--text-muted);">Actual ERP financial, inventory, import &amp; margin analytics.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="rep-from" type="date" value="${esc(fromDate)}" style="width:140px;" />
          <input id="rep-to" type="date" value="${esc(toDate)}" style="width:140px;" />
          <button type="button" id="rep-export" class="btn btn-primary">Export CSV / Excel</button>
          <button type="button" id="rep-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
        </div>
      </div>

      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${tab === k ? 'active' : ''}" data-reptab="${k}">${l}</button>`).join('')}
      </div>

      ${chartHtml ? `<div style="margin-bottom:16px;">${chartHtml}</div>` : ''}

      <div class="card table-wrap">
        <h3 style="margin:0 0 12px;">${esc(title)}</h3>
        <table>
          <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>
            ${rows.length === 0 ? `<tr><td colspan="${headers.length}" style="text-align:center;color:var(--text-muted);">No records found.</td></tr>` : rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    document.querySelectorAll('[data-reptab]').forEach((b) => {
      b.onclick = () => { state.repTab = b.getAttribute('data-reptab'); renderReports(); };
    });
    $('rep-from').onchange = () => { state.repFrom = $('rep-from').value; renderReports(); };
    $('rep-to').onchange = () => { state.repTo = $('rep-to').value; renderReports(); };
    $('rep-export').onclick = () => {
      downloadCsv(`zorvant_${tab}_report_${today}.csv`, headers, rows);
    };
    if ($('rep-print-pdf')) {
      $('rep-print-pdf').onclick = () => {
        openPrintPreview(title, `Period: ${fromDate} to ${toDate}`, `
          <table>
            <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows.length === 0 ? `<tr><td colspan="${headers.length}">No records found.</td></tr>` : rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        `);
      };
    }
    refreshIcons();
  }

  registerRoute('dashboard', renderDashboard);
  registerRoute('reports', renderReports);
})();
