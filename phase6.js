(function () {
  if (!window.NLT) return;
  const { sb, state, can, esc, showBanner, $, registerRoute, openPrintPreview, confirmDelete, actionButtons, fetchAll, animateCountUps, refreshIcons } = window.NLT;

  // ==========================================================================
  // 1. FINANCE & BANKING
  // ==========================================================================
  async function renderFinance() {
    const tab = state.finTab || 'cashbook';
    const [accRes, cbRes, custRes, invRes, supRes, poRes, expRes, stmtRes] = await Promise.all([
      sb.from('cash_accounts').select('*').eq('is_active', true).order('name'),
      sb.from('cashbook_transactions').select('*, account:cash_accounts(name)').order('tx_date', { ascending: false }).order('created_at', { ascending: false }).limit(100),
      fetchAll('customers', 'id, customer_name', 'customer_name', true),
      sb.from('sales_invoices').select('id, invoice_number, customer_id, total_lkr, amount_paid_lkr, balance_due_lkr, total_cogs_lkr, status').neq('status', 'cancelled').order('invoice_date', { ascending: false }),
      fetchAll('suppliers', 'id, supplier_name', 'supplier_name', true),
      sb.from('purchase_orders').select('id, po_number, supplier_id, currency, subtotal_lkr').neq('status', 'cancelled').order('order_date', { ascending: false }),
      sb.from('expenses').select('expense_group, amount_lkr'),
      sb.from('bank_statement_lines').select('*, account:cash_accounts(name)').order('tx_date', { ascending: false }).limit(80),
    ]);

    const accounts = accRes.data || [];
    const cashbook = cbRes.data || [];
    const customers = custRes.data || [];
    const invoices = invRes.data || [];
    const suppliers = supRes.data || [];
    const pos = poRes.data || [];
    const expenses = expRes.data || [];
    const stmtLines = stmtRes.data || [];

    const canCreate = can('finance', 'create');
    const recPrefix = (state.settings && state.settings.receipt_prefix) || 'REC-';

    const tabs = [
      ['cashbook', 'Accounts & Cashbook'],
      ['receipts', 'Customer Receipts'],
      ['sup_pay', 'Supplier Payments'],
      ['transfers', 'Transfers & Owner'],
      ['reconcile', 'Bank Reconciliation'],
      ['pnl', 'Profit & Loss / Cash Flow'],
    ];

    let body = '';

    if (tab === 'cashbook') {
      const totalCash = accounts.reduce((s, a) => s + Number(a.current_balance || 0), 0);
      body = `
        <div class="grid grid-3" style="margin-bottom:14px;">
          <div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">TOTAL LIQUIDITY (ALL ACCOUNTS)</div><div style="font-size:20px;font-weight:700;color:var(--accent);">LKR ${totalCash.toLocaleString()}</div></div>
          ${accounts.slice(0, 2).map((a) => `<div class="card"><div style="font-size:11px;color:var(--text-muted);font-weight:700;">${esc(a.name.toUpperCase())}</div><div style="font-size:20px;font-weight:700;">${esc(a.currency)} ${Number(a.current_balance).toLocaleString()}</div></div>`).join('')}
        </div>

        <div class="card table-wrap">
          <h3 style="margin:0 0 10px;">Cashbook Ledger</h3>
          <table>
            <thead><tr><th>Date</th><th>Account</th><th>Type</th><th>Direction</th><th>Amount (LKR)</th><th>Ref / Notes</th></tr></thead>
            <tbody>
              ${cashbook.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No cashbook transactions yet.</td></tr>` : cashbook.map((t) => `
                <tr>
                  <td>${esc(t.tx_date)}</td>
                  <td>${esc(t.account?.name || '—')}</td>
                  <td><span class="phase-tag">${esc(t.tx_type.replace(/_/g, ' '))}</span></td>
                  <td style="font-weight:700;color:${t.direction === 'in' ? '#059669' : '#e11d48'};">${t.direction.toUpperCase()}</td>
                  <td><strong>LKR ${Number(t.amount_lkr).toLocaleString()}</strong></td>
                  <td>${esc(t.reference_no || t.notes || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (tab === 'receipts') {
      const openInvs = invoices.filter((i) => Number(i.balance_due_lkr) > 0);
      body = `
        ${canCreate ? `
        <form id="rec-form" class="card" style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
          <h3 style="margin:0;">Record Customer Receipt</h3>
          <div class="grid grid-4">
            <div class="field"><label>Receipt # *</label><input id="rc-num" required value="${esc(recPrefix + Date.now().toString().slice(-5))}" /></div>
            <div class="field"><label>Customer *</label>
              <select id="rc-cust" required><option value="">Select customer...</option>${customers.map((c) => `<option value="${c.id}">${esc(c.customer_name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Against Invoice (Optional)</label>
              <select id="rc-inv"><option value="">Advance / General Payment</option>${openInvs.map((i) => `<option value="${i.id}" data-cust="${i.customer_id}" data-due="${i.balance_due_lkr}">${esc(i.invoice_number)} (Due: LKR ${Number(i.balance_due_lkr).toLocaleString()})</option>`).join('')}</select>
            </div>
            <div class="field"><label>Deposit Into Account *</label>
              <select id="rc-acc" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Amount (LKR) *</label><input id="rc-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Date</label><input id="rc-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
            <div class="field"><label>Method</label><select id="rc-method"><option value="Cash">Cash</option><option value="Bank Transfer">Bank Transfer</option><option value="Cheque">Cheque</option><option value="Card">Card</option></select></div>
            <div class="field"><label>Reference</label><input id="rc-ref" /></div>
          </div>
          <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Save Customer Receipt</button></div>
        </form>` : ''}
        <div class="card table-wrap">
          <h3 style="margin:0 0 10px;">Open Customer Invoices</h3>
          <table>
            <thead><tr><th>Invoice #</th><th>Total</th><th>Paid</th><th>Balance Due</th><th>Status</th></tr></thead>
            <tbody>
              ${openInvs.length === 0 ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">All invoices are paid.</td></tr>` : openInvs.map((i) => `
                <tr><td><strong>${esc(i.invoice_number)}</strong></td><td>LKR ${Number(i.total_lkr).toLocaleString()}</td><td>LKR ${Number(i.amount_paid_lkr).toLocaleString()}</td><td><strong>LKR ${Number(i.balance_due_lkr).toLocaleString()}</strong></td><td><span class="phase-tag">${esc(i.status)}</span></td></tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (tab === 'sup_pay') {
      body = `
        ${canCreate ? `
        <form id="spay-form" class="card" style="display:flex;flex-direction:column;gap:10px;">
          <h3 style="margin:0;">Record Supplier Payment (Reduces Payable — Never Double-Counted)</h3>
          <div class="grid grid-4">
            <div class="field"><label>Payment # *</label><input id="sp-num" required value="PAY-${Date.now().toString().slice(-5)}" /></div>
            <div class="field"><label>Supplier *</label>
              <select id="sp-sup" required><option value="">Select supplier...</option>${suppliers.map((s) => `<option value="${s.id}">${esc(s.supplier_name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Purchase Order</label>
              <select id="sp-po"><option value="">Optional PO...</option>${pos.map((p) => `<option value="${p.id}">${esc(p.po_number)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Pay From Account *</label>
              <select id="sp-acc" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Currency</label><select id="sp-curr"><option value="USD">USD</option><option value="CNY">CNY</option><option value="LKR">LKR</option></select></div>
            <div class="field"><label>Amount *</label><input id="sp-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Exchange Rate (to LKR)</label><input id="sp-rate" type="number" step="0.0001" value="300" required /></div>
            <div class="field"><label>Date</label><input id="sp-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
            <div class="field" style="grid-column:1/-1;"><label>Reference / Notes</label><input id="sp-ref" placeholder="TT / Wire reference" /></div>
          </div>
          <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Record Supplier Payment</button></div>
        </form>` : '<div class="card">View-only access.</div>'}`;
    } else if (tab === 'transfers') {
      body = `
        <div class="grid grid-2">
          <form id="trf-acc-form" class="card" style="display:flex;flex-direction:column;gap:10px;">
            <h3 style="margin:0;">Bank / Cash Account Transfer</h3>
            <p style="margin:0;font-size:12.5px;color:var(--text-muted);">Transfers move funds between accounts without affecting income or expenses.</p>
            <div class="field"><label>From Account *</label><select id="ta-from" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (LKR ${Number(a.current_balance).toLocaleString()})</option>`).join('')}</select></div>
            <div class="field"><label>To Account *</label><select id="ta-to" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Amount (LKR) *</label><input id="ta-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Reference</label><input id="ta-ref" placeholder="Bank deposit slip #" /></div>
            <button type="submit" class="btn btn-primary" ${canCreate ? '' : 'disabled'}>Execute Transfer</button>
          </form>

          <form id="own-form" class="card" style="display:flex;flex-direction:column;gap:10px;">
            <h3 style="margin:0;">Owner Capital / Withdrawal</h3>
            <p style="margin:0;font-size:12.5px;color:var(--text-muted);">Separate from sales revenue and operating expenses.</p>
            <div class="field"><label>Transaction Type</label>
              <select id="ow-type"><option value="owner_contribution">Owner Capital Contribution (+)</option><option value="owner_withdrawal">Owner Withdrawal (-)</option></select>
            </div>
            <div class="field"><label>Account *</label><select id="ow-acc" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Amount (LKR) *</label><input id="ow-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Notes</label><input id="ow-ref" placeholder="Capital injection / personal drawing" /></div>
            <button type="submit" class="btn btn-primary" ${canCreate ? '' : 'disabled'}>Record Owner Transaction</button>
          </form>
        </div>`;
    } else if (tab === 'reconcile') {
      body = `
        <div class="card" style="margin-bottom:14px;">
          <h3 style="margin:0 0 8px;">Import Bank Statement Line (CSV or Manual)</h3>
          <form id="stmt-form" class="grid grid-4" style="align-items:end;">
            <div class="field"><label>Bank Account *</label><select id="st-acc" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Date</label><input id="st-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
            <div class="field"><label>Description *</label><input id="st-desc" required placeholder="IBFT Deposit" /></div>
            <div class="field"><label>Amount (LKR) *</label><input id="st-amt" type="number" step="0.01" required /></div>
            <div class="field"><label>Direction</label><select id="st-dir"><option value="in">Credit (In)</option><option value="out">Debit (Out)</option></select></div>
            <button type="submit" class="btn btn-primary" ${canCreate ? '' : 'disabled'}>Add Statement Line</button>
          </form>
        </div>
        <div class="card table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Account</th><th>Description</th><th>Amount</th><th>Status</th><th>Match</th></tr></thead>
            <tbody>
              ${stmtLines.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No bank statement lines uploaded.</td></tr>` : stmtLines.map((l) => `
                <tr>
                  <td>${esc(l.tx_date)}</td>
                  <td>${esc(l.account?.name || '—')}</td>
                  <td>${esc(l.description)}</td>
                  <td>${l.direction.toUpperCase()} LKR ${Number(l.amount_lkr).toLocaleString()}</td>
                  <td><span class="phase-tag">${esc(l.status)}</span></td>
                  <td>${l.status === 'unmatched' && canCreate ? `<button type="button" class="btn st-match" data-id="${l.id}" style="padding:4px 8px;font-size:12px;">Mark Matched</button>` : ''}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else {
      const revenue = invoices.reduce((s, i) => s + Number(i.total_lkr || 0), 0);
      const cogs = invoices.reduce((s, i) => s + Number(i.total_cogs_lkr || 0), 0);
      const grossProfit = revenue - cogs;
      const opExpenses = expenses.filter((e) => e.expense_group === 'operating').reduce((s, e) => s + Number(e.amount_lkr || 0), 0);
      const netProfit = grossProfit - opExpenses;

      const opIn = cashbook.filter((c) => c.tx_type === 'customer_receipt').reduce((s, c) => s + Number(c.amount_lkr), 0);
      const opOut = cashbook.filter((c) => c.tx_type === 'supplier_payment' || c.tx_type === 'expense').reduce((s, c) => s + Number(c.amount_lkr), 0);
      const finNet = cashbook.filter((c) => c.tx_type === 'owner_contribution').reduce((s, c) => s + Number(c.amount_lkr), 0)
        - cashbook.filter((c) => c.tx_type === 'owner_withdrawal').reduce((s, c) => s + Number(c.amount_lkr), 0);

      body = `
        <div class="grid grid-2">
          <div class="card">
            <h3 style="margin:0 0 12px;">Profit &amp; Loss Statement (Actuals)</h3>
            <table>
              <tbody>
                <tr><td>Sales Revenue</td><td style="text-align:right;"><strong>LKR ${revenue.toLocaleString()}</strong></td></tr>
                <tr><td>Cost of Goods Sold (Batch COGS)</td><td style="text-align:right;color:#e11d48;">(${cogs.toLocaleString()})</td></tr>
                <tr><td><strong>Gross Profit</strong></td><td style="text-align:right;"><strong>LKR ${grossProfit.toLocaleString()}</strong></td></tr>
                <tr><td>Operating Expenses (Excl. Capitalised Imports)</td><td style="text-align:right;color:#e11d48;">(${opExpenses.toLocaleString()})</td></tr>
                <tr><td style="font-size:16px;"><strong>Net Profit</strong></td><td style="text-align:right;font-size:16px;color:${netProfit >= 0 ? '#059669' : '#e11d48'};"><strong>LKR ${netProfit.toLocaleString()}</strong></td></tr>
              </tbody>
            </table>
          </div>
          <div class="card">
            <h3 style="margin:0 0 12px;">Cash Flow Summary</h3>
            <table>
              <tbody>
                <tr><td>Customer Receipts (Inflow)</td><td style="text-align:right;color:#059669;">LKR ${opIn.toLocaleString()}</td></tr>
                <tr><td>Supplier Payments &amp; Expenses (Outflow)</td><td style="text-align:right;color:#e11d48;">(${opOut.toLocaleString()})</td></tr>
                <tr><td><strong>Operating Cash Flow</strong></td><td style="text-align:right;"><strong>LKR ${(opIn - opOut).toLocaleString()}</strong></td></tr>
                <tr><td>Financing (Owner Capital − Withdrawals)</td><td style="text-align:right;">LKR ${finNet.toLocaleString()}</td></tr>
                <tr><td style="font-size:16px;"><strong>Net Cash Movement</strong></td><td style="text-align:right;font-size:16px;"><strong>LKR ${(opIn - opOut + finNet).toLocaleString()}</strong></td></tr>
              </tbody>
            </table>
          </div>
        </div>`;
    }

    const totalLiq = accounts.reduce((s, a) => s + Number(a.current_balance || 0), 0);
    const totalRec = invoices.reduce((s, i) => s + Number(i.balance_due_lkr || 0), 0);

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Finance &amp; Accounting</h1>
          <p>Connected cashbook, receipts, supplier payments, transfers, bank reconciliation, and P&amp;L.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="fin-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
        </div>
      </div>
      <div class="grid grid-3" style="margin-bottom:16px;">
        <div class="card card-hero card-interactive"><div class="kpi-label">Total Cash &amp; Bank</div><div class="kpi-value">LKR ${Math.round(totalLiq).toLocaleString()}</div><div class="kpi-sub">${accounts.length} active accounts</div></div>
        <div class="card card-interactive"><div class="kpi-label">Open Receivables</div><div class="kpi-value">LKR ${Math.round(totalRec).toLocaleString()}</div><div class="kpi-sub">Pending customer invoices</div></div>
        <div class="card card-interactive"><div class="kpi-label">Cashbook Entries</div><div class="kpi-value">${cashbook.length}</div><div class="kpi-sub">Recent ledger movements</div></div>
      </div>
      <div id="fin-banner"></div>
      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${tab === k ? 'active' : ''}" data-fintab="${k}">${l}</button>`).join('')}
      </div>
      ${body}`;

    document.querySelectorAll('[data-fintab]').forEach((b) => {
      b.onclick = () => { state.finTab = b.getAttribute('data-fintab'); renderFinance(); };
    });

    if ($('rec-form')) {
    if ($('rc-inv')) {
      $('rc-inv').onchange = () => {
        const opt = $('rc-inv').selectedOptions[0];
        if (opt && opt.value) {
          $('rc-cust').value = opt.getAttribute('data-cust');
          $('rc-cust').dispatchEvent(new Event('change'));
          $('rc-amt').value = opt.getAttribute('data-due');
        }
      };
    }
      $('rec-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.rpc('record_customer_receipt_atomic', {
          p_receipt_number: $('rc-num').value.trim(),
          p_idempotency_key: `REC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          p_customer_id: $('rc-cust').value,
          p_invoice_id: $('rc-inv').value || null,
          p_account_id: $('rc-acc').value,
          p_amount_lkr: Number($('rc-amt').value),
          p_receipt_date: $('rc-date').value,
          p_payment_method: $('rc-method').value,
          p_reference_no: $('rc-ref').value.trim() || null,
          p_notes: null,
        });
        if (error) return showBanner('fin-banner', 'error', error.message);
        await renderFinance();
        showBanner('fin-banner', 'success', 'Customer receipt recorded.');
      };
    }

    if ($('spay-form')) {
      $('spay-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.rpc('record_supplier_payment_atomic', {
          p_payment_number: $('sp-num').value.trim(),
          p_idempotency_key: `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          p_supplier_id: $('sp-sup').value,
          p_po_id: $('sp-po').value || null,
          p_account_id: $('sp-acc').value,
          p_currency: $('sp-curr').value,
          p_amount_foreign: Number($('sp-amt').value),
          p_exchange_rate: Number($('sp-rate').value) || 1,
          p_payment_date: $('sp-date').value,
          p_payment_method: 'Bank Transfer',
          p_reference_no: $('sp-ref').value.trim() || null,
          p_notes: null,
        });
        if (error) return showBanner('fin-banner', 'error', error.message);
        await renderFinance();
        showBanner('fin-banner', 'success', 'Supplier payment recorded.');
      };
    }

    if ($('trf-acc-form')) {
      $('trf-acc-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.rpc('record_account_transfer_atomic', {
          p_from_account_id: $('ta-from').value,
          p_to_account_id: $('ta-to').value,
          p_amount_lkr: Number($('ta-amt').value),
          p_tx_date: new Date().toISOString().slice(0, 10),
          p_reference_no: $('ta-ref').value.trim() || null,
          p_notes: 'Account Transfer',
        });
        if (error) return showBanner('fin-banner', 'error', error.message);
        await renderFinance();
        showBanner('fin-banner', 'success', 'Account transfer completed.');
      };
    }

    if ($('own-form')) {
      $('own-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.rpc('record_owner_tx_atomic', {
          p_account_id: $('ow-acc').value,
          p_tx_type: $('ow-type').value,
          p_amount_lkr: Number($('ow-amt').value),
          p_tx_date: new Date().toISOString().slice(0, 10),
          p_reference_no: $('ow-ref').value.trim() || null,
          p_notes: $('ow-ref').value.trim() || null,
        });
        if (error) return showBanner('fin-banner', 'error', error.message);
        await renderFinance();
        showBanner('fin-banner', 'success', 'Owner transaction recorded.');
      };
    }

    if ($('stmt-form')) {
      $('stmt-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.from('bank_statement_lines').insert({
          account_id: $('st-acc').value,
          tx_date: $('st-date').value,
          description: $('st-desc').value.trim(),
          amount_lkr: Number($('st-amt').value),
          direction: $('st-dir').value,
          created_by: state.session.user.id,
        });
        if (error) return showBanner('fin-banner', 'error', error.message);
        await renderFinance();
      };
    }

    document.querySelectorAll('.st-match').forEach((b) => {
      b.onclick = async () => {
        await sb.from('bank_statement_lines').update({ status: 'matched' }).eq('id', b.getAttribute('data-id'));
        await renderFinance();
      };
    });

    if ($('fin-print-pdf')) {
      $('fin-print-pdf').onclick = () => {
        if (tab === 'pnl') {
          const revenue = invoices.reduce((s, i) => s + Number(i.total_lkr || 0), 0);
          const cogs = invoices.reduce((s, i) => s + Number(i.total_cogs_lkr || 0), 0);
          const grossProfit = revenue - cogs;
          const opExpenses = expenses.filter((e) => e.expense_group === 'operating').reduce((s, e) => s + Number(e.amount_lkr || 0), 0);
          const netProfit = grossProfit - opExpenses;
          openPrintPreview('Profit & Loss Statement', 'Confirmed Actuals', `
            <table>
              <tbody>
                <tr><td>Sales Revenue</td><td class="num">LKR ${revenue.toLocaleString()}</td></tr>
                <tr><td>Cost of Goods Sold (COGS)</td><td class="num">(${cogs.toLocaleString()})</td></tr>
                <tr><td><strong>Gross Profit</strong></td><td class="num"><strong>LKR ${grossProfit.toLocaleString()}</strong></td></tr>
                <tr><td>Operating Expenses</td><td class="num">(${opExpenses.toLocaleString()})</td></tr>
                <tr><td><strong>Net Profit</strong></td><td class="num"><strong>LKR ${netProfit.toLocaleString()}</strong></td></tr>
              </tbody>
            </table>
          `);
        } else {
          openPrintPreview('Cashbook & Liquidity Ledger', `Total Liquidity: LKR ${Math.round(totalLiq).toLocaleString()}`, `
            <table>
              <thead><tr><th>Date</th><th>Account</th><th>Type</th><th>Dir</th><th class="num">Amount (LKR)</th><th>Ref / Notes</th></tr></thead>
              <tbody>${cashbook.map((t) => `<tr><td>${esc(t.tx_date)}</td><td>${esc(t.account?.name || '—')}</td><td>${esc(t.tx_type.replace(/_/g, ' '))}</td><td>${t.direction.toUpperCase()}</td><td class="num">${Number(t.amount_lkr).toLocaleString()}</td><td>${esc(t.reference_no || t.notes || '—')}</td></tr>`).join('')}</tbody>
            </table>
          `);
        }
      };
    }

    animateCountUps();
    refreshIcons();
  }

  // ==========================================================================
  // 2. EXPENSE MANAGEMENT
  // ==========================================================================
  async function renderExpenses() {
    const [expRes, catRes, accRes] = await Promise.all([
      sb.from('expenses').select('*, category:expense_categories(name), account:cash_accounts(name)').order('expense_date', { ascending: false }).limit(100),
      sb.from('expense_categories').select('*').eq('is_active', true).order('name'),
      sb.from('cash_accounts').select('*').eq('is_active', true).order('name'),
    ]);

    const expenses = expRes.data || [];
    const cats = catRes.data || [];
    const accounts = accRes.data || [];
    const canCreate = can('expenses', 'create');
    const canDelete = can('expenses', 'delete');
    const expPrefix = (state.settings && state.settings.expense_prefix) || 'EXP-';

    const opTotal = expenses.filter((e) => e.expense_group === 'operating').reduce((s, e) => s + Number(e.amount_lkr || 0), 0);
    const capTotal = expenses.filter((e) => e.expense_group === 'capital').reduce((s, e) => s + Number(e.amount_lkr || 0), 0);

    $('page-content').innerHTML = `
      <div class="page-header">
        <div>
          <h1 style="margin:0;">Expense Management</h1>
          <p>Record operating &amp; capital expenses separately from capitalised import landed costs.</p>
        </div>
        <div class="page-actions">
          <button type="button" id="exp-print-pdf" class="btn"><i data-lucide="printer" class="icon-xs"></i> Print / PDF</button>
        </div>
      </div>
      <div class="grid grid-3" style="margin-bottom:16px;">
        <div class="card card-interactive"><div class="kpi-label">Operating Expenses</div><div class="kpi-value">LKR ${Math.round(opTotal).toLocaleString()}</div><div class="kpi-sub">Reflected in Net Profit</div></div>
        <div class="card card-interactive"><div class="kpi-label">Capital Expenditure</div><div class="kpi-value">LKR ${Math.round(capTotal).toLocaleString()}</div><div class="kpi-sub">Asset &amp; equipment outlays</div></div>
        <div class="card card-interactive"><div class="kpi-label">Recorded Entries</div><div class="kpi-value">${expenses.length}</div><div class="kpi-sub">${cats.length} expense categories</div></div>
      </div>
      <div id="exp-banner"></div>

      ${canCreate ? `
      <form id="exp-form" class="card" style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
        <h3 style="margin:0;">Record Expense</h3>
        <div class="grid grid-4">
          <div class="field"><label>Expense # *</label><input id="e-num" required value="${esc(expPrefix + Date.now().toString().slice(-5))}" /></div>
          <div class="field"><label>Category *</label>
            <select id="e-cat" required>${cats.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.expense_group)})</option>`).join('')}</select>
          </div>
          <div class="field"><label>Paid From Account *</label>
            <select id="e-acc" required>${accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label>Amount (LKR) *</label><input id="e-amt" type="number" step="0.01" required /></div>
          <div class="field"><label>Date</label><input id="e-date" type="date" value="${new Date().toISOString().slice(0, 10)}" required /></div>
          <div class="field"><label>Payee</label><input id="e-payee" placeholder="CEB / Lorry Driver" /></div>
          <div class="field" style="grid-column:span 2;"><label>Description *</label><input id="e-desc" required placeholder="Monthly warehouse electricity bill" /></div>
        </div>
        <div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Save Expense</button></div>
      </form>` : ''}

      <div class="card table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Expense #</th><th>Category</th><th>Description</th><th>Account</th><th>Amount (LKR)</th><th>Actions</th></tr></thead>
          <tbody>
            ${expenses.length === 0 ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">No expenses recorded yet.</td></tr>` : expenses.map((ex) => `
              <tr>
                <td>${esc(ex.expense_date)}</td>
                <td><strong>${esc(ex.expense_number)}</strong></td>
                <td>${esc(ex.category?.name || '—')} <span class="phase-tag">${esc(ex.expense_group)}</span></td>
                <td>${esc(ex.description)}</td>
                <td>${esc(ex.account?.name || '—')}</td>
                <td><strong>LKR ${Number(ex.amount_lkr).toLocaleString()}</strong></td>
                <td>${actionButtons({ id: ex.id, showView: false, showEdit: false, pdfCls: 'exp-pdf', showDel: false })}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    if ($('exp-form')) {
      $('exp-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.rpc('record_expense_atomic', {
          p_expense_number: $('e-num').value.trim(),
          p_idempotency_key: `EXP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          p_category_id: $('e-cat').value,
          p_account_id: $('e-acc').value,
          p_description: $('e-desc').value.trim(),
          p_payee: $('e-payee').value.trim() || null,
          p_currency: 'LKR',
          p_amount_foreign: Number($('e-amt').value),
          p_exchange_rate: 1,
          p_expense_date: $('e-date').value,
          p_payment_method: 'Cash',
          p_reference_no: null,
          p_notes: null,
        });
        if (error) return showBanner('exp-banner', 'error', error.message);
        await renderExpenses();
        showBanner('exp-banner', 'success', 'Expense recorded and account balance updated.');
      };
    }

    if ($('exp-print-pdf')) {
      $('exp-print-pdf').onclick = () => {
        openPrintPreview('Expense Summary Report', `Operating: LKR ${Math.round(opTotal).toLocaleString()} • Capital: LKR ${Math.round(capTotal).toLocaleString()}`, `
          <table>
            <thead><tr><th>Date</th><th>Expense #</th><th>Category</th><th>Description</th><th>Account</th><th class="num">Amount (LKR)</th></tr></thead>
            <tbody>${expenses.map((ex) => `<tr><td>${esc(ex.expense_date)}</td><td>${esc(ex.expense_number)}</td><td>${esc(ex.category?.name || '—')}</td><td>${esc(ex.description)}</td><td>${esc(ex.account?.name || '—')}</td><td class="num">${Number(ex.amount_lkr).toLocaleString()}</td></tr>`).join('')}</tbody>
          </table>
        `);
      };
    }

    document.querySelectorAll('.exp-pdf').forEach((b) => {
      b.onclick = () => {
        const ex = expenses.find((x) => x.id === b.getAttribute('data-id'));
        if (!ex) return;
        openPrintPreview(`Expense Voucher — ${ex.expense_number}`, `Date: ${ex.expense_date}`, `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
            <div><strong>Category:</strong> ${esc(ex.category?.name || '—')} (${esc(ex.expense_group)})</div>
            <div><strong>Paid From:</strong> ${esc(ex.account?.name || '—')}</div>
            <div><strong>Payee:</strong> ${esc(ex.payee || '—')}</div>
            <div><strong>Amount:</strong> LKR ${Number(ex.amount_lkr).toLocaleString()}</div>
          </div>
          <div><strong>Description:</strong> ${esc(ex.description)}</div>
          <div style="margin-top:26px;font-size:11.5px;color:#4b5563;">Approved By: ___________________________</div>
        `);
      };
    });

    document.querySelectorAll('.exp-del').forEach((b) => {
      b.onclick = () => {
        const ex = expenses.find((x) => x.id === b.getAttribute('data-id'));
        if (!ex) return;
        confirmDelete(`Expense "${ex.expense_number}"`, async () => {
          const { error } = await sb.from('expenses').delete().eq('id', ex.id);
          if (error) return showBanner('exp-banner', 'error', error.message);
          await renderExpenses();
          showBanner('exp-banner', 'success', `Expense ${ex.expense_number} deleted.`);
        });
      };
    });

    animateCountUps();
    refreshIcons();
  }

  registerRoute('finance', renderFinance);
  registerRoute('expenses', renderExpenses);
})();
