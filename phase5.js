(function () {
  if (!window.NLT) return;
  const {
    sb, state, can, esc, showBanner, $, registerRoute,
    openSideDrawer, closeSideDrawer, openPrintPreview, confirmDelete, actionButtons, fetchAll,
    animateCountUps, refreshIcons, statusBadge, emptyState, renderViewModeBar, applyGlobalViewMode,
  } = window.NLT;

  // ==========================================================================
  // 1. CUSTOMERS (Directory + Profile Side Drawer + Add Customer Drawer)
  // ==========================================================================
  async function renderCustomers() {
    const [custRes, invRes] = await Promise.all([
      fetchAll('customers', '*', 'customer_name', true),
      sb.from('sales_invoices').select('id, invoice_number, invoice_date, customer_id, total_lkr, amount_paid_lkr, balance_due_lkr, status').neq('status', 'cancelled').order('invoice_date', { ascending: false }),
    ]);

    const customers = custRes.data || [];
    const invoices = invRes.data || [];
    const canCreate = can('customers', 'create');
    const canEdit = can('customers', 'edit');
    const canDelete = can('customers', 'delete');

    const custStats = {};
    invoices.forEach((inv) => {
      if (!custStats[inv.customer_id]) custStats[inv.customer_id] = { total: 0, due: 0 };
      custStats[inv.customer_id].total += Number(inv.total_lkr || 0);
      custStats[inv.customer_id].due += Number(inv.balance_due_lkr || 0);
    });

    const totalCustDue = Object.values(custStats).reduce((s, c) => s + c.due, 0);
    const totalCustSales = Object.values(custStats).reduce((s, c) => s + c.total, 0);
    const q = (state.custSearch || '').trim().toLowerCase();
    const filtered = q
      ? customers.filter((c) => c.customer_name.toLowerCase().includes(q) || (c.business_name || '').toLowerCase().includes(q) || (c.phone || '').includes(q))
      : customers;

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Customers</h1>
          <p>Manage wholesale, retail, online &amp; B2B accounts, price levels, and credit limits.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="cust-print-dir" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate ? `<button type="button" id="open-cust-drawer" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Customer</button>` : ''}
        </div>
      </div>

      <div class="grid grid-3" style="margin-bottom:18px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Total Customers</span><span class="kpi-icon"><i data-lucide="users" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${customers.length}">${customers.length}</div><div class="kpi-sub">Active CRM accounts</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Lifetime Sales</span><span class="kpi-icon"><i data-lucide="trending-up" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalCustSales)}" data-prefix="LKR ">LKR ${Math.round(totalCustSales).toLocaleString()}</div><div class="kpi-sub">Confirmed billing</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">Total Receivables</span><span class="kpi-icon"><i data-lucide="wallet" class="icon-xs"></i></span></div><div class="kpi-value" style="color:${totalCustDue > 0 ? '#d97706' : 'inherit'};" data-countup="${Math.round(totalCustDue)}" data-prefix="LKR ">LKR ${Math.round(totalCustDue).toLocaleString()}</div><div class="kpi-sub">Outstanding balances</div></div>
      </div>

      <div id="cust-banner"></div>

      <div class="card">
        <div class="filter-bar">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <h3 style="margin:0;">Customer Directory (${filtered.length})</h3>
            ${renderViewModeBar(state.globalViewMode, 'cust')}
          </div>
          <input id="cust-search" placeholder="Search customer, business, phone..." value="${esc(state.custSearch || '')}" style="width:240px;" />
        </div>
        ${filtered.length === 0 ? emptyState('users', 'No customers found', 'Click "+ Add Customer" to add your first wholesale, retail, or B2B customer.') : state.globalViewMode === 'cards' ? `
        <div class="cards-grid">
          ${filtered.map((c) => {
            const st = custStats[c.id] || { total: 0, due: 0 };
            const over = Number(c.credit_limit) > 0 && st.due > Number(c.credit_limit);
            return `
              <div class="card card-interactive clickable-row cust-row" data-id="${c.id}" style="padding:14px;">
                <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;margin-bottom:6px;">
                  <div><strong>${esc(c.customer_name)}</strong><div style="font-size:12px;color:var(--text-muted);">${esc(c.customer_type)} • ${esc(c.price_level)}</div></div>
                  ${over ? '<span class="status-badge status-danger">Over Limit</span>' : '<span class="status-badge status-success">Active</span>'}
                </div>
                <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${esc(c.whatsapp_number || c.phone || 'No phone')}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong class="num">Due: LKR ${st.due.toLocaleString()}</strong>
                  ${actionButtons({ id: c.id, viewCls: 'cust-view', editCls: 'cust-edit', pdfCls: 'cust-pdf', delCls: 'cust-del', showEdit: canEdit, showDel: canDelete })}
                </div>
              </div>`;
          }).join('')}
        </div>` : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Customer</th><th>Type / Tier</th><th>WhatsApp / Phone</th><th>Total Sales</th><th>Outstanding</th><th>Credit Limit</th><th>Actions</th></tr></thead>
            <tbody>
              ${filtered.map((c) => {
                const st = custStats[c.id] || { total: 0, due: 0 };
                const over = Number(c.credit_limit) > 0 && st.due > Number(c.credit_limit);
                return `
                  <tr class="clickable-row cust-row" data-id="${c.id}">
                    <td><strong>${esc(c.customer_name)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${esc(c.business_name || c.address || '—')}</div></td>
                    <td><span class="phase-tag">${esc(c.customer_type)}</span> • ${esc(c.price_level)}</td>
                    <td>${esc(c.whatsapp_number || c.phone || '—')}</td>
                    <td class="num">LKR ${st.total.toLocaleString()}</td>
                    <td class="num"><strong style="color:${over ? '#e11d48' : 'inherit'};">LKR ${st.due.toLocaleString()}</strong> ${over ? '<span class="status-badge status-danger">Over Limit</span>' : ''}</td>
                    <td class="num">LKR ${Number(c.credit_limit).toLocaleString()}</td>
                    <td style="text-align:right;white-space:nowrap;">${actionButtons({ id: c.id, viewCls: 'cust-view', editCls: 'cust-edit', pdfCls: 'cust-pdf', delCls: 'cust-del', showEdit: canEdit, showDel: canDelete })}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`}
      </div>`;

    document.querySelectorAll('[data-vm-cust]').forEach((b) => {
      b.onclick = () => { applyGlobalViewMode(b.getAttribute('data-vm-cust')); renderCustomers(); };
    });
    if ($('cust-search')) $('cust-search').oninput = (e) => { state.custSearch = e.target.value; renderCustomers(); };

    const openCustProfile = (c) => {
      const st = custStats[c.id] || { total: 0, due: 0 };
      const cInvs = invoices.filter((i) => i.customer_id === c.id).slice(0, 10);
      const pct = Number(c.credit_limit) > 0 ? Math.min(100, Math.round((st.due / Number(c.credit_limit)) * 100)) : 0;

      openSideDrawer(c.customer_name, `${c.customer_type} • ${c.price_level} pricing`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canEdit ? `<button type="button" id="drw-cust-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-cust-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Statement PDF</button>
            ${canDelete ? `<button type="button" id="drw-cust-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div class="grid grid-2">
            <div class="card" style="padding:12px;"><div class="kpi-label">Total Sales</div><div class="kpi-value" style="font-size:18px;">LKR ${st.total.toLocaleString()}</div></div>
            <div class="card" style="padding:12px;"><div class="kpi-label">Outstanding</div><div class="kpi-value" style="font-size:18px;color:${st.due > 0 ? '#d97706' : 'inherit'};">LKR ${st.due.toLocaleString()}</div></div>
          </div>
          ${Number(c.credit_limit) > 0 ? `
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;"><span>Credit Utilisation</span><strong>${pct}% of LKR ${Number(c.credit_limit).toLocaleString()}</strong></div>
            <div style="height:7px;border-radius:999px;background:var(--bg-muted);overflow:hidden;"><div style="height:100%;width:${pct}%;background:${pct >= 100 ? '#e11d48' : 'var(--z-gradient)'};"></div></div>
          </div>` : ''}
          <div class="grid grid-2" style="font-size:13px;">
            <div><span class="kpi-label">Phone</span><div>${esc(c.phone || '—')}</div></div>
            <div><span class="kpi-label">WhatsApp</span><div>${esc(c.whatsapp_number || '—')}</div></div>
            <div><span class="kpi-label">Terms</span><div>${esc(c.payment_terms || 'Cash')}</div></div>
            <div><span class="kpi-label">Address</span><div>${esc(c.address || '—')}</div></div>
          </div>
          <div>
            <h4 style="margin:6px 0 8px;">Recent Invoices</h4>
            ${cInvs.length === 0 ? '<p style="font-size:13px;color:var(--text-muted);">No invoices yet.</p>' : `
            <table>
              <thead><tr><th>Invoice #</th><th>Date</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>${cInvs.map((i) => `<tr><td class="mono">${esc(i.invoice_number)}</td><td>${esc(i.invoice_date)}</td><td class="num">${Number(i.total_lkr).toLocaleString()}</td><td>${statusBadge(i.status)}</td></tr>`).join('')}</tbody>
            </table>`}
          </div>
        </div>
      `);
      if ($('drw-cust-edit')) $('drw-cust-edit').onclick = () => { closeSideDrawer(); openCustForm(c); };
      if ($('drw-cust-pdf')) $('drw-cust-pdf').onclick = () => printCustPdf(c);
      if ($('drw-cust-del')) $('drw-cust-del').onclick = () => deleteCust(c);
    };

    const printCustPdf = (c) => {
      const st = custStats[c.id] || { total: 0, due: 0 };
      const cInvs = invoices.filter((i) => i.customer_id === c.id);
      openPrintPreview('Customer Statement', c.customer_name, `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
          <div><strong>Business:</strong> ${esc(c.business_name || '—')}</div>
          <div><strong>Type / Tier:</strong> ${esc(c.customer_type)} / ${esc(c.price_level)}</div>
          <div><strong>Phone / WA:</strong> ${esc(c.whatsapp_number || c.phone || '—')}</div>
          <div><strong>Address:</strong> ${esc(c.address || '—')}</div>
          <div><strong>Total Billed:</strong> LKR ${st.total.toLocaleString()}</div>
          <div><strong>Outstanding Due:</strong> LKR ${st.due.toLocaleString()}</div>
        </div>
        <table>
          <thead><tr><th>Invoice #</th><th>Date</th><th class="num">Total (LKR)</th><th class="num">Paid (LKR)</th><th class="num">Balance Due</th><th>Status</th></tr></thead>
          <tbody>${cInvs.length === 0 ? '<tr><td colspan="6">No invoices recorded.</td></tr>' : cInvs.map((i) => `<tr><td>${esc(i.invoice_number)}</td><td>${esc(i.invoice_date)}</td><td class="num">${Number(i.total_lkr).toLocaleString()}</td><td class="num">${Number(i.amount_paid_lkr).toLocaleString()}</td><td class="num">${Number(i.balance_due_lkr).toLocaleString()}</td><td>${esc(i.status)}</td></tr>`).join('')}</tbody>
        </table>
      `);
    };

    const deleteCust = (c) => {
      confirmDelete(`Customer "${c.customer_name}"`, async () => {
        const { error } = await sb.from('customers').delete().eq('id', c.id);
        if (error) return showBanner('cust-banner', 'error', error.message);
        closeSideDrawer();
        await renderCustomers();
        showBanner('cust-banner', 'success', `Customer "${c.customer_name}" deleted.`);
      });
    };

    const openCustForm = (existing = null) => {
      openSideDrawer(existing ? `Edit Customer — ${existing.customer_name}` : 'Add Customer', 'Structured CRM account setup', `
        <form id="cust-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-section">
            <div class="form-section-title">1. Customer Identity</div>
            <div class="grid grid-2">
              <div class="field" style="grid-column:1/-1;"><label>Customer Name *</label><input id="c-name" required value="${esc(existing?.customer_name || '')}" placeholder="Perera Hardware" /></div>
              <div class="field"><label>Business Name</label><input id="c-biz" value="${esc(existing?.business_name || '')}" /></div>
              <div class="field"><label>Customer Type</label><select id="c-type">${['retail', 'wholesale', 'business', 'online', 'other'].map((t) => `<option value="${t}" ${existing?.customer_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">2. Contact &amp; Address</div>
            <div class="grid grid-2">
              <div class="field"><label>Phone</label><input id="c-phone" value="${esc(existing?.phone || '')}" /></div>
              <div class="field"><label>WhatsApp</label><input id="c-wa" value="${esc(existing?.whatsapp_number || '')}" placeholder="+9477..." /></div>
              <div class="field" style="grid-column:1/-1;"><label>Delivery Address</label><input id="c-addr" value="${esc(existing?.address || '')}" /></div>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">3. Pricing &amp; Credit Terms</div>
            <div class="grid grid-2">
              <div class="field"><label>Price Level</label><select id="c-plevel">${['retail', 'wholesale', 'online', 'bulk'].map((l) => `<option value="${l}" ${existing?.price_level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
              <div class="field"><label>Credit Limit (LKR)</label><input id="c-limit" type="number" step="0.01" value="${existing ? Number(existing.credit_limit || 0) : 0}" /></div>
              <div class="field" style="grid-column:1/-1;"><label>Payment Terms</label><input id="c-terms" value="${esc(existing?.payment_terms || 'Cash')}" /></div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary" style="padding:12px;">${existing ? 'Update Customer' : 'Save Customer'}</button>
        </form>
      `);
      $('cust-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          customer_name: $('c-name').value.trim(),
          business_name: $('c-biz').value.trim() || null,
          phone: $('c-phone').value.trim() || null,
          whatsapp_number: $('c-wa').value.trim() || null,
          customer_type: $('c-type').value,
          price_level: $('c-plevel').value,
          credit_limit: Number($('c-limit').value) || 0,
          payment_terms: $('c-terms').value.trim() || 'Cash',
          address: $('c-addr').value.trim() || null,
        };
        const res = existing
          ? await sb.from('customers').update(payload).eq('id', existing.id)
          : await sb.from('customers').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('cust-banner', 'error', res.error.message);
        closeSideDrawer();
        await renderCustomers();
        showBanner('cust-banner', 'success', `Customer ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('cust-print-dir')) {
      $('cust-print-dir').onclick = () => {
        openPrintPreview('Customer Directory & Balances', `${filtered.length} customers`, `
          <table>
            <thead><tr><th>Customer</th><th>Type</th><th>Phone / WA</th><th class="num">Total Sales</th><th class="num">Outstanding</th></tr></thead>
            <tbody>${filtered.map((c) => {
              const st = custStats[c.id] || { total: 0, due: 0 };
              return `<tr><td>${esc(c.customer_name)}</td><td>${esc(c.customer_type)}</td><td>${esc(c.whatsapp_number || c.phone || '—')}</td><td class="num">${st.total.toLocaleString()}</td><td class="num">${st.due.toLocaleString()}</td></tr>`;
            }).join('')}</tbody>
          </table>
        `);
      };
    }

    document.querySelectorAll('.cust-row, .cust-view').forEach((el) => {
      el.onclick = () => {
        const c = customers.find((x) => x.id === el.getAttribute('data-id'));
        if (c) openCustProfile(c);
      };
    });
    document.querySelectorAll('.cust-edit').forEach((b) => {
      b.onclick = () => {
        const c = customers.find((x) => x.id === b.getAttribute('data-id'));
        if (c) openCustForm(c);
      };
    });
    document.querySelectorAll('.cust-pdf').forEach((b) => {
      b.onclick = () => {
        const c = customers.find((x) => x.id === b.getAttribute('data-id'));
        if (c) printCustPdf(c);
      };
    });
    document.querySelectorAll('.cust-del').forEach((b) => {
      b.onclick = () => {
        const c = customers.find((x) => x.id === b.getAttribute('data-id'));
        if (c) deleteCust(c);
      };
    });

    if ($('open-cust-drawer')) $('open-cust-drawer').onclick = () => openCustForm(null);

    animateCountUps();
    refreshIcons();
  }

  // ==========================================================================
  // 2. SALES & INVOICES (Commercial Split Billing + Filterable Directory)
  // ==========================================================================
  async function renderSales() {
    const tab = state.salesTab || 'invoices';
    const [invRes, ordRes, retRes, custRes, whRes, prodRes, priceRes] = await Promise.all([
      sb.from('sales_invoices').select('*, customer:customers(customer_name, whatsapp_number, address), warehouse:warehouses(name)').order('created_at', { ascending: false }).limit(80),
      sb.from('sales_orders').select('*, customer:customers(customer_name), warehouse:warehouses(name), items:sales_order_items(*)').order('created_at', { ascending: false }).limit(60),
      sb.from('sales_returns').select('*, invoice:sales_invoices(invoice_number), customer:customers(customer_name), product:products(product_name)').order('created_at', { ascending: false }).limit(50),
      fetchAll('customers', '*', 'customer_name', true),
      sb.from('warehouses').select('*').eq('is_active', true).order('name'),
      fetchAll('products', 'id, product_name, sku, status', 'product_name', true),
      fetchAll('product_pricing', '*', 'product_id', true),
    ]);

    const invoices = invRes.data || [];
    const orders = ordRes.data || [];
    const returns = retRes.data || [];
    const customers = (custRes.data || []).filter((c) => c.is_active !== false);
    const warehouses = whRes.data || [];
    const products = (prodRes.data || []).filter((p) => !p.status || p.status === 'active');
    const pricings = priceRes.data || [];

    const canCreate = can('sales', 'create');
    const canDelete = can('sales', 'delete');
    const canCancel = can('sales', 'cancel');
    const canApprove = can('sales', 'approve') || can('inventory', 'approve');

    const invPrefix = (state.settings && state.settings.invoice_prefix) || 'INV-';
    const nextInvNo = `${invPrefix}${String(invoices.length + 1).padStart(4, '0')}`;
    const nextOrdNo = `SO-${String(orders.length + 1).padStart(4, '0')}`;

    const validInvs = invoices.filter((i) => i.status !== 'cancelled');
    const totalSalesLkr = validInvs.reduce((s, i) => s + Number(i.total_lkr || 0), 0);
    const totalDueLkr = validInvs.reduce((s, i) => s + Number(i.balance_due_lkr || 0), 0);

    const invQ = (state.salesSearch || '').trim().toLowerCase();
    const chanFilter = state.salesChan || '';
    const filteredInvs = invoices.filter((i) => {
      if (chanFilter && i.sales_channel !== chanFilter) return false;
      if (!invQ) return true;
      return i.invoice_number.toLowerCase().includes(invQ) || (i.customer?.customer_name || '').toLowerCase().includes(invQ);
    });

    const getPrice = (prodId, level) => {
      const pr = pricings.find((p) => p.product_id === prodId);
      if (!pr) return 0;
      if (level === 'wholesale') return Number(pr.wholesale_price || 0);
      if (level === 'online') return Number(pr.online_price || pr.retail_price || 0);
      if (level === 'bulk') return Number(pr.bulk_price || pr.wholesale_price || 0);
      return Number(pr.retail_price || 0);
    };

    const tabs = [
      ['invoices', `Invoices (${invoices.length})`],
      ['orders', `Sales Orders (${orders.length})`],
      ['returns', `Returns (${returns.length})`],
    ];

    let body = '';

    if (tab === 'bill' && canCreate) {
      body = `
        <form id="inv-form" class="workspace-split">
          <div class="card" style="display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <h3 style="margin:0;">Commercial Billing Workspace</h3>
              <button type="button" id="bill-back" class="btn" style="padding:6px 12px;font-size:12.5px;">← Back to Invoices</button>
            </div>
            <div class="grid grid-4">
              <div class="field"><label>Invoice # *</label><input id="i-num" class="mono" required value="${esc(nextInvNo)}" /></div>
              <div class="field"><label>Customer *</label>
                <select id="i-cust" required><option value="">Select customer...</option>${customers.map((c) => `<option value="${c.id}" data-lvl="${esc(c.price_level)}" data-limit="${Number(c.credit_limit)}">${esc(c.customer_name)} (${esc(c.price_level)})</option>`).join('')}</select>
              </div>
              <div class="field"><label>Warehouse *</label><select id="i-wh" required>${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></div>
              <div class="field"><label>Sales Channel</label><select id="i-chan"><option value="retail">Retail</option><option value="wholesale">Wholesale</option><option value="online">Online</option><option value="b2b">B2B Supply</option></select></div>
              <div class="field"><label>Invoice Date</label><input id="i-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
              <div class="field"><label>Invoice Discount (LKR)</label><input id="i-disc" type="number" step="0.01" value="0" /></div>
              <div class="field"><label>Tax (LKR)</label><input id="i-tax" type="number" step="0.01" value="0" /></div>
              <div class="field"><label>Notes</label><input id="i-notes" /></div>
            </div>
            <div style="border-top:1px solid var(--border);padding-top:12px;">
              <div class="scan-bar-inline" style="margin-bottom:12px;">
                <i data-lucide="scan-barcode" class="icon-sm" style="color:var(--z-emerald-dark);flex-shrink:0;"></i>
                <input id="i-scan-input" class="mono" autocomplete="off" placeholder="Scan product barcode (USB / Bluetooth) + Enter to add to invoice..." style="flex:1;background:var(--bg-surface-solid);" />
                <button type="button" id="i-scan-cam-btn" class="btn btn-primary" style="padding:7px 12px;font-size:12.5px;white-space:nowrap;"><i data-lucide="camera" class="icon-xs"></i> Camera Scan</button>
              </div>
              <div id="i-scan-feedback" style="font-size:12.5px;margin-bottom:8px;"></div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <strong style="font-size:13.5px;">Line Items (FIFO Batch Deduction)</strong>
                <button type="button" id="i-add-line" class="btn" style="padding:6px 12px;font-size:12px;">+ Add Line Item</button>
              </div>
              <div id="i-lines" style="display:flex;flex-direction:column;gap:8px;"></div>
            </div>
          </div>

          <div class="card sticky-panel" style="display:flex;flex-direction:column;gap:12px;">
            <h3 style="margin:0;">Invoice Summary</h3>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--text-muted);"><span>Subtotal</span><strong id="i-sum-sub" class="num">LKR 0.00</strong></div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--text-muted);"><span>Discount</span><strong id="i-sum-disc" class="num">LKR 0.00</strong></div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--text-muted);"><span>Tax</span><strong id="i-sum-tax" class="num">LKR 0.00</strong></div>
            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:baseline;">
              <span style="font-weight:600;">Grand Total</span>
              <strong id="i-live-total" class="kpi-value" style="font-size:24px;margin:0;color:var(--z-blue);">LKR 0.00</strong>
            </div>
            <button type="submit" id="i-submit-btn" class="btn btn-primary" style="width:100%;padding:12px;">Issue Invoice &amp; Deduct Stock</button>
          </div>
        </form>`;
    } else if (tab === 'invoices') {
      body = `
        <div class="card">
          <div class="filter-bar">
            <h3 style="margin:0;">Customer Invoices (${filteredInvs.length})</h3>
            <div class="filter-group">
              <input id="sales-search" placeholder="Search invoice # or customer..." value="${esc(state.salesSearch || '')}" style="width:220px;" />
              <select id="sales-chan-f" style="width:150px;">
                <option value="">All Channels</option>
                <option value="retail" ${chanFilter === 'retail' ? 'selected' : ''}>Retail</option>
                <option value="wholesale" ${chanFilter === 'wholesale' ? 'selected' : ''}>Wholesale</option>
                <option value="online" ${chanFilter === 'online' ? 'selected' : ''}>Online</option>
                <option value="b2b" ${chanFilter === 'b2b' ? 'selected' : ''}>B2B</option>
              </select>
            </div>
          </div>
          ${filteredInvs.length === 0 ? emptyState('receipt', 'No invoices found', 'Click "+ New Invoice" to bill a customer and deduct FIFO stock.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Invoice #</th><th>Customer</th><th>Channel</th><th>Total (LKR)</th><th>Balance Due</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${filteredInvs.map((inv) => `
                  <tr>
                    <td><strong class="mono">${esc(inv.invoice_number)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(inv.invoice_date)}</div></td>
                    <td>${esc(inv.customer?.customer_name || '—')}</td>
                    <td><span class="phase-tag">${esc(inv.sales_channel)}</span></td>
                    <td class="num"><strong>LKR ${Number(inv.total_lkr).toLocaleString()}</strong></td>
                    <td class="num">LKR ${Number(inv.balance_due_lkr).toLocaleString()}</td>
                    <td>${statusBadge(inv.status)}</td>
                    <td style="white-space:nowrap;">
                      <div class="action-btns">
                        <button type="button" class="btn-xs btn-act-pdf inv-print" data-id="${inv.id}" title="PDF / Print"><i data-lucide="printer" style="width:13px;height:13px;"></i><span>PDF</span></button>
                        ${inv.customer?.whatsapp_number ? `<a class="btn-xs" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(inv.customer.whatsapp_number.replace(/[^0-9]/g, ''))}?text=${encodeURIComponent(`NEXUZ LANKA TRADING\nInvoice: ${inv.invoice_number}\nTotal: LKR ${Number(inv.total_lkr).toLocaleString()}\nBalance Due: LKR ${Number(inv.balance_due_lkr).toLocaleString()}`)}" style="color:#059669;">WA</a>` : ''}
                        ${inv.status !== 'cancelled' && canCancel ? `<button type="button" class="btn-xs btn-act-del inv-cancel" data-id="${inv.id}">Cancel</button>` : ''}
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>
        <div id="print-doc-area" class="card hidden" style="margin-top:16px;"></div>`;
    } else if (tab === 'orders') {
      body = `
        <div class="card">
          <div class="filter-bar"><h3 style="margin:0;">Sales Orders (${orders.length})</h3></div>
          ${orders.length === 0 ? emptyState('shopping-cart', 'No sales orders yet', 'Create a sales order to track customer reservations before invoicing.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Order #</th><th>Customer</th><th>Channel</th><th>Total (LKR)</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${orders.map((o) => `
                  <tr>
                    <td><strong class="mono">${esc(o.order_number)}</strong></td>
                    <td>${esc(o.customer?.customer_name || '—')}</td>
                    <td><span class="phase-tag">${esc(o.sales_channel)}</span></td>
                    <td class="num">LKR ${Number(o.total_lkr).toLocaleString()}</td>
                    <td>${statusBadge(o.status)}</td>
                    <td>
                      <div class="action-btns">
                        ${o.status !== 'completed' && o.status !== 'cancelled' && canCreate ? `<button type="button" class="btn-xs btn-act-edit so-convert" data-id="${o.id}">Convert</button>` : ''}
                        ${canDelete ? `<button type="button" class="btn-xs btn-act-del so-del" data-id="${o.id}" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>` : ''}
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    } else {
      body = `
        <div class="card">
          <div class="filter-bar"><h3 style="margin:0;">Sales Returns &amp; Inspection (${returns.length})</h3></div>
          ${returns.length === 0 ? emptyState('rotate-ccw', 'No returns recorded', 'Submitted returns require inspection before resellable stock is restored.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Return #</th><th>Invoice</th><th>Product</th><th>Qty</th><th>Condition</th><th>Status</th><th>Inspect</th></tr></thead>
              <tbody>
                ${returns.map((r) => `
                  <tr>
                    <td><strong class="mono">${esc(r.return_number)}</strong></td>
                    <td class="mono">${esc(r.invoice?.invoice_number || '—')}</td>
                    <td>${esc(r.product?.product_name || '—')}</td>
                    <td class="num">${Number(r.quantity)}</td>
                    <td>${esc(r.condition)}</td>
                    <td>${statusBadge(r.status)}</td>
                    <td>
                      <div class="action-btns">
                        ${r.status === 'pending_inspection' && canApprove ? `<button type="button" class="btn-xs btn-act-edit rt-approve" data-id="${r.id}">Approve</button>` : ''}
                        ${canDelete ? `<button type="button" class="btn-xs btn-act-del rt-del" data-id="${r.id}" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>` : ''}
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    }

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Sales &amp; Invoices</h1>
          <p>Wholesale, Retail, Online &amp; B2B billing with atomic FIFO stock deduction.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="sales-print-list" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate && tab !== 'bill' ? `<button type="button" id="sales-new-inv" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> New Invoice</button>` : ''}
          ${canCreate && tab === 'orders' ? `<button type="button" id="sales-new-so" class="btn"><i data-lucide="plus" class="icon-xs"></i> New Order</button>` : ''}
          ${canCreate && tab === 'returns' ? `<button type="button" id="sales-new-ret" class="btn"><i data-lucide="rotate-ccw" class="icon-xs"></i> Record Return</button>` : ''}
        </div>
      </div>

      <div class="grid grid-3" style="margin-bottom:18px;">
        <div class="card card-hero card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Total Invoiced</span><span class="kpi-icon"><i data-lucide="receipt" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalSalesLkr)}" data-prefix="LKR ">LKR ${Math.round(totalSalesLkr).toLocaleString()}</div><div class="kpi-sub">${validInvs.length} active invoices</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Receivable Balance</span><span class="kpi-icon"><i data-lucide="clock" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalDueLkr)}" data-prefix="LKR ">LKR ${Math.round(totalDueLkr).toLocaleString()}</div><div class="kpi-sub">Pending collection</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">Orders &amp; Returns</span><span class="kpi-icon"><i data-lucide="shopping-cart" class="icon-xs"></i></span></div><div class="kpi-value">${orders.length} / ${returns.length}</div><div class="kpi-sub">Sales orders / returns</div></div>
      </div>

      <div id="sales-banner"></div>
      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${tab === k || (tab === 'bill' && k === 'invoices') ? 'active' : ''}" data-saletab="${k}">${l}</button>`).join('')}
      </div>
      ${body}`;

    document.querySelectorAll('[data-saletab]').forEach((b) => {
      b.onclick = () => { state.salesTab = b.getAttribute('data-saletab'); renderSales(); };
    });
    if ($('sales-new-inv')) $('sales-new-inv').onclick = () => { state.salesTab = 'bill'; renderSales(); };
    if ($('bill-back')) $('bill-back').onclick = () => { state.salesTab = 'invoices'; renderSales(); };
    if ($('sales-search')) $('sales-search').oninput = (e) => { state.salesSearch = e.target.value; renderSales(); };
    if ($('sales-chan-f')) $('sales-chan-f').onchange = (e) => { state.salesChan = e.target.value; renderSales(); };

    if ($('inv-form')) {
      const updateInvTotal = () => {
        let sub = 0;
        document.querySelectorAll('.inv-line').forEach((r) => {
          sub += (Number(r.querySelector('.il-qty').value) || 0) * (Number(r.querySelector('.il-price').value) || 0) - (Number(r.querySelector('.il-disc').value) || 0);
        });
        const disc = Number($('i-disc').value) || 0;
        const tax = Number($('i-tax').value) || 0;
        const total = Math.max(0, sub - disc + tax);
        $('i-sum-sub').textContent = `LKR ${sub.toLocaleString()}`;
        $('i-sum-disc').textContent = `LKR ${disc.toLocaleString()}`;
        $('i-sum-tax').textContent = `LKR ${tax.toLocaleString()}`;
        $('i-live-total').textContent = `LKR ${total.toLocaleString()}`;
      };
      const addInvLine = () => {
        const row = document.createElement('div');
        row.className = 'grid grid-4 inv-line';
        row.innerHTML = `
          <select class="il-prod" required><option value="">Product...</option>${products.map((p) => `<option value="${p.id}">${esc(p.product_name)} (${esc(p.sku)})</option>`).join('')}</select>
          <input class="il-qty" type="number" step="0.001" value="1" required placeholder="Qty" />
          <input class="il-price" type="number" step="0.01" value="0" required placeholder="Unit Price" />
          <div style="display:flex;gap:6px;">
            <input class="il-disc" type="number" step="0.01" value="0" placeholder="Disc" />
            <button type="button" class="btn btn-danger il-rm" style="padding:4px 8px;">✕</button>
          </div>`;
        row.querySelector('.il-prod').onchange = (e) => {
          const opt = $('i-cust').selectedOptions[0];
          const lvl = opt ? opt.getAttribute('data-lvl') : 'retail';
          row.querySelector('.il-price').value = getPrice(e.target.value, lvl);
          updateInvTotal();
        };
        row.querySelector('.il-rm').onclick = () => { row.remove(); updateInvTotal(); };
        row.querySelectorAll('input').forEach((inp) => { inp.oninput = updateInvTotal; });
        $('i-lines').appendChild(row);
      };
      addInvLine();
      $('i-add-line').onclick = addInvLine;
      $('i-disc').oninput = updateInvTotal;
      $('i-tax').oninput = updateInvTotal;

      const addOrIncrementCart = (prod, available = null) => {
        const lines = Array.from(document.querySelectorAll('.inv-line'));
        let target = lines.find((r) => r.querySelector('.il-prod').value === prod.id);
        if (target) {
          const qtyInp = target.querySelector('.il-qty');
          qtyInp.value = (Number(qtyInp.value) || 0) + 1;
          updateInvTotal();
          return `Qty updated: ${prod.product_name} (Qty: ${qtyInp.value}${available !== null ? ` • Avail: ${available}` : ''})`;
        }
        target = lines.find((r) => !r.querySelector('.il-prod').value);
        if (!target) {
          addInvLine();
          const updatedLines = document.querySelectorAll('.inv-line');
          target = updatedLines[updatedLines.length - 1];
        }
        const sel = target.querySelector('.il-prod');
        sel.value = prod.id;
        sel.dispatchEvent(new Event('change'));
        target.querySelector('.il-qty').value = 1;
        updateInvTotal();
        return `Added: ${prod.product_name} (Qty: 1${available !== null ? ` • Avail: ${available}` : ''})`;
      };

      // Handle product sent from global topbar scanner
      if (state.pendingBillProductId) {
        const p = products.find((x) => x.id === state.pendingBillProductId);
        state.pendingBillProductId = null;
        if (p) addOrIncrementCart(p);
      }

      // Inline USB / Bluetooth HID scanner input (Enter triggers scan, not form submit)
      if ($('i-scan-input') && window.NLT.Barcode) {
        $('i-scan-input').onkeydown = async (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const code = $('i-scan-input').value.trim();
          $('i-scan-input').value = '';
          if (!code) return;
          const res = await window.NLT.Barcode.lookupProduct(code);
          const fb = $('i-scan-feedback');
          if (res.status === 'ok') {
            window.NLT.Barcode.playBeep(true);
            const msg = addOrIncrementCart(res.product, res.available);
            if (fb) fb.innerHTML = `<span style="color:var(--z-emerald-dark);font-weight:600;">✓ ${esc(msg)}</span>`;
          } else {
            window.NLT.Barcode.playBeep(false);
            if (fb) fb.innerHTML = `<span style="color:#e11d48;font-weight:600;">✕ ${esc(res.status === 'not_found' ? `Unknown barcode: ${code}` : (res.error || 'Product inactive or unavailable'))}</span>`;
          }
          $('i-scan-input').focus();
        };
      }

      if ($('i-scan-cam-btn') && window.NLT.Barcode) {
        $('i-scan-cam-btn').onclick = () => {
          window.NLT.Barcode.openScanner({
            mode: 'cart',
            title: 'Scan Products to Invoice',
            subtitle: 'Continuous scan adds or increases quantity automatically',
            continuous: true,
            onScan: (res) => addOrIncrementCart(res.product, res.available),
          });
        };
      }

      const pendingIdempotency = `INV-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      $('inv-form').onsubmit = async (e) => {
        e.preventDefault();
        const items = [];
        document.querySelectorAll('.inv-line').forEach((r) => {
          items.push({
            product_id: r.querySelector('.il-prod').value,
            quantity: Number(r.querySelector('.il-qty').value) || 0,
            unit_price_lkr: Number(r.querySelector('.il-price').value) || 0,
            discount_lkr: Number(r.querySelector('.il-disc').value) || 0,
          });
        });
        if (items.length === 0) return showBanner('sales-banner', 'error', 'Add at least one item.');
        $('i-submit-btn').disabled = true;
        const { error } = await sb.rpc('create_sales_invoice_atomic', {
          p_invoice_number: $('i-num').value.trim(),
          p_idempotency_key: pendingIdempotency,
          p_customer_id: $('i-cust').value,
          p_warehouse_id: $('i-wh').value,
          p_sales_channel: $('i-chan').value,
          p_invoice_date: $('i-date').value,
          p_discount_amount: Number($('i-disc').value) || 0,
          p_tax_amount: Number($('i-tax').value) || 0,
          p_notes: $('i-notes').value.trim() || null,
          p_items: items,
        });
        $('i-submit-btn').disabled = false;
        if (error) return showBanner('sales-banner', 'error', error.message);
        state.salesTab = 'invoices';
        await renderSales();
        showBanner('sales-banner', 'success', 'Invoice issued and FIFO stock deducted.');
      };
    }

    document.querySelectorAll('.inv-cancel').forEach((b) => {
      b.onclick = async () => {
        const reason = window.prompt('Enter invoice cancellation reason:');
        if (!reason || !reason.trim()) return;
        const { error } = await sb.rpc('cancel_sales_invoice_atomic', { p_invoice_id: b.getAttribute('data-id'), p_reason: reason.trim() });
        if (error) return showBanner('sales-banner', 'error', error.message);
        await renderSales();
        showBanner('sales-banner', 'success', 'Invoice cancelled and stock restored.');
      };
    });

    document.querySelectorAll('.inv-print').forEach((b) => {
      b.onclick = async () => {
        const inv = invoices.find((x) => x.id === b.getAttribute('data-id'));
        const { data: items } = await sb.from('sales_invoice_items').select('*, product:products(product_name, sku)').eq('invoice_id', inv.id);
        openPrintPreview(`Invoice / Delivery Note — ${inv.invoice_number}`, `Date: ${inv.invoice_date} • Channel: ${inv.sales_channel.toUpperCase()}`, `
          <div style="margin-bottom:12px;">
            <div><strong>Customer:</strong> ${esc(inv.customer?.customer_name || '—')}</div>
            <div><strong>Address:</strong> ${esc(inv.customer?.address || '—')}</div>
          </div>
          <table>
            <thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Unit Price (LKR)</th><th class="num">Total (LKR)</th></tr></thead>
            <tbody>${(items || []).map((it) => `<tr><td>${esc(it.product?.product_name || '')}</td><td class="num">${Number(it.quantity)}</td><td class="num">${Number(it.unit_price_lkr).toFixed(2)}</td><td class="num">${Number(it.line_total_lkr).toFixed(2)}</td></tr>`).join('')}</tbody>
          </table>
          <div style="text-align:right;margin-top:12px;font-size:13.5px;">
            <div><strong>Grand Total: LKR ${Number(inv.total_lkr).toLocaleString()}</strong></div>
            <div>Paid: LKR ${Number(inv.amount_paid_lkr).toLocaleString()} | Balance Due: LKR ${Number(inv.balance_due_lkr).toLocaleString()}</div>
          </div>
          <div style="margin-top:22px;font-size:11.5px;color:#4b5563;">Authorised Signature: ___________________________</div>
        `);
      };
    });

    if ($('sales-print-list')) {
      $('sales-print-list').onclick = () => {
        openPrintPreview('Sales Invoices Register', `${filteredInvs.length} invoices`, `
          <table>
            <thead><tr><th>Invoice #</th><th>Date</th><th>Customer</th><th>Channel</th><th class="num">Total (LKR)</th><th class="num">Balance Due</th><th>Status</th></tr></thead>
            <tbody>${filteredInvs.map((i) => `<tr><td>${esc(i.invoice_number)}</td><td>${esc(i.invoice_date)}</td><td>${esc(i.customer?.customer_name || '—')}</td><td>${esc(i.sales_channel)}</td><td class="num">${Number(i.total_lkr).toLocaleString()}</td><td class="num">${Number(i.balance_due_lkr).toLocaleString()}</td><td>${esc(i.status)}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    if ($('sales-new-so')) {
      $('sales-new-so').onclick = () => {
        openSideDrawer('Create Sales Order', 'Reserve order before invoicing', `
          <form id="so-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="grid grid-2">
              <div class="field"><label>Order # *</label><input id="so-num" class="mono" required value="${esc(nextOrdNo)}" /></div>
              <div class="field"><label>Channel</label><select id="so-chan"><option value="retail">Retail</option><option value="wholesale">Wholesale</option><option value="online">Online</option><option value="b2b">B2B</option></select></div>
              <div class="field"><label>Customer *</label><select id="so-cust" required><option value="">Select...</option>${customers.map((c) => `<option value="${c.id}">${esc(c.customer_name)}</option>`).join('')}</select></div>
              <div class="field"><label>Warehouse *</label><select id="so-wh" required>${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label>Product *</label><select id="so-prod" required><option value="">Select...</option>${products.map((p) => `<option value="${p.id}">${esc(p.product_name)}</option>`).join('')}</select></div>
            <div class="grid grid-2">
              <div class="field"><label>Qty *</label><input id="so-qty" type="number" step="0.001" value="1" required /></div>
              <div class="field"><label>Unit Price (LKR) *</label><input id="so-price" type="number" step="0.01" required /></div>
            </div>
            <div class="field"><label>Delivery Date</label><input id="so-del" type="date" /></div>
            <button type="submit" class="btn btn-primary">Save Sales Order</button>
          </form>
        `);
        $('so-form').onsubmit = async (e) => {
          e.preventDefault();
          const qty = Number($('so-qty').value) || 1;
          const price = Number($('so-price').value) || 0;
          const total = Math.round(qty * price * 100) / 100;
          const { data: ord, error } = await sb.from('sales_orders').insert({
            order_number: $('so-num').value.trim(),
            customer_id: $('so-cust').value,
            warehouse_id: $('so-wh').value,
            sales_channel: $('so-chan').value,
            delivery_date: $('so-del').value || null,
            subtotal_lkr: total,
            total_lkr: total,
            status: 'confirmed',
            created_by: state.session.user.id,
          }).select().single();
          if (error) return showBanner('sales-banner', 'error', error.message);
          await sb.from('sales_order_items').insert({ sales_order_id: ord.id, product_id: $('so-prod').value, quantity: qty, unit_price_lkr: price, line_total_lkr: total });
          closeSideDrawer();
          await renderSales();
          showBanner('sales-banner', 'success', `Sales Order ${ord.order_number} saved.`);
        };
      };
    }

    document.querySelectorAll('.so-convert').forEach((b) => {
      b.onclick = async () => {
        const ord = orders.find((o) => o.id === b.getAttribute('data-id'));
        if (!ord || !ord.items || ord.items.length === 0) return;
        const invNo = `${invPrefix}${String(invoices.length + 1).padStart(4, '0')}`;
        const { error } = await sb.rpc('create_sales_invoice_atomic', {
          p_invoice_number: invNo,
          p_idempotency_key: `SO-${ord.id}`,
          p_customer_id: ord.customer_id,
          p_warehouse_id: ord.warehouse_id,
          p_sales_channel: ord.sales_channel,
          p_invoice_date: new Date().toISOString().slice(0, 10),
          p_discount_amount: ord.discount_amount_lkr || 0,
          p_tax_amount: 0,
          p_notes: `Converted from ${ord.order_number}`,
          p_items: ord.items.map((it) => ({ product_id: it.product_id, quantity: it.quantity, unit_price_lkr: it.unit_price_lkr, discount_lkr: it.discount_lkr || 0 })),
          p_sales_order_id: ord.id,
        });
        if (error) return showBanner('sales-banner', 'error', error.message);
        await renderSales();
        showBanner('sales-banner', 'success', `Converted ${ord.order_number} to Invoice ${invNo}.`);
      };
    });

    if ($('sales-new-ret')) {
      $('sales-new-ret').onclick = () => {
        openSideDrawer('Record Sales Return', 'Requires inspection before restocking', `
          <form id="ret-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="field"><label>Original Invoice *</label><select id="rt-inv" required><option value="">Select invoice...</option>${invoices.filter((i) => i.status !== 'cancelled').map((i) => `<option value="${i.id}" data-cust="${i.customer_id}" data-wh="${i.warehouse_id}">${esc(i.invoice_number)} — ${esc(i.customer?.customer_name || '')}</option>`).join('')}</select></div>
            <div class="field"><label>Product *</label><select id="rt-prod" required><option value="">Select product...</option>${products.map((p) => `<option value="${p.id}">${esc(p.product_name)}</option>`).join('')}</select></div>
            <div class="grid grid-2">
              <div class="field"><label>Quantity *</label><input id="rt-qty" type="number" step="0.001" value="1" required /></div>
              <div class="field"><label>Condition *</label><select id="rt-cond"><option value="good_resellable">Good (Resellable)</option><option value="damaged">Damaged</option><option value="unsellable">Unsellable</option></select></div>
            </div>
            <div class="field"><label>Refund / Credit (LKR)</label><input id="rt-amt" type="number" step="0.01" value="0" /></div>
            <div class="field"><label>Reason *</label><input id="rt-reason" required placeholder="Customer returned item" /></div>
            <button type="submit" class="btn btn-primary">Submit Return for Inspection</button>
          </form>
        `);
        $('ret-form').onsubmit = async (e) => {
          e.preventDefault();
          const opt = $('rt-inv').selectedOptions[0];
          const retNo = `RET-${Date.now().toString().slice(-6)}`;
          const { error } = await sb.from('sales_returns').insert({
            return_number: retNo,
            invoice_id: $('rt-inv').value,
            customer_id: opt.getAttribute('data-cust'),
            warehouse_id: opt.getAttribute('data-wh'),
            product_id: $('rt-prod').value,
            quantity: Number($('rt-qty').value) || 1,
            condition: $('rt-cond').value,
            refund_amount_lkr: Number($('rt-amt').value) || 0,
            reason: $('rt-reason').value.trim(),
            created_by: state.session.user.id,
          });
          if (error) return showBanner('sales-banner', 'error', error.message);
          closeSideDrawer();
          await renderSales();
          showBanner('sales-banner', 'success', `Return ${retNo} submitted for inspection.`);
        };
      };
    }

    document.querySelectorAll('.rt-approve').forEach((b) => {
      b.onclick = async () => {
        const ret = returns.find((r) => r.id === b.getAttribute('data-id'));
        if (!ret) return;
        const restock = ret.condition === 'good_resellable';
        const nextStatus = restock ? 'approved_restocked' : 'approved_damaged';
        if (restock) {
          const { data: sbRow } = await sb.from('stock_batches').insert({
            batch_code: ret.return_number,
            product_id: ret.product_id,
            warehouse_id: ret.warehouse_id,
            qty_received: ret.quantity,
            qty_remaining: ret.quantity,
            unit_landed_cost_lkr: 0,
            notes: `Restocked from ${ret.return_number}`,
            created_by: state.session.user.id,
          }).select().single();
          await sb.from('stock_movements').insert({
            product_id: ret.product_id,
            warehouse_id: ret.warehouse_id,
            batch_id: sbRow?.id || null,
            movement_type: 'sale_return',
            qty_change: ret.quantity,
            unit_cost_lkr: 0,
            reference_type: 'sales_return',
            reference_id: ret.id,
            reason: ret.reason,
            created_by: state.session.user.id,
          });
        }
        await sb.from('sales_returns').update({ status: nextStatus, approved_by: state.session.user.id, approved_at: new Date().toISOString() }).eq('id', ret.id);
        await renderSales();
        showBanner('sales-banner', 'success', restock ? 'Return approved & restocked.' : 'Damaged return approved (not added to available stock).');
      };
    });

    document.querySelectorAll('.so-del').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-id');
        confirmDelete('this sales order', async () => {
          await sb.from('sales_order_items').delete().eq('sales_order_id', id);
          const { error } = await sb.from('sales_orders').delete().eq('id', id);
          if (error) return showBanner('sales-banner', 'error', error.message);
          await renderSales();
          showBanner('sales-banner', 'success', 'Sales order deleted.');
        });
      };
    });

    document.querySelectorAll('.rt-del').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-id');
        confirmDelete('this sales return', async () => {
          const { error } = await sb.from('sales_returns').delete().eq('id', id);
          if (error) return showBanner('sales-banner', 'error', error.message);
          await renderSales();
          showBanner('sales-banner', 'success', 'Sales return deleted.');
        });
      };
    });

    animateCountUps();
    refreshIcons();
  }

  registerRoute('customers', renderCustomers);
  registerRoute('sales', renderSales);
})();
