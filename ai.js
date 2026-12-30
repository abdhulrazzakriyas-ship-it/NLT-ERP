(function () {
  if (!window.NLT) return;
  const { sb, state, esc, $, openSideDrawer, refreshIcons } = window.NLT;

  const aiHistory = [];

  async function buildErpContext() {
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = `${today.slice(0, 7)}-01`;
    const [invRes, poRes, prodRes, batchRes, accRes, shpRes, expRes] = await Promise.all([
      sb.from('sales_invoices').select('invoice_date, total_lkr, balance_due_lkr, total_cogs_lkr, status').neq('status', 'cancelled'),
      sb.from('purchase_orders').select('po_number, order_date, subtotal_lkr, status').neq('status', 'cancelled'),
      sb.from('products').select('id, product_name, sku, min_stock_level').eq('status', 'active'),
      sb.from('stock_batches').select('product_id, qty_remaining, qty_reserved, unit_landed_cost_lkr'),
      sb.from('cash_accounts').select('name, current_balance, currency').eq('is_active', true),
      sb.from('shipments').select('shipment_number, status, estimated_arrival').neq('status', 'completed').neq('status', 'cancelled'),
      sb.from('expenses').select('expense_date, amount_lkr, expense_group').gte('expense_date', monthStart),
    ]);

    const invs = invRes.data || [];
    const pos = poRes.data || [];
    const prods = prodRes.data || [];
    const batches = batchRes.data || [];
    const accs = accRes.data || [];
    const shps = shpRes.data || [];
    const exps = expRes.data || [];

    const stockByProd = {};
    let invValue = 0;
    batches.forEach((b) => {
      const rem = Number(b.qty_remaining || 0);
      const avail = Math.max(0, rem - Number(b.qty_reserved || 0));
      stockByProd[b.product_id] = (stockByProd[b.product_id] || 0) + avail;
      invValue += rem * Number(b.unit_landed_cost_lkr || 0);
    });

    const lowStock = prods
      .filter((p) => (stockByProd[p.id] || 0) <= Number(p.min_stock_level || 0))
      .slice(0, 15)
      .map((p) => ({ name: p.product_name, sku: p.sku, available: stockByProd[p.id] || 0, min: p.min_stock_level }));

    return {
      business: (state.settings && state.settings.business_name) || 'NEXUZ LANKA TRADING',
      date: today,
      active_module: state.route,
      sales_today_lkr: invs.filter((i) => i.invoice_date === today).reduce((s, i) => s + Number(i.total_lkr || 0), 0),
      sales_this_month_lkr: invs.filter((i) => i.invoice_date >= monthStart).reduce((s, i) => s + Number(i.total_lkr || 0), 0),
      customer_receivables_lkr: invs.reduce((s, i) => s + Number(i.balance_due_lkr || 0), 0),
      total_purchases_lkr: pos.reduce((s, p) => s + Number(p.subtotal_lkr || 0), 0),
      inventory_value_lkr: Math.round(invValue),
      low_stock_items: lowStock,
      cash_and_bank_accounts: accs,
      active_shipments: shps.slice(0, 10),
      operating_expenses_this_month_lkr: exps.filter((e) => e.expense_group === 'operating').reduce((s, e) => s + Number(e.amount_lkr || 0), 0),
    };
  }

  function renderAiMessages() {
    const box = $('ai-chat-log');
    if (!box) return;
    if (aiHistory.length === 0) {
      box.innerHTML = `<div style="font-size:13px;color:var(--text-muted);padding:12px;text-align:center;">Ask Claude AI anything about your sales, stock, Yiwu suppliers, landed costs, or cash flow.</div>`;
      return;
    }
    box.innerHTML = aiHistory.map((m) => `
      <div style="padding:10px 12px;border-radius:12px;font-size:13px;line-height:1.5;white-space:pre-wrap;${m.role === 'user' ? 'background:var(--z-navy);color:#ffffff;align-self:flex-end;max-width:88%;' : 'background:var(--bg-muted);color:var(--text);align-self:flex-start;max-width:95%;'}">${esc(m.text)}</div>
    `).join('');
    box.scrollTop = box.scrollHeight;
  }

  function openAiDrawer() {
    openSideDrawer('ZORVANT Claude AI', 'Live ERP intelligence powered by Anthropic Claude', `
      <div style="display:flex;flex-direction:column;gap:12px;height:100%;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn-xs ai-quick" data-q="Summarize today's sales, cash balance, and receivables.">Daily Summary</button>
          <button type="button" class="btn-xs ai-quick" data-q="Which low-stock products need reordering right now?">Low-Stock Alert</button>
          <button type="button" class="btn-xs ai-quick" data-q="Draft a polite WhatsApp payment reminder for overdue customers.">WhatsApp Reminder</button>
          <button type="button" class="btn-xs ai-quick" data-q="Review my active shipments and monthly operating expenses.">Shipments &amp; Costs</button>
        </div>

        <div id="ai-status-msg"></div>

        <div id="ai-chat-log" style="display:flex;flex-direction:column;gap:8px;min-height:240px;max-height:46vh;overflow-y:auto;padding:8px;border:1px solid var(--border);border-radius:12px;background:var(--bg-surface-solid);"></div>

        <form id="ai-form" style="display:flex;gap:8px;align-items:flex-end;">
          <textarea id="ai-prompt" rows="2" required placeholder="Ask Claude about your business data..." style="flex:1;resize:none;"></textarea>
          <button type="submit" id="ai-send-btn" class="btn btn-primary" style="padding:10px 14px;"><i data-lucide="sparkles" class="icon-xs"></i> Ask</button>
        </form>
      </div>
    `);

    renderAiMessages();

    const askClaude = async (question) => {
      const btn = $('ai-send-btn');
      const status = $('ai-status-msg');
      if (status) status.innerHTML = '';
      aiHistory.push({ role: 'user', text: question });
      renderAiMessages();
      if (btn) { btn.disabled = true; btn.textContent = 'Thinking...'; }

      try {
        const erpContext = await buildErpContext();
        const { data, error } = await sb.functions.invoke('claude-ai', {
          body: { prompt: question, erpContext },
        });
        if (error) {
          aiHistory.push({
            role: 'assistant',
            text: `Claude AI Edge Function ("claude-ai") is not deployed yet (${error.message}).\n\nTo activate:\n1. Open Supabase Dashboard → Edge Functions → Create "claude-ai"\n2. Paste claude-ai-edge-function.ts\n3. Add ANTHROPIC_API_KEY in Edge Function Secrets.`,
          });
        } else if (data && data.error) {
          aiHistory.push({ role: 'assistant', text: `Claude API Error: ${data.error}` });
        } else {
          aiHistory.push({ role: 'assistant', text: (data && data.reply) || 'No response.' });
        }
      } catch (err) {
        aiHistory.push({ role: 'assistant', text: `Error: ${err.message}` });
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="sparkles" class="icon-xs"></i> Ask'; }
        renderAiMessages();
        refreshIcons();
      }
    };

    document.querySelectorAll('.ai-quick').forEach((b) => {
      b.onclick = () => askClaude(b.getAttribute('data-q'));
    });

    if ($('ai-form')) {
      $('ai-form').onsubmit = (e) => {
        e.preventDefault();
        const q = $('ai-prompt').value.trim();
        if (!q) return;
        $('ai-prompt').value = '';
        askClaude(q);
      };
    }
  }

  // Wire topbar button if present
  const topBtn = $('top-ai-btn');
  if (topBtn) topBtn.onclick = openAiDrawer;
  window.NLT.openAiDrawer = openAiDrawer;
})();
