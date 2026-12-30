(function () {
  if (!window.NLT) return;
  const { sb, state, can, esc, showBanner, $, registerRoute, openSideDrawer, openPrintPreview, confirmDelete, actionButtons, fetchAll, animateCountUps, refreshIcons } = window.NLT;

  const DOC_TYPES = [
    ['supplier_quotation', 'Supplier Quotation'],
    ['supplier_invoice', 'Supplier Invoice'],
    ['purchase_order', 'Purchase Order'],
    ['cargo_invoice', 'Cargo Invoice'],
    ['freight_bill', 'Freight Bill'],
    ['customs_document', 'Customs Document'],
    ['shipping_document', 'Shipping Document'],
    ['payment_receipt', 'Payment Receipt'],
    ['customer_invoice', 'Customer Invoice'],
    ['delivery_note', 'Delivery Note'],
    ['bank_statement', 'Bank Statement'],
    ['product_image', 'Product Image'],
    ['other', 'Other'],
  ];

  // ==========================================================================
  // 1. DOCUMENT MANAGEMENT & A4 STATEMENT / PDF GENERATOR
  // ==========================================================================
  async function renderDocuments() {
    const tab = state.docTab || 'vault';
    const [docRes, custRes, supRes] = await Promise.all([
      sb.from('documents').select('*').order('created_at', { ascending: false }).limit(100),
      fetchAll('customers', 'id, customer_name, address, phone', 'customer_name', true),
      fetchAll('suppliers', 'id, supplier_name, country, phone', 'supplier_name', true),
    ]);

    const docs = docRes.data || [];
    const customers = custRes.data || [];
    const suppliers = supRes.data || [];
    const canCreate = can('documents', 'create');
    const canDelete = can('documents', 'delete');

    const filterType = state.docFilter || '';
    const filteredDocs = filterType ? docs.filter((d) => d.document_type === filterType) : docs;

    let body = '';
    if (tab === 'vault') {
      body = `
        ${canCreate ? `
        <form id="doc-form" class="card" style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
          <h3 style="margin:0;">Upload Document to Supabase Storage</h3>
          <div class="grid grid-4">
            <div class="field"><label>Title *</label><input id="dc-title" required placeholder="Commercial Invoice #001" /></div>
            <div class="field"><label>Document Type</label>
              <select id="dc-type">${DOC_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Related Entity</label>
              <select id="dc-ent">
                <option value="general">General</option>
                <option value="supplier">Supplier</option>
                <option value="customer">Customer</option>
                <option value="purchase_order">Purchase Order</option>
                <option value="shipment">Shipment</option>
                <option value="invoice">Invoice</option>
                <option value="expense">Expense</option>
              </select>
            </div>
            <div class="field"><label>Reference Label</label><input id="dc-label" placeholder="PO-0001 / SHP-0001" /></div>
            <div class="field" style="grid-column:span 2;">
              <label>Select or Drag &amp; Drop File (PDF, Image, CSV, XLSX — max 10MB) *</label>
              <div id="dc-dropzone" class="dropzone">
                <div id="dc-drop-label" style="font-size:13px;color:var(--text-muted);">Drag &amp; drop a file here, or click to browse</div>
                <input id="dc-file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx" style="display:none;" />
              </div>
            </div>
            <div class="field" style="grid-column:span 2;"><label>Notes</label><input id="dc-notes" /></div>
          </div>
          <div style="display:flex;justify-content:flex-end;"><button type="submit" id="dc-upload-btn" class="btn btn-primary">Upload Document</button></div>
        </form>` : ''}

        <div class="card table-wrap">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap;">
            <h3 style="margin:0;">Document Archive (${filteredDocs.length})</h3>
            <select id="dc-filter" style="width:220px;">
              <option value="">All Document Types</option>
              ${DOC_TYPES.map(([k, l]) => `<option value="${k}" ${filterType === k ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
          <table>
            <thead><tr><th>Title</th><th>Type</th><th>Reference</th><th>File</th><th>Date</th><th>Actions</th></tr></thead>
            <tbody>
              ${filteredDocs.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No documents uploaded yet.</td></tr>` : filteredDocs.map((d) => `
                <tr>
                  <td><strong>${esc(d.title)}</strong></td>
                  <td><span class="phase-tag">${esc(d.document_type.replace(/_/g, ' '))}</span></td>
                  <td>${esc(d.entity_label || d.entity_type || '—')}</td>
                  <td style="font-size:12px;">${esc(d.file_name)}</td>
                  <td style="font-size:12px;">${esc(new Date(d.created_at).toLocaleDateString())}</td>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn dc-open" data-path="${esc(d.storage_path)}" style="padding:4px 8px;font-size:12px;">Download</button>
                    ${canDelete ? `<button type="button" class="btn btn-danger dc-del" data-id="${d.id}" data-path="${esc(d.storage_path)}" style="padding:4px 8px;font-size:12px;">✕</button>` : ''}
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else {
      body = `
        <div class="card" style="margin-bottom:14px;">
          <h3 style="margin:0 0 10px;">A4 Business Statement Generator</h3>
          <div class="grid grid-3" style="align-items:end;">
            <div class="field"><label>Customer Statement</label>
              <select id="st-cust"><option value="">Select customer...</option>${customers.map((c) => `<option value="${c.id}">${esc(c.customer_name)}</option>`).join('')}</select>
            </div>
            <button type="button" id="gen-cust-stmt" class="btn btn-primary">Generate Customer Statement</button>
            <div></div>
            <div class="field"><label>Supplier Statement</label>
              <select id="st-sup"><option value="">Select supplier...</option>${suppliers.map((s) => `<option value="${s.id}">${esc(s.supplier_name)}</option>`).join('')}</select>
            </div>
            <button type="button" id="gen-sup-stmt" class="btn btn-primary">Generate Supplier Statement</button>
          </div>
        </div>
        <div id="stmt-print-area" class="card hidden"></div>`;
    }

    $('page-content').innerHTML = `
      <div style="margin-bottom:16px;">
        <h1 style="margin:0;">Document Management</h1>
        <p style="margin:4px 0 0;font-size:13.5px;color:var(--text-muted);">Secure Supabase Storage vault and A4 printable business statements.</p>
      </div>
      <div id="doc-banner"></div>
      <div class="tabs">
        <button type="button" class="tab-btn ${tab === 'vault' ? 'active' : ''}" data-doctab="vault">Document Vault (${docs.length})</button>
        <button type="button" class="tab-btn ${tab === 'statements' ? 'active' : ''}" data-doctab="statements">A4 Statements</button>
      </div>
      ${body}`;

    document.querySelectorAll('[data-doctab]').forEach((b) => {
      b.onclick = () => { state.docTab = b.getAttribute('data-doctab'); renderDocuments(); };
    });

    if ($('dc-filter')) {
      $('dc-filter').onchange = () => { state.docFilter = $('dc-filter').value; renderDocuments(); };
    }

    if ($('doc-form')) {
      const dz = $('dc-dropzone');
      const fi = $('dc-file');
      if (dz && fi) {
        dz.onclick = () => fi.click();
        fi.onchange = () => {
          if (fi.files[0]) $('dc-drop-label').innerHTML = `<strong>${esc(fi.files[0].name)}</strong> (${Math.round(fi.files[0].size / 1024)} KB)`;
        };
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag-over'); };
        dz.ondragleave = () => dz.classList.remove('drag-over');
        dz.ondrop = (e) => {
          e.preventDefault();
          dz.classList.remove('drag-over');
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            fi.files = e.dataTransfer.files;
            $('dc-drop-label').innerHTML = `<strong>${esc(fi.files[0].name)}</strong> (${Math.round(fi.files[0].size / 1024)} KB)`;
          }
        };
      }
      $('doc-form').onsubmit = async (e) => {
        e.preventDefault();
        const file = $('dc-file').files[0];
        if (!file) return;
        $('dc-upload-btn').disabled = true;

        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${$('dc-type').value}/${Date.now()}_${cleanName}`;
        const { error: upErr } = await sb.storage.from('erp-documents').upload(path, file);
        if (upErr) {
          $('dc-upload-btn').disabled = false;
          return showBanner('doc-banner', 'error', upErr.message);
        }

        const { error: dbErr } = await sb.from('documents').insert({
          title: $('dc-title').value.trim(),
          document_type: $('dc-type').value,
          entity_type: $('dc-ent').value,
          entity_label: $('dc-label').value.trim() || null,
          storage_path: path,
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
          notes: $('dc-notes').value.trim() || null,
          uploaded_by: state.session.user.id,
        });
        $('dc-upload-btn').disabled = false;
        if (dbErr) return showBanner('doc-banner', 'error', dbErr.message);

        await renderDocuments();
        showBanner('doc-banner', 'success', 'Document uploaded.');
      };
    }

    document.querySelectorAll('.dc-open').forEach((b) => {
      b.onclick = async () => {
        const { data, error } = await sb.storage.from('erp-documents').createSignedUrl(b.getAttribute('data-path'), 120);
        if (error) return showBanner('doc-banner', 'error', error.message);
        window.open(data.signedUrl, '_blank', 'noopener');
      };
    });

    document.querySelectorAll('.dc-del').forEach((b) => {
      b.onclick = async () => {
        await sb.storage.from('erp-documents').remove([b.getAttribute('data-path')]);
        await sb.from('documents').delete().eq('id', b.getAttribute('data-id'));
        await renderDocuments();
      };
    });

    if ($('gen-cust-stmt')) {
      $('gen-cust-stmt').onclick = async () => {
        const cid = $('st-cust').value;
        if (!cid) return;
        const cust = customers.find((c) => c.id === cid);
        const [invs, recs] = await Promise.all([
          sb.from('sales_invoices').select('*').eq('customer_id', cid).neq('status', 'cancelled').order('invoice_date'),
          sb.from('customer_receipts').select('*').eq('customer_id', cid).order('receipt_date'),
        ]);
        const totInv = (invs.data || []).reduce((s, i) => s + Number(i.total_lkr), 0);
        const totRec = (recs.data || []).reduce((s, r) => s + Number(r.amount_lkr), 0);
        const box = $('stmt-print-area');
        box.classList.remove('hidden');
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;margin-bottom:14px;">
            <div><h2 style="margin:0;">${esc(state.settings?.business_name || 'NEXUZ LANKA TRADING')}</h2><div style="font-size:12px;color:var(--text-muted);">${esc(state.settings?.address || '')}</div></div>
            <div style="text-align:right;"><strong>CUSTOMER STATEMENT</strong><div>${esc(cust.customer_name)}</div><div style="font-size:12px;">${new Date().toISOString().slice(0, 10)}</div></div>
          </div>
          <table>
            <thead><tr><th>Date</th><th>Invoice #</th><th>Total (LKR)</th><th>Paid</th><th>Balance</th></tr></thead>
            <tbody>
              ${(invs.data || []).map((i) => `<tr><td>${esc(i.invoice_date)}</td><td>${esc(i.invoice_number)}</td><td>${Number(i.total_lkr).toLocaleString()}</td><td>${Number(i.amount_paid_lkr).toLocaleString()}</td><td>${Number(i.balance_due_lkr).toLocaleString()}</td></tr>`).join('')}
            </tbody>
          </table>
          <div style="text-align:right;margin-top:12px;font-size:14px;">
            <div>Total Billed: LKR ${totInv.toLocaleString()} | Total Paid: LKR ${totRec.toLocaleString()}</div>
            <div><strong>Outstanding Balance: LKR ${(totInv - totRec).toLocaleString()}</strong></div>
          </div>
          <button type="button" class="btn" style="margin-top:12px;" onclick="window.print()">Print A4 Statement</button>`;
      };
    }

    if ($('gen-sup-stmt')) {
      $('gen-sup-stmt').onclick = async () => {
        const sid = $('st-sup').value;
        if (!sid) return;
        const sup = suppliers.find((s) => s.id === sid);
        const [pos, pays] = await Promise.all([
          sb.from('purchase_orders').select('*').eq('supplier_id', sid).neq('status', 'cancelled').order('order_date'),
          sb.from('supplier_payments').select('*').eq('supplier_id', sid).order('payment_date'),
        ]);
        const totPo = (pos.data || []).reduce((s, p) => s + Number(p.subtotal_lkr), 0);
        const totPay = (pays.data || []).reduce((s, p) => s + Number(p.amount_lkr), 0);
        const box = $('stmt-print-area');
        box.classList.remove('hidden');
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;margin-bottom:14px;">
            <div><h2 style="margin:0;">${esc(state.settings?.business_name || 'NEXUZ LANKA TRADING')}</h2></div>
            <div style="text-align:right;"><strong>SUPPLIER STATEMENT</strong><div>${esc(sup.supplier_name)}</div></div>
          </div>
          <table>
            <thead><tr><th>Date</th><th>PO #</th><th>Currency</th><th>Total (LKR)</th><th>Status</th></tr></thead>
            <tbody>
              ${(pos.data || []).map((p) => `<tr><td>${esc(p.order_date)}</td><td>${esc(p.po_number)}</td><td>${esc(p.currency)}</td><td>${Number(p.subtotal_lkr).toLocaleString()}</td><td>${esc(p.status)}</td></tr>`).join('')}
            </tbody>
          </table>
          <div style="text-align:right;margin-top:12px;font-size:14px;">
            <div>Total POs: LKR ${totPo.toLocaleString()} | Total Paid: LKR ${totPay.toLocaleString()}</div>
            <div><strong>Payable Balance: LKR ${(totPo - totPay).toLocaleString()}</strong></div>
          </div>
          <button type="button" class="btn" style="margin-top:12px;" onclick="window.print()">Print A4 Statement</button>`;
      };
    }
  }

  // ==========================================================================
  // 2. WHATSAPP INTEGRATION (Quick Share + Official Business API + Logs)
  // ==========================================================================
  async function renderWhatsApp() {
    const [custRes, supRes, logRes] = await Promise.all([
      fetchAll('customers', 'id, customer_name, whatsapp_number', 'customer_name', true),
      fetchAll('suppliers', 'id, supplier_name, whatsapp_number', 'supplier_name', true),
      sb.from('whatsapp_message_logs').select('*').order('created_at', { ascending: false }).limit(60),
    ]);

    const customers = (custRes.data || []).filter((c) => c.whatsapp_number);
    const suppliers = (supRes.data || []).filter((s) => s.whatsapp_number);
    const logs = logRes.data || [];
    const canShare = can('whatsapp', 'share') || can('whatsapp', 'create');
    const canDelete = can('whatsapp', 'delete');

    const WA_TEMPLATES = {
      invoice: 'Hello, this is NEXUZ LANKA TRADING. Please find your invoice details and outstanding balance. Kindly confirm payment at your earliest convenience. Thank you!',
      quotation: 'Hello from NEXUZ LANKA TRADING! Thank you for your inquiry. Please let us know the quantities you need so we can share our latest wholesale/retail pricing.',
      order_confirmation: 'Hello from NEXUZ LANKA TRADING! Your order has been confirmed and is being prepared for dispatch from our warehouse.',
      shipment_update: 'Hello, this is NEXUZ LANKA TRADING. Your shipment status has been updated. Please contact us if you need the tracking reference or delivery schedule.',
      supplier_po: 'Hello, this is NEXUZ LANKA TRADING (Sri Lanka). Please confirm our Purchase Order, production lead time, and dispatch date to our China cargo warehouse.',
    };

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">WhatsApp Business &amp; Sharing</h1>
          <p>Share invoices, POs, stock quotes, and statements with Quick Share or Meta WhatsApp Cloud API.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="wa-print-logs" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print Logs PDF</button>
        </div>
      </div>
      <div class="grid grid-3" style="margin-bottom:16px;">
        <div class="card card-interactive"><div class="kpi-label">Customer Contacts</div><div class="kpi-value">${customers.length}</div><div class="kpi-sub">With WhatsApp numbers</div></div>
        <div class="card card-interactive"><div class="kpi-label">Supplier Contacts</div><div class="kpi-value">${suppliers.length}</div><div class="kpi-sub">With WhatsApp numbers</div></div>
        <div class="card card-interactive"><div class="kpi-label">Logged Messages</div><div class="kpi-value">${logs.length}</div><div class="kpi-sub">Quick Share &amp; Cloud API</div></div>
      </div>
      <div id="wa-banner"></div>

      ${canShare ? `
      <form id="wa-form" class="card" style="margin-bottom:16px;display:flex;flex-direction:column;gap:12px;">
        <h3 style="margin:0;">Send / Share WhatsApp Message</h3>
        <div class="grid grid-3">
          <div class="field"><label>Pick Saved Contact</label>
            <select id="wa-contact">
              <option value="">Manual phone entry...</option>
              ${customers.map((c) => `<option value="${esc(c.whatsapp_number)}" data-name="${esc(c.customer_name)}">Customer: ${esc(c.customer_name)} (${esc(c.whatsapp_number)})</option>`).join('')}
              ${suppliers.map((s) => `<option value="${esc(s.whatsapp_number)}" data-name="${esc(s.supplier_name)}">Supplier: ${esc(s.supplier_name)} (${esc(s.whatsapp_number)})</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>WhatsApp Number (with country code) *</label><input id="wa-phone" required placeholder="94771234567" /></div>
          <div class="field"><label>Message Type (Auto-fills Template)</label>
            <select id="wa-type">
              <option value="invoice">Invoice / Payment</option>
              <option value="quotation">Quotation / Catalogue</option>
              <option value="order_confirmation">Order Confirmation</option>
              <option value="shipment_update">Shipment Update</option>
              <option value="supplier_po">Supplier PO</option>
            </select>
          </div>
        </div>
        <div class="field"><label>Message Content *</label>
          <textarea id="wa-body" rows="4" required placeholder="Hello from NEXUZ LANKA TRADING...">${esc(WA_TEMPLATES.invoice)}</textarea>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;">
          <span style="font-size:12px;color:var(--text-muted);">Quick Share opens WhatsApp directly (no API key needed). Official API requires Meta Cloud API + Supabase <code>send-whatsapp</code> Edge Function.</span>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="submit" class="btn btn-primary">Quick Share via WhatsApp</button>
            <button type="button" id="wa-api-btn" class="btn">Send via Official Business API</button>
          </div>
        </div>
      </form>` : ''}

      <div class="card table-wrap">
        <h3 style="margin:0 0 10px;">WhatsApp Message Logs (${logs.length})</h3>
        <table>
          <thead><tr><th>Date</th><th>Recipient</th><th>Mode</th><th>Type</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${logs.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No WhatsApp messages logged yet.</td></tr>` : logs.map((l) => `
              <tr>
                <td style="font-size:12px;">${esc(new Date(l.created_at).toLocaleString())}</td>
                <td><strong>${esc(l.recipient_name || l.recipient_phone)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(l.recipient_phone)}</div></td>
                <td><span class="phase-tag">${esc(l.channel_mode)}</span></td>
                <td>${esc(l.message_type)}</td>
                <td><span class="phase-tag">${esc(l.delivery_status)}</span></td>
                <td>${actionButtons({ id: l.id, viewCls: 'wa-view', showEdit: false, showPdf: false, delCls: 'wa-del', showDel: canDelete })}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    if ($('wa-contact')) {
      $('wa-contact').onchange = () => {
        if ($('wa-contact').value) $('wa-phone').value = $('wa-contact').value;
      };
    }
    if ($('wa-type')) {
      $('wa-type').onchange = () => {
        const tpl = WA_TEMPLATES[$('wa-type').value];
        if (tpl) $('wa-body').value = tpl;
      };
    }

    if ($('wa-print-logs')) {
      $('wa-print-logs').onclick = () => {
        openPrintPreview('WhatsApp Message Logs', `${logs.length} messages`, `
          <table>
            <thead><tr><th>Date</th><th>Recipient</th><th>Phone</th><th>Mode</th><th>Type</th><th>Status</th></tr></thead>
            <tbody>${logs.map((l) => `<tr><td>${esc(new Date(l.created_at).toLocaleString())}</td><td>${esc(l.recipient_name || '—')}</td><td>${esc(l.recipient_phone)}</td><td>${esc(l.channel_mode)}</td><td>${esc(l.message_type)}</td><td>${esc(l.delivery_status)}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    document.querySelectorAll('.wa-view').forEach((b) => {
      b.onclick = () => {
        const l = logs.find((x) => x.id === b.getAttribute('data-id'));
        if (!l) return;
        openSideDrawer('WhatsApp Message', `${l.recipient_name || l.recipient_phone} • ${l.channel_mode}`, `
          <div style="display:flex;flex-direction:column;gap:12px;">
            <div><strong>Phone:</strong> <span class="mono">${esc(l.recipient_phone)}</span></div>
            <div><strong>Type:</strong> ${esc(l.message_type)} • <strong>Status:</strong> ${esc(l.delivery_status)}</div>
            <div class="card" style="padding:12px;white-space:pre-wrap;font-size:13.5px;">${esc(l.message_body || '')}</div>
            <a class="btn btn-primary" target="_blank" rel="noopener" href="https://wa.me/${encodeURIComponent(String(l.recipient_phone || '').replace(/[^0-9]/g, ''))}?text=${encodeURIComponent(l.message_body || '')}">Open / Resend in WhatsApp</a>
          </div>
        `);
      };
    });

    document.querySelectorAll('.wa-del').forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute('data-id');
        confirmDelete('this WhatsApp log entry', async () => {
          const { error } = await sb.from('whatsapp_message_logs').delete().eq('id', id);
          if (error) return showBanner('wa-banner', 'error', error.message);
          await renderWhatsApp();
          showBanner('wa-banner', 'success', 'WhatsApp log deleted.');
        });
      };
    });

    if ($('wa-form')) {
      $('wa-form').onsubmit = async (e) => {
        e.preventDefault();
        const phone = $('wa-phone').value.replace(/[^0-9]/g, '');
        const body = $('wa-body').value.trim();
        const opt = $('wa-contact').selectedOptions[0];
        const rName = opt && opt.value ? opt.getAttribute('data-name') : null;

        await sb.from('whatsapp_message_logs').insert({
          recipient_name: rName,
          recipient_phone: phone,
          channel_mode: 'quick_share',
          message_type: $('wa-type').value,
          message_body: body,
          delivery_status: 'opened',
          sent_by: state.session.user.id,
        });

        window.open(`https://wa.me/${encodeURIComponent(phone)}?text=${encodeURIComponent(body)}`, '_blank', 'noopener');
        await renderWhatsApp();
      };

      $('wa-api-btn').onclick = async () => {
        const phone = $('wa-phone').value.replace(/[^0-9]/g, '');
        const body = $('wa-body').value.trim();
        if (!phone || !body) return showBanner('wa-banner', 'error', 'Enter phone and message.');
        const opt = $('wa-contact').selectedOptions[0];
        const rName = opt && opt.value ? opt.getAttribute('data-name') : null;

        const { data, error } = await sb.functions.invoke('send-whatsapp', {
          body: { to: phone, recipient_name: rName, message_type: $('wa-type').value, message_body: body },
        });
        if (error) {
          return showBanner('wa-banner', 'error', `Official WhatsApp API not configured (${error.message}). Deploy the "send-whatsapp" Supabase Edge Function with your Meta Cloud API token, or use "Quick Share via WhatsApp" which works immediately.`);
        }
        if (data && data.error) return showBanner('wa-banner', 'error', data.error);
        await renderWhatsApp();
        showBanner('wa-banner', 'success', 'Sent via Official WhatsApp Business API.');
      };
    }

    animateCountUps();
    refreshIcons();
  }

  registerRoute('documents', renderDocuments);
  registerRoute('whatsapp', renderWhatsApp);
})();
