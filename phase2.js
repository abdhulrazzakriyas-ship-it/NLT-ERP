(function () {
  if (!window.NLT) return;
  const {
    sb, state, can, esc, showBanner, $, registerRoute,
    openSideDrawer, closeSideDrawer, openPrintPreview, confirmDelete, actionButtons, fetchAll,
    animateCountUps, refreshIcons, statusBadge, emptyState, renderViewModeBar, applyGlobalViewMode,
  } = window.NLT;

  const SHIPMENT_STATUSES = [
    'preparing', 'waiting_for_supplier', 'at_china_warehouse', 'ready_for_shipment',
    'shipped', 'in_transit', 'arrived_in_sri_lanka', 'customs_clearance',
    'released', 'delivered_to_warehouse', 'completed', 'cancelled',
  ];

  async function getLatestRate(currency) {
    if (!currency || currency === 'LKR') return 1;
    const { data } = await sb
      .from('exchange_rates')
      .select('rate')
      .eq('from_currency', currency)
      .eq('to_currency', 'LKR')
      .order('effective_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? Number(data.rate) : 1;
  }

  // ==========================================================================
  // 1. SUPPLIERS & QUOTATIONS (Directory + Slide-Over Profile & Add Drawers)
  // ==========================================================================
  async function renderSuppliers() {
    const tab = state.suppliersTab || 'list';
    const [supRes, quoRes, poRes] = await Promise.all([
      fetchAll('suppliers', '*', 'supplier_name', true),
      sb.from('supplier_quotations').select('*, supplier:suppliers(supplier_name)').order('created_at', { ascending: false }),
      sb.from('purchase_orders').select('id, po_number, supplier_id, order_date, currency, subtotal_lkr, status').order('order_date', { ascending: false }),
    ]);

    const suppliers = supRes.data || [];
    const quotes = quoRes.data || [];
    const pos = poRes.data || [];
    const canCreate = can('suppliers', 'create');
    const canEdit = can('suppliers', 'edit');
    const canDelete = can('suppliers', 'delete');

    const poTotals = {};
    pos.forEach((p) => {
      if (p.status !== 'cancelled') {
        poTotals[p.supplier_id] = (poTotals[p.supplier_id] || 0) + Number(p.subtotal_lkr || 0);
      }
    });
    const totalSupSpend = Object.values(poTotals).reduce((a, b) => a + b, 0);

    const supQ = (state.supSearch || '').trim().toLowerCase();
    const filteredSuppliers = supQ
      ? suppliers.filter((s) =>
          s.supplier_name.toLowerCase().includes(supQ) ||
          (s.company_name || '').toLowerCase().includes(supQ) ||
          (s.country || '').toLowerCase().includes(supQ)
        )
      : suppliers;

    let body = '';
    if (tab === 'list') {
      const vm = state.globalViewMode === 'cards' ? 'cards' : 'table';
      const pageSize = 50;
      const totalPages = Math.max(1, Math.ceil(filteredSuppliers.length / pageSize));
      let page = state.supPage || 1;
      if (page > totalPages) page = totalPages;
      state.supPage = page;
      const pagedSuppliers = filteredSuppliers.slice((page - 1) * pageSize, page * pageSize);

      body = `
        <div class="card">
          <div class="filter-bar">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <h3 style="margin:0;">Supplier Directory (${filteredSuppliers.length})</h3>
              ${renderViewModeBar(vm, 'sup')}
            </div>
            <div class="filter-group">
              <input id="sup-search" placeholder="Search supplier, company, country..." value="${esc(state.supSearch || '')}" style="width:240px;" />
            </div>
          </div>
          ${filteredSuppliers.length === 0 ? emptyState('factory', 'No suppliers found', 'Click "+ Add Supplier" to register your first overseas or local supplier.') : `${vm === 'cards' ? `
          <div class="cards-grid">
            ${pagedSuppliers.map((s) => `
              <div class="card card-interactive clickable-row sup-row" data-id="${s.id}" style="padding:14px;">
                <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;margin-bottom:6px;">
                  <div><strong>${esc(s.supplier_name)}</strong><div style="font-size:12px;color:var(--text-muted);">${esc(s.country || 'China')}</div></div>
                  <span class="phase-tag">${esc(s.default_currency)}</span>
                </div>
                <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${esc(s.whatsapp_number || s.phone || 'No phone')}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong class="num">LKR ${(poTotals[s.id] || 0).toLocaleString()}</strong>
                  ${actionButtons({ id: s.id, viewCls: 'sup-view', editCls: 'sup-edit', pdfCls: 'sup-pdf', delCls: 'sup-del', showEdit: canEdit, showDel: canDelete })}
                </div>
              </div>`).join('')}
          </div>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Supplier</th><th>Country</th><th>Contact / WhatsApp</th><th>Currency</th><th>Total Purchases</th><th>Actions</th></tr></thead>
              <tbody>
                ${pagedSuppliers.map((s) => `
                  <tr class="clickable-row sup-row" data-id="${s.id}">
                    <td><strong>${esc(s.supplier_name)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${esc(s.company_name || s.contact_person || '—')}</div></td>
                    <td>${esc(s.country || '—')}</td>
                    <td>${esc(s.whatsapp_number || s.phone || '—')}</td>
                    <td><span class="phase-tag">${esc(s.default_currency)}</span></td>
                    <td class="num"><strong>LKR ${(poTotals[s.id] || 0).toLocaleString()}</strong></td>
                    <td style="text-align:right;white-space:nowrap;">${actionButtons({ id: s.id, viewCls: 'sup-view', editCls: 'sup-edit', pdfCls: 'sup-pdf', delCls: 'sup-del', showEdit: canEdit, showDel: canDelete })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
          ${totalPages > 1 ? `
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;font-size:12.5px;color:var(--text-muted);">
            <span>Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredSuppliers.length)} of ${filteredSuppliers.length} (Page ${page} of ${totalPages})</span>
            <div style="display:flex;gap:6px;">
              <button type="button" id="sup-prev" class="btn" style="padding:5px 10px;font-size:12px;" ${page <= 1 ? 'disabled' : ''}>Previous</button>
              <button type="button" id="sup-next" class="btn" style="padding:5px 10px;font-size:12px;" ${page >= totalPages ? 'disabled' : ''}>Next</button>
            </div>
          </div>` : ''}`}
        </div>`;
    } else {
      const compareFilter = (state.quoteFilter || '').trim().toLowerCase();
      const filteredQuotes = compareFilter
        ? quotes.filter((q) => q.product_name.toLowerCase().includes(compareFilter))
        : quotes;

      body = `
        <div class="card">
          <div class="filter-bar">
            <h3 style="margin:0;">Supplier Price Comparison (${filteredQuotes.length})</h3>
            <input id="q-filter" placeholder="Filter by product name to compare..." value="${esc(state.quoteFilter || '')}" style="width:260px;" />
          </div>
          ${filteredQuotes.length === 0 ? emptyState('tags', 'No quotations recorded', 'Record supplier quotes to compare landed LKR costs side-by-side.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Supplier</th><th>Unit Price</th><th>Delivery</th><th>Est. LKR / Unit</th><th>MOQ / Lead</th><th>Actions</th></tr></thead>
              <tbody>
                ${filteredQuotes.map((q) => {
                  const effUnitLkr = (Number(q.unit_price) + Number(q.supplier_delivery_charge || 0) / Number(q.quantity || 1)) * Number(q.exchange_rate || 1);
                  return `
                    <tr>
                      <td><strong>${esc(q.product_name)}</strong><div style="font-size:12px;color:var(--text-muted);">${esc(q.product_spec || '')}</div></td>
                      <td>${esc(q.supplier?.supplier_name || '—')}</td>
                      <td class="num">${esc(q.currency)} ${Number(q.unit_price).toFixed(2)}</td>
                      <td class="num">${esc(q.currency)} ${Number(q.supplier_delivery_charge || 0).toFixed(2)}</td>
                      <td class="num"><strong style="color:var(--z-blue);">LKR ${effUnitLkr.toFixed(2)}</strong></td>
                      <td>MOQ ${esc(q.moq)} • ${q.production_days ? esc(q.production_days) + 'd' : '—'}</td>
                      <td style="white-space:nowrap;">${actionButtons({ id: q.id, showView: false, showPdf: false, editCls: 'quo-edit', delCls: 'quo-del', showEdit: canEdit, showDel: canDelete })}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    }

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Suppliers &amp; Quotations</h1>
          <p>Overseas &amp; local supplier directory, transaction history, and price comparison.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="sup-print-dir" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate && tab === 'list' ? `<button type="button" id="open-sup-drawer" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Supplier</button>` : ''}
          ${canCreate && tab === 'quotes' ? `<button type="button" id="open-quo-drawer" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Record Quotation</button>` : ''}
        </div>
      </div>

      <div class="grid grid-3" style="margin-bottom:18px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Active Suppliers</span><span class="kpi-icon"><i data-lucide="factory" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${suppliers.length}">${suppliers.length}</div><div class="kpi-sub">Registered vendors</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Quotations</span><span class="kpi-icon"><i data-lucide="file-spreadsheet" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${quotes.length}">${quotes.length}</div><div class="kpi-sub">Available for comparison</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">Total PO Volume</span><span class="kpi-icon"><i data-lucide="coins" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalSupSpend)}" data-prefix="LKR ">LKR ${Math.round(totalSupSpend).toLocaleString()}</div><div class="kpi-sub">Confirmed supplier orders</div></div>
      </div>

      <div id="sup-banner"></div>
      <div class="tabs">
        <button type="button" class="tab-btn ${tab === 'list' ? 'active' : ''}" data-suptab="list">Suppliers (${suppliers.length})</button>
        <button type="button" class="tab-btn ${tab === 'quotes' ? 'active' : ''}" data-suptab="quotes">Quotations &amp; Comparison (${quotes.length})</button>
      </div>
      ${body}`;

    document.querySelectorAll('[data-suptab]').forEach((b) => {
      b.onclick = () => { state.suppliersTab = b.getAttribute('data-suptab'); renderSuppliers(); };
    });
    document.querySelectorAll('[data-vm-sup]').forEach((b) => {
      b.onclick = () => { applyGlobalViewMode(b.getAttribute('data-vm-sup')); renderSuppliers(); };
    });
    if ($('sup-search')) $('sup-search').oninput = (e) => { state.supSearch = e.target.value; state.supPage = 1; renderSuppliers(); };
    if ($('sup-prev')) $('sup-prev').onclick = () => { state.supPage = Math.max(1, (state.supPage || 1) - 1); renderSuppliers(); };
    if ($('sup-next')) $('sup-next').onclick = () => { state.supPage = (state.supPage || 1) + 1; renderSuppliers(); };
    if ($('q-filter')) $('q-filter').oninput = (e) => { state.quoteFilter = e.target.value; renderSuppliers(); };

    const openSupProfile = (s) => {
      const supPos = pos.filter((p) => p.supplier_id === s.id).slice(0, 10);
      openSideDrawer(s.supplier_name, `${s.country || 'China'} • ${s.default_currency}`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canEdit ? `<button type="button" id="drw-sup-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-sup-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
            ${canDelete ? `<button type="button" id="drw-sup-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div class="card" style="padding:14px;">
            <div class="kpi-label">Total Purchases</div>
            <div class="kpi-value" style="font-size:22px;">LKR ${(poTotals[s.id] || 0).toLocaleString()}</div>
            <div class="kpi-sub">${supPos.length} recent purchase orders</div>
          </div>
          <div class="grid grid-2" style="font-size:13px;">
            <div><span class="kpi-label">Company</span><div>${esc(s.company_name || '—')}</div></div>
            <div><span class="kpi-label">Contact</span><div>${esc(s.contact_person || '—')}</div></div>
            <div><span class="kpi-label">Phone</span><div>${esc(s.phone || '—')}</div></div>
            <div><span class="kpi-label">WhatsApp</span><div>${esc(s.whatsapp_number || '—')}</div></div>
            <div><span class="kpi-label">Payment Terms</span><div>${esc(s.payment_terms || '—')}</div></div>
            <div><span class="kpi-label">Email</span><div>${esc(s.email || '—')}</div></div>
          </div>
          <div><span class="kpi-label">Bank Details</span><div style="font-size:13px;margin-top:4px;">${esc(s.bank_details || 'Not recorded')}</div></div>
          <div>
            <h4 style="margin:6px 0 8px;">Recent Purchase Orders</h4>
            ${supPos.length === 0 ? '<p style="font-size:13px;color:var(--text-muted);">No purchase orders yet.</p>' : `
            <table>
              <thead><tr><th>PO #</th><th>Date</th><th>Total (LKR)</th><th>Status</th></tr></thead>
              <tbody>${supPos.map((p) => `<tr><td class="mono">${esc(p.po_number)}</td><td>${esc(p.order_date)}</td><td class="num">${Number(p.subtotal_lkr).toLocaleString()}</td><td>${statusBadge(p.status)}</td></tr>`).join('')}</tbody>
            </table>`}
          </div>
        </div>
      `);
      if ($('drw-sup-edit')) $('drw-sup-edit').onclick = () => { closeSideDrawer(); openSupForm(s); };
      if ($('drw-sup-pdf')) $('drw-sup-pdf').onclick = () => printSupPdf(s);
      if ($('drw-sup-del')) $('drw-sup-del').onclick = () => deleteSup(s);
    };

    const printSupPdf = (s) => {
      const supPos = pos.filter((p) => p.supplier_id === s.id);
      openPrintPreview('Supplier Profile & Statement', s.supplier_name, `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
          <div><strong>Company:</strong> ${esc(s.company_name || '—')}</div>
          <div><strong>Country:</strong> ${esc(s.country || '—')}</div>
          <div><strong>Contact:</strong> ${esc(s.contact_person || '—')}</div>
          <div><strong>Phone / WA:</strong> ${esc(s.whatsapp_number || s.phone || '—')}</div>
          <div><strong>Currency:</strong> ${esc(s.default_currency)}</div>
          <div><strong>Payment Terms:</strong> ${esc(s.payment_terms || '—')}</div>
        </div>
        <div><strong>Bank Details:</strong> ${esc(s.bank_details || 'Not recorded')}</div>
        <h4 style="margin:14px 0 6px;">Purchase Orders (${supPos.length}) — Total: LKR ${(poTotals[s.id] || 0).toLocaleString()}</h4>
        <table>
          <thead><tr><th>PO #</th><th>Date</th><th>Currency</th><th class="num">Total (LKR)</th><th>Status</th></tr></thead>
          <tbody>${supPos.length === 0 ? '<tr><td colspan="5">No purchase orders recorded.</td></tr>' : supPos.map((p) => `<tr><td>${esc(p.po_number)}</td><td>${esc(p.order_date)}</td><td>${esc(p.currency)}</td><td class="num">${Number(p.subtotal_lkr).toLocaleString()}</td><td>${esc(p.status)}</td></tr>`).join('')}</tbody>
        </table>
      `);
    };

    const deleteSup = (s) => {
      confirmDelete(`Supplier "${s.supplier_name}"`, async () => {
        const { error } = await sb.from('suppliers').delete().eq('id', s.id);
        if (error) return showBanner('sup-banner', 'error', error.message);
        closeSideDrawer();
        await sb.rpc('log_audit_event', { p_module: 'suppliers', p_action: 'delete', p_record_id: s.id, p_record_label: s.supplier_name });
        await renderSuppliers();
        showBanner('sup-banner', 'success', `Supplier "${s.supplier_name}" deleted.`);
      });
    };

    const openSupForm = (existing = null) => {
      openSideDrawer(existing ? `Edit Supplier — ${existing.supplier_name}` : 'Add New Supplier', 'Structured vendor registration', `
        <form id="sup-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-section">
            <div class="form-section-title">1. Vendor Identity</div>
            <div class="grid grid-2">
              <div class="field" style="grid-column:1/-1;"><label>Supplier Name *</label><input id="sp-name" required value="${esc(existing?.supplier_name || '')}" placeholder="Shenzhen Tech Co." /></div>
              <div class="field"><label>Company Name</label><input id="sp-comp" value="${esc(existing?.company_name || '')}" /></div>
              <div class="field"><label>Country</label><input id="sp-country" value="${esc(existing?.country || 'China')}" /></div>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">2. Contact &amp; WhatsApp</div>
            <div class="grid grid-2">
              <div class="field"><label>Contact Person</label><input id="sp-contact" value="${esc(existing?.contact_person || '')}" /></div>
              <div class="field"><label>Phone</label><input id="sp-phone" value="${esc(existing?.phone || '')}" /></div>
              <div class="field"><label>WhatsApp</label><input id="sp-wa" value="${esc(existing?.whatsapp_number || '')}" placeholder="+86..." /></div>
              <div class="field"><label>Email</label><input id="sp-email" type="email" value="${esc(existing?.email || '')}" /></div>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">3. Currency, Terms &amp; Bank</div>
            <div class="grid grid-2">
              <div class="field"><label>Default Currency</label><select id="sp-curr"><option value="CNY" ${existing?.default_currency === 'CNY' ? 'selected' : ''}>CNY</option><option value="USD" ${existing?.default_currency === 'USD' ? 'selected' : ''}>USD</option><option value="LKR" ${existing?.default_currency === 'LKR' ? 'selected' : ''}>LKR</option></select></div>
              <div class="field"><label>Payment Terms</label><input id="sp-terms" value="${esc(existing?.payment_terms || '')}" placeholder="30% Adv, 70% B/L" /></div>
              <div class="field" style="grid-column:1/-1;"><label>Bank Details / Notes</label><textarea id="sp-bank" rows="2">${esc(existing?.bank_details || '')}</textarea></div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary" style="padding:12px;">${existing ? 'Update Supplier' : 'Save Supplier'}</button>
        </form>
      `);
      $('sup-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          supplier_name: $('sp-name').value.trim(),
          company_name: $('sp-comp').value.trim() || null,
          contact_person: $('sp-contact').value.trim() || null,
          phone: $('sp-phone').value.trim() || null,
          whatsapp_number: $('sp-wa').value.trim() || null,
          email: $('sp-email').value.trim() || null,
          country: $('sp-country').value.trim() || 'China',
          default_currency: $('sp-curr').value,
          payment_terms: $('sp-terms').value.trim() || null,
          bank_details: $('sp-bank').value.trim() || null,
        };
        const res = existing
          ? await sb.from('suppliers').update(payload).eq('id', existing.id)
          : await sb.from('suppliers').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('sup-banner', 'error', res.error.message);
        closeSideDrawer();
        await sb.rpc('log_audit_event', { p_module: 'suppliers', p_action: existing ? 'update' : 'create', p_record_label: payload.supplier_name, p_new_values: payload });
        await renderSuppliers();
        showBanner('sup-banner', 'success', `Supplier "${payload.supplier_name}" ${existing ? 'updated' : 'saved'}.`);
      };
    };

    // Click row or View -> Supplier Profile Side Drawer
    document.querySelectorAll('.sup-row, .sup-view').forEach((el) => {
      el.onclick = () => {
        const s = suppliers.find((x) => x.id === el.getAttribute('data-id'));
        if (s) openSupProfile(s);
      };
    });
    document.querySelectorAll('.sup-edit').forEach((b) => {
      b.onclick = () => {
        const s = suppliers.find((x) => x.id === b.getAttribute('data-id'));
        if (s) openSupForm(s);
      };
    });
    document.querySelectorAll('.sup-pdf').forEach((b) => {
      b.onclick = () => {
        const s = suppliers.find((x) => x.id === b.getAttribute('data-id'));
        if (s) printSupPdf(s);
      };
    });
    document.querySelectorAll('.sup-del').forEach((b) => {
      b.onclick = () => {
        const s = suppliers.find((x) => x.id === b.getAttribute('data-id'));
        if (s) deleteSup(s);
      };
    });

    if ($('sup-print-dir')) {
      $('sup-print-dir').onclick = () => {
        if (tab === 'list') {
          openPrintPreview('Supplier Directory', `${filteredSuppliers.length} suppliers`, `
            <table>
              <thead><tr><th>Supplier</th><th>Country</th><th>Contact / WA</th><th>Currency</th><th class="num">Total Purchases (LKR)</th></tr></thead>
              <tbody>${filteredSuppliers.map((s) => `<tr><td>${esc(s.supplier_name)}</td><td>${esc(s.country || '—')}</td><td>${esc(s.whatsapp_number || s.phone || '—')}</td><td>${esc(s.default_currency)}</td><td class="num">${(poTotals[s.id] || 0).toLocaleString()}</td></tr>`).join('')}</tbody>
            </table>
          `);
        } else {
          openPrintPreview('Supplier Quotations Comparison', `${quotes.length} quotations`, `
            <table>
              <thead><tr><th>Product</th><th>Supplier</th><th class="num">Unit Price</th><th class="num">Delivery</th><th class="num">Est. LKR / Unit</th></tr></thead>
              <tbody>${quotes.map((q) => {
                const eff = (Number(q.unit_price) + Number(q.supplier_delivery_charge || 0) / Number(q.quantity || 1)) * Number(q.exchange_rate || 1);
                return `<tr><td>${esc(q.product_name)}</td><td>${esc(q.supplier?.supplier_name || '—')}</td><td class="num">${esc(q.currency)} ${Number(q.unit_price).toFixed(2)}</td><td class="num">${esc(q.currency)} ${Number(q.supplier_delivery_charge || 0).toFixed(2)}</td><td class="num">${eff.toFixed(2)}</td></tr>`;
              }).join('')}</tbody>
            </table>
          `);
        }
      };
    }

    if ($('open-sup-drawer')) $('open-sup-drawer').onclick = () => openSupForm(null);

    const openQuoForm = (existing = null) => {
      openSideDrawer(existing ? 'Edit Supplier Quotation' : 'Record Supplier Quotation', 'Compare unit & delivery cost in LKR', `
        <form id="quo-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field"><label>Supplier *</label><select id="q-sup" required><option value="">Select supplier...</option>${suppliers.map((s) => `<option value="${s.id}" ${existing?.supplier_id === s.id ? 'selected' : ''}>${esc(s.supplier_name)}</option>`).join('')}</select></div>
          <div class="grid grid-2">
            <div class="field"><label>Product Name *</label><input id="q-prod" required value="${esc(existing?.product_name || '')}" placeholder="LED Floodlight 100W" /></div>
            <div class="field"><label>Specification</label><input id="q-spec" value="${esc(existing?.product_spec || '')}" placeholder="IP66" /></div>
            <div class="field"><label>Quantity</label><input id="q-qty" type="number" step="0.001" value="${existing ? Number(existing.quantity) : 100}" required /></div>
            <div class="field"><label>Unit Price *</label><input id="q-price" type="number" step="0.0001" value="${existing ? Number(existing.unit_price) : ''}" required /></div>
            <div class="field"><label>Currency</label><select id="q-curr"><option value="CNY" ${existing?.currency === 'CNY' ? 'selected' : ''}>CNY</option><option value="USD" ${existing?.currency === 'USD' ? 'selected' : ''}>USD</option><option value="LKR" ${existing?.currency === 'LKR' ? 'selected' : ''}>LKR</option></select></div>
            <div class="field"><label>Exchange Rate (LKR)</label><input id="q-rate" type="number" step="0.0001" value="${existing ? Number(existing.exchange_rate) : 42}" required /></div>
            <div class="field"><label>Delivery Charge</label><input id="q-del" type="number" step="0.01" value="${existing ? Number(existing.supplier_delivery_charge || 0) : 0}" /></div>
            <div class="field"><label>MOQ</label><input id="q-moq" type="number" step="1" value="${existing ? Number(existing.moq || 1) : 1}" /></div>
            <div class="field"><label>Production Days</label><input id="q-days" type="number" value="${existing?.production_days || ''}" placeholder="7" /></div>
            <div class="field"><label>Valid Until</label><input id="q-valid" type="date" value="${existing?.valid_until || ''}" /></div>
          </div>
          <button type="submit" class="btn btn-primary" style="margin-top:6px;">${existing ? 'Update Quotation' : 'Save Quotation'}</button>
        </form>
      `);
      $('q-curr').onchange = async () => { $('q-rate').value = await getLatestRate($('q-curr').value); };
      $('quo-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          supplier_id: $('q-sup').value,
          product_name: $('q-prod').value.trim(),
          product_spec: $('q-spec').value.trim() || null,
          quantity: Number($('q-qty').value) || 1,
          unit_price: Number($('q-price').value) || 0,
          currency: $('q-curr').value,
          exchange_rate: Number($('q-rate').value) || 1,
          supplier_delivery_charge: Number($('q-del').value) || 0,
          moq: Number($('q-moq').value) || 1,
          production_days: $('q-days').value ? Number($('q-days').value) : null,
          valid_until: $('q-valid').value || null,
        };
        const res = existing
          ? await sb.from('supplier_quotations').update(payload).eq('id', existing.id)
          : await sb.from('supplier_quotations').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('sup-banner', 'error', res.error.message);
        closeSideDrawer();
        await renderSuppliers();
        showBanner('sup-banner', 'success', `Quotation ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('open-quo-drawer')) $('open-quo-drawer').onclick = () => openQuoForm(null);
    document.querySelectorAll('.quo-edit').forEach((b) => {
      b.onclick = () => {
        const q = quotes.find((x) => x.id === b.getAttribute('data-id'));
        if (q) openQuoForm(q);
      };
    });
    document.querySelectorAll('.quo-del').forEach((b) => {
      b.onclick = () => {
        const q = quotes.find((x) => x.id === b.getAttribute('data-id'));
        if (!q) return;
        confirmDelete(`Quotation "${q.product_name}"`, async () => {
          const { error } = await sb.from('supplier_quotations').delete().eq('id', q.id);
          if (error) return showBanner('sup-banner', 'error', error.message);
          await renderSuppliers();
          showBanner('sup-banner', 'success', 'Quotation deleted.');
        });
      };
    });

    animateCountUps();
    refreshIcons();
  }

  // ==========================================================================
  // 2. PURCHASE ORDERS (Split Builder Mode + Filterable List + Detail Drawer)
  // ==========================================================================
  async function renderPurchases() {
    const tab = state.poTab || 'orders';
    const [poRes, supRes, agentRes, shpRes, delRes] = await Promise.all([
      sb.from('purchase_orders').select('*, supplier:suppliers(supplier_name), items:purchase_order_items(*)').order('created_at', { ascending: false }),
      fetchAll('suppliers', '*', 'supplier_name', true),
      sb.from('cargo_agents').select('*').eq('is_active', true).order('agent_name'),
      sb.from('shipments').select('id, shipment_number').order('created_at', { ascending: false }),
      sb.from('supplier_delivery_charges').select('*, supplier:suppliers(supplier_name), cargo_agent:cargo_agents(agent_name), po:purchase_orders(po_number)').order('charge_date', { ascending: false }),
    ]);

    const pos = poRes.data || [];
    const suppliers = (supRes.data || []).filter((s) => s.is_active !== false);
    const agents = agentRes.data || [];
    const shipments = shpRes.data || [];
    const deliveries = delRes.data || [];
    const canCreate = can('purchases', 'create');
    const canEdit = can('purchases', 'edit');
    const canDelete = can('purchases', 'delete');
    const canApprove = can('purchases', 'approve');
    const canCancel = can('purchases', 'cancel');

    const poPrefix = (state.settings && state.settings.po_prefix) || 'PO-';
    const nextPoNo = `${poPrefix}${String(pos.length + 1).padStart(4, '0')}`;
    const approvedPos = pos.filter((p) => p.status === 'approved' || p.status === 'completed').length;
    const totalPoLkr = pos.filter((p) => p.status !== 'cancelled').reduce((s, p) => s + Number(p.subtotal_lkr || 0), 0);
    const totalDelLkr = deliveries.reduce((s, d) => s + Number(d.amount_lkr || 0), 0);

    const statusFilter = state.poStatusFilter || '';
    const searchQ = (state.poSearch || '').trim().toLowerCase();
    const filteredPos = pos.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (!searchQ) return true;
      return p.po_number.toLowerCase().includes(searchQ) || (p.supplier?.supplier_name || '').toLowerCase().includes(searchQ);
    });

    let body = '';
    if (tab === 'create' && canCreate) {
      body = `
        <form id="po-form" class="workspace-split">
          <div class="card" style="display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <h3 style="margin:0;">New Purchase Order</h3>
              <button type="button" id="po-back-list" class="btn" style="padding:6px 12px;font-size:12.5px;">← Back to Orders</button>
            </div>
            <div class="grid grid-3">
              <div class="field"><label>PO Number *</label><input id="po-num" class="mono" required value="${esc(nextPoNo)}" /></div>
              <div class="field"><label>Supplier *</label>
                <select id="po-sup" required><option value="">Select supplier...</option>${suppliers.map((s) => `<option value="${s.id}" data-curr="${esc(s.default_currency)}">${esc(s.supplier_name)}</option>`).join('')}</select>
              </div>
              <div class="field"><label>Supplier Ref #</label><input id="po-ref" placeholder="PI-2026-01" /></div>
              <div class="field"><label>Currency</label><select id="po-curr"><option value="CNY">CNY</option><option value="USD">USD</option><option value="LKR">LKR</option></select></div>
              <div class="field"><label>Exchange Rate (Snapshot)</label><input id="po-rate" type="number" step="0.0001" value="42" required /></div>
              <div class="field"><label>Order Date</label><input id="po-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
              <div class="field"><label>Expected Delivery</label><input id="po-exp" type="date" /></div>
              <div class="field" style="grid-column:span 2;"><label>Notes</label><input id="po-notes" /></div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <strong style="font-size:13.5px;">Line Items</strong>
                <button type="button" id="po-add-line" class="btn" style="padding:6px 12px;font-size:12px;">+ Add Line Item</button>
              </div>
              <div id="po-lines" style="display:flex;flex-direction:column;gap:8px;"></div>
            </div>
          </div>

          <div class="card sticky-panel" style="display:flex;flex-direction:column;gap:12px;">
            <h3 style="margin:0;">Order Summary</h3>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--text-muted);"><span>Foreign Subtotal</span><strong id="po-sum-foreign" class="num">0.00</strong></div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--text-muted);"><span>Locked Exchange Rate</span><strong id="po-sum-rate" class="num">42.0000</strong></div>
            <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:baseline;">
              <span style="font-weight:600;">Total (LKR)</span>
              <strong id="po-live-total" class="kpi-value" style="font-size:22px;margin:0;color:var(--z-blue);">LKR 0.00</strong>
            </div>
            <p style="margin:0;font-size:12px;color:var(--text-muted);">Historical exchange rate is locked on this PO and never overwritten by future rate updates.</p>
            <button type="submit" class="btn btn-primary" style="width:100%;">Save Draft Purchase Order</button>
          </div>
        </form>`;
    } else if (tab === 'orders') {
      body = `
        <div class="card">
          <div class="filter-bar">
            <h3 style="margin:0;">Purchase Orders (${filteredPos.length})</h3>
            <div class="filter-group">
              <input id="po-search" placeholder="Search PO # or supplier..." value="${esc(state.poSearch || '')}" style="width:210px;" />
              <select id="po-status-f" style="width:150px;">
                <option value="">All Statuses</option>
                ${['draft', 'approved', 'partially_shipped', 'completed', 'cancelled'].map((st) => `<option value="${st}" ${statusFilter === st ? 'selected' : ''}>${st.replace(/_/g, ' ')}</option>`).join('')}
              </select>
            </div>
          </div>
          ${filteredPos.length === 0 ? emptyState('clipboard-list', 'No purchase orders found', 'Create a Purchase Order to track overseas supplier procurement.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>PO #</th><th>Supplier</th><th>Date</th><th>Foreign</th><th>LKR Value</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${filteredPos.map((p) => `
                  <tr class="clickable-row po-row" data-id="${p.id}">
                    <td><strong class="mono">${esc(p.po_number)}</strong><div style="font-size:11px;color:var(--text-muted);">${(p.items || []).length} items</div></td>
                    <td>${esc(p.supplier?.supplier_name || '—')}</td>
                    <td>${esc(p.order_date)}</td>
                    <td class="num">${esc(p.currency)} ${Number(p.subtotal_foreign).toLocaleString()}</td>
                    <td class="num"><strong>LKR ${Number(p.subtotal_lkr).toLocaleString()}</strong><div style="font-size:11px;color:var(--text-muted);">@ ${Number(p.exchange_rate)}</div></td>
                    <td>${statusBadge(p.status)}</td>
                    <td style="white-space:nowrap;" onclick="event.stopPropagation()">
                      <div class="action-btns">
                        <button type="button" class="btn-xs btn-act-view po-view" data-id="${p.id}" title="View"><i data-lucide="eye" style="width:13px;height:13px;"></i><span>View</span></button>
                        ${p.status === 'draft' && canEdit ? `<button type="button" class="btn-xs btn-act-edit po-edit" data-id="${p.id}" title="Edit"><i data-lucide="pencil" style="width:13px;height:13px;"></i><span>Edit</span></button>` : ''}
                        <button type="button" class="btn-xs btn-act-pdf po-pdf" data-id="${p.id}" title="PDF / Print"><i data-lucide="printer" style="width:13px;height:13px;"></i><span>PDF</span></button>
                        ${p.status === 'draft' && canApprove ? `<button type="button" class="btn-xs po-approve" data-id="${p.id}" style="color:var(--z-emerald-dark);border-color:var(--z-emerald);">Approve</button>` : ''}
                        ${p.status !== 'cancelled' && p.status !== 'completed' && canCancel ? `<button type="button" class="btn-xs po-cancel" data-id="${p.id}">Cancel</button>` : ''}
                        ${(p.status === 'draft' || p.status === 'cancelled') && canDelete ? `<button type="button" class="btn-xs btn-act-del po-del" data-id="${p.id}" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>` : ''}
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
          <div class="filter-bar">
            <h3 style="margin:0;">Supplier-to-Cargo Delivery Charges (${deliveries.length})</h3>
          </div>
          ${deliveries.length === 0 ? emptyState('truck', 'No delivery charges recorded', 'Record China domestic warehouse delivery charges separately so they never double-count.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Supplier</th><th>Cargo Agent</th><th>PO</th><th>Foreign</th><th>LKR Amount</th><th>Actions</th></tr></thead>
              <tbody>
                ${deliveries.map((d) => `
                  <tr>
                    <td>${esc(d.charge_date)}</td>
                    <td>${esc(d.supplier?.supplier_name || '—')}</td>
                    <td>${esc(d.cargo_agent?.agent_name || '—')}</td>
                    <td class="mono">${esc(d.po?.po_number || '—')}</td>
                    <td class="num">${esc(d.currency)} ${Number(d.amount).toLocaleString()}</td>
                    <td class="num"><strong>LKR ${Number(d.amount_lkr).toLocaleString()}</strong></td>
                    <td>${actionButtons({ id: d.id, showView: false, showEdit: false, showPdf: false, delCls: 'del-del', showDel: canDelete })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    }

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Purchase Orders &amp; Delivery Charges</h1>
          <p>Overseas procurement with locked exchange rates and China domestic delivery tracking.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="po-print-list" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate && tab !== 'create' ? `<button type="button" id="po-new-btn" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> New Purchase Order</button>` : ''}
          ${canCreate && tab === 'delivery' ? `<button type="button" id="del-new-btn" class="btn"><i data-lucide="truck" class="icon-xs"></i> Record Delivery Charge</button>` : ''}
        </div>
      </div>

      <div class="grid grid-3" style="margin-bottom:18px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Purchase Orders</span><span class="kpi-icon"><i data-lucide="clipboard-list" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${pos.length}">${pos.length}</div><div class="kpi-sub">${approvedPos} approved / completed</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Total Order Value</span><span class="kpi-icon"><i data-lucide="coins" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalPoLkr)}" data-prefix="LKR ">LKR ${Math.round(totalPoLkr).toLocaleString()}</div><div class="kpi-sub">At locked transaction rates</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">Supplier Delivery Fees</span><span class="kpi-icon"><i data-lucide="truck" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalDelLkr)}" data-prefix="LKR ">LKR ${Math.round(totalDelLkr).toLocaleString()}</div><div class="kpi-sub">${deliveries.length} entries</div></div>
      </div>

      <div id="po-banner"></div>
      <div class="tabs">
        <button type="button" class="tab-btn ${tab === 'orders' || tab === 'create' ? 'active' : ''}" data-potab="orders">Purchase Orders (${pos.length})</button>
        <button type="button" class="tab-btn ${tab === 'delivery' ? 'active' : ''}" data-potab="delivery">Supplier Delivery Charges (${deliveries.length})</button>
      </div>
      ${body}`;

    document.querySelectorAll('[data-potab]').forEach((b) => {
      b.onclick = () => { state.poTab = b.getAttribute('data-potab'); renderPurchases(); };
    });
    if ($('po-new-btn')) $('po-new-btn').onclick = () => { state.poTab = 'create'; renderPurchases(); };
    if ($('po-back-list')) $('po-back-list').onclick = () => { state.poTab = 'orders'; renderPurchases(); };
    if ($('po-search')) $('po-search').oninput = (e) => { state.poSearch = e.target.value; renderPurchases(); };
    if ($('po-status-f')) $('po-status-f').onchange = (e) => { state.poStatusFilter = e.target.value; renderPurchases(); };

    const openPoDetail = (p) => {
      openSideDrawer(`PO ${p.po_number}`, `${p.supplier?.supplier_name || ''} • ${p.order_date}`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${p.status === 'draft' && canEdit ? `<button type="button" id="drw-po-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-po-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
            ${(p.status === 'draft' || p.status === 'cancelled') && canDelete ? `<button type="button" id="drw-po-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            ${statusBadge(p.status)}
            <span class="mono">${esc(p.currency)} @ ${Number(p.exchange_rate)}</span>
          </div>
          <div class="card" style="padding:14px;">
            <div class="kpi-label">Total Value</div>
            <div class="kpi-value" style="font-size:22px;">LKR ${Number(p.subtotal_lkr).toLocaleString()}</div>
            <div class="kpi-sub">${esc(p.currency)} ${Number(p.subtotal_foreign).toLocaleString()}</div>
          </div>
          <table>
            <thead><tr><th>Product</th><th>Qty</th><th>Unit</th><th>Line Total</th></tr></thead>
            <tbody>${(p.items || []).map((it) => `<tr><td><strong>${esc(it.product_name)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(it.specification || '')}</div></td><td class="num">${Number(it.quantity)}</td><td class="num">${Number(it.unit_price).toFixed(2)}</td><td class="num">${(Number(it.quantity) * Number(it.unit_price)).toFixed(2)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      `);
      if ($('drw-po-edit')) $('drw-po-edit').onclick = () => { closeSideDrawer(); openPoEditDrawer(p); };
      if ($('drw-po-pdf')) $('drw-po-pdf').onclick = () => printPoPdf(p);
      if ($('drw-po-del')) $('drw-po-del').onclick = () => deletePo(p);
    };

    const printPoPdf = (p) => {
      openPrintPreview(`Purchase Order ${p.po_number}`, `Supplier: ${p.supplier?.supplier_name || '—'} • Date: ${p.order_date}`, `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
          <div><strong>PO Number:</strong> ${esc(p.po_number)}</div>
          <div><strong>Status:</strong> ${esc(p.status.toUpperCase())}</div>
          <div><strong>Supplier Ref:</strong> ${esc(p.supplier_ref || '—')}</div>
          <div><strong>Currency / Rate:</strong> ${esc(p.currency)} @ ${Number(p.exchange_rate)}</div>
          <div><strong>Expected Delivery:</strong> ${esc(p.expected_delivery_date || '—')}</div>
          <div><strong>Notes:</strong> ${esc(p.notes || '—')}</div>
        </div>
        <table>
          <thead><tr><th>#</th><th>Product</th><th>Specification</th><th class="num">Qty</th><th class="num">Unit Price (${esc(p.currency)})</th><th class="num">Line Total (${esc(p.currency)})</th></tr></thead>
          <tbody>${(p.items || []).map((it, idx) => `<tr><td>${idx + 1}</td><td>${esc(it.product_name)}</td><td>${esc(it.specification || '—')}</td><td class="num">${Number(it.quantity)}</td><td class="num">${Number(it.unit_price).toFixed(2)}</td><td class="num">${(Number(it.quantity) * Number(it.unit_price)).toFixed(2)}</td></tr>`).join('')}</tbody>
        </table>
        <div style="margin-top:12px;text-align:right;font-size:13.5px;">
          <div><strong>Subtotal (${esc(p.currency)}):</strong> ${Number(p.subtotal_foreign).toLocaleString()}</div>
          <div style="font-size:15px;"><strong>Total (LKR):</strong> LKR ${Number(p.subtotal_lkr).toLocaleString()}</div>
        </div>
      `);
    };

    const openPoEditDrawer = (p) => {
      openSideDrawer(`Edit PO ${p.po_number}`, 'Update draft purchase order details', `
        <form id="po-edit-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="grid grid-2">
            <div class="field"><label>Supplier Ref #</label><input id="pe-ref" value="${esc(p.supplier_ref || '')}" /></div>
            <div class="field"><label>Order Date</label><input id="pe-date" type="date" value="${esc(p.order_date)}" required /></div>
            <div class="field"><label>Expected Delivery</label><input id="pe-exp" type="date" value="${esc(p.expected_delivery_date || '')}" /></div>
            <div class="field"><label>Exchange Rate</label><input id="pe-rate" type="number" step="0.0001" value="${Number(p.exchange_rate)}" required /></div>
            <div class="field" style="grid-column:1/-1;"><label>Notes</label><input id="pe-notes" value="${esc(p.notes || '')}" /></div>
          </div>
          <button type="submit" class="btn btn-primary">Save PO Changes</button>
        </form>
      `);
      $('po-edit-form').onsubmit = async (e) => {
        e.preventDefault();
        const rate = Number($('pe-rate').value) || Number(p.exchange_rate);
        const { error } = await sb.from('purchase_orders').update({
          supplier_ref: $('pe-ref').value.trim() || null,
          order_date: $('pe-date').value,
          expected_delivery_date: $('pe-exp').value || null,
          exchange_rate: rate,
          subtotal_lkr: Math.round(Number(p.subtotal_foreign || 0) * rate * 100) / 100,
          notes: $('pe-notes').value.trim() || null,
        }).eq('id', p.id);
        if (error) return showBanner('po-banner', 'error', error.message);
        closeSideDrawer();
        await renderPurchases();
        showBanner('po-banner', 'success', `PO ${p.po_number} updated.`);
      };
    };

    const deletePo = (p) => {
      confirmDelete(`Purchase Order "${p.po_number}"`, async () => {
        await sb.from('purchase_order_items').delete().eq('purchase_order_id', p.id);
        const { error } = await sb.from('purchase_orders').delete().eq('id', p.id);
        if (error) return showBanner('po-banner', 'error', error.message);
        closeSideDrawer();
        await sb.rpc('log_audit_event', { p_module: 'purchases', p_action: 'delete', p_record_id: p.id, p_record_label: p.po_number });
        await renderPurchases();
        showBanner('po-banner', 'success', `PO ${p.po_number} deleted.`);
      });
    };

    if ($('po-print-list')) {
      $('po-print-list').onclick = () => {
        openPrintPreview('Purchase Orders Register', `${filteredPos.length} orders`, `
          <table>
            <thead><tr><th>PO #</th><th>Supplier</th><th>Date</th><th>Foreign</th><th class="num">LKR Value</th><th>Status</th></tr></thead>
            <tbody>${filteredPos.map((p) => `<tr><td>${esc(p.po_number)}</td><td>${esc(p.supplier?.supplier_name || '—')}</td><td>${esc(p.order_date)}</td><td>${esc(p.currency)} ${Number(p.subtotal_foreign).toLocaleString()}</td><td class="num">${Number(p.subtotal_lkr).toLocaleString()}</td><td>${esc(p.status)}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    // Click PO row / View / Edit / PDF / Delete
    document.querySelectorAll('.po-row, .po-view').forEach((el) => {
      el.onclick = () => {
        const p = pos.find((x) => x.id === el.getAttribute('data-id'));
        if (p) openPoDetail(p);
      };
    });
    document.querySelectorAll('.po-edit').forEach((b) => {
      b.onclick = () => {
        const p = pos.find((x) => x.id === b.getAttribute('data-id'));
        if (p) openPoEditDrawer(p);
      };
    });
    document.querySelectorAll('.po-pdf').forEach((b) => {
      b.onclick = () => {
        const p = pos.find((x) => x.id === b.getAttribute('data-id'));
        if (p) printPoPdf(p);
      };
    });
    document.querySelectorAll('.po-del').forEach((b) => {
      b.onclick = () => {
        const p = pos.find((x) => x.id === b.getAttribute('data-id'));
        if (p) deletePo(p);
      };
    });
    document.querySelectorAll('.del-del').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-id');
        confirmDelete('this delivery charge', async () => {
          const { error } = await sb.from('supplier_delivery_charges').delete().eq('id', id);
          if (error) return showBanner('po-banner', 'error', error.message);
          await renderPurchases();
          showBanner('po-banner', 'success', 'Delivery charge deleted.');
        });
      };
    });

    if ($('po-form')) {
      const updatePoTotal = () => {
        let sum = 0;
        document.querySelectorAll('.po-line').forEach((r) => {
          sum += (Number(r.querySelector('.li-qty').value) || 0) * (Number(r.querySelector('.li-price').value) || 0);
        });
        const rate = Number($('po-rate').value) || 1;
        const curr = $('po-curr').value;
        $('po-sum-foreign').textContent = `${curr} ${sum.toFixed(2)}`;
        $('po-sum-rate').textContent = rate.toFixed(4);
        $('po-live-total').textContent = `LKR ${Math.round(sum * rate).toLocaleString()}`;
      };
      const addLine = () => {
        const row = document.createElement('div');
        row.className = 'grid grid-4 po-line';
        row.innerHTML = `
          <input class="li-name" placeholder="Product name *" required />
          <input class="li-spec" placeholder="SKU / Spec" />
          <input class="li-qty" type="number" step="0.001" placeholder="Qty *" value="1" required />
          <div style="display:flex;gap:6px;">
            <input class="li-price" type="number" step="0.0001" placeholder="Unit Price *" value="0" required />
            <button type="button" class="btn btn-danger li-rm" style="padding:4px 8px;">✕</button>
          </div>`;
        row.querySelector('.li-rm').onclick = () => { row.remove(); updatePoTotal(); };
        row.querySelectorAll('.li-qty, .li-price').forEach((inp) => { inp.oninput = updatePoTotal; });
        $('po-lines').appendChild(row);
      };
      addLine();
      $('po-add-line').onclick = addLine;
      $('po-rate').oninput = updatePoTotal;
      $('po-curr').onchange = async () => { $('po-rate').value = await getLatestRate($('po-curr').value); updatePoTotal(); };
      $('po-sup').onchange = async () => {
        const opt = $('po-sup').selectedOptions[0];
        if (opt && opt.getAttribute('data-curr')) {
          $('po-curr').value = opt.getAttribute('data-curr');
          $('po-curr').dispatchEvent(new Event('change'));
          $('po-rate').value = await getLatestRate($('po-curr').value);
          updatePoTotal();
        }
      };

      $('po-form').onsubmit = async (e) => {
        e.preventDefault();
        const items = [];
        let subtotalForeign = 0;
        document.querySelectorAll('.po-line').forEach((r) => {
          const qty = Number(r.querySelector('.li-qty').value) || 0;
          const price = Number(r.querySelector('.li-price').value) || 0;
          subtotalForeign += qty * price;
          items.push({ product_name: r.querySelector('.li-name').value.trim(), specification: r.querySelector('.li-spec').value.trim() || null, quantity: qty, unit_price: price });
        });
        if (items.length === 0) return showBanner('po-banner', 'error', 'Add at least one item.');
        const rate = Number($('po-rate').value) || 1;
        const { data: poData, error: poErr } = await sb.from('purchase_orders').insert({
          po_number: $('po-num').value.trim(),
          supplier_id: $('po-sup').value,
          supplier_ref: $('po-ref').value.trim() || null,
          currency: $('po-curr').value,
          exchange_rate: rate,
          order_date: $('po-date').value,
          expected_delivery_date: $('po-exp').value || null,
          notes: $('po-notes').value.trim() || null,
          subtotal_foreign: subtotalForeign,
          subtotal_lkr: Math.round(subtotalForeign * rate * 100) / 100,
          created_by: state.session.user.id,
        }).select().single();
        if (poErr) return showBanner('po-banner', 'error', poErr.message);

        const { error: itemErr } = await sb.from('purchase_order_items').insert(items.map((it) => ({ ...it, purchase_order_id: poData.id })));
        if (itemErr) return showBanner('po-banner', 'error', itemErr.message);

        await sb.rpc('log_audit_event', { p_module: 'purchases', p_action: 'create', p_record_id: poData.id, p_record_label: poData.po_number });
        state.poTab = 'orders';
        await renderPurchases();
        showBanner('po-banner', 'success', `Purchase Order ${poData.po_number} saved.`);
      };
    }

    document.querySelectorAll('.po-approve').forEach((b) => {
      b.onclick = async () => {
        const id = b.getAttribute('data-id');
        const { error } = await sb.from('purchase_orders').update({ status: 'approved', approved_by: state.session.user.id, approved_at: new Date().toISOString() }).eq('id', id);
        if (error) return showBanner('po-banner', 'error', error.message);
        await sb.rpc('log_audit_event', { p_module: 'purchases', p_action: 'approve', p_record_id: id });
        await renderPurchases();
      };
    });

    document.querySelectorAll('.po-cancel').forEach((b) => {
      b.onclick = async () => {
        const reason = window.prompt('Enter cancellation reason:');
        if (!reason || !reason.trim()) return;
        const id = b.getAttribute('data-id');
        const { error } = await sb.from('purchase_orders').update({ status: 'cancelled', cancel_reason: reason.trim() }).eq('id', id);
        if (error) return showBanner('po-banner', 'error', error.message);
        await sb.rpc('log_audit_event', { p_module: 'purchases', p_action: 'cancel', p_record_id: id, p_reason: reason.trim() });
        await renderPurchases();
      };
    });

    if ($('del-new-btn')) {
      $('del-new-btn').onclick = () => {
        openSideDrawer('Record Supplier Delivery Charge', 'Domestic transport to China cargo warehouse', `
          <form id="del-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="field"><label>Supplier *</label><select id="d-sup" required><option value="">Select supplier...</option>${suppliers.map((s) => `<option value="${s.id}">${esc(s.supplier_name)}</option>`).join('')}</select></div>
            <div class="grid grid-2">
              <div class="field"><label>Cargo Agent</label><select id="d-agent"><option value="">Select agent...</option>${agents.map((a) => `<option value="${a.id}">${esc(a.agent_name)}</option>`).join('')}</select></div>
              <div class="field"><label>Purchase Order</label><select id="d-po"><option value="">Optional PO...</option>${pos.map((p) => `<option value="${p.id}">${esc(p.po_number)}</option>`).join('')}</select></div>
              <div class="field"><label>Shipment</label><select id="d-shp"><option value="">Optional Shipment...</option>${shipments.map((sh) => `<option value="${sh.id}">${esc(sh.shipment_number)}</option>`).join('')}</select></div>
              <div class="field"><label>Date</label><input id="d-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
              <div class="field"><label>Amount *</label><input id="d-amt" type="number" step="0.01" required /></div>
              <div class="field"><label>Currency</label><select id="d-curr"><option value="CNY">CNY</option><option value="USD">USD</option><option value="LKR">LKR</option></select></div>
              <div class="field"><label>Exchange Rate (LKR)</label><input id="d-rate" type="number" step="0.0001" value="42" required /></div>
            </div>
            <div class="field"><label>Notes / Reference</label><input id="d-notes" placeholder="Domestic freight to Guangzhou warehouse" /></div>
            <button type="submit" class="btn btn-primary">Save Delivery Charge</button>
          </form>
        `);
        $('d-curr').onchange = async () => { $('d-rate').value = await getLatestRate($('d-curr').value); };
        $('del-form').onsubmit = async (e) => {
          e.preventDefault();
          const { error } = await sb.from('supplier_delivery_charges').insert({
            supplier_id: $('d-sup').value,
            cargo_agent_id: $('d-agent').value || null,
            purchase_order_id: $('d-po').value || null,
            shipment_id: $('d-shp').value || null,
            amount: Number($('d-amt').value) || 0,
            currency: $('d-curr').value,
            exchange_rate: Number($('d-rate').value) || 1,
            charge_date: $('d-date').value,
            notes: $('d-notes').value.trim() || null,
            created_by: state.session.user.id,
          });
          if (error) return showBanner('po-banner', 'error', error.message);
          closeSideDrawer();
          await renderPurchases();
          showBanner('po-banner', 'success', 'Supplier delivery charge saved.');
        };
      };
    }

    animateCountUps();
    refreshIcons();
  }

  // ==========================================================================
  // 3. CARGO & SHIPMENTS (Logistics Timeline + Slide-Over Drawers)
  // ==========================================================================
  async function renderCargo() {
    const tab = state.cargoTab || 'shipments';
    const [shpRes, agRes, rateRes, poRes] = await Promise.all([
      sb.from('shipments').select('*, cargo_agent:cargo_agents(agent_name)').order('created_at', { ascending: false }),
      sb.from('cargo_agents').select('*').order('agent_name'),
      sb.from('freight_rates').select('*, cargo_agent:cargo_agents(agent_name)').order('effective_date', { ascending: false }),
      sb.from('purchase_orders').select('id, po_number').neq('status', 'cancelled').order('created_at', { ascending: false }),
    ]);

    const shipments = shpRes.data || [];
    const agents = agRes.data || [];
    const rates = rateRes.data || [];
    const pos = poRes.data || [];
    const canCreate = can('cargo', 'create');
    const canEdit = can('cargo', 'edit');
    const canDelete = can('cargo', 'delete');

    const shpPrefix = (state.settings && state.settings.shipment_prefix) || 'SHP-';
    const nextShpNo = `${shpPrefix}${String(shipments.length + 1).padStart(4, '0')}`;
    const activeCount = shipments.filter((s) => s.status !== 'completed' && s.status !== 'cancelled').length;

    let body = '';
    if (tab === 'shipments') {
      body = `
        ${shipments.length > 0 ? `
        <div class="grid grid-2" style="margin-bottom:16px;">
          ${shipments.slice(0, 4).map((s) => {
            const stages = [
              ['Preparing', ['preparing', 'waiting_for_supplier']],
              ['China WH', ['at_china_warehouse', 'ready_for_shipment']],
              ['In Transit', ['shipped', 'in_transit']],
              ['Sri Lanka', ['arrived_in_sri_lanka', 'customs_clearance', 'released']],
              ['Warehouse', ['delivered_to_warehouse', 'completed']],
            ];
            let activeIdx = stages.findIndex((st) => st[1].includes(s.status));
            if (activeIdx < 0) activeIdx = 0;
            const pct = s.status === 'cancelled' ? 0 : Math.round(((activeIdx + 1) / stages.length) * 100);
            return `
              <div class="card card-interactive shp-card" data-id="${s.id}" style="cursor:pointer;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                  <div><strong class="mono">${esc(s.shipment_number)}</strong> <span class="phase-tag">${esc(s.freight_mode.toUpperCase())}</span></div>
                  <span style="font-size:12px;color:var(--text-muted);">ETA: ${esc(s.actual_arrival || s.estimated_arrival || 'TBD')}</span>
                </div>
                <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">Agent: ${esc(s.cargo_agent?.agent_name || 'Unassigned')} • Ref: <span class="mono">${esc(s.reference_number || '—')}</span></div>
                <div style="height:6px;border-radius:999px;background:var(--bg-muted);overflow:hidden;margin-bottom:8px;">
                  <div style="height:100%;width:${pct}%;background:var(--z-gradient);border-radius:999px;transition:width 0.4s ease;"></div>
                </div>
                <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--text-muted);">
                  ${stages.map((st, idx) => `<span style="${idx <= activeIdx && s.status !== 'cancelled' ? 'color:var(--z-blue);font-weight:700;' : ''}">${st[0]}</span>`).join('')}
                </div>
              </div>`;
          }).join('')}
        </div>` : ''}

        <div class="card">
          ${shipments.length === 0 ? emptyState('ship', 'No shipments yet', 'Click "+ New Shipment" to create your first sea or air shipment.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Shipment #</th><th>Cargo Agent</th><th>Mode</th><th>ETA / Arrival</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
              <tbody>
                ${shipments.map((s) => `
                  <tr>
                    <td><strong class="mono">${esc(s.shipment_number)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(s.reference_number || '')}</div></td>
                    <td>${esc(s.cargo_agent?.agent_name || '—')}</td>
                    <td><span class="phase-tag">${esc(s.freight_mode)}</span></td>
                    <td>${esc(s.actual_arrival || s.estimated_arrival || '—')}</td>
                    <td>
                      <select class="sh-status" data-id="${s.id}" ${canEdit ? '' : 'disabled'} style="padding:4px 8px;font-size:12px;width:auto;">
                        ${SHIPMENT_STATUSES.map((st) => `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st.replace(/_/g, ' ')}</option>`).join('')}
                      </select>
                    </td>
                    <td>
                      <select class="sh-pay" data-id="${s.id}" ${canEdit ? '' : 'disabled'} style="padding:4px 8px;font-size:12px;width:auto;">
                        ${['unpaid', 'partial', 'paid'].map((ps) => `<option value="${ps}" ${s.payment_status === ps ? 'selected' : ''}>${ps}</option>`).join('')}
                      </select>
                    </td>
                    <td style="white-space:nowrap;">${actionButtons({ id: s.id, viewCls: 'shp-view', editCls: 'shp-edit', pdfCls: 'shp-pdf', delCls: 'shp-del', showEdit: canEdit, showDel: canDelete })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    } else if (tab === 'agents') {
      body = `
        <div class="grid grid-3">
          ${agents.length === 0 ? `<div class="card" style="grid-column:1/-1;">${emptyState('anchor', 'No cargo agents', 'Add your China & Sri Lanka freight forwarders.')}</div>` : agents.map((a) => `
            <div class="card card-interactive">
              <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;">
                <div>
                  <strong>${esc(a.agent_name)}</strong>
                  <div style="font-size:12.5px;color:var(--text-muted);margin-top:4px;">${esc(a.company_name || a.country || '')}</div>
                </div>
                ${actionButtons({ id: a.id, showView: false, showPdf: false, editCls: 'ag-edit', delCls: 'ag-del', showEdit: canEdit, showDel: canDelete })}
              </div>
              <div style="font-size:12.5px;margin-top:8px;">WhatsApp: ${esc(a.whatsapp_number || a.phone || '—')}</div>
            </div>`).join('')}
        </div>`;
    } else {
      body = `
        <div class="card">
          ${rates.length === 0 ? emptyState('scale', 'No freight rates configured', 'Add CBM, KG, or Quantity freight rates per cargo agent.') : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Cargo Agent</th><th>Category</th><th>Method</th><th>Rate</th><th>Effective</th><th>Actions</th></tr></thead>
              <tbody>
                ${rates.map((r) => `
                  <tr>
                    <td><strong>${esc(r.cargo_agent?.agent_name || '—')}</strong></td>
                    <td>${esc(r.freight_category)}</td>
                    <td><span class="phase-tag">${esc(r.calculation_method)}</span></td>
                    <td class="num"><strong>${esc(r.currency)} ${Number(r.rate_amount).toFixed(2)}</strong></td>
                    <td>${esc(r.effective_date)}</td>
                    <td>${actionButtons({ id: r.id, showView: false, showPdf: false, editCls: 'fr-edit', delCls: 'fr-del', showEdit: canEdit, showDel: canDelete })}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    }

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Cargo &amp; Shipping</h1>
          <p>Logistics command view for sea/air shipments, cargo agents, and historical freight rates.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="cargo-print-btn" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate && tab === 'shipments' ? `<button type="button" id="cargo-new-shp" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> New Shipment</button>` : ''}
          ${canCreate && tab === 'agents' ? `<button type="button" id="cargo-new-ag" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Cargo Agent</button>` : ''}
          ${canCreate && tab === 'rates' ? `<button type="button" id="cargo-new-fr" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Freight Rate</button>` : ''}
        </div>
      </div>

      <div class="grid grid-3" style="margin-bottom:18px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Active Shipments</span><span class="kpi-icon"><i data-lucide="ship" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${activeCount}">${activeCount}</div><div class="kpi-sub">${shipments.length} total shipments</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Cargo Agents</span><span class="kpi-icon"><i data-lucide="anchor" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${agents.length}">${agents.length}</div><div class="kpi-sub">Freight forwarders</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">Freight Rates</span><span class="kpi-icon"><i data-lucide="scale" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${rates.length}">${rates.length}</div><div class="kpi-sub">CBM / KG / Quantity rules</div></div>
      </div>

      <div id="cargo-banner"></div>
      <div class="tabs">
        <button type="button" class="tab-btn ${tab === 'shipments' ? 'active' : ''}" data-ctab="shipments">Shipments (${shipments.length})</button>
        <button type="button" class="tab-btn ${tab === 'agents' ? 'active' : ''}" data-ctab="agents">Cargo Agents (${agents.length})</button>
        <button type="button" class="tab-btn ${tab === 'rates' ? 'active' : ''}" data-ctab="rates">Freight Rates (${rates.length})</button>
      </div>
      ${body}`;

    document.querySelectorAll('[data-ctab]').forEach((b) => {
      b.onclick = () => { state.cargoTab = b.getAttribute('data-ctab'); renderCargo(); };
    });

    const openShpDetail = async (s) => {
      const { data: sItems } = await sb.from('shipment_items').select('product_name, cbm, weight_kg, total_pieces, purchase_total_lkr').eq('shipment_id', s.id);
      const totCbm = (sItems || []).reduce((sum, it) => sum + Number(it.cbm || 0), 0);
      const totKg = (sItems || []).reduce((sum, it) => sum + Number(it.weight_kg || 0), 0);
      const totPcs = (sItems || []).reduce((sum, it) => sum + Number(it.total_pieces || 0), 0);
      const pct20ft = Math.min(100, Math.round((totCbm / 28) * 100));

      openSideDrawer(`Shipment ${s.shipment_number}`, `${s.freight_mode.toUpperCase()} • ${s.cargo_agent?.agent_name || 'No Agent'}`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canEdit ? `<button type="button" id="drw-shp-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-shp-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
            ${canDelete ? `<button type="button" id="drw-shp-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div style="display:flex;gap:8px;align-items:center;">${statusBadge(s.status)} ${statusBadge(s.payment_status)}</div>
          <div class="card" style="padding:14px;">
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;">
              <span class="kpi-label">Container Load (20ft = 28 CBM)</span>
              <strong class="num">${totCbm.toFixed(2)} CBM (${pct20ft}%)</strong>
            </div>
            <div style="height:8px;border-radius:999px;background:var(--bg-muted);overflow:hidden;margin-bottom:8px;">
              <div style="height:100%;width:${pct20ft}%;background:var(--z-emerald);border-radius:999px;"></div>
            </div>
            <div style="font-size:12px;color:var(--text-muted);">${(sItems || []).length} items • ${totPcs.toLocaleString()} pcs • ${totKg.toFixed(1)} KG</div>
          </div>
          <div class="grid grid-2" style="font-size:13px;">
            <div><span class="kpi-label">Reference #</span><div class="mono">${esc(s.reference_number || '—')}</div></div>
            <div><span class="kpi-label">Estimated Arrival</span><div>${esc(s.estimated_arrival || 'TBD')}</div></div>
            <div><span class="kpi-label">Actual Arrival</span><div>${esc(s.actual_arrival || '—')}</div></div>
            <div><span class="kpi-label">Notes</span><div>${esc(s.notes || '—')}</div></div>
          </div>
          <button type="button" class="btn btn-primary" onclick="window.NLT.closeSideDrawer(); window.NLT.state.lcShipmentId='${s.id}'; window.NLT.navigate('landed_cost');">Open in Landed Costing →</button>
        </div>
      `);
      if ($('drw-shp-edit')) $('drw-shp-edit').onclick = () => { closeSideDrawer(); openShpForm(s); };
      if ($('drw-shp-pdf')) $('drw-shp-pdf').onclick = () => printShpPdf(s, sItems || []);
      if ($('drw-shp-del')) $('drw-shp-del').onclick = () => deleteShp(s);
    };

    const printShpPdf = async (s, preloadedItems = null) => {
      const items = preloadedItems || (await sb.from('shipment_items').select('product_name, cbm, weight_kg, total_pieces, purchase_total_lkr').eq('shipment_id', s.id)).data || [];
      openPrintPreview(`Shipment Manifest ${s.shipment_number}`, `${s.freight_mode.toUpperCase()} • ${s.cargo_agent?.agent_name || 'No Agent'}`, `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
          <div><strong>Reference (BL/AWB):</strong> ${esc(s.reference_number || '—')}</div>
          <div><strong>Status:</strong> ${esc(s.status.replace(/_/g, ' '))}</div>
          <div><strong>Estimated Arrival:</strong> ${esc(s.estimated_arrival || '—')}</div>
          <div><strong>Actual Arrival:</strong> ${esc(s.actual_arrival || '—')}</div>
        </div>
        <table>
          <thead><tr><th>Product</th><th class="num">Pieces</th><th class="num">CBM</th><th class="num">Weight (KG)</th><th class="num">Purchase (LKR)</th></tr></thead>
          <tbody>${items.length === 0 ? '<tr><td colspan="5">No items added to shipment yet.</td></tr>' : items.map((it) => `<tr><td>${esc(it.product_name)}</td><td class="num">${Number(it.total_pieces)}</td><td class="num">${Number(it.cbm).toFixed(3)}</td><td class="num">${Number(it.weight_kg).toFixed(1)}</td><td class="num">${Number(it.purchase_total_lkr).toLocaleString()}</td></tr>`).join('')}</tbody>
        </table>
      `);
    };

    const deleteShp = (s) => {
      confirmDelete(`Shipment "${s.shipment_number}"`, async () => {
        const { error } = await sb.from('shipments').delete().eq('id', s.id);
        if (error) return showBanner('cargo-banner', 'error', error.message);
        closeSideDrawer();
        await renderCargo();
        showBanner('cargo-banner', 'success', `Shipment ${s.shipment_number} deleted.`);
      });
    };

    const openShpForm = (existing = null) => {
      openSideDrawer(existing ? `Edit Shipment ${existing.shipment_number}` : 'Create Shipment', 'Link one or multiple Purchase Orders', `
        <form id="shp-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="grid grid-2">
            <div class="field"><label>Shipment # *</label><input id="sh-num" class="mono" required value="${esc(existing ? existing.shipment_number : nextShpNo)}" /></div>
            <div class="field"><label>Cargo Agent</label><select id="sh-agent"><option value="">Select agent...</option>${agents.map((a) => `<option value="${a.id}" ${existing?.cargo_agent_id === a.id ? 'selected' : ''}>${esc(a.agent_name)}</option>`).join('')}</select></div>
            <div class="field"><label>Freight Mode</label><select id="sh-mode"><option value="sea" ${existing?.freight_mode === 'sea' ? 'selected' : ''}>Sea</option><option value="air" ${existing?.freight_mode === 'air' ? 'selected' : ''}>Air</option><option value="courier" ${existing?.freight_mode === 'courier' ? 'selected' : ''}>Courier</option><option value="land" ${existing?.freight_mode === 'land' ? 'selected' : ''}>Land</option></select></div>
            <div class="field"><label>Estimated Arrival</label><input id="sh-eta" type="date" value="${esc(existing?.estimated_arrival || '')}" /></div>
            ${existing ? `<div class="field"><label>Actual Arrival</label><input id="sh-ata" type="date" value="${esc(existing?.actual_arrival || '')}" /></div>` : ''}
          </div>
          <div class="field"><label>Reference # (BL / AWB)</label><input id="sh-ref" value="${esc(existing?.reference_number || '')}" /></div>
          ${!existing ? `<div class="field"><label>Link Purchase Orders (Ctrl+Click)</label><select id="sh-pos" multiple style="min-height:90px;">${pos.map((p) => `<option value="${p.id}">${esc(p.po_number)}</option>`).join('')}</select></div>` : ''}
          <div class="field"><label>Notes</label><input id="sh-notes" value="${esc(existing?.notes || '')}" /></div>
          <button type="submit" class="btn btn-primary">${existing ? 'Update Shipment' : 'Create Shipment'}</button>
        </form>
      `);
      $('shp-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          shipment_number: $('sh-num').value.trim(),
          cargo_agent_id: $('sh-agent').value || null,
          freight_mode: $('sh-mode').value,
          estimated_arrival: $('sh-eta').value || null,
          actual_arrival: $('sh-ata') ? ($('sh-ata').value || null) : (existing?.actual_arrival || null),
          reference_number: $('sh-ref').value.trim() || null,
          notes: $('sh-notes').value.trim() || null,
        };
        if (existing) {
          const { error } = await sb.from('shipments').update(payload).eq('id', existing.id);
          if (error) return showBanner('cargo-banner', 'error', error.message);
          closeSideDrawer();
          await renderCargo();
          showBanner('cargo-banner', 'success', `Shipment ${payload.shipment_number} updated.`);
        } else {
          const { data: shp, error } = await sb.from('shipments').insert({ ...payload, created_by: state.session.user.id }).select().single();
          if (error) return showBanner('cargo-banner', 'error', error.message);
          const selectedPos = Array.from($('sh-pos').selectedOptions).map((o) => o.value);
          if (selectedPos.length > 0) {
            await sb.from('shipment_purchase_orders').insert(selectedPos.map((poId) => ({ shipment_id: shp.id, purchase_order_id: poId })));
          }
          closeSideDrawer();
          await renderCargo();
          showBanner('cargo-banner', 'success', `Shipment ${shp.shipment_number} created.`);
        }
      };
    };

    document.querySelectorAll('.shp-card, .shp-view').forEach((el) => {
      el.onclick = () => {
        const s = shipments.find((x) => x.id === el.getAttribute('data-id'));
        if (s) openShpDetail(s);
      };
    });
    document.querySelectorAll('.shp-edit').forEach((b) => {
      b.onclick = () => {
        const s = shipments.find((x) => x.id === b.getAttribute('data-id'));
        if (s) openShpForm(s);
      };
    });
    document.querySelectorAll('.shp-pdf').forEach((b) => {
      b.onclick = () => {
        const s = shipments.find((x) => x.id === b.getAttribute('data-id'));
        if (s) printShpPdf(s);
      };
    });
    document.querySelectorAll('.shp-del').forEach((b) => {
      b.onclick = () => {
        const s = shipments.find((x) => x.id === b.getAttribute('data-id'));
        if (s) deleteShp(s);
      };
    });

    if ($('cargo-print-btn')) {
      $('cargo-print-btn').onclick = () => {
        openPrintPreview('Cargo & Shipments Register', `${shipments.length} shipments`, `
          <table>
            <thead><tr><th>Shipment #</th><th>Cargo Agent</th><th>Mode</th><th>ETA / Arrival</th><th>Status</th><th>Payment</th></tr></thead>
            <tbody>${shipments.map((s) => `<tr><td>${esc(s.shipment_number)}</td><td>${esc(s.cargo_agent?.agent_name || '—')}</td><td>${esc(s.freight_mode)}</td><td>${esc(s.actual_arrival || s.estimated_arrival || '—')}</td><td>${esc(s.status)}</td><td>${esc(s.payment_status)}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    if ($('cargo-new-shp')) $('cargo-new-shp').onclick = () => openShpForm(null);

    const openAgForm = (existing = null) => {
      openSideDrawer(existing ? `Edit Cargo Agent — ${existing.agent_name}` : 'Add Cargo Agent', 'Shipping or air-freight forwarder', `
        <form id="ag-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field"><label>Agent Name *</label><input id="ag-name" required value="${esc(existing?.agent_name || '')}" placeholder="Colombo Express Cargo" /></div>
          <div class="field"><label>Company Name</label><input id="ag-comp" value="${esc(existing?.company_name || '')}" /></div>
          <div class="field"><label>WhatsApp</label><input id="ag-wa" value="${esc(existing?.whatsapp_number || '')}" /></div>
          <div class="field"><label>Country</label><input id="ag-country" value="${esc(existing?.country || 'China')}" /></div>
          <button type="submit" class="btn btn-primary">${existing ? 'Update Cargo Agent' : 'Save Cargo Agent'}</button>
        </form>
      `);
      $('ag-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          agent_name: $('ag-name').value.trim(),
          company_name: $('ag-comp').value.trim() || null,
          whatsapp_number: $('ag-wa').value.trim() || null,
          country: $('ag-country').value.trim() || 'China',
        };
        const res = existing
          ? await sb.from('cargo_agents').update(payload).eq('id', existing.id)
          : await sb.from('cargo_agents').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('cargo-banner', 'error', res.error.message);
        closeSideDrawer();
        await renderCargo();
        showBanner('cargo-banner', 'success', `Cargo agent ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('cargo-new-ag')) $('cargo-new-ag').onclick = () => openAgForm(null);
    document.querySelectorAll('.ag-edit').forEach((b) => {
      b.onclick = () => {
        const a = agents.find((x) => x.id === b.getAttribute('data-id'));
        if (a) openAgForm(a);
      };
    });
    document.querySelectorAll('.ag-del').forEach((b) => {
      b.onclick = () => {
        const a = agents.find((x) => x.id === b.getAttribute('data-id'));
        if (!a) return;
        confirmDelete(`Cargo Agent "${a.agent_name}"`, async () => {
          const { error } = await sb.from('cargo_agents').delete().eq('id', a.id);
          if (error) return showBanner('cargo-banner', 'error', error.message);
          await renderCargo();
          showBanner('cargo-banner', 'success', 'Cargo agent deleted.');
        });
      };
    });

    const openFrForm = (existing = null) => {
      openSideDrawer(existing ? 'Edit Freight Rate' : 'Configure Freight Rate', 'Historical rates preserved automatically', `
        <form id="fr-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field"><label>Cargo Agent *</label><select id="fr-agent" required><option value="">Select agent...</option>${agents.map((a) => `<option value="${a.id}" ${existing?.cargo_agent_id === a.id ? 'selected' : ''}>${esc(a.agent_name)}</option>`).join('')}</select></div>
          <div class="field"><label>Freight Category *</label><input id="fr-cat" required value="${esc(existing?.freight_category || '')}" placeholder="General Goods / Electronics" /></div>
          <div class="grid grid-2">
            <div class="field"><label>Method</label><select id="fr-method">${['cbm', 'kg', 'quantity', 'product_specific', 'category_based', 'manual'].map((m) => `<option value="${m}" ${existing?.calculation_method === m ? 'selected' : ''}>${m.replace(/_/g, ' ')}</option>`).join('')}</select></div>
            <div class="field"><label>Rate Amount *</label><input id="fr-amt" type="number" step="0.0001" value="${existing ? Number(existing.rate_amount) : ''}" required /></div>
            <div class="field"><label>Currency</label><select id="fr-curr"><option value="USD" ${existing?.currency === 'USD' ? 'selected' : ''}>USD</option><option value="CNY" ${existing?.currency === 'CNY' ? 'selected' : ''}>CNY</option><option value="LKR" ${existing?.currency === 'LKR' ? 'selected' : ''}>LKR</option></select></div>
            <div class="field"><label>Effective Date</label><input id="fr-eff" type="date" value="${esc(existing?.effective_date || new Date().toISOString().slice(0, 10))}" required /></div>
          </div>
          <button type="submit" class="btn btn-primary">${existing ? 'Update Freight Rate' : 'Save Freight Rate'}</button>
        </form>
      `);
      $('fr-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          cargo_agent_id: $('fr-agent').value,
          freight_category: $('fr-cat').value.trim(),
          calculation_method: $('fr-method').value,
          rate_amount: Number($('fr-amt').value) || 0,
          currency: $('fr-curr').value,
          effective_date: $('fr-eff').value,
        };
        const res = existing
          ? await sb.from('freight_rates').update(payload).eq('id', existing.id)
          : await sb.from('freight_rates').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('cargo-banner', 'error', res.error.message);
        closeSideDrawer();
        await renderCargo();
        showBanner('cargo-banner', 'success', `Freight rate ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('cargo-new-fr')) $('cargo-new-fr').onclick = () => openFrForm(null);
    document.querySelectorAll('.fr-edit').forEach((b) => {
      b.onclick = () => {
        const r = rates.find((x) => x.id === b.getAttribute('data-id'));
        if (r) openFrForm(r);
      };
    });
    document.querySelectorAll('.fr-del').forEach((b) => {
      b.onclick = () => {
        const r = rates.find((x) => x.id === b.getAttribute('data-id'));
        if (!r) return;
        confirmDelete(`Freight Rate "${r.freight_category}"`, async () => {
          const { error } = await sb.from('freight_rates').delete().eq('id', r.id);
          if (error) return showBanner('cargo-banner', 'error', error.message);
          await renderCargo();
          showBanner('cargo-banner', 'success', 'Freight rate deleted.');
        });
      };
    });

    document.querySelectorAll('.sh-status').forEach((sel) => {
      sel.onchange = async () => {
        const { error } = await sb.from('shipments').update({ status: sel.value }).eq('id', sel.getAttribute('data-id'));
        if (error) showBanner('cargo-banner', 'error', error.message);
        else renderCargo();
      };
    });
    document.querySelectorAll('.sh-pay').forEach((sel) => {
      sel.onchange = async () => {
        const { error } = await sb.from('shipments').update({ payment_status: sel.value }).eq('id', sel.getAttribute('data-id'));
        if (error) showBanner('cargo-banner', 'error', error.message);
      };
    });

    animateCountUps();
    refreshIcons();
  }

  registerRoute('suppliers', renderSuppliers);
  registerRoute('purchases', renderPurchases);
  registerRoute('cargo', renderCargo);
})();
