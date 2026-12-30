(function () {
  if (!window.NLT) return;
  const {
    sb, state, can, esc, showBanner, $, registerRoute,
    openSideDrawer, closeSideDrawer, openPrintPreview, confirmDelete, actionButtons, fetchAll,
    animateCountUps, refreshIcons, renderViewModeBar, applyGlobalViewMode,
  } = window.NLT;

  // Deterministic SVG barcode renderer (Code-style bars from string)
  function renderBarcodeSvg(code) {
    const str = String(code || 'NLT-000');
    let x = 8;
    let bars = '';
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      const w1 = (c % 3) + 1;
      const w2 = ((c >> 2) % 2) + 1;
      bars += `<rect x="${x}" y="6" width="${w1}" height="38" fill="currentColor" />`;
      x += w1 + 2;
      bars += `<rect x="${x}" y="6" width="${w2}" height="38" fill="currentColor" />`;
      x += w2 + 3;
    }
    return `<svg viewBox="0 0 ${x + 8} 54" width="180" height="54" style="display:block;">${bars}<text x="${(x + 8) / 2}" y="52" text-anchor="middle" font-size="9" fill="currentColor">${esc(str)}</text></svg>`;
  }

  // ==========================================================================
  // 1. INVENTORY MANAGEMENT
  // ==========================================================================
  async function renderInventory() {
    const tab = state.invTab || 'products';
    const [prodRes, whRes, catRes, supRes, batchRes, cbRes, movRes, priceRes] = await Promise.all([
      fetchAll('products', '*, category:product_categories(name)', 'product_name', true),
      sb.from('warehouses').select('*').eq('is_active', true).order('name'),
      sb.from('product_categories').select('*').eq('is_active', true).order('name'),
      fetchAll('suppliers', 'id, supplier_name, is_active', 'supplier_name', true),
      fetchAll('stock_batches', '*, product:products(product_name, sku), warehouse:warehouses(name)', 'arrival_date', true),
      sb.from('cost_batches').select('*').order('created_at', { ascending: false }),
      sb.from('stock_movements').select('*, product:products(product_name, sku), warehouse:warehouses(name)').order('created_at', { ascending: false }).limit(80),
      fetchAll('product_pricing', 'product_id, retail_price, wholesale_price', 'product_id', true),
    ]);

    const products = prodRes.data || [];
    const warehouses = whRes.data || [];
    const categories = catRes.data || [];
    const suppliers = (supRes.data || []).filter((s) => s.is_active !== false);
    const batches = batchRes.data || [];
    const costBatches = cbRes.data || [];
    const movements = movRes.data || [];
    const pricings = priceRes.data || [];

    const canCreate = can('inventory', 'create');
    const canEdit = can('inventory', 'edit');
    const canDelete = can('inventory', 'delete');

    const whFilter = state.invWh || '';
    const catFilter = state.invCat || '';
    const sortBy = state.invSort || 'name_asc';
    const pageSize = 15;
    let page = state.invPage || 1;

    // Compute per-product physical, reserved, available, and valuation (respecting warehouse filter)
    const prodStats = {};
    let totalInventoryValue = 0;
    let lowStockCount = 0;

    products.forEach((p) => {
      const pr = pricings.find((x) => x.product_id === p.id);
      prodStats[p.id] = {
        physical: 0,
        reserved: 0,
        available: 0,
        value: 0,
        unitPrice: pr ? Number(pr.retail_price || 0) : 0,
      };
    });
    batches.forEach((b) => {
      if (whFilter && b.warehouse_id !== whFilter) return;
      const st = prodStats[b.product_id];
      if (!st) return;
      const rem = Number(b.qty_remaining || 0);
      const res = Number(b.qty_reserved || 0);
      st.physical += rem;
      st.reserved += res;
      st.available += Math.max(0, rem - res);
      const val = rem * Number(b.unit_landed_cost_lkr || 0);
      st.value += val;
      totalInventoryValue += val;
    });
    products.forEach((p) => {
      if (prodStats[p.id].available <= Number(p.min_stock_level || 0)) lowStockCount++;
    });

    const receivedCbIds = new Set(batches.map((b) => b.cost_batch_id).filter(Boolean));
    const unreceivedCostBatches = costBatches.filter((cb) => !receivedCbIds.has(cb.id));

    const searchQ = (state.invSearch || '').trim().toLowerCase();
    const lowOnly = Boolean(state.invLowOnly);
    let filteredProducts = products.filter((p) => {
      if (catFilter && p.category_id !== catFilter) return false;
      if (lowOnly && prodStats[p.id].available > Number(p.min_stock_level || 0)) return false;
      if (!searchQ) return true;
      return (
        p.product_name.toLowerCase().includes(searchQ) ||
        (p.sku || '').toLowerCase().includes(searchQ) ||
        (p.barcode || '').toLowerCase().includes(searchQ) ||
        (p.specifications || '').toLowerCase().includes(searchQ)
      );
    });

    filteredProducts.sort((a, b) => {
      const sa = prodStats[a.id];
      const sbStat = prodStats[b.id];
      if (sortBy === 'stock_desc') return sbStat.available - sa.available;
      if (sortBy === 'stock_asc') return sa.available - sbStat.available;
      if (sortBy === 'value_desc') return sbStat.value - sa.value;
      return a.product_name.localeCompare(b.product_name);
    });

    const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
    if (page > totalPages) page = totalPages;
    state.invPage = page;
    const pagedProducts = filteredProducts.slice((page - 1) * pageSize, page * pageSize);

    const tabs = [
      ['products', `Products (${products.length})`],
      ['receive', `Receive Stock (${unreceivedCostBatches.length})`],
      ['batches', `Batches (${batches.length})`],
      ['ops', 'Transfers & Stocktake'],
      ['movements', 'Movement Ledger'],
    ];

    let body = '';

    if (tab === 'products') {
      const vm = state.globalViewMode === 'cards' ? 'cards' : 'table';

      const listMarkup = pagedProducts.length === 0
        ? `<div style="padding:28px;text-align:center;color:var(--text-muted);">No products match your filters.</div>`
        : vm === 'cards'
          ? `<div class="cards-grid">${pagedProducts.map((p) => {
              const st = prodStats[p.id];
              const out = st.available <= 0;
              const low = !out && st.available <= Number(p.min_stock_level || 0);
              const badge = out ? `<span class="status-badge status-danger">Out of Stock</span>` : low ? `<span class="status-badge status-warn">Low Stock</span>` : `<span class="status-badge status-success">In Stock</span>`;
              return `
                <div class="card card-interactive clickable-row inv-prod-row" data-id="${p.id}" style="padding:14px;">
                  <div style="display:flex;justify-content:space-between;align-items:start;gap:10px;margin-bottom:8px;">
                    <div style="display:flex;gap:10px;align-items:center;min-width:0;">
                      ${p.image_url ? `<img src="${esc(p.image_url)}" alt="" style="width:40px;height:40px;border-radius:9px;object-fit:cover;flex-shrink:0;" />` : ''}
                      <div style="min-width:0;">
                        <strong style="font-size:14.5px;">${esc(p.product_name)}</strong>
                        <div class="mono" style="font-size:11.5px;color:var(--text-muted);">${esc(p.sku)}</div>
                      </div>
                    </div>
                    ${badge}
                  </div>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12.5px;margin-bottom:10px;">
                    <div><span class="kpi-label">Available</span><div class="num"><strong>${st.available} ${esc(p.uom)}</strong></div></div>
                    <div><span class="kpi-label">Unit Price</span><div class="num">${st.unitPrice > 0 ? 'LKR ' + st.unitPrice.toLocaleString() : '—'}</div></div>
                    <div><span class="kpi-label">Valuation</span><div class="num"><strong>LKR ${Math.round(st.value).toLocaleString()}</strong></div></div>
                    <div><span class="kpi-label">Category</span><div>${esc(p.category?.name || 'General')}</div></div>
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;" onclick="event.stopPropagation()">
                    <button type="button" class="btn-xs p-label-btn" data-sku="${esc(p.barcode || p.sku)}" data-name="${esc(p.product_name)}">Label</button>
                    ${actionButtons({ id: p.id, viewCls: 'inv-view', editCls: 'inv-edit', pdfCls: 'inv-pdf', delCls: 'inv-del', showEdit: canEdit, showDel: canDelete })}
                  </div>
                </div>`;
            }).join('')}</div>`
          : `<table>
              <thead><tr><th>Product &amp; Variant</th><th>SKU</th><th>Available</th><th>Unit Price</th><th>Stock Value</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${pagedProducts.map((p) => {
                  const st = prodStats[p.id];
                  const out = st.available <= 0;
                  const low = !out && st.available <= Number(p.min_stock_level || 0);
                  const badge = out ? `<span class="status-badge status-danger">Out of Stock</span>` : low ? `<span class="status-badge status-warn">Low Stock</span>` : `<span class="status-badge status-success">In Stock</span>`;
                  const thumb = p.image_url
                    ? `<img src="${esc(p.image_url)}" alt="" style="width:32px;height:32px;border-radius:8px;object-fit:cover;flex-shrink:0;" />`
                    : `<div style="width:32px;height:32px;border-radius:8px;background:var(--z-emerald-soft);color:var(--z-emerald-dark);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11.5px;flex-shrink:0;">${esc(p.product_name.slice(0, 2).toUpperCase())}</div>`;
                  return `
                    <tr class="clickable-row inv-prod-row" data-id="${p.id}">
                      <td>
                        <div style="display:flex;align-items:center;gap:9px;">
                          ${thumb}
                          <div>
                            <strong>${esc(p.product_name)}</strong>
                            <div style="font-size:11.5px;color:var(--text-muted);">${esc(p.specifications || p.brand || p.category?.name || 'Standard')}</div>
                          </div>
                        </div>
                      </td>
                      <td class="mono">${esc(p.sku)}</td>
                      <td class="num"><strong>${st.available}</strong> <span style="font-size:11px;color:var(--text-muted);">(${st.reserved} res)</span></td>
                      <td class="num">${st.unitPrice > 0 ? 'LKR ' + st.unitPrice.toLocaleString() : '—'}</td>
                      <td class="num"><strong>LKR ${Math.round(st.value).toLocaleString()}</strong></td>
                      <td>${badge}</td>
                      <td style="white-space:nowrap;" onclick="event.stopPropagation()">
                        ${actionButtons({
                          id: p.id,
                          viewCls: 'inv-view',
                          editCls: 'inv-edit',
                          pdfCls: 'inv-pdf',
                          delCls: 'inv-del',
                          showEdit: canEdit,
                          showDel: canDelete,
                          extra: `<button type="button" class="btn-xs p-label-btn" data-sku="${esc(p.barcode || p.sku)}" data-name="${esc(p.product_name)}">Label</button>`,
                        })}
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>`;

      body = `
        <div class="grid grid-3" style="margin-bottom:16px;">
          <div class="card card-hero card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Inventory Value</span><span class="kpi-icon"><i data-lucide="boxes" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(totalInventoryValue)}" data-prefix="LKR ">LKR ${Math.round(totalInventoryValue).toLocaleString()}</div><div class="kpi-sub">${warehouses.length} active warehouses</div></div>
          <div class="card card-interactive kpi-stagger clickable-kpi" id="kpi-all-prod" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Active Products</span><span class="kpi-icon kpi-icon-emerald"><i data-lucide="package" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${products.length}">${products.length}</div><div class="kpi-sub">Click to show all</div></div>
          <div class="card card-interactive kpi-stagger clickable-kpi ${lowStockCount > 0 ? 'card-warn-soft' : ''}" id="kpi-low-prod" style="animation-delay:80ms;${lowOnly ? 'border-color:var(--z-navy);' : ''}"><div class="kpi-head"><span class="kpi-label">Low Stock Items</span><span class="kpi-icon kpi-icon-amber"><i data-lucide="alert-triangle" class="icon-xs"></i></span></div><div class="kpi-value" style="color:${lowStockCount > 0 ? '#d97706' : 'inherit'};" data-countup="${lowStockCount}">${lowStockCount}</div><div class="kpi-sub">${lowOnly ? 'Showing low stock only (click to reset)' : 'Click to filter low stock'}</div></div>
        </div>

        <div class="card table-wrap">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <h3 style="margin:0;">Product Catalog (${filteredProducts.length})</h3>
              ${renderViewModeBar(vm, 'inv')}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input id="inv-search" placeholder="Search name, variant, SKU..." value="${esc(state.invSearch || '')}" style="width:200px;" />
              <select id="inv-cat-f" style="width:145px;"><option value="">All Categories</option>${categories.map((c) => `<option value="${c.id}" ${catFilter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
              <select id="inv-wh-f" style="width:145px;"><option value="">All Warehouses</option>${warehouses.map((w) => `<option value="${w.id}" ${whFilter === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
              <select id="inv-sort" style="width:150px;">
                <option value="name_asc" ${sortBy === 'name_asc' ? 'selected' : ''}>Sort: Name A–Z</option>
                <option value="stock_desc" ${sortBy === 'stock_desc' ? 'selected' : ''}>Sort: Stock High–Low</option>
                <option value="stock_asc" ${sortBy === 'stock_asc' ? 'selected' : ''}>Sort: Stock Low–High</option>
                <option value="value_desc" ${sortBy === 'value_desc' ? 'selected' : ''}>Sort: Value High–Low</option>
              </select>
            </div>
          </div>
          ${listMarkup}
          ${totalPages > 1 ? `
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;font-size:12.5px;color:var(--text-muted);">
            <span>Page ${page} of ${totalPages}</span>
            <div style="display:flex;gap:6px;">
              <button type="button" id="inv-prev" class="btn" style="padding:5px 10px;font-size:12px;" ${page <= 1 ? 'disabled' : ''}>Previous</button>
              <button type="button" id="inv-next" class="btn" style="padding:5px 10px;font-size:12px;" ${page >= totalPages ? 'disabled' : ''}>Next</button>
            </div>
          </div>` : ''}
        </div>
        <div id="barcode-preview" class="card hidden" style="margin-top:14px;max-width:340px;"></div>`;
    } else if (tab === 'receive') {
      body = `
        <div class="grid grid-2">
          <div class="card">
            <h3 style="margin:0 0 10px;">Receive Approved Import Batches</h3>
            ${unreceivedCostBatches.length === 0 ? `<p style="color:var(--text-muted);font-size:13.5px;">All approved cost batches have been received into inventory.</p>` : `
            <form id="rcv-batch-form" style="display:flex;flex-direction:column;gap:10px;">
              <div class="field"><label>Approved Cost Batch *</label>
                <select id="rb-cb" required>
                  ${unreceivedCostBatches.map((cb) => `<option value="${cb.id}">${esc(cb.batch_code)} — ${esc(cb.product_name)} (${Number(cb.total_pieces)} pcs @ LKR ${Number(cb.unit_landed_cost_lkr).toFixed(2)})</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>Match Product in Catalog *</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <select id="rb-prod" required style="flex:1;">
                    <option value="">Select product...</option>
                    ${products.map((p) => `<option value="${p.id}">${esc(p.product_name)} (${esc(p.sku)})</option>`).join('')}
                  </select>
                  <button type="button" id="rb-scan-prod" class="btn" style="padding:8px 10px;white-space:nowrap;" title="Scan product barcode"><i data-lucide="scan-barcode" class="icon-xs"></i></button>
                </div>
              </div>
              <div class="field"><label>Destination Warehouse *</label>
                <select id="rb-wh" required>
                  ${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}
                </select>
              </div>
              <button type="submit" class="btn btn-primary">Receive Batch into Warehouse</button>
            </form>`}
          </div>

          <div class="card">
            <h3 style="margin:0 0 10px;">Record Opening / Manual Stock Batch</h3>
            <form id="open-stock-form" style="display:flex;flex-direction:column;gap:10px;">
              <div class="field"><label>Product *</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <select id="os-prod" required style="flex:1;">
                    <option value="">Select product...</option>
                    ${products.map((p) => `<option value="${p.id}">${esc(p.product_name)} (${esc(p.sku)})</option>`).join('')}
                  </select>
                  <button type="button" id="os-scan-prod" class="btn" style="padding:8px 10px;white-space:nowrap;" title="Scan product barcode"><i data-lucide="scan-barcode" class="icon-xs"></i></button>
                </div>
              </div>
              <div class="field"><label>Warehouse *</label>
                <select id="os-wh" required>
                  ${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}
                </select>
              </div>
              <div class="grid grid-2">
                <div class="field"><label>Quantity *</label><input id="os-qty" type="number" step="0.001" required /></div>
                <div class="field"><label>Unit Cost (LKR) *</label><input id="os-cost" type="number" step="0.01" required /></div>
              </div>
              <button type="submit" class="btn btn-primary">Save Opening Stock</button>
            </form>
          </div>
        </div>`;
    } else if (tab === 'batches') {
      body = `
        <div class="card table-wrap">
          <table>
            <thead><tr><th>Batch Code</th><th>Product</th><th>Warehouse</th><th>Arrival</th><th>Remaining</th><th>Reserved</th><th>Unit Cost (LKR)</th><th>Batch Value</th></tr></thead>
            <tbody>
              ${batches.length === 0 ? `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No stock batches yet.</td></tr>` : batches.map((b) => `
                <tr>
                  <td><strong>${esc(b.batch_code)}</strong></td>
                  <td>${esc(b.product?.product_name || '—')}</td>
                  <td>${esc(b.warehouse?.name || '—')}</td>
                  <td>${esc(b.arrival_date)}</td>
                  <td>${Number(b.qty_remaining)}</td>
                  <td>${Number(b.qty_reserved)}</td>
                  <td>LKR ${Number(b.unit_landed_cost_lkr).toFixed(2)}</td>
                  <td><strong>LKR ${Math.round(Number(b.qty_remaining) * Number(b.unit_landed_cost_lkr)).toLocaleString()}</strong></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (tab === 'ops') {
      const stWh = state.stocktakeWh || (warehouses[0] ? warehouses[0].id : '');
      state.stocktakeWh = stWh;
      if (!state.stocktakeItems) state.stocktakeItems = {};
      const stEntries = Object.values(state.stocktakeItems);

      body = `
        <div class="card" style="margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
            <div>
              <h3 style="margin:0;">Fast Barcode Stocktaking Session</h3>
              <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Scan barcodes continuously to count physical stock. Review differences before posting.</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <select id="st-wh" style="width:170px;">${warehouses.map((w) => `<option value="${w.id}" ${stWh === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
              ${stEntries.length > 0 ? `<button type="button" id="st-clear-btn" class="btn" style="padding:6px 11px;font-size:12px;">Clear Session</button>` : ''}
            </div>
          </div>

          <div class="scan-bar-inline" style="margin-bottom:12px;">
            <i data-lucide="scan-barcode" class="icon-sm" style="color:var(--z-emerald-dark);flex-shrink:0;"></i>
            <input id="st-scan-input" class="mono" autocomplete="off" placeholder="Scan product barcode (USB / Bluetooth) + Enter to count +1..." style="flex:1;background:var(--bg-surface-solid);" />
            <button type="button" id="st-scan-cam" class="btn btn-primary" style="padding:7px 12px;font-size:12.5px;white-space:nowrap;"><i data-lucide="camera" class="icon-xs"></i> Camera Scan</button>
          </div>
          <div id="st-scan-fb" style="font-size:12.5px;margin-bottom:8px;"></div>

          ${stEntries.length === 0 ? `<p style="margin:6px 0 0;font-size:13px;color:var(--text-muted);">No items scanned yet. Start scanning with a USB/Bluetooth scanner or mobile camera.</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>SKU</th><th class="num">Expected</th><th class="num">Counted</th><th class="num">Difference</th><th></th></tr></thead>
              <tbody>
                ${stEntries.map((item) => {
                  const diff = Number(item.counted) - Number(item.expected);
                  const diffColor = diff === 0 ? 'var(--text-muted)' : diff > 0 ? '#059669' : '#e11d48';
                  return `
                    <tr>
                      <td><strong>${esc(item.product_name)}</strong></td>
                      <td class="mono">${esc(item.sku)}</td>
                      <td class="num">${Number(item.expected)}</td>
                      <td class="num"><input type="number" step="0.001" class="st-qty-inp" data-pid="${item.product_id}" value="${Number(item.counted)}" style="width:88px;padding:4px 8px;text-align:right;" /></td>
                      <td class="num" style="font-weight:700;color:${diffColor};">${diff > 0 ? '+' : ''}${diff}</td>
                      <td><button type="button" class="btn-xs btn-act-del st-rm-item" data-pid="${item.product_id}">✕</button></td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:12px;">
            <button type="button" id="st-post-btn" class="btn btn-primary" ${canEdit ? '' : 'disabled'}>Confirm &amp; Post Stocktake Adjustments (${stEntries.filter((i) => Number(i.counted) !== Number(i.expected)).length})</button>
          </div>`}
        </div>

        <div class="grid grid-2">
          <div class="card">
            <h3 style="margin:0 0 10px;">Warehouse-to-Warehouse Transfer</h3>
            <form id="trf-form" style="display:flex;flex-direction:column;gap:10px;">
              <div class="field"><label>Source Batch *</label>
                <select id="tr-batch" required>
                  <option value="">Select batch with stock...</option>
                  ${batches.filter((b) => Number(b.qty_remaining) - Number(b.qty_reserved) > 0).map((b) => `<option value="${b.id}">${esc(b.batch_code)} — ${esc(b.product?.product_name)} (${esc(b.warehouse?.name)}: avail ${Number(b.qty_remaining) - Number(b.qty_reserved)})</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>Destination Warehouse *</label>
                <select id="tr-to" required>${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select>
              </div>
              <div class="field"><label>Quantity *</label><input id="tr-qty" type="number" step="0.001" required /></div>
              <button type="submit" class="btn btn-primary" ${canEdit ? '' : 'disabled'}>Execute Transfer</button>
            </form>
          </div>

          <div class="card">
            <h3 style="margin:0 0 10px;">Stock Adjustment / Stocktake</h3>
            <form id="adj-form" style="display:flex;flex-direction:column;gap:10px;">
              <div class="field"><label>Batch *</label>
                <select id="ad-batch" required>
                  ${batches.map((b) => `<option value="${b.id}">${esc(b.batch_code)} — ${esc(b.product?.product_name)} (${esc(b.warehouse?.name)}: ${Number(b.qty_remaining)})</option>`).join('')}
                </select>
              </div>
              <div class="grid grid-2">
                <div class="field"><label>Type</label>
                  <select id="ad-type">
                    <option value="damaged">Damaged (-)</option>
                    <option value="missing">Missing (-)</option>
                    <option value="adjustment">Correction (+/-)</option>
                    <option value="stocktake">Physical Stocktake (+/-)</option>
                  </select>
                </div>
                <div class="field"><label>Qty Change *</label><input id="ad-qty" type="number" step="0.001" required placeholder="-2 or +5" /></div>
              </div>
              <div class="field"><label>Mandatory Reason *</label><input id="ad-reason" required placeholder="Damaged in warehouse / physical count" /></div>
              <button type="submit" class="btn btn-primary" ${canEdit ? '' : 'disabled'}>Record Adjustment</button>
            </form>
          </div>
        </div>`;
    } else {
      body = `
        <div class="card table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Product</th><th>Warehouse</th><th>Type</th><th>Qty Change</th><th>Unit Cost</th><th>Reason</th></tr></thead>
            <tbody>
              ${movements.map((m) => `
                <tr>
                  <td style="font-size:12px;">${esc(new Date(m.created_at).toLocaleString())}</td>
                  <td><strong>${esc(m.product?.product_name || '—')}</strong></td>
                  <td>${esc(m.warehouse?.name || '—')}</td>
                  <td><span class="phase-tag">${esc(m.movement_type)}</span></td>
                  <td style="font-weight:700;color:${Number(m.qty_change) < 0 ? '#e11d48' : '#059669'};">${Number(m.qty_change) > 0 ? '+' : ''}${Number(m.qty_change)}</td>
                  <td>LKR ${Number(m.unit_cost_lkr).toFixed(2)}</td>
                  <td>${esc(m.reason || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    }

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Inventory Management</h1>
          <p>Batch-tracked multi-warehouse inventory, FIFO valuation, transfers, and stocktaking.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="inv-scan-btn" class="btn" style="border-color:var(--z-emerald);color:var(--z-emerald-dark);"><i data-lucide="scan-barcode" class="icon-xs"></i> Scan Barcode</button>
          <button type="button" id="inv-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          <button type="button" id="inv-export-csv" class="btn"><i data-lucide="download" class="icon-xs"></i> Export CSV</button>
          ${canCreate ? `<button type="button" id="open-prod-drawer" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Product</button>` : ''}
        </div>
      </div>
      <div id="inv-banner"></div>
      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${tab === k ? 'active' : ''}" data-invtab="${k}">${l}</button>`).join('')}
      </div>
      ${body}`;

    document.querySelectorAll('[data-invtab]').forEach((b) => {
      b.onclick = () => { state.invTab = b.getAttribute('data-invtab'); renderInventory(); };
    });

    if ($('inv-search')) {
      $('inv-search').oninput = (e) => { state.invSearch = e.target.value; state.invPage = 1; renderInventory(); };
    }
    if ($('inv-cat-f')) {
      $('inv-cat-f').onchange = (e) => { state.invCat = e.target.value; state.invPage = 1; renderInventory(); };
    }
    if ($('inv-wh-f')) {
      $('inv-wh-f').onchange = (e) => { state.invWh = e.target.value; state.invPage = 1; renderInventory(); };
    }
    if ($('inv-sort')) {
      $('inv-sort').onchange = (e) => { state.invSort = e.target.value; renderInventory(); };
    }
    if ($('inv-prev')) {
      $('inv-prev').onclick = () => { state.invPage = Math.max(1, (state.invPage || 1) - 1); renderInventory(); };
    }
    if ($('inv-next')) {
      $('inv-next').onclick = () => { state.invPage = (state.invPage || 1) + 1; renderInventory(); };
    }

    document.querySelectorAll('.p-label-btn').forEach((b) => {
      b.onclick = () => {
        const box = $('barcode-preview');
        box.classList.remove('hidden');
        box.innerHTML = `
          <div style="font-weight:700;margin-bottom:6px;">${esc(b.getAttribute('data-name'))}</div>
          ${renderBarcodeSvg(b.getAttribute('data-sku'))}
          <button type="button" class="btn" style="margin-top:8px;padding:5px 10px;font-size:12px;" onclick="window.print()">Print Label</button>`;
      };
    });

    if ($('inv-export-csv')) {
      $('inv-export-csv').onclick = () => {
        const lines = ['"Product","SKU","Available","Reserved","Unit Price (LKR)","Stock Value (LKR)"'];
        filteredProducts.forEach((p) => {
          const st = prodStats[p.id];
          lines.push([p.product_name, p.sku, st.available, st.reserved, st.unitPrice, Math.round(st.value)].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
        });
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nlt_inventory_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      };
    }

    document.querySelectorAll('[data-vm-inv]').forEach((b) => {
      b.onclick = () => { applyGlobalViewMode(b.getAttribute('data-vm-inv')); renderInventory(); };
    });

    if ($('kpi-all-prod')) $('kpi-all-prod').onclick = () => { state.invLowOnly = false; state.invPage = 1; renderInventory(); };
    if ($('kpi-low-prod')) $('kpi-low-prod').onclick = () => { state.invLowOnly = !state.invLowOnly; state.invPage = 1; renderInventory(); };

    const openProdDetail = (p) => {
      const st = prodStats[p.id];
      const pBatches = batches.filter((b) => b.product_id === p.id);
      const fromScan = Boolean(state.cameFromScanner);
      state.cameFromScanner = false;
      openSideDrawer(p.product_name, `${p.sku} • ${p.category?.name || 'Uncategorized'}`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          ${fromScan ? `<button type="button" id="drw-back-scan" class="btn btn-primary" style="width:100%;"><i data-lucide="scan-barcode" class="icon-xs"></i> Return to Barcode Scanner</button>` : ''}
          ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.product_name)}" style="width:100%;max-height:190px;object-fit:contain;border-radius:12px;border:1px solid var(--border);background:#fff;padding:6px;" />` : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canEdit ? `<button type="button" id="drw-prod-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-prod-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
            ${canDelete ? `<button type="button" id="drw-prod-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div class="grid grid-2">
            <div class="card" style="padding:12px;"><div class="kpi-label">Available</div><div class="kpi-value" style="font-size:20px;">${st.available} ${esc(p.uom)}</div></div>
            <div class="card" style="padding:12px;"><div class="kpi-label">Valuation</div><div class="kpi-value" style="font-size:20px;">LKR ${Math.round(st.value).toLocaleString()}</div></div>
          </div>
          <div class="card" style="padding:12px;">${renderBarcodeSvg(p.barcode || p.sku)}</div>
          <div>
            <h4 style="margin:4px 0 8px;">Warehouse Batches (${pBatches.length})</h4>
            ${pBatches.length === 0 ? '<p style="font-size:13px;color:var(--text-muted);">No batches in stock.</p>' : `
            <table>
              <thead><tr><th>Batch</th><th>Warehouse</th><th>Avail</th><th>Unit Cost</th></tr></thead>
              <tbody>${pBatches.map((b) => `<tr><td class="mono">${esc(b.batch_code)}</td><td>${esc(b.warehouse?.name || '—')}</td><td class="num">${Number(b.qty_remaining) - Number(b.qty_reserved)}</td><td class="num">LKR ${Number(b.unit_landed_cost_lkr).toFixed(2)}</td></tr>`).join('')}</tbody>
            </table>`}
          </div>
        </div>
      `);
      if ($('drw-back-scan') && window.NLT.Barcode) {
        $('drw-back-scan').onclick = () => { closeSideDrawer(); window.NLT.Barcode.openScanner({ mode: 'lookup' }); };
      }
      if ($('drw-prod-edit')) $('drw-prod-edit').onclick = () => { closeSideDrawer(); openProdForm(p); };
      if ($('drw-prod-pdf')) $('drw-prod-pdf').onclick = () => printProdPdf(p);
      if ($('drw-prod-del')) $('drw-prod-del').onclick = () => deleteProd(p);
    };

    const printProdPdf = (p) => {
      const st = prodStats[p.id];
      const pBatches = batches.filter((b) => b.product_id === p.id);
      openPrintPreview(`Product Stock Sheet — ${p.product_name}`, `SKU: ${p.sku} • Category: ${p.category?.name || 'Uncategorized'}`, `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div>
            <div><strong>Brand / Spec:</strong> ${esc(p.brand || '—')} ${esc(p.specifications || '')}</div>
            <div><strong>Available Stock:</strong> ${st.available} ${esc(p.uom)} (Reserved: ${st.reserved})</div>
            <div><strong>Retail Price:</strong> LKR ${st.unitPrice.toLocaleString()} • <strong>Stock Value:</strong> LKR ${Math.round(st.value).toLocaleString()}</div>
          </div>
          <div>${renderBarcodeSvg(p.barcode || p.sku)}</div>
        </div>
        <table>
          <thead><tr><th>Batch Code</th><th>Warehouse</th><th class="num">Remaining</th><th class="num">Reserved</th><th class="num">Unit Cost (LKR)</th></tr></thead>
          <tbody>${pBatches.length === 0 ? '<tr><td colspan="5">No batches in stock.</td></tr>' : pBatches.map((b) => `<tr><td>${esc(b.batch_code)}</td><td>${esc(b.warehouse?.name || '—')}</td><td class="num">${Number(b.qty_remaining)}</td><td class="num">${Number(b.qty_reserved)}</td><td class="num">${Number(b.unit_landed_cost_lkr).toFixed(2)}</td></tr>`).join('')}</tbody>
        </table>
      `);
    };

    const deleteProd = (p) => {
      confirmDelete(`Product "${p.product_name}"`, async () => {
        const { error } = await sb.from('products').delete().eq('id', p.id);
        if (error) return showBanner('inv-banner', 'error', error.message);
        closeSideDrawer();
        await renderInventory();
        showBanner('inv-banner', 'success', `Product "${p.product_name}" deleted.`);
      });
    };

    const openProdForm = (existing = null, prefillBarcode = '') => {
      openSideDrawer(existing ? `Edit Product — ${existing.product_name}` : 'Add New Product', 'Structured 4-step product setup', `
        <form id="prod-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-section">
            <div class="form-section-title">1. Product Identity &amp; Classification</div>
            <div class="grid grid-2">
              <div class="field" style="grid-column:1/-1;"><label>Product Name *</label><input id="p-name" required value="${esc(existing?.product_name || '')}" placeholder="LED Floodlight 100W" /></div>
              <div class="field"><label>Category</label><select id="p-cat"><option value="">Uncategorized</option>${categories.map((c) => `<option value="${c.id}" ${existing?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
              <div class="field"><label>Brand</label><input id="p-brand" value="${esc(existing?.brand || '')}" placeholder="e.g. Philips / OEM" /></div>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">2. SKU &amp; Barcode Identification</div>
            <div class="grid grid-2">
              <div class="field"><label>SKU *</label><input id="p-sku" class="mono" required value="${esc(existing?.sku || prefillBarcode || '')}" placeholder="NLT-LED-100W" /></div>
              <div class="field"><label>Barcode</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input id="p-bar" class="mono" value="${esc(existing?.barcode || prefillBarcode || '')}" placeholder="Scan or enter barcode" style="flex:1;" />
                  <button type="button" id="p-bar-scan" class="btn" style="padding:8px 10px;" title="Scan Barcode"><i data-lucide="scan-barcode" class="icon-xs"></i></button>
                </div>
              </div>
            </div>
            <div id="p-bar-err" style="font-size:12px;color:#e11d48;margin-top:4px;"></div>
          </div>

          <div class="form-section">
            <div class="form-section-title">3. Units, Packaging &amp; Supplier</div>
            <div class="grid grid-2">
              <div class="field"><label>Unit of Measure</label><input id="p-uom" value="${esc(existing?.uom || 'pcs')}" /></div>
              <div class="field"><label>Pieces per Carton</label><input id="p-ppc" type="number" step="1" value="${existing ? Number(existing.pieces_per_carton || 1) : 1}" /></div>
              <div class="field" style="grid-column:1/-1;"><label>Default Supplier</label><select id="p-sup"><option value="">None</option>${suppliers.map((s) => `<option value="${s.id}" ${existing?.default_supplier_id === s.id ? 'selected' : ''}>${esc(s.supplier_name)}</option>`).join('')}</select></div>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">4. Stock Thresholds, Image &amp; Specifications</div>
            <div class="grid grid-2">
              <div class="field"><label>Minimum Stock Alert</label><input id="p-min" type="number" step="1" value="${existing ? Number(existing.min_stock_level || 0) : 5}" /></div>
              <div class="field"><label>Variant / Specs</label><input id="p-spec" value="${esc(existing?.specifications || '')}" placeholder="e.g. 100W Warm White IP66" /></div>
              <div class="field" style="grid-column:1/-1;"><label>Product Image URL (Optional)</label><input id="p-img" value="${esc(existing?.image_url || '')}" placeholder="https://..." /></div>
            </div>
          </div>

          <button type="submit" class="btn btn-primary" style="padding:12px;">${existing ? 'Update Product' : 'Create Product'}</button>
        </form>
      `);
      if ($('p-bar-scan') && window.NLT.Barcode) {
        $('p-bar-scan').onclick = () => {
          window.NLT.Barcode.openScanner({
            mode: 'capture',
            title: 'Scan Product Barcode',
            subtitle: 'Populates the barcode field and checks for duplicates',
            continuous: false,
            onRawCode: async (code) => {
              const dup = await window.NLT.Barcode.checkDuplicateBarcode(code, existing?.id || null);
              if (dup) {
                if ($('p-bar-err')) $('p-bar-err').textContent = `Duplicate barcode! Already assigned to "${dup.product_name}" (${dup.sku}).`;
                return;
              }
              if ($('p-bar-err')) $('p-bar-err').textContent = '';
              if ($('p-bar')) $('p-bar').value = code;
            },
          });
        };
      }
      $('prod-form').onsubmit = async (e) => {
        e.preventDefault();
        const sku = $('p-sku').value.trim();
        const barcode = $('p-bar').value.trim() || sku;
        if (window.NLT.Barcode) {
          const dup = await window.NLT.Barcode.checkDuplicateBarcode(barcode, existing?.id || null);
          if (dup) {
            if ($('p-bar-err')) $('p-bar-err').textContent = `Duplicate barcode! Already assigned to "${dup.product_name}" (${dup.sku}).`;
            return;
          }
        }
        const payload = {
          product_name: $('p-name').value.trim(),
          sku,
          barcode,
          qr_code: sku,
          category_id: $('p-cat').value || null,
          brand: $('p-brand').value.trim() || null,
          specifications: $('p-spec').value.trim() || null,
          uom: $('p-uom').value.trim() || 'pcs',
          pieces_per_carton: Number($('p-ppc').value) || 1,
          min_stock_level: Number($('p-min').value) || 0,
          image_url: $('p-img') ? ($('p-img').value.trim() || null) : (existing?.image_url || null),
          default_supplier_id: $('p-sup').value || null,
        };
        const res = existing
          ? await sb.from('products').update(payload).eq('id', existing.id)
          : await sb.from('products').insert({ ...payload, created_by: state.session.user.id });
        if (res.error) return showBanner('inv-banner', 'error', res.error.message);
        if (window.NLT.Barcode) window.NLT.Barcode.invalidateCache();
        closeSideDrawer();
        await renderInventory();
        showBanner('inv-banner', 'success', `Product ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('inv-print-pdf')) {
      $('inv-print-pdf').onclick = () => {
        openPrintPreview('Inventory Stock Valuation Report', `${filteredProducts.length} products • Total Value: LKR ${Math.round(totalInventoryValue).toLocaleString()}`, `
          <table>
            <thead><tr><th>Product</th><th>SKU</th><th class="num">Available</th><th class="num">Unit Price</th><th class="num">Stock Value (LKR)</th></tr></thead>
            <tbody>${filteredProducts.map((p) => {
              const st = prodStats[p.id];
              return `<tr><td>${esc(p.product_name)}</td><td>${esc(p.sku)}</td><td class="num">${st.available} ${esc(p.uom)}</td><td class="num">${st.unitPrice > 0 ? st.unitPrice.toLocaleString() : '—'}</td><td class="num">${Math.round(st.value).toLocaleString()}</td></tr>`;
            }).join('')}</tbody>
          </table>
        `);
      };
    }

    document.querySelectorAll('.inv-prod-row, .inv-view').forEach((el) => {
      el.onclick = () => {
        const p = products.find((x) => x.id === el.getAttribute('data-id'));
        if (p) openProdDetail(p);
      };
    });
    document.querySelectorAll('.inv-edit').forEach((b) => {
      b.onclick = () => {
        const p = products.find((x) => x.id === b.getAttribute('data-id'));
        if (p) openProdForm(p);
      };
    });
    document.querySelectorAll('.inv-pdf').forEach((b) => {
      b.onclick = () => {
        const p = products.find((x) => x.id === b.getAttribute('data-id'));
        if (p) printProdPdf(p);
      };
    });
    document.querySelectorAll('.inv-del').forEach((b) => {
      b.onclick = () => {
        const p = products.find((x) => x.id === b.getAttribute('data-id'));
        if (p) deleteProd(p);
      };
    });

    if ($('open-prod-drawer')) $('open-prod-drawer').onclick = () => openProdForm(null);

    if ($('inv-scan-btn') && window.NLT.Barcode) {
      $('inv-scan-btn').onclick = () => {
        window.NLT.Barcode.openScanner({
          mode: 'select',
          title: 'Scan Product in Inventory',
          subtitle: 'Immediately opens product details, batches & stock level',
          continuous: false,
          onScan: (res) => {
            const p = products.find((x) => x.id === res.product.id) || res.product;
            setTimeout(() => openProdDetail(p), 60);
          },
        });
      };
    }

    if (state.pendingRegisterBarcode) {
      const code = state.pendingRegisterBarcode;
      state.pendingRegisterBarcode = null;
      if (canCreate) setTimeout(() => openProdForm(null, code), 50);
    }
    if (state.pendingOpenProductId) {
      const pid = state.pendingOpenProductId;
      state.pendingOpenProductId = null;
      const p = products.find((x) => x.id === pid);
      if (p) setTimeout(() => openProdDetail(p), 50);
    }

    const bindScanToSelect = (btnId, selectId) => {
      if ($(btnId) && window.NLT.Barcode) {
        $(btnId).onclick = () => {
          window.NLT.Barcode.openScanner({
            mode: 'select',
            title: 'Scan Product to Select',
            subtitle: 'Selects matching product for stock receiving',
            continuous: false,
            onScan: (res) => {
              const sel = $(selectId);
              if (sel) {
                sel.value = res.product.id;
                sel.dispatchEvent(new Event('change'));
              }
            },
          });
        };
      }
    };
    bindScanToSelect('rb-scan-prod', 'rb-prod');
    bindScanToSelect('os-scan-prod', 'os-prod');

    // Fast Barcode Stocktaking Session handlers
    if ($('st-wh')) {
      $('st-wh').onchange = (e) => {
        state.stocktakeWh = e.target.value;
        state.stocktakeItems = {};
        renderInventory();
      };
    }
    if ($('st-clear-btn')) {
      $('st-clear-btn').onclick = () => { state.stocktakeItems = {}; renderInventory(); };
    }
    const countProductInStocktake = (prod) => {
      const whId = state.stocktakeWh;
      const whBatches = batches.filter((b) => b.product_id === prod.id && b.warehouse_id === whId);
      const expected = whBatches.reduce((s, b) => s + Number(b.qty_remaining || 0), 0);
      if (!state.stocktakeItems) state.stocktakeItems = {};
      if (state.stocktakeItems[prod.id]) {
        state.stocktakeItems[prod.id].counted = Number(state.stocktakeItems[prod.id].counted) + 1;
      } else {
        state.stocktakeItems[prod.id] = {
          product_id: prod.id,
          product_name: prod.product_name,
          sku: prod.sku,
          expected,
          counted: 1,
        };
      }
      const cur = state.stocktakeItems[prod.id];
      renderInventory();
      return `Counted: ${cur.product_name} (Count: ${cur.counted} vs Expected: ${cur.expected})`;
    };

    if ($('st-scan-input') && window.NLT.Barcode) {
      $('st-scan-input').onkeydown = async (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const code = $('st-scan-input').value.trim();
        $('st-scan-input').value = '';
        if (!code) return;
        const res = await window.NLT.Barcode.lookupProduct(code);
        if (res.status === 'ok') {
          window.NLT.Barcode.playBeep(true);
          const msg = countProductInStocktake(res.product);
          if ($('st-scan-fb')) $('st-scan-fb').innerHTML = `<span style="color:var(--z-emerald-dark);font-weight:600;">✓ ${esc(msg)}</span>`;
        } else {
          window.NLT.Barcode.playBeep(false);
          if ($('st-scan-fb')) $('st-scan-fb').innerHTML = `<span style="color:#e11d48;font-weight:600;">✕ ${esc(res.status === 'not_found' ? `Unknown barcode: ${code}` : (res.error || 'Invalid product'))}</span>`;
        }
        if ($('st-scan-input')) $('st-scan-input').focus();
      };
    }
    if ($('st-scan-cam') && window.NLT.Barcode) {
      $('st-scan-cam').onclick = () => {
        window.NLT.Barcode.openScanner({
          mode: 'stocktake',
          title: 'Continuous Stocktaking Scan',
          subtitle: 'Each scan increments physical count (+1)',
          continuous: true,
          onScan: (res) => countProductInStocktake(res.product),
        });
      };
    }
    document.querySelectorAll('.st-qty-inp').forEach((inp) => {
      inp.onchange = () => {
        const pid = inp.getAttribute('data-pid');
        if (state.stocktakeItems && state.stocktakeItems[pid]) {
          state.stocktakeItems[pid].counted = Math.max(0, Number(inp.value) || 0);
          renderInventory();
        }
      };
    });
    document.querySelectorAll('.st-rm-item').forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.getAttribute('data-pid');
        if (state.stocktakeItems) delete state.stocktakeItems[pid];
        renderInventory();
      };
    });
    if ($('st-post-btn')) {
      $('st-post-btn').onclick = () => {
        const diffs = Object.values(state.stocktakeItems || {}).filter((i) => Number(i.counted) !== Number(i.expected));
        if (diffs.length === 0) return showBanner('inv-banner', 'success', 'All counted items match system stock — no adjustments needed.');
        window.NLT.openModal(
          'Confirm Stocktake Adjustments',
          `<p style="margin:0 0 8px;">Post physical stocktake adjustments for <strong>${diffs.length}</strong> product(s)?</p>
           <ul style="margin:0;padding-left:18px;font-size:13px;">${diffs.map((d) => `<li><strong>${esc(d.product_name)}</strong>: ${d.expected} → ${d.counted} (${d.counted - d.expected > 0 ? '+' : ''}${d.counted - d.expected})</li>`).join('')}</ul>`,
          `<button type="button" class="btn" onclick="window.NLT.closeModal()">Cancel</button>
           <button type="button" id="st-confirm-post" class="btn btn-primary">Post Adjustments</button>`
        );
        $('st-confirm-post').onclick = async () => {
          $('st-confirm-post').disabled = true;
          const whId = state.stocktakeWh;
          for (const d of diffs) {
            const delta = Number(d.counted) - Number(d.expected);
            const whBatches = batches.filter((b) => b.product_id === d.product_id && b.warehouse_id === whId);
            if (whBatches.length > 0) {
              const targetBatch = whBatches[whBatches.length - 1];
              const nextQty = Math.max(0, Number(targetBatch.qty_remaining) + delta);
              await sb.from('stock_batches').update({ qty_remaining: nextQty }).eq('id', targetBatch.id);
              await sb.from('stock_movements').insert({
                product_id: d.product_id,
                warehouse_id: whId,
                batch_id: targetBatch.id,
                movement_type: 'stocktake',
                qty_change: delta,
                unit_cost_lkr: targetBatch.unit_landed_cost_lkr,
                reason: 'Barcode physical stocktake session',
                created_by: state.session.user.id,
              });
            } else if (delta > 0) {
              const { data: nb } = await sb.from('stock_batches').insert({
                batch_code: `STK-${Date.now().toString().slice(-6)}`,
                product_id: d.product_id,
                warehouse_id: whId,
                qty_received: delta,
                qty_remaining: delta,
                unit_landed_cost_lkr: 0,
                notes: 'Added via barcode stocktake',
                created_by: state.session.user.id,
              }).select().single();
              await sb.from('stock_movements').insert({
                product_id: d.product_id,
                warehouse_id: whId,
                batch_id: nb?.id || null,
                movement_type: 'stocktake',
                qty_change: delta,
                unit_cost_lkr: 0,
                reason: 'Barcode physical stocktake session',
                created_by: state.session.user.id,
              });
            }
          }
          window.NLT.closeModal();
          state.stocktakeItems = {};
          if (window.NLT.Barcode) window.NLT.Barcode.invalidateCache();
          await renderInventory();
          showBanner('inv-banner', 'success', `Posted stocktake adjustments for ${diffs.length} product(s).`);
        };
      };
    }

    if ($('rcv-batch-form')) {
      $('rcv-batch-form').onsubmit = async (e) => {
        e.preventDefault();
        const cb = costBatches.find((x) => x.id === $('rb-cb').value);
        const prodId = $('rb-prod').value;
        const whId = $('rb-wh').value;
        if (!cb || !prodId || !whId) return;

        const { data: sbRow, error } = await sb.from('stock_batches').insert({
          batch_code: cb.batch_code,
          product_id: prodId,
          warehouse_id: whId,
          shipment_id: cb.shipment_id,
          cost_batch_id: cb.id,
          qty_received: cb.total_pieces,
          qty_remaining: cb.total_pieces,
          unit_landed_cost_lkr: cb.unit_landed_cost_lkr,
          created_by: state.session.user.id,
        }).select().single();
        if (error) return showBanner('inv-banner', 'error', error.message);

        await sb.from('stock_movements').insert({
          product_id: prodId,
          warehouse_id: whId,
          batch_id: sbRow.id,
          movement_type: 'import_received',
          qty_change: cb.total_pieces,
          unit_cost_lkr: cb.unit_landed_cost_lkr,
          reference_type: 'cost_batch',
          reference_id: cb.id,
          reason: `Received ${cb.batch_code}`,
          created_by: state.session.user.id,
        });

        await renderInventory();
        showBanner('inv-banner', 'success', `Batch ${cb.batch_code} received into warehouse.`);
      };
    }

    if ($('open-stock-form')) {
      $('open-stock-form').onsubmit = async (e) => {
        e.preventDefault();
        const prodId = $('os-prod').value;
        const whId = $('os-wh').value;
        const qty = Number($('os-qty').value) || 0;
        const cost = Number($('os-cost').value) || 0;
        const code = `OPEN-${Date.now().toString().slice(-6)}`;

        const { data: sbRow, error } = await sb.from('stock_batches').insert({
          batch_code: code,
          product_id: prodId,
          warehouse_id: whId,
          qty_received: qty,
          qty_remaining: qty,
          unit_landed_cost_lkr: cost,
          created_by: state.session.user.id,
        }).select().single();
        if (error) return showBanner('inv-banner', 'error', error.message);

        await sb.from('stock_movements').insert({
          product_id: prodId,
          warehouse_id: whId,
          batch_id: sbRow.id,
          movement_type: 'opening',
          qty_change: qty,
          unit_cost_lkr: cost,
          reason: 'Opening stock entry',
          created_by: state.session.user.id,
        });

        await renderInventory();
        showBanner('inv-banner', 'success', 'Opening stock batch recorded.');
      };
    }

    if ($('trf-form')) {
      $('trf-form').onsubmit = async (e) => {
        e.preventDefault();
        const batch = batches.find((b) => b.id === $('tr-batch').value);
        const toWh = $('tr-to').value;
        const qty = Number($('tr-qty').value) || 0;
        if (!batch || batch.warehouse_id === toWh) return showBanner('inv-banner', 'error', 'Choose a different destination warehouse.');
        if (qty <= 0 || qty > Number(batch.qty_remaining) - Number(batch.qty_reserved)) {
          return showBanner('inv-banner', 'error', 'Transfer quantity exceeds available batch stock.');
        }

        const { error: uErr } = await sb.from('stock_batches').update({
          qty_remaining: Number(batch.qty_remaining) - qty,
        }).eq('id', batch.id);
        if (uErr) return showBanner('inv-banner', 'error', uErr.message);

        const trfNo = `TRF-${Date.now().toString().slice(-6)}`;
        await sb.from('stock_transfers').insert({
          transfer_number: trfNo,
          from_warehouse_id: batch.warehouse_id,
          to_warehouse_id: toWh,
          product_id: batch.product_id,
          batch_id: batch.id,
          quantity: qty,
          created_by: state.session.user.id,
        });

        const destBatchCode = `${batch.batch_code}-${trfNo}`;
        const { data: destBatch } = await sb.from('stock_batches').insert({
          batch_code: destBatchCode,
          product_id: batch.product_id,
          warehouse_id: toWh,
          shipment_id: batch.shipment_id,
          arrival_date: batch.arrival_date,
          qty_received: qty,
          qty_remaining: qty,
          unit_landed_cost_lkr: batch.unit_landed_cost_lkr,
          created_by: state.session.user.id,
        }).select().single();

        await sb.from('stock_movements').insert([
          { product_id: batch.product_id, warehouse_id: batch.warehouse_id, batch_id: batch.id, movement_type: 'transfer_out', qty_change: -qty, unit_cost_lkr: batch.unit_landed_cost_lkr, reason: `Transfer ${trfNo}`, created_by: state.session.user.id },
          { product_id: batch.product_id, warehouse_id: toWh, batch_id: destBatch?.id || null, movement_type: 'transfer_in', qty_change: qty, unit_cost_lkr: batch.unit_landed_cost_lkr, reason: `Transfer ${trfNo}`, created_by: state.session.user.id },
        ]);

        await renderInventory();
        showBanner('inv-banner', 'success', `Transferred ${qty} units (${trfNo}).`);
      };
    }

    if ($('adj-form')) {
      $('adj-form').onsubmit = async (e) => {
        e.preventDefault();
        const batch = batches.find((b) => b.id === $('ad-batch').value);
        const type = $('ad-type').value;
        let delta = Number($('ad-qty').value) || 0;
        if ((type === 'damaged' || type === 'missing') && delta > 0) delta = -delta;
        const nextQty = Number(batch.qty_remaining) + delta;
        if (nextQty < 0) return showBanner('inv-banner', 'error', 'Stock cannot become negative.');

        const reason = $('ad-reason').value.trim();
        const { error } = await sb.from('stock_batches').update({ qty_remaining: nextQty }).eq('id', batch.id);
        if (error) return showBanner('inv-banner', 'error', error.message);

        await sb.from('stock_movements').insert({
          product_id: batch.product_id,
          warehouse_id: batch.warehouse_id,
          batch_id: batch.id,
          movement_type: type,
          qty_change: delta,
          unit_cost_lkr: batch.unit_landed_cost_lkr,
          reason,
          created_by: state.session.user.id,
        });
        await sb.rpc('log_audit_event', { p_module: 'inventory', p_action: type, p_record_id: batch.id, p_record_label: batch.batch_code, p_reason: reason });

        await renderInventory();
        showBanner('inv-banner', 'success', 'Stock adjustment recorded.');
      };
    }

    animateCountUps();
    refreshIcons();
  }

  // ==========================================================================
  // 2. PRICING & PROFIT MANAGEMENT
  // ==========================================================================
  async function renderPricing() {
    const [prodRes, priceRes, batchRes, histRes] = await Promise.all([
      sb.from('products').select('id, product_name, sku').eq('status', 'active').order('product_name'),
      sb.from('product_pricing').select('*'),
      sb.from('stock_batches').select('product_id, unit_landed_cost_lkr, qty_remaining').gt('qty_remaining', 0).order('arrival_date', { ascending: true }),
      sb.from('price_history').select('*, product:products(product_name)').order('created_at', { ascending: false }).limit(40),
    ]);

    const products = prodRes.data || [];
    const pricings = priceRes.data || [];
    const batches = batchRes.data || [];
    const history = histRes.data || [];
    const canEdit = can('pricing', 'edit') || can('pricing', 'create');

    if (products.length === 0) {
      $('page-content').innerHTML = `<h1 style="margin:0 0 8px;">Pricing &amp; Profit</h1><div class="card">Add products in <strong>Inventory</strong> first.</div>`;
      return;
    }

    const selProdId = state.priceProdId || products[0].id;
    state.priceProdId = selProdId;
    const fifoBatch = batches.find((b) => b.product_id === selProdId);
    const existing = pricings.find((p) => p.product_id === selProdId) || {};
    const costBasis = fifoBatch ? Number(fifoBatch.unit_landed_cost_lkr) : Number(existing.cost_basis_lkr || 0);

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Product Pricing &amp; Profit</h1>
          <p>Set selling prices from actual batch landed cost with below-cost protection and price history.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="pr-print-list" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print Price List PDF</button>
        </div>
      </div>
      <div class="grid grid-3" style="margin-bottom:16px;">
        <div class="card card-interactive"><div class="kpi-label">Landed Cost Basis</div><div class="kpi-value">LKR ${costBasis.toFixed(2)}</div><div class="kpi-sub">FIFO / Latest batch cost</div></div>
        <div class="card card-interactive"><div class="kpi-label">Wholesale / Retail</div><div class="kpi-value">LKR ${Number(existing.wholesale_price || 0).toLocaleString()} / ${Number(existing.retail_price || 0).toLocaleString()}</div><div class="kpi-sub">Configured selling tiers</div></div>
        <div class="card card-interactive"><div class="kpi-label">Price Changes</div><div class="kpi-value">${history.length}</div><div class="kpi-sub">Audited price history entries</div></div>
      </div>
      <div id="price-banner"></div>

      <form id="price-form" class="card" style="margin-bottom:16px;display:flex;flex-direction:column;gap:12px;">
        <div class="grid grid-3">
          <div class="field"><label>Select Product</label>
            <select id="pr-prod">
              ${products.map((p) => `<option value="${p.id}" ${p.id === selProdId ? 'selected' : ''}>${esc(p.product_name)} (${esc(p.sku)})</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>FIFO / Latest Landed Cost (LKR)</label><input id="pr-cost" type="number" step="0.01" value="${costBasis.toFixed(2)}" /></div>
          <div class="field"><label>Target Profit Margin (%)</label><input id="pr-margin" type="number" step="0.1" value="${esc(existing.desired_margin_pct ?? 25)}" /></div>
        </div>

        <div id="pr-calc-hint" style="font-size:13px;color:var(--accent);font-weight:600;"></div>

        <div class="grid grid-3">
          <div class="field"><label>Wholesale Price (LKR) *</label><input id="pr-wh" type="number" step="0.01" required value="${esc(existing.wholesale_price ?? 0)}" /></div>
          <div class="field"><label>Retail Price (LKR) *</label><input id="pr-ret" type="number" step="0.01" required value="${esc(existing.retail_price ?? 0)}" /></div>
          <div class="field"><label>Online Price (LKR)</label><input id="pr-onl" type="number" step="0.01" value="${esc(existing.online_price ?? 0)}" /></div>
          <div class="field"><label>Bulk Price (LKR)</label><input id="pr-blk" type="number" step="0.01" value="${esc(existing.bulk_price ?? 0)}" /></div>
          <div class="field"><label>Promotional Price (LKR)</label><input id="pr-pro" type="number" step="0.01" value="${esc(existing.promo_price ?? '')}" /></div>
          <div class="field"><label>Minimum Permitted Price (LKR)</label><input id="pr-min" type="number" step="0.01" value="${esc(existing.min_selling_price ?? costBasis.toFixed(2))}" /></div>
        </div>

        <div class="grid grid-2">
          <div class="field"><label>Reason for Price Change</label><input id="pr-reason" placeholder="New shipment batch cost update" /></div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;padding-top:18px;">
            <input id="pr-override" type="checkbox" ${existing.below_cost_override ? 'checked' : ''} />
            <span>Authorise below-cost selling price (requires reason)</span>
          </label>
        </div>

        ${canEdit ? `<div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Save Pricing &amp; Log History</button></div>` : ''}
      </form>

      <div class="card table-wrap">
        <h3 style="margin:0 0 10px;">Price Change History</h3>
        <table>
          <thead><tr><th>Date</th><th>Product</th><th>Wholesale</th><th>Retail</th><th>Online</th><th>Reason</th></tr></thead>
          <tbody>
            ${history.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No price changes recorded yet.</td></tr>` : history.map((h) => `
              <tr>
                <td>${esc(h.effective_date)}</td>
                <td><strong>${esc(h.product?.product_name || '—')}</strong></td>
                <td>${h.previous_wholesale ?? '—'} → <strong>${h.new_wholesale ?? '—'}</strong></td>
                <td>${h.previous_retail ?? '—'} → <strong>${h.new_retail ?? '—'}</strong></td>
                <td>${h.previous_online ?? '—'} → <strong>${h.new_online ?? '—'}</strong></td>
                <td>${esc(h.reason || '—')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    const updateHint = () => {
      const c = Number($('pr-cost').value) || 0;
      const m = Number($('pr-margin').value) || 0;
      const recMarginPrice = m < 100 ? c / (1 - m / 100) : c;
      const ret = Number($('pr-ret').value) || 0;
      const actualMarkup = c > 0 ? ((ret - c) / c) * 100 : 0;
      const actualMargin = ret > 0 ? ((ret - c) / ret) * 100 : 0;
      $('pr-calc-hint').textContent =
        `Recommended Price @ ${m}% Margin: LKR ${recMarginPrice.toFixed(2)} | Current Retail Markup: ${actualMarkup.toFixed(1)}% • Profit Margin: ${actualMargin.toFixed(1)}%`;
    };
    updateHint();
    ['pr-cost', 'pr-margin', 'pr-ret'].forEach((id) => { $(id).oninput = updateHint; });

    $('pr-prod').onchange = () => { state.priceProdId = $('pr-prod').value; renderPricing(); };

    $('price-form').onsubmit = async (e) => {
      e.preventDefault();
      const cost = Number($('pr-cost').value) || 0;
      const wh = Number($('pr-wh').value) || 0;
      const ret = Number($('pr-ret').value) || 0;
      const onl = Number($('pr-onl').value) || 0;
      const override = $('pr-override').checked;
      const reason = $('pr-reason').value.trim();

      if ((wh < cost || ret < cost) && !override) {
        return showBanner('price-banner', 'error', 'Below-cost protection: Wholesale or Retail price is below landed cost. Enable override with a reason if authorised.');
      }
      if (override && !reason) {
        return showBanner('price-banner', 'error', 'A reason is required for below-cost override.');
      }

      const { error } = await sb.from('product_pricing').upsert({
        product_id: selProdId,
        cost_basis_lkr: cost,
        desired_margin_pct: Number($('pr-margin').value) || 0,
        wholesale_price: wh,
        retail_price: ret,
        online_price: onl,
        bulk_price: Number($('pr-blk').value) || 0,
        promo_price: $('pr-pro').value ? Number($('pr-pro').value) : null,
        min_selling_price: Number($('pr-min').value) || 0,
        below_cost_override: override,
        below_cost_reason: override ? reason : null,
        updated_by: state.session.user.id,
      }, { onConflict: 'product_id' });
      if (error) return showBanner('price-banner', 'error', error.message);

      await sb.from('price_history').insert({
        product_id: selProdId,
        previous_wholesale: existing.wholesale_price ?? null,
        new_wholesale: wh,
        previous_retail: existing.retail_price ?? null,
        new_retail: ret,
        previous_online: existing.online_price ?? null,
        new_online: onl,
        reason: reason || 'Price update',
        changed_by: state.session.user.id,
      });

      await renderPricing();
      showBanner('price-banner', 'success', 'Pricing updated and history logged.');
    };

    if ($('pr-print-list')) {
      $('pr-print-list').onclick = () => {
        openPrintPreview('Product Price List', `${products.length} active products`, `
          <table>
            <thead><tr><th>Product</th><th>SKU</th><th class="num">Landed Cost</th><th class="num">Wholesale</th><th class="num">Retail</th><th class="num">Online</th></tr></thead>
            <tbody>${products.map((p) => {
              const pr = pricings.find((x) => x.product_id === p.id) || {};
              return `<tr><td>${esc(p.product_name)}</td><td>${esc(p.sku)}</td><td class="num">LKR ${Number(pr.cost_basis_lkr || 0).toFixed(2)}</td><td class="num">LKR ${Number(pr.wholesale_price || 0).toLocaleString()}</td><td class="num">LKR ${Number(pr.retail_price || 0).toLocaleString()}</td><td class="num">LKR ${Number(pr.online_price || 0).toLocaleString()}</td></tr>`;
            }).join('')}</tbody>
          </table>
        `);
      };
    }

    animateCountUps();
    refreshIcons();
  }

  registerRoute('inventory', renderInventory);
  registerRoute('pricing', renderPricing);
})();
