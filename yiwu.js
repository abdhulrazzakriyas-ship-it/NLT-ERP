(function () {
  if (!window.NLT) return;
  const {
    sb, state, can, esc, showBanner, $, registerRoute,
    openSideDrawer, closeSideDrawer, openPrintPreview, confirmDelete, actionButtons, fetchAll,
    animateCountUps, refreshIcons, emptyState, renderViewModeBar, applyGlobalViewMode,
  } = window.NLT;

  const YIWU_CATEGORIES = [
    'Pens & Ink',
    'Paper Products',
    'New Year Pictures',
    'Calendars',
    'Office & Stationery',
    'Other',
  ];

  const YIWU_FLOORS = [
    ['-1F', '-1 Floor (B1)'],
    ['1F', '1st Floor (1F)'],
  ];

  async function getCnyRate() {
    const { data } = await sb
      .from('exchange_rates')
      .select('rate')
      .eq('from_currency', 'CNY')
      .eq('to_currency', 'LKR')
      .order('effective_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? Number(data.rate) : 42;
  }

  async function renderYiwu() {
    const [res, supRes, cnyRate] = await Promise.all([
      fetchAll('yiwu_district3_items', '*, supplier:suppliers(supplier_name)', 'created_at', false),
      fetchAll('suppliers', 'id, supplier_name', 'supplier_name', true),
      getCnyRate(),
    ]);

    if (res.error) {
      $('page-content').innerHTML = `
        <div class="page-header"><div><h1 style="margin:0;">Yiwu District 3 Sourcing</h1></div></div>
        <div class="banner error">
          <span>Database table <code>yiwu_district3_items</code> is not created yet. Run <strong>0009_yiwu_district3.sql</strong> in your Supabase SQL Editor, then refresh.</span>
        </div>`;
      return;
    }

    const items = res.data || [];
    const suppliers = supRes.data || [];
    const canCreate = can('purchases', 'create') || can('suppliers', 'create');
    const canEdit = can('purchases', 'edit') || can('suppliers', 'edit');
    const canDelete = can('purchases', 'delete') || can('suppliers', 'delete');

    const floorF = state.yiwuFloor || '';
    const catF = state.yiwuCat || '';
    const q = (state.yiwuSearch || '').trim().toLowerCase();

    const filtered = items.filter((it) => {
      if (floorF && it.floor !== floorF) return false;
      if (catF && it.category !== catF) return false;
      if (!q) return true;
      return (
        (it.product_name || '').toLowerCase().includes(q) ||
        (it.shop_name || '').toLowerCase().includes(q) ||
        (it.booth_number || '').toLowerCase().includes(q) ||
        (it.category || '').toLowerCase().includes(q)
      );
    });

    const b1Count = items.filter((i) => i.floor === '-1F').length;
    const f1Count = items.filter((i) => i.floor === '1F').length;
    const uniqueShops = new Set(items.map((i) => `${i.floor}|${i.booth_number || i.shop_name}`)).size;
    const vm = state.globalViewMode === 'cards' ? 'cards' : 'table';
    const pageSize = 50;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    let page = state.yiwuPage || 1;
    if (page > totalPages) page = totalPages;
    state.yiwuPage = page;
    const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Yiwu Market — District 3 Sourcing</h1>
          <p>Compressed catalog for District 3 (-1F &amp; 1F): Pens, Ink, Paper, New Year Pictures, Calendars &amp; Stationery.</p>
        </div>
        <div class="page-actions">
          <a class="btn" href="https://www.yiwugo.com/" target="_blank" rel="noopener"><i data-lucide="external-link" class="icon-xs"></i> Open Yiwugo.com</a>
          <button type="button" id="yw-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
          ${canCreate ? `<button type="button" id="yw-import-btn" class="btn"><i data-lucide="upload" class="icon-xs"></i> Bulk Paste</button>` : ''}
          ${canCreate ? `<button type="button" id="yw-add-btn" class="btn btn-primary"><i data-lucide="plus" class="icon-xs"></i> Add Item / Booth</button>` : ''}
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:18px;">
        <div class="card card-interactive kpi-stagger"><div class="kpi-head"><span class="kpi-label">Saved Items</span><span class="kpi-icon"><i data-lucide="package" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${items.length}">${items.length}</div><div class="kpi-sub">District 3 catalog</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:40ms;"><div class="kpi-head"><span class="kpi-label">-1 Floor (B1)</span><span class="kpi-icon"><i data-lucide="layers" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${b1Count}">${b1Count}</div><div class="kpi-sub">Lower level booths</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:80ms;"><div class="kpi-head"><span class="kpi-label">1st Floor (1F)</span><span class="kpi-icon"><i data-lucide="layers" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${f1Count}">${f1Count}</div><div class="kpi-sub">Ground / 1st floor</div></div>
        <div class="card card-interactive kpi-stagger" style="animation-delay:120ms;"><div class="kpi-head"><span class="kpi-label">District 3 Booths</span><span class="kpi-icon"><i data-lucide="store" class="icon-xs"></i></span></div><div class="kpi-value" data-countup="${uniqueShops}">${uniqueShops}</div><div class="kpi-sub">CNY Rate: LKR ${cnyRate.toFixed(2)}</div></div>
      </div>

      <div id="yw-banner"></div>

      <div class="card">
        <div class="filter-bar">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <h3 style="margin:0;">District 3 Catalog (${filtered.length})</h3>
            ${renderViewModeBar(vm, 'yw')}
          </div>
          <div class="filter-group">
            <input id="yw-search" placeholder="Search product, shop, booth #..." value="${esc(state.yiwuSearch || '')}" style="width:200px;" />
            <select id="yw-floor-f" style="width:140px;">
              <option value="">All Floors</option>
              ${YIWU_FLOORS.map(([k, l]) => `<option value="${k}" ${floorF === k ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
            <select id="yw-cat-f" style="width:170px;">
              <option value="">All Categories</option>
              ${YIWU_CATEGORIES.map((c) => `<option value="${esc(c)}" ${catF === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${filtered.length === 0 ? emptyState('store', 'No District 3 items yet', 'Click "+ Add Item / Booth" to save your -1F & 1F stationery, pen, ink, paper, calendar & New Year picture suppliers.') : `${vm === 'cards' ? `
        <div class="cards-grid">
          ${paged.map((it) => {
            const estLkr = Number(it.unit_price_cny || 0) * cnyRate;
            const ywLink = it.yiwugo_url || `https://www.yiwugo.com/search/s.html?q=${encodeURIComponent(it.product_name)}`;
            return `
              <div class="card card-interactive clickable-row yw-row" data-id="${it.id}" style="padding:14px;">
                <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;margin-bottom:6px;">
                  <div><span class="phase-tag">${esc(it.floor)}</span> <strong class="mono">${esc(it.booth_number || '—')}</strong></div>
                  <span class="phase-tag">${esc(it.category)}</span>
                </div>
                <div style="font-weight:700;font-size:14px;margin-bottom:3px;">${esc(it.shop_name)}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(it.product_name)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;" onclick="event.stopPropagation()">
                  <strong class="num">¥ ${Number(it.unit_price_cny).toFixed(2)} <span style="font-size:11px;color:var(--text-muted);">(LKR ${estLkr.toFixed(0)})</span></strong>
                  ${actionButtons({ id: it.id, viewCls: 'yw-view', editCls: 'yw-edit', pdfCls: 'yw-pdf', delCls: 'yw-del', showEdit: canEdit, showDel: canDelete, extra: `<a class="btn-xs" href="${esc(ywLink)}" target="_blank" rel="noopener">Yiwugo ↗</a>` })}
                </div>
              </div>`;
          }).join('')}
        </div>` : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Floor / Booth</th><th>Shop &amp; Contact</th><th>Product &amp; Category</th><th>CNY Price</th><th>Est. LKR</th><th>Packing / CBM</th><th>Actions</th></tr></thead>
            <tbody>
              ${paged.map((it) => {
                const estLkr = Number(it.unit_price_cny || 0) * cnyRate;
                const ywLink = it.yiwugo_url || `https://www.yiwugo.com/search/s.html?q=${encodeURIComponent(it.product_name)}`;
                return `
                  <tr class="clickable-row yw-row" data-id="${it.id}">
                    <td>
                      <span class="phase-tag">${esc(it.floor)}</span>
                      <strong class="mono" style="margin-left:4px;">${esc(it.booth_number || '—')}</strong>
                    </td>
                    <td>
                      <strong>${esc(it.shop_name)}</strong>
                      <div style="font-size:11.5px;color:var(--text-muted);">${esc(it.wechat_or_whatsapp || '—')}</div>
                    </td>
                    <td>
                      <strong>${esc(it.product_name)}</strong>
                      <div style="font-size:11.5px;color:var(--text-muted);">${esc(it.category)}</div>
                    </td>
                    <td class="num"><strong>¥ ${Number(it.unit_price_cny).toFixed(2)}</strong></td>
                    <td class="num">LKR ${estLkr.toFixed(2)}</td>
                    <td class="num">${Number(it.pcs_per_carton)} pcs/ctn • ${Number(it.carton_cbm).toFixed(3)} m³</td>
                    <td style="white-space:nowrap;" onclick="event.stopPropagation()">
                      ${actionButtons({
                        id: it.id,
                        viewCls: 'yw-view',
                        editCls: 'yw-edit',
                        pdfCls: 'yw-pdf',
                        delCls: 'yw-del',
                        showEdit: canEdit,
                        showDel: canDelete,
                        extra: `<a class="btn-xs" href="${esc(ywLink)}" target="_blank" rel="noopener" title="Open on Yiwugo.com">Yiwugo ↗</a>`,
                      })}
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`}
        ${totalPages > 1 ? `
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;font-size:12.5px;color:var(--text-muted);">
          <span>Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filtered.length)} of ${filtered.length} (Page ${page} of ${totalPages})</span>
          <div style="display:flex;gap:6px;">
            <button type="button" id="yw-prev" class="btn" style="padding:5px 10px;font-size:12px;" ${page <= 1 ? 'disabled' : ''}>Previous</button>
            <button type="button" id="yw-next" class="btn" style="padding:5px 10px;font-size:12px;" ${page >= totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>` : ''}`}
      </div>`;

    document.querySelectorAll('[data-vm-yw]').forEach((b) => {
      b.onclick = () => { applyGlobalViewMode(b.getAttribute('data-vm-yw')); renderYiwu(); };
    });
    if ($('yw-search')) $('yw-search').oninput = (e) => { state.yiwuSearch = e.target.value; state.yiwuPage = 1; renderYiwu(); };
    if ($('yw-floor-f')) $('yw-floor-f').onchange = (e) => { state.yiwuFloor = e.target.value; state.yiwuPage = 1; renderYiwu(); };
    if ($('yw-cat-f')) $('yw-cat-f').onchange = (e) => { state.yiwuCat = e.target.value; state.yiwuPage = 1; renderYiwu(); };
    if ($('yw-prev')) $('yw-prev').onclick = () => { state.yiwuPage = Math.max(1, (state.yiwuPage || 1) - 1); renderYiwu(); };
    if ($('yw-next')) $('yw-next').onclick = () => { state.yiwuPage = (state.yiwuPage || 1) + 1; renderYiwu(); };

    const openYiwuDetail = (it) => {
      const estLkr = Number(it.unit_price_cny || 0) * cnyRate;
      const ywLink = it.yiwugo_url || `https://www.yiwugo.com/search/s.html?q=${encodeURIComponent(it.product_name)}`;
      openSideDrawer(it.product_name, `District 3 (${it.floor}) • Booth ${it.booth_number || '—'}`, `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-primary" href="${esc(ywLink)}" target="_blank" rel="noopener"><i data-lucide="external-link" class="icon-xs"></i> Open on Yiwugo.com</a>
            ${canEdit ? `<button type="button" id="drw-yw-edit" class="btn"><i data-lucide="pencil" class="icon-xs"></i> Edit</button>` : ''}
            <button type="button" id="drw-yw-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> PDF</button>
            ${canDelete ? `<button type="button" id="drw-yw-del" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>` : ''}
          </div>
          <div class="grid grid-2">
            <div class="card" style="padding:12px;"><div class="kpi-label">Unit Price (CNY)</div><div class="kpi-value" style="font-size:20px;">¥ ${Number(it.unit_price_cny).toFixed(2)}</div></div>
            <div class="card" style="padding:12px;"><div class="kpi-label">Est. Base LKR (@ ${cnyRate})</div><div class="kpi-value" style="font-size:20px;">LKR ${estLkr.toFixed(2)}</div></div>
          </div>
          <div class="grid grid-2" style="font-size:13px;">
            <div><span class="kpi-label">Shop Name</span><div>${esc(it.shop_name)}</div></div>
            <div><span class="kpi-label">Category</span><div>${esc(it.category)}</div></div>
            <div><span class="kpi-label">WeChat / WhatsApp</span><div>${esc(it.wechat_or_whatsapp || '—')}</div></div>
            <div><span class="kpi-label">MOQ</span><div>${Number(it.moq)} pcs</div></div>
            <div><span class="kpi-label">Pcs / Carton</span><div>${Number(it.pcs_per_carton)}</div></div>
            <div><span class="kpi-label">Carton CBM / KG</span><div>${Number(it.carton_cbm).toFixed(3)} m³ • ${Number(it.carton_weight_kg).toFixed(1)} KG</div></div>
          </div>
          ${it.notes ? `<div><span class="kpi-label">Notes</span><div style="font-size:13px;margin-top:4px;">${esc(it.notes)}</div></div>` : ''}
          <button type="button" id="drw-yw-to-quote" class="btn"><i data-lucide="file-spreadsheet" class="icon-xs"></i> Copy to Supplier Quotation</button>
        </div>
      `);
      if ($('drw-yw-edit')) $('drw-yw-edit').onclick = () => { closeSideDrawer(); openYiwuForm(it); };
      if ($('drw-yw-pdf')) $('drw-yw-pdf').onclick = () => printYiwuItem(it);
      if ($('drw-yw-del')) $('drw-yw-del').onclick = () => deleteYiwuItem(it);
      if ($('drw-yw-to-quote')) {
        $('drw-yw-to-quote').onclick = async () => {
          let supId = it.supplier_id;
          if (!supId) {
            const { data: sup } = await sb.from('suppliers').insert({
              supplier_name: `${it.shop_name} (Yiwu D3 ${it.floor})`,
              whatsapp_number: it.wechat_or_whatsapp || null,
              country: 'China',
              default_currency: 'CNY',
              notes: `District 3 ${it.floor}, Booth ${it.booth_number || ''}`,
              created_by: state.session.user.id,
            }).select().single();
            if (sup) {
              supId = sup.id;
              await sb.from('yiwu_district3_items').update({ supplier_id: supId }).eq('id', it.id);
            }
          }
          if (supId) {
            await sb.from('supplier_quotations').insert({
              supplier_id: supId,
              product_name: it.product_name,
              product_spec: `${it.category} • Booth ${it.booth_number || 'D3'}`,
              quantity: Number(it.moq) || 1,
              unit_price: Number(it.unit_price_cny) || 0,
              currency: 'CNY',
              exchange_rate: cnyRate,
              moq: Number(it.moq) || 1,
              created_by: state.session.user.id,
            });
            closeSideDrawer();
            showBanner('yw-banner', 'success', `"${it.product_name}" copied to Suppliers & Quotations!`);
          }
        };
      }
    };

    const printYiwuItem = (it) => {
      openPrintPreview(`Yiwu District 3 Sourcing Sheet`, `${it.floor} • Booth ${it.booth_number || '—'}`, `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
          <div><strong>Shop Name:</strong> ${esc(it.shop_name)}</div>
          <div><strong>WeChat / WA:</strong> ${esc(it.wechat_or_whatsapp || '—')}</div>
          <div><strong>Product:</strong> ${esc(it.product_name)}</div>
          <div><strong>Category:</strong> ${esc(it.category)}</div>
          <div><strong>Unit Price:</strong> ¥ ${Number(it.unit_price_cny).toFixed(2)} (Est. LKR ${(Number(it.unit_price_cny) * cnyRate).toFixed(2)})</div>
          <div><strong>Packing:</strong> ${Number(it.pcs_per_carton)} pcs/ctn • ${Number(it.carton_cbm).toFixed(3)} CBM • ${Number(it.carton_weight_kg).toFixed(1)} KG</div>
        </div>
        <div><strong>Yiwugo URL:</strong> ${esc(it.yiwugo_url || '—')}</div>
        <div><strong>Notes:</strong> ${esc(it.notes || '—')}</div>
      `);
    };

    const deleteYiwuItem = (it) => {
      confirmDelete(`Yiwu item "${it.product_name}"`, async () => {
        const { error } = await sb.from('yiwu_district3_items').delete().eq('id', it.id);
        if (error) return showBanner('yw-banner', 'error', error.message);
        closeSideDrawer();
        await renderYiwu();
        showBanner('yw-banner', 'success', 'Item deleted.');
      });
    };

    const openYiwuForm = (existing = null) => {
      openSideDrawer(existing ? `Edit District 3 Item` : 'Add District 3 Item / Booth', 'Yiwu International Trade City — District 3 (-1F & 1F)', `
        <form id="yw-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="grid grid-2">
            <div class="field"><label>Floor *</label>
              <select id="yw-floor" required>
                ${YIWU_FLOORS.map(([k, l]) => `<option value="${k}" ${existing?.floor === k ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Booth Number</label><input id="yw-booth" class="mono" value="${esc(existing?.booth_number || '')}" placeholder="e.g. D3-1F-21456" /></div>
            <div class="field" style="grid-column:1/-1;"><label>Shop / Supplier Name *</label><input id="yw-shop" required value="${esc(existing?.shop_name || '')}" placeholder="Yiwu Minghao Stationery Co." /></div>
            <div class="field"><label>WeChat / WhatsApp</label><input id="yw-wa" value="${esc(existing?.wechat_or_whatsapp || '')}" placeholder="+86..." /></div>
            <div class="field"><label>Category *</label>
              <select id="yw-cat" required>
                ${YIWU_CATEGORIES.map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="grid-column:1/-1;"><label>Product Name *</label><input id="yw-prod" required value="${esc(existing?.product_name || '')}" placeholder="A4 80gsm Copy Paper / Gel Pen 0.5mm / 2027 Wall Calendar" /></div>
            <div class="field" style="grid-column:1/-1;"><label>Yiwugo.com Link (Optional)</label><input id="yw-url" value="${esc(existing?.yiwugo_url || '')}" placeholder="https://www.yiwugo.com/product/detail/..." /></div>
            <div class="field"><label>Unit Price (CNY) *</label><input id="yw-cny" type="number" step="0.0001" required value="${existing ? Number(existing.unit_price_cny) : ''}" /></div>
            <div class="field"><label>MOQ (pcs)</label><input id="yw-moq" type="number" step="1" value="${existing ? Number(existing.moq) : 100}" /></div>
            <div class="field"><label>Pcs per Carton</label><input id="yw-ppc" type="number" step="1" value="${existing ? Number(existing.pcs_per_carton) : 1}" /></div>
            <div class="field"><label>Carton CBM (m³)</label><input id="yw-cbm" type="number" step="0.0001" value="${existing ? Number(existing.carton_cbm) : 0}" /></div>
            <div class="field"><label>Carton Weight (KG)</label><input id="yw-kg" type="number" step="0.01" value="${existing ? Number(existing.carton_weight_kg) : 0}" /></div>
            <div class="field"><label>Link ERP Supplier</label>
              <select id="yw-sup"><option value="">Auto / None</option>${suppliers.map((s) => `<option value="${s.id}" ${existing?.supplier_id === s.id ? 'selected' : ''}>${esc(s.supplier_name)}</option>`).join('')}</select>
            </div>
            <div class="field" style="grid-column:1/-1;"><label>Notes</label><input id="yw-notes" value="${esc(existing?.notes || '')}" /></div>
          </div>
          <button type="submit" class="btn btn-primary" style="padding:12px;">${existing ? 'Update Item' : 'Save District 3 Item'}</button>
        </form>
      `);
      $('yw-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          floor: $('yw-floor').value,
          booth_number: $('yw-booth').value.trim() || null,
          shop_name: $('yw-shop').value.trim(),
          wechat_or_whatsapp: $('yw-wa').value.trim() || null,
          category: $('yw-cat').value,
          product_name: $('yw-prod').value.trim(),
          yiwugo_url: $('yw-url').value.trim() || null,
          unit_price_cny: Number($('yw-cny').value) || 0,
          moq: Number($('yw-moq').value) || 1,
          pcs_per_carton: Number($('yw-ppc').value) || 1,
          carton_cbm: Number($('yw-cbm').value) || 0,
          carton_weight_kg: Number($('yw-kg').value) || 0,
          supplier_id: $('yw-sup').value || null,
          notes: $('yw-notes').value.trim() || null,
        };
        const r = existing
          ? await sb.from('yiwu_district3_items').update(payload).eq('id', existing.id)
          : await sb.from('yiwu_district3_items').insert({ ...payload, created_by: state.session.user.id });
        if (r.error) return showBanner('yw-banner', 'error', r.error.message);
        closeSideDrawer();
        await renderYiwu();
        showBanner('yw-banner', 'success', `District 3 item ${existing ? 'updated' : 'saved'}.`);
      };
    };

    if ($('yw-add-btn')) $('yw-add-btn').onclick = () => openYiwuForm(null);

    if ($('yw-import-btn')) {
      $('yw-import-btn').onclick = () => {
        openSideDrawer('Bulk Paste Yiwu District 3 Items', 'Paste CSV lines: Floor, Booth, Shop, Category, Product, CNY, Pcs/Ctn, CBM', `
          <form id="yw-bulk-form" style="display:flex;flex-direction:column;gap:12px;">
            <p style="margin:0;font-size:12.5px;color:var(--text-muted);">One item per line, comma-separated:<br/><code>1F, D3-21456, Minghao Stationery, Pens & Ink, Gel Pen 0.5mm, 0.85, 1440, 0.045</code></p>
            <textarea id="yw-bulk-txt" rows="8" required placeholder="1F, D3-21456, Minghao Stationery, Pens & Ink, Gel Pen 0.5mm, 0.85, 1440, 0.045"></textarea>
            <button type="submit" class="btn btn-primary">Import All Lines</button>
          </form>
        `);
        $('yw-bulk-form').onsubmit = async (e) => {
          e.preventDefault();
          const lines = $('yw-bulk-txt').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          const rows = lines.map((line) => {
            const p = line.split(',').map((x) => x.trim());
            return {
              floor: p[0] === '-1F' ? '-1F' : '1F',
              booth_number: p[1] || null,
              shop_name: p[2] || 'Yiwu D3 Shop',
              category: p[3] || 'Office & Stationery',
              product_name: p[4] || 'Stationery Item',
              unit_price_cny: Number(p[5]) || 0,
              pcs_per_carton: Number(p[6]) || 1,
              carton_cbm: Number(p[7]) || 0,
              yiwugo_url: p[8] || null,
              created_by: state.session.user.id,
            };
          });
          const { error } = await sb.from('yiwu_district3_items').insert(rows);
          if (error) return showBanner('yw-banner', 'error', error.message);
          closeSideDrawer();
          await renderYiwu();
          showBanner('yw-banner', 'success', `Imported ${rows.length} District 3 items.`);
        };
      };
    }

    if ($('yw-print-pdf')) {
      $('yw-print-pdf').onclick = () => {
        openPrintPreview('Yiwu Market — District 3 Sourcing Catalog', `${filtered.length} items (-1F & 1F)`, `
          <table>
            <thead><tr><th>Floor</th><th>Booth</th><th>Shop</th><th>Category</th><th>Product</th><th class="num">CNY</th><th class="num">Est. LKR</th><th class="num">Pcs/Ctn</th></tr></thead>
            <tbody>${filtered.map((it) => `<tr><td>${esc(it.floor)}</td><td>${esc(it.booth_number || '—')}</td><td>${esc(it.shop_name)}</td><td>${esc(it.category)}</td><td>${esc(it.product_name)}</td><td class="num">¥ ${Number(it.unit_price_cny).toFixed(2)}</td><td class="num">${(Number(it.unit_price_cny) * cnyRate).toFixed(2)}</td><td class="num">${Number(it.pcs_per_carton)}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    document.querySelectorAll('.yw-row, .yw-view').forEach((el) => {
      el.onclick = () => {
        const it = items.find((x) => x.id === el.getAttribute('data-id'));
        if (it) openYiwuDetail(it);
      };
    });
    document.querySelectorAll('.yw-edit').forEach((b) => {
      b.onclick = () => {
        const it = items.find((x) => x.id === b.getAttribute('data-id'));
        if (it) openYiwuForm(it);
      };
    });
    document.querySelectorAll('.yw-pdf').forEach((b) => {
      b.onclick = () => {
        const it = items.find((x) => x.id === b.getAttribute('data-id'));
        if (it) printYiwuItem(it);
      };
    });
    document.querySelectorAll('.yw-del').forEach((b) => {
      b.onclick = () => {
        const it = items.find((x) => x.id === b.getAttribute('data-id'));
        if (it) deleteYiwuItem(it);
      };
    });

    animateCountUps();
    refreshIcons();
  }

  registerRoute('yiwu', renderYiwu);
})();
