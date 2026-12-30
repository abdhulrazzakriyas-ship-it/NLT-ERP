(function () {
  if (!window.NLT) return;
  const { sb, state, can, esc, showBanner, $, registerRoute, animateCountUps, refreshIcons, openSideDrawer, openPrintPreview } = window.NLT;

  const ALLOC_METHODS = [
    ['cbm', 'By CBM'],
    ['kg', 'By Weight (KG)'],
    ['quantity', 'By Quantity (Pieces)'],
    ['value', 'By Purchase Value (LKR)'],
    ['equal', 'Equal Split'],
    ['manual', 'Manual Allocation'],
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

  function allocateAmount(totalLkr, items, method, manualMap) {
    if (items.length === 0) return {};
    const out = {};

    if (method === 'manual') {
      items.forEach((it) => { out[it.id] = Number(manualMap[it.id] || 0); });
      return out;
    }

    let weights = items.map((it) => {
      if (method === 'cbm') return Number(it.cbm || 0);
      if (method === 'kg') return Number(it.weight_kg || 0);
      if (method === 'quantity') return Number(it.total_pieces || 0);
      if (method === 'value') {
        return Number(it.total_pieces || 0) * Number(it.purchase_unit_price_foreign || 0) * Number(it.purchase_exchange_rate || 1);
      }
      return 1; // equal
    });

    let sumW = weights.reduce((a, b) => a + b, 0);
    if (sumW <= 0) {
      weights = items.map(() => 1);
      sumW = items.length;
    }

    let allocatedSum = 0;
    items.forEach((it, idx) => {
      if (idx === items.length - 1) {
        out[it.id] = Math.round((totalLkr - allocatedSum) * 100) / 100;
      } else {
        const share = Math.round((totalLkr * (weights[idx] / sumW)) * 100) / 100;
        out[it.id] = share;
        allocatedSum += share;
      }
    });
    return out;
  }

  async function renderLandedCost() {
    const [shpRes, catRes] = await Promise.all([
      sb.from('shipments').select('*, cargo_agent:cargo_agents(agent_name)').order('created_at', { ascending: false }),
      sb.from('expense_categories').select('*').eq('expense_group', 'import').eq('is_active', true).order('name'),
    ]);

    const shipments = shpRes.data || [];
    const importCats = catRes.data || [];
    const canEdit = can('landed_cost', 'create') || can('landed_cost', 'edit');
    const canApprove = can('landed_cost', 'approve');

    if (shipments.length === 0) {
      $('page-content').innerHTML = `
        <h1 style="margin:0 0 6px;font-size:24px;">Landed Costing</h1>
        <div class="card"><p style="margin:0;color:var(--text-muted);">Create a shipment in <strong>Cargo &amp; Shipments</strong> first to calculate landed costs.</p></div>`;
      return;
    }

    const shipmentId = state.lcShipmentId || shipments[0].id;
    state.lcShipmentId = shipmentId;
    const stage = state.lcStage || 'estimated';
    state.lcStage = stage;
    const tab = state.lcTab || 'items';
    state.lcTab = tab;

    const currentShipment = shipments.find((s) => s.id === shipmentId) || shipments[0];

    const [itemsRes, linkedPoRes, expRes, delRes, runsRes, resRes, batchRes] = await Promise.all([
      sb.from('shipment_items').select('*').eq('shipment_id', shipmentId).order('created_at'),
      sb.from('shipment_purchase_orders').select('purchase_order_id, po:purchase_orders(id, po_number, supplier_id, currency, exchange_rate, items:purchase_order_items(*))').eq('shipment_id', shipmentId),
      sb.from('import_expenses').select('*').eq('shipment_id', shipmentId).order('expense_date', { ascending: false }),
      sb.from('supplier_delivery_charges').select('*').eq('shipment_id', shipmentId),
      sb.from('landed_cost_runs').select('*').eq('shipment_id', shipmentId),
      sb.from('landed_cost_item_results').select('*').eq('shipment_id', shipmentId),
      sb.from('cost_batches').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    const items = itemsRes.data || [];
    const linkedPos = (linkedPoRes.data || []).map((x) => x.po).filter(Boolean);
    const allExpenses = expRes.data || [];
    const stageExpenses = allExpenses.filter((e) => e.cost_stage === stage);
    const deliveryCharges = delRes.data || [];
    const runs = runsRes.data || [];
    const currentRun = runs.find((r) => r.cost_stage === stage) || null;
    const allResults = resRes.data || [];
    const stageResults = allResults.filter((r) => r.cost_stage === stage);
    const batches = batchRes.data || [];
    const isLocked = Boolean(currentRun && currentRun.is_approved);

    const tabs = [
      ['items', `1. Shipment Items (${items.length})`],
      ['expenses', `2. Import Expenses (${stageExpenses.length})`],
      ['calculate', '3. Cost Calculation & Approval'],
      ['compare', '4. Est. vs Actual & Batches'],
    ];

    let body = '';

    // TAB 1: SHIPMENT ITEMS & MEASUREMENTS
    if (tab === 'items') {
      body = `
        ${canEdit && !isLocked ? `
        <div class="card" style="margin-bottom:14px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
            <h3 style="margin:0;">Add Item &amp; Measurements</h3>
            ${linkedPos.length > 0 ? `<button type="button" id="lc-import-po" class="btn">Import Items from Linked POs (${linkedPos.length})</button>` : ''}
          </div>
          <form id="lc-item-form" style="display:flex;flex-direction:column;gap:10px;">
            <div class="grid grid-4">
              <div class="field"><label>Product Name *</label><input id="si-name" required placeholder="LED Floodlight 100W" /></div>
              <div class="field"><label>SKU</label><input id="si-sku" placeholder="SKU-001" /></div>
              <div class="field"><label>Cartons *</label><input id="si-ctn" type="number" step="0.001" value="1" required /></div>
              <div class="field"><label>Units / Carton *</label><input id="si-upc" type="number" step="0.001" value="10" required /></div>
              <div class="field"><label>Length (cm)</label><input id="si-l" type="number" step="0.1" placeholder="40" /></div>
              <div class="field"><label>Width (cm)</label><input id="si-w" type="number" step="0.1" placeholder="30" /></div>
              <div class="field"><label>Height (cm)</label><input id="si-h" type="number" step="0.1" placeholder="25" /></div>
              <div class="field"><label>Total CBM (auto or manual) *</label><input id="si-cbm" type="number" step="0.000001" value="0" required /></div>
              <div class="field"><label>Total Weight (KG) *</label><input id="si-kg" type="number" step="0.001" value="0" required /></div>
              <div class="field"><label>Unit Price (Foreign) *</label><input id="si-price" type="number" step="0.0001" value="0" required /></div>
              <div class="field"><label>Currency</label>
                <select id="si-curr"><option value="CNY">CNY</option><option value="USD">USD</option><option value="LKR">LKR</option></select>
              </div>
              <div class="field"><label>Exchange Rate (to LKR)</label><input id="si-rate" type="number" step="0.0001" value="42" required /></div>
            </div>
            <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Add Shipment Item</button></div>
          </form>
        </div>` : ''}

        <div class="card table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Cartons × Units = Pcs</th><th>CBM</th><th>Weight (KG)</th><th>Unit Price</th><th>Supplier Value (LKR)</th><th></th></tr></thead>
            <tbody>
              ${items.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">No items in this shipment yet.</td></tr>` : items.map((it) => {
                const valLkr = Number(it.total_pieces) * Number(it.purchase_unit_price_foreign) * Number(it.purchase_exchange_rate);
                return `
                  <tr>
                    <td><strong>${esc(it.product_name)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(it.sku || '')}</div></td>
                    <td>${Number(it.carton_qty)} × ${Number(it.units_per_carton)} = <strong>${Number(it.total_pieces)}</strong></td>
                    <td>${Number(it.cbm).toFixed(4)}</td>
                    <td>${Number(it.weight_kg).toFixed(2)}</td>
                    <td>${esc(it.purchase_currency)} ${Number(it.purchase_unit_price_foreign).toFixed(2)} @ ${Number(it.purchase_exchange_rate)}</td>
                    <td><strong>LKR ${valLkr.toLocaleString()}</strong></td>
                    <td>${canEdit && !isLocked ? `<button type="button" class="btn btn-danger si-del" data-id="${it.id}" style="padding:4px 8px;">✕</button>` : ''}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    }

    // TAB 2: IMPORT EXPENSES & ALLOCATION
    if (tab === 'expenses') {
      body = `
        ${canEdit && !isLocked ? `
        <form id="lc-exp-form" class="card" style="margin-bottom:14px;display:flex;flex-direction:column;gap:12px;">
          <h3 style="margin:0;">Add ${stage === 'estimated' ? 'Estimated' : 'Actual'} Import Expense</h3>
          <div class="grid grid-4">
            <div class="field"><label>Category</label>
              <select id="ex-cat">
                ${importCats.map((c) => `<option value="${c.id}" data-name="${esc(c.name)}">${esc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Expense Name *</label><input id="ex-name" required value="${esc(importCats[0]?.name || 'International Freight')}" /></div>
            <div class="field"><label>Allocation Method *</label>
              <select id="ex-alloc">
                ${ALLOC_METHODS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Currency</label>
              <select id="ex-curr"><option value="USD">USD</option><option value="CNY">CNY</option><option value="LKR">LKR</option></select>
            </div>
            <div class="field"><label>Amount *</label><input id="ex-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Exchange Rate (to LKR)</label><input id="ex-rate" type="number" step="0.0001" value="300" required /></div>
            <div class="field"><label>Date</label><input id="ex-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
            <div class="field"><label>Invoice / Ref #</label><input id="ex-ref" /></div>
          </div>
          <div id="ex-manual-wrap" class="hidden" style="border-top:1px solid var(--border);padding-top:10px;">
            <strong style="font-size:12.5px;display:block;margin-bottom:8px;">Manual Allocation (LKR per item):</strong>
            <div class="grid grid-3">
              ${items.map((it) => `<div class="field"><label>${esc(it.product_name)}</label><input type="number" step="0.01" class="ex-man-inp" data-item-id="${it.id}" value="0" /></div>`).join('')}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Save Expense</button></div>
        </form>` : ''}

        <div class="card table-wrap" style="margin-bottom:14px;">
          <h3 style="margin:0 0 10px;">${stage === 'estimated' ? 'Estimated' : 'Actual'} Import Expenses</h3>
          <table>
            <thead><tr><th>Expense</th><th>Allocation</th><th>Foreign Amount</th><th>LKR Amount</th><th>Ref</th><th></th></tr></thead>
            <tbody>
              ${stageExpenses.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No ${stage} expenses recorded yet.</td></tr>` : stageExpenses.map((ex) => `
                <tr>
                  <td><strong>${esc(ex.expense_name)}</strong></td>
                  <td><span class="phase-tag">${esc(ex.allocation_method)}</span></td>
                  <td>${esc(ex.currency)} ${Number(ex.amount_foreign).toLocaleString()} @ ${Number(ex.exchange_rate)}</td>
                  <td><strong>LKR ${Number(ex.amount_lkr).toLocaleString()}</strong></td>
                  <td>${esc(ex.reference_no || '—')}</td>
                  <td>${canEdit && !isLocked ? `<button type="button" class="btn btn-danger ex-del" data-id="${ex.id}" style="padding:4px 8px;">✕</button>` : ''}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>

        <div class="card">
          <h3 style="margin:0 0 6px;">Linked Supplier-to-Cargo Delivery Charges</h3>
          <p style="margin:0 0 8px;font-size:12.5px;color:var(--text-muted);">Automatically included in landed cost (allocated by product value, never double-counted).</p>
          <strong>Total Linked Delivery Charges: LKR ${deliveryCharges.reduce((s, d) => s + Number(d.amount_lkr || 0), 0).toLocaleString()}</strong>
        </div>`;
    }

    // TAB 3: CALCULATION & APPROVAL
    if (tab === 'calculate') {
      body = `
        <div class="card" style="margin-bottom:14px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
          <div>
            <h3 style="margin:0;">${stage === 'estimated' ? 'Estimated' : 'Actual'} Landed Cost Engine</h3>
            <p style="margin:4px 0 0;font-size:13px;color:var(--text-muted);">
              ${isLocked ? 'This costing run is APPROVED and locked.' : 'Calculates per-item, per-carton, and per-piece landed costs using each expense’s chosen allocation method.'}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${currentRun ? `<button type="button" id="lc-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>` : ''}
            ${canEdit && !isLocked ? `<button type="button" id="lc-run-btn" class="btn btn-primary">Calculate ${stage === 'estimated' ? 'Estimated' : 'Actual'} Cost</button>` : ''}
            ${canApprove && currentRun && !isLocked ? `<button type="button" id="lc-approve-btn" class="btn">Approve &amp; Save Cost Batches</button>` : ''}
          </div>
        </div>

        ${currentRun ? `
        <div class="grid grid-4" style="margin-bottom:14px;">
          <div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">SUPPLIER VALUE</div><div style="font-size:18px;font-weight:700;">LKR ${Number(currentRun.total_supplier_lkr).toLocaleString()}</div></div>
          <div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">DELIVERY CHARGES</div><div style="font-size:18px;font-weight:700;">LKR ${Number(currentRun.total_delivery_lkr).toLocaleString()}</div></div>
          <div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">IMPORT EXPENSES</div><div style="font-size:18px;font-weight:700;">LKR ${Number(currentRun.total_import_expenses_lkr).toLocaleString()}</div></div>
          <div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">TOTAL LANDED COST</div><div style="font-size:18px;font-weight:700;color:var(--accent);">LKR ${Number(currentRun.total_landed_cost_lkr).toLocaleString()}</div></div>
        </div>` : ''}

        <div class="card table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Pieces</th><th>Supplier (LKR)</th><th>Delivery + Expenses (LKR)</th><th>Total Landed (LKR)</th><th>Cost / Carton</th><th>Cost / Piece</th></tr></thead>
            <tbody>
              ${stageResults.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">Click "Calculate" above to generate the landed cost breakdown.</td></tr>` : stageResults.map((r) => `
                <tr>
                  <td><strong>${esc(r.product_name)}</strong></td>
                  <td>${Number(r.total_pieces)}</td>
                  <td>${Number(r.supplier_cost_lkr).toLocaleString()}</td>
                  <td>${(Number(r.allocated_delivery_lkr) + Number(r.allocated_expenses_lkr)).toLocaleString()}</td>
                  <td><strong>LKR ${Number(r.total_landed_cost_lkr).toLocaleString()}</strong></td>
                  <td>LKR ${Number(r.landed_cost_per_carton_lkr).toFixed(2)}</td>
                  <td><strong>LKR ${Number(r.landed_cost_per_piece_lkr).toFixed(2)}</strong></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    }

    // TAB 4: EST VS ACTUAL & BATCH HISTORY
    if (tab === 'compare') {
      const estResults = allResults.filter((r) => r.cost_stage === 'estimated');
      const actResults = allResults.filter((r) => r.cost_stage === 'actual');

      body = `
        <div class="card table-wrap" style="margin-bottom:14px;">
          <h3 style="margin:0 0 10px;">Estimated vs Actual Landed Cost Variance (${esc(currentShipment.shipment_number)})</h3>
          <table>
            <thead><tr><th>Product</th><th>Est. Unit Cost</th><th>Actual Unit Cost</th><th>Variance (Actual − Est.)</th></tr></thead>
            <tbody>
              ${items.length === 0 ? `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">No items in shipment.</td></tr>` : items.map((it) => {
                const est = estResults.find((r) => r.shipment_item_id === it.id);
                const act = actResults.find((r) => r.shipment_item_id === it.id);
                const estU = est ? Number(est.landed_cost_per_piece_lkr) : null;
                const actU = act ? Number(act.landed_cost_per_piece_lkr) : null;
                const diff = estU !== null && actU !== null ? actU - estU : null;
                return `
                  <tr>
                    <td><strong>${esc(it.product_name)}</strong></td>
                    <td>${estU !== null ? 'LKR ' + estU.toFixed(2) : '—'}</td>
                    <td>${actU !== null ? 'LKR ' + actU.toFixed(2) : '—'}</td>
                    <td>${diff !== null ? `<strong style="color:${diff > 0 ? '#e11d48' : '#059669'};">${diff >= 0 ? '+' : ''}${diff.toFixed(2)}</strong>` : '—'}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="card table-wrap">
          <h3 style="margin:0 0 10px;">Batch Costing History (Preserved Per Shipment)</h3>
          <table>
            <thead><tr><th>Batch Code</th><th>Product</th><th>Stage</th><th>Pieces</th><th>Unit Landed Cost</th><th>Date</th></tr></thead>
            <tbody>
              ${batches.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No approved cost batches yet.</td></tr>` : batches.map((b) => `
                <tr>
                  <td><strong>${esc(b.batch_code)}</strong></td>
                  <td>${esc(b.product_name)}</td>
                  <td><span class="phase-tag">${esc(b.cost_stage)}</span></td>
                  <td>${Number(b.total_pieces)}</td>
                  <td><strong>LKR ${Number(b.unit_landed_cost_lkr).toFixed(2)}</strong></td>
                  <td>${esc(b.batch_date)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    }

    const stageExpTotal = stageExpenses.reduce((s, e) => s + Number(e.amount_lkr || 0), 0);
    const stageSupTotal = items.reduce((s, it) => s + Number(it.total_pieces) * Number(it.purchase_unit_price_foreign) * Number(it.purchase_exchange_rate), 0);
    const stageDelTotal = deliveryCharges.reduce((s, d) => s + Number(d.amount_lkr || 0), 0);

    $('page-content').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;">Landed Costing Engine</h1>
          <p style="margin:4px 0 0;font-size:13.5px;color:var(--text-muted);">Calculate true landed costs with CBM/KG/Value/Manual allocation and batch costing.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="lc-sim-btn" class="btn"><i data-lucide="sparkles" class="icon-xs"></i> Deal Calculator</button>
          <select id="lc-shp-sel" style="width:200px;">
            ${shipments.map((s) => `<option value="${s.id}" ${s.id === shipmentId ? 'selected' : ''}>${esc(s.shipment_number)} (${esc(s.status)})</option>`).join('')}
          </select>
          <select id="lc-stage-sel" style="width:150px;">
            <option value="estimated" ${stage === 'estimated' ? 'selected' : ''}>Estimated Stage</option>
            <option value="actual" ${stage === 'actual' ? 'selected' : ''}>Actual Stage</option>
          </select>
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:16px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Supplier Value</span><span class="kpi-icon"><i data-lucide="package" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(stageSupTotal)}" data-prefix="LKR ">LKR ${Math.round(stageSupTotal).toLocaleString()}</div><div class="kpi-sub">${items.length} shipment items</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">Local Delivery</span><span class="kpi-icon"><i data-lucide="truck" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(stageDelTotal)}" data-prefix="LKR ">LKR ${Math.round(stageDelTotal).toLocaleString()}</div><div class="kpi-sub">Supplier-to-cargo</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">${stage === 'estimated' ? 'Est.' : 'Actual'} Expenses</span><span class="kpi-icon"><i data-lucide="receipt" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(stageExpTotal)}" data-prefix="LKR ">LKR ${Math.round(stageExpTotal).toLocaleString()}</div><div class="kpi-sub">${stageExpenses.length} expense items</div></div>
        <div class="card card-hero card-interactive kpi-stagger" style="animation-delay:120ms;"><div class="kpi-head"><span class="kpi-label">Total Landed (${stage})</span><span class="kpi-icon"><i data-lucide="calculator" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${Math.round(stageSupTotal + stageDelTotal + stageExpTotal)}" data-prefix="LKR ">LKR ${Math.round(stageSupTotal + stageDelTotal + stageExpTotal).toLocaleString()}</div><div class="kpi-sub">${isLocked ? 'Approved &amp; Locked' : 'Pending Approval'}</div></div>
      </div>

      <div id="lc-banner"></div>
      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${tab === k ? 'active' : ''}" data-lctab="${k}">${l}</button>`).join('')}
      </div>
      ${body}`;

    if ($('lc-sim-btn')) {
      $('lc-sim-btn').onclick = () => {
        openSideDrawer('Import Deal Calculator', 'Quick pre-order landed cost & margin simulator', `
          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-section">
              <div class="form-section-title">1. Supplier Quote</div>
              <div class="grid grid-2">
                <div class="field"><label>Unit Price (Foreign)</label><input id="sim-up" type="number" step="0.01" value="18.50" /></div>
                <div class="field"><label>Quantity (Pieces)</label><input id="sim-qty" type="number" step="1" value="500" /></div>
                <div class="field"><label>Currency</label><select id="sim-curr"><option value="CNY">CNY</option><option value="USD">USD</option></select></div>
                <div class="field"><label>Exchange Rate (to LKR)</label><input id="sim-rate" type="number" step="0.1" value="42.5" /></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">2. Freight, Duty &amp; Target Margin</div>
              <div class="grid grid-2">
                <div class="field"><label>Freight &amp; Clearing (LKR)</label><input id="sim-fr" type="number" step="100" value="95000" /></div>
                <div class="field"><label>Customs Duty (%)</label><input id="sim-duty" type="number" step="0.5" value="15" /></div>
                <div class="field" style="grid-column:1/-1;"><label>Target Profit Margin (%)</label><input id="sim-mgn" type="number" step="1" value="28" /></div>
              </div>
            </div>
            <div class="card card-hero" style="padding:16px;">
              <div class="kpi-label">Simulated Landed Cost / Piece</div>
              <div id="sim-res-unit" class="kpi-value" style="font-size:26px;">LKR 0.00</div>
              <div id="sim-res-sell" class="kpi-sub">Recommended Selling Price: LKR 0.00</div>
            </div>
          </div>
        `);
        const recalc = () => {
          const up = Number($('sim-up').value) || 0;
          const qty = Math.max(1, Number($('sim-qty').value) || 1);
          const rate = Number($('sim-rate').value) || 1;
          const fr = Number($('sim-fr').value) || 0;
          const duty = Number($('sim-duty').value) || 0;
          const mgn = Math.min(95, Number($('sim-mgn').value) || 0);
          const baseLkr = up * qty * rate;
          const totalLanded = baseLkr + (baseLkr * duty / 100) + fr;
          const unitCost = totalLanded / qty;
          const sellPrice = unitCost / (1 - mgn / 100);
          $('sim-res-unit').textContent = `LKR ${unitCost.toFixed(2)}`;
          $('sim-res-sell').textContent = `Total: LKR ${Math.round(totalLanded).toLocaleString()} • Rec. Sell (${mgn}% margin): LKR ${sellPrice.toFixed(2)}`;
        };
        ['sim-up', 'sim-qty', 'sim-rate', 'sim-fr', 'sim-duty', 'sim-mgn'].forEach((id) => { $(id).oninput = recalc; });
        $('sim-curr').onchange = async () => { $('sim-rate').value = await getLatestRate($('sim-curr').value); recalc(); };
        recalc();
      };
    }

    $('lc-shp-sel').onchange = () => { state.lcShipmentId = $('lc-shp-sel').value; renderLandedCost(); };
    $('lc-stage-sel').onchange = () => { state.lcStage = $('lc-stage-sel').value; renderLandedCost(); };
    document.querySelectorAll('[data-lctab]').forEach((b) => {
      b.onclick = () => { state.lcTab = b.getAttribute('data-lctab'); renderLandedCost(); };
    });

    // Tab 1 handlers
    if ($('lc-import-po')) {
      $('lc-import-po').onclick = async () => {
        const toInsert = [];
        linkedPos.forEach((po) => {
          (po.items || []).forEach((it) => {
            toInsert.push({
              shipment_id: shipmentId,
              purchase_order_id: po.id,
              supplier_id: po.supplier_id,
              product_name: it.product_name,
              sku: it.sku || null,
              carton_qty: 1,
              units_per_carton: Number(it.quantity),
              total_pieces: Number(it.quantity),
              cbm: 0,
              weight_kg: 0,
              purchase_unit_price_foreign: Number(it.unit_price),
              purchase_currency: po.currency,
              purchase_exchange_rate: Number(po.exchange_rate),
            });
          });
        });
        if (toInsert.length === 0) return showBanner('lc-banner', 'info', 'Linked POs have no items.');
        const { error } = await sb.from('shipment_items').insert(toInsert);
        if (error) return showBanner('lc-banner', 'error', error.message);
        await renderLandedCost();
        showBanner('lc-banner', 'success', `Imported ${toInsert.length} items from linked POs.`);
      };
    }

    if ($('lc-item-form')) {
      const autoCbm = () => {
        const l = Number($('si-l').value) || 0;
        const w = Number($('si-w').value) || 0;
        const h = Number($('si-h').value) || 0;
        const ctn = Number($('si-ctn').value) || 0;
        if (l > 0 && w > 0 && h > 0 && ctn > 0) {
          $('si-cbm').value = ((l * w * h) / 1000000 * ctn).toFixed(6);
        }
      };
      ['si-l', 'si-w', 'si-h', 'si-ctn'].forEach((id) => { $(id).oninput = autoCbm; });
      $('si-curr').onchange = async () => { $('si-rate').value = await getLatestRate($('si-curr').value); };

      $('lc-item-form').onsubmit = async (e) => {
        e.preventDefault();
        const ctn = Number($('si-ctn').value) || 0;
        const upc = Number($('si-upc').value) || 1;
        const { error } = await sb.from('shipment_items').insert({
          shipment_id: shipmentId,
          product_name: $('si-name').value.trim(),
          sku: $('si-sku').value.trim() || null,
          carton_qty: ctn,
          units_per_carton: upc,
          total_pieces: ctn * upc,
          length_cm: $('si-l').value ? Number($('si-l').value) : null,
          width_cm: $('si-w').value ? Number($('si-w').value) : null,
          height_cm: $('si-h').value ? Number($('si-h').value) : null,
          cbm: Number($('si-cbm').value) || 0,
          weight_kg: Number($('si-kg').value) || 0,
          purchase_unit_price_foreign: Number($('si-price').value) || 0,
          purchase_currency: $('si-curr').value,
          purchase_exchange_rate: Number($('si-rate').value) || 1,
        });
        if (error) return showBanner('lc-banner', 'error', error.message);
        await renderLandedCost();
      };
    }

    document.querySelectorAll('.si-del').forEach((b) => {
      b.onclick = async () => {
        await sb.from('shipment_items').delete().eq('id', b.getAttribute('data-id'));
        await renderLandedCost();
      };
    });

    // Tab 2 handlers
    if ($('lc-exp-form')) {
      $('ex-cat').onchange = () => {
        const opt = $('ex-cat').selectedOptions[0];
        if (opt) $('ex-name').value = opt.getAttribute('data-name') || '';
      };
      $('ex-alloc').onchange = () => {
        $('ex-manual-wrap').classList.toggle('hidden', $('ex-alloc').value !== 'manual');
      };
      $('ex-curr').onchange = async () => { $('ex-rate').value = await getLatestRate($('ex-curr').value); };

      $('lc-exp-form').onsubmit = async (e) => {
        e.preventDefault();
        const allocMethod = $('ex-alloc').value;
        const amt = Number($('ex-amt').value) || 0;
        const rate = Number($('ex-rate').value) || 1;
        const totalLkr = Math.round(amt * rate * 100) / 100;

        let manualRows = [];
        if (allocMethod === 'manual') {
          let sum = 0;
          document.querySelectorAll('.ex-man-inp').forEach((inp) => {
            const v = Number(inp.value) || 0;
            sum += v;
            manualRows.push({ shipment_item_id: inp.getAttribute('data-item-id'), allocated_lkr: v });
          });
          if (Math.abs(sum - totalLkr) > 0.05) {
            return showBanner('lc-banner', 'error', `Manual allocations (${sum.toFixed(2)}) must equal LKR ${totalLkr.toFixed(2)}.`);
          }
        }

        const { data: exp, error } = await sb.from('import_expenses').insert({
          shipment_id: shipmentId,
          expense_category_id: $('ex-cat').value || null,
          expense_name: $('ex-name').value.trim(),
          cost_stage: stage,
          allocation_method: allocMethod,
          currency: $('ex-curr').value,
          amount_foreign: amt,
          exchange_rate: rate,
          expense_date: $('ex-date').value,
          reference_no: $('ex-ref').value.trim() || null,
          created_by: state.session.user.id,
        }).select().single();

        if (error) return showBanner('lc-banner', 'error', error.message);

        if (allocMethod === 'manual' && manualRows.length > 0) {
          await sb.from('import_expense_manual_allocations').insert(
            manualRows.map((r) => ({ ...r, import_expense_id: exp.id }))
          );
        }
        await renderLandedCost();
        showBanner('lc-banner', 'success', 'Import expense saved.');
      };
    }

    document.querySelectorAll('.ex-del').forEach((b) => {
      b.onclick = async () => {
        await sb.from('import_expenses').delete().eq('id', b.getAttribute('data-id'));
        await renderLandedCost();
      };
    });

    // Tab 3 handlers: Calculation Engine
    if ($('lc-run-btn')) {
      $('lc-run-btn').onclick = async () => {
        if (items.length === 0) return showBanner('lc-banner', 'error', 'Add shipment items first.');

        const expIds = stageExpenses.map((e) => e.id);
        let manualAllocs = [];
        if (expIds.length > 0) {
          const { data: ma } = await sb.from('import_expense_manual_allocations').select('*').in('import_expense_id', expIds);
          manualAllocs = ma || [];
        }

        const totalDeliveryLkr = deliveryCharges.reduce((s, d) => s + Number(d.amount_lkr || 0), 0);
        const deliveryAllocMap = allocateAmount(totalDeliveryLkr, items, 'value', {});

        const itemBreakdowns = {};
        const itemExpTotals = {};
        items.forEach((it) => { itemBreakdowns[it.id] = []; itemExpTotals[it.id] = 0; });

        stageExpenses.forEach((ex) => {
          const mMap = {};
          manualAllocs.filter((m) => m.import_expense_id === ex.id).forEach((m) => {
            mMap[m.shipment_item_id] = Number(m.allocated_lkr);
          });
          const alloc = allocateAmount(Number(ex.amount_lkr), items, ex.allocation_method, mMap);
          items.forEach((it) => {
            const amt = alloc[it.id] || 0;
            itemExpTotals[it.id] += amt;
            itemBreakdowns[it.id].push({
              expense_name: ex.expense_name,
              method: ex.allocation_method,
              allocated_lkr: amt,
            });
          });
        });

        let totalSupLkr = 0;
        let totalExpLkr = 0;
        const resultRows = items.map((it) => {
          const supLkr = Math.round(Number(it.total_pieces) * Number(it.purchase_unit_price_foreign) * Number(it.purchase_exchange_rate) * 100) / 100;
          const delLkr = deliveryAllocMap[it.id] || 0;
          const expLkr = Math.round(itemExpTotals[it.id] * 100) / 100;
          const totLkr = Math.round((supLkr + delLkr + expLkr) * 100) / 100;
          totalSupLkr += supLkr;
          totalExpLkr += expLkr;

          return {
            shipment_id: shipmentId,
            shipment_item_id: it.id,
            cost_stage: stage,
            product_name: it.product_name,
            sku: it.sku,
            carton_qty: it.carton_qty,
            total_pieces: it.total_pieces,
            supplier_cost_lkr: supLkr,
            allocated_delivery_lkr: delLkr,
            allocated_expenses_lkr: expLkr,
            total_landed_cost_lkr: totLkr,
            landed_cost_per_carton_lkr: Number(it.carton_qty) > 0 ? Math.round((totLkr / Number(it.carton_qty)) * 10000) / 10000 : 0,
            landed_cost_per_piece_lkr: Number(it.total_pieces) > 0 ? Math.round((totLkr / Number(it.total_pieces)) * 10000) / 10000 : 0,
            breakdown: itemBreakdowns[it.id],
          };
        });

        const { data: runData, error: runErr } = await sb.from('landed_cost_runs').upsert({
          shipment_id: shipmentId,
          cost_stage: stage,
          total_supplier_lkr: Math.round(totalSupLkr * 100) / 100,
          total_delivery_lkr: Math.round(totalDeliveryLkr * 100) / 100,
          total_import_expenses_lkr: Math.round(totalExpLkr * 100) / 100,
          total_landed_cost_lkr: Math.round((totalSupLkr + totalDeliveryLkr + totalExpLkr) * 100) / 100,
          calculated_by: state.session.user.id,
        }, { onConflict: 'shipment_id,cost_stage' }).select().single();

        if (runErr) return showBanner('lc-banner', 'error', runErr.message);

        await sb.from('landed_cost_item_results').delete().eq('run_id', runData.id);
        const { error: resErr } = await sb.from('landed_cost_item_results').insert(
          resultRows.map((r) => ({ ...r, run_id: runData.id }))
        );
        if (resErr) return showBanner('lc-banner', 'error', resErr.message);

        await renderLandedCost();
        showBanner('lc-banner', 'success', `${stage.toUpperCase()} landed cost calculated.`);
      };
    }

    if ($('lc-approve-btn') && currentRun) {
      $('lc-approve-btn').onclick = async () => {
        const { error: appErr } = await sb.from('landed_cost_runs').update({
          is_approved: true,
          approved_by: state.session.user.id,
          approved_at: new Date().toISOString(),
        }).eq('id', currentRun.id);
        if (appErr) return showBanner('lc-banner', 'error', appErr.message);

        const batchRows = stageResults.map((r, idx) => ({
          batch_code: `BATCH-${currentShipment.shipment_number}-${String(idx + 1).padStart(2, '0')}`,
          shipment_id: shipmentId,
          shipment_item_id: r.shipment_item_id,
          product_name: r.product_name,
          sku: r.sku,
          cost_stage: stage,
          total_pieces: r.total_pieces,
          total_landed_cost_lkr: r.total_landed_cost_lkr,
          unit_landed_cost_lkr: r.landed_cost_per_piece_lkr,
        }));

        if (batchRows.length > 0) {
          const { error: bErr } = await sb.from('cost_batches').upsert(batchRows, { onConflict: 'shipment_item_id' });
          if (bErr) return showBanner('lc-banner', 'error', bErr.message);
        }

        await sb.rpc('log_audit_event', {
          p_module: 'landed_cost',
          p_action: 'approve',
          p_record_id: currentRun.id,
          p_record_label: `${currentShipment.shipment_number} (${stage})`,
        });

        await renderLandedCost();
        showBanner('lc-banner', 'success', 'Landed cost approved and batch costs saved.');
      };
    }

    if ($('lc-print-pdf') && currentRun) {
      $('lc-print-pdf').onclick = () => {
        openPrintPreview(
          `Landed Costing Sheet (${stage.toUpperCase()})`,
          `Shipment: ${currentShipment.shipment_number} • ${isLocked ? 'APPROVED' : 'DRAFT'}`,
          `
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px;">
              <div><strong>Supplier Value:</strong><br/>LKR ${Number(currentRun.total_supplier_lkr).toLocaleString()}</div>
              <div><strong>Delivery Charges:</strong><br/>LKR ${Number(currentRun.total_delivery_lkr).toLocaleString()}</div>
              <div><strong>Import Expenses:</strong><br/>LKR ${Number(currentRun.total_import_expenses_lkr).toLocaleString()}</div>
              <div><strong>Total Landed:</strong><br/>LKR ${Number(currentRun.total_landed_cost_lkr).toLocaleString()}</div>
            </div>
            <table>
              <thead><tr><th>Product</th><th class="num">Pieces</th><th class="num">Supplier (LKR)</th><th class="num">Del + Exp (LKR)</th><th class="num">Total Landed</th><th class="num">Cost / Carton</th><th class="num">Cost / Piece</th></tr></thead>
              <tbody>${stageResults.map((r) => `<tr><td>${esc(r.product_name)}</td><td class="num">${Number(r.total_pieces)}</td><td class="num">${Number(r.supplier_cost_lkr).toLocaleString()}</td><td class="num">${(Number(r.allocated_delivery_lkr) + Number(r.allocated_expenses_lkr)).toLocaleString()}</td><td class="num">${Number(r.total_landed_cost_lkr).toLocaleString()}</td><td class="num">${Number(r.landed_cost_per_carton_lkr).toFixed(2)}</td><td class="num">${Number(r.landed_cost_per_piece_lkr).toFixed(2)}</td></tr>`).join('')}</tbody>
            </table>
          `
        );
      };
    }

    animateCountUps();
    refreshIcons();
  }

  registerRoute('landed_cost', renderLandedCost);
})();
