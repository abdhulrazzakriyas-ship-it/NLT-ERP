(function () {
  const cfg = window.NLT_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const MODULES = [
    { key: 'dashboard', label: 'Dashboard', group: 'OVERVIEW', icon: 'layout-dashboard', phase: 1 },
    { key: 'suppliers', label: 'Suppliers', group: 'IMPORTS & PROCUREMENT', icon: 'factory', phase: 2 },
    { key: 'yiwu', label: 'Yiwu District 3', perm: 'purchases', group: 'IMPORTS & PROCUREMENT', icon: 'store', phase: 2 },
    { key: 'purchases', label: 'Purchase Orders', group: 'IMPORTS & PROCUREMENT', icon: 'clipboard-list', phase: 2 },
    { key: 'cargo', label: 'Cargo & Shipments', group: 'IMPORTS & PROCUREMENT', icon: 'ship', phase: 2 },
    { key: 'landed_cost', label: 'Landed Costing', group: 'IMPORTS & PROCUREMENT', icon: 'calculator', phase: 3 },
    { key: 'inventory', label: 'Inventory Management', group: 'INVENTORY & PRICING', icon: 'boxes', phase: 4 },
    { key: 'inv_movements', target: 'inventory', tabKey: 'invTab', tabVal: 'movements', perm: 'inventory', label: 'Stock Movements', group: 'INVENTORY & PRICING', icon: 'arrow-left-right', phase: 4 },
    { key: 'inv_ops', target: 'inventory', tabKey: 'invTab', tabVal: 'ops', perm: 'inventory', label: 'Transfers & Stocktake', group: 'INVENTORY & PRICING', icon: 'sliders-horizontal', phase: 4 },
    { key: 'wh_settings', target: 'settings', tabKey: 'settingsTab', tabVal: 'warehouses', perm: 'settings', label: 'Warehouses', group: 'INVENTORY & PRICING', icon: 'warehouse', phase: 1 },
    { key: 'pricing', label: 'Pricing & Profit', group: 'INVENTORY & PRICING', icon: 'tags', phase: 4 },
    { key: 'sales', label: 'Sales & Invoices', group: 'SALES & CUSTOMERS', icon: 'receipt', phase: 5 },
    { key: 'sales_orders', target: 'sales', tabKey: 'salesTab', tabVal: 'orders', perm: 'sales', label: 'Sales Orders', group: 'SALES & CUSTOMERS', icon: 'shopping-cart', phase: 5 },
    { key: 'sales_returns', target: 'sales', tabKey: 'salesTab', tabVal: 'returns', perm: 'sales', label: 'Returns & Credit Notes', group: 'SALES & CUSTOMERS', icon: 'rotate-ccw', phase: 5 },
    { key: 'customers', label: 'Customers', group: 'SALES & CUSTOMERS', icon: 'users', phase: 5 },
    { key: 'cust_statements', target: 'documents', tabKey: 'docTab', tabVal: 'statements', perm: 'documents', label: 'Customer Statements', group: 'SALES & CUSTOMERS', icon: 'file-text', phase: 7 },
    { key: 'finance', label: 'Finance & Banking', group: 'FINANCE', icon: 'landmark', phase: 6 },
    { key: 'fin_receipts', target: 'finance', tabKey: 'finTab', tabVal: 'receipts', perm: 'finance', label: 'Customer Receipts', group: 'FINANCE', icon: 'arrow-down-left', phase: 6 },
    { key: 'fin_sup_pay', target: 'finance', tabKey: 'finTab', tabVal: 'sup_pay', perm: 'finance', label: 'Supplier Payments', group: 'FINANCE', icon: 'arrow-up-right', phase: 6 },
    { key: 'expenses', label: 'Operating Expenses', group: 'FINANCE', icon: 'wallet', phase: 6 },
    { key: 'fin_pnl', target: 'finance', tabKey: 'finTab', tabVal: 'pnl', perm: 'finance', label: 'Financial Statements', group: 'FINANCE', icon: 'pie-chart', phase: 6 },
    { key: 'reports', label: 'Reports & Analytics', group: 'REPORTS & ANALYTICS', icon: 'bar-chart-3', phase: 8 },
    { key: 'documents', label: 'Documents', group: 'ADMINISTRATION', icon: 'folder-open', phase: 7 },
    { key: 'whatsapp', label: 'WhatsApp', group: 'ADMINISTRATION', icon: 'message-circle', phase: 7 },
    { key: 'users', label: 'User Management', group: 'ADMINISTRATION', icon: 'shield-check', phase: 1 },
    { key: 'audit_logs', label: 'Audit Logs', group: 'ADMINISTRATION', icon: 'history', phase: 1 },
    { key: 'settings', label: 'Settings', group: 'ADMINISTRATION', icon: 'settings', phase: 1 },
  ];

  const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'cancel', 'export', 'print', 'share'];

  const state = {
    session: null,
    profile: null,
    permissions: {},
    settings: null,
    route: 'dashboard',
    settingsTab: 'business',
    authMode: 'signin',
    theme: localStorage.getItem('nlt_theme') || 'system',
    globalViewMode: localStorage.getItem('nlt_view_mode') === 'cards' ? 'cards' : 'table',
    search: '',
  };

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function applyTheme(mode) {
    state.theme = mode;
    localStorage.setItem('nlt_theme', mode);
    const dark =
      mode === 'dark' ||
      (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  }

  function can(mod, act) {
    if (!state.profile || !state.profile.is_active) return false;
    if (state.profile.role && state.profile.role.slug === 'owner') return true;
    return Boolean(state.permissions[mod] && state.permissions[mod][act]);
  }

  function showBanner(containerId, type, text) {
    const el = $(containerId);
    if (el) {
      el.innerHTML = text
        ? `<div class="banner ${type}"><span>${esc(text)}</span><button type="button" onclick="this.parentElement.remove()" style="border:none;background:none;color:inherit;cursor:pointer;font-weight:700;">✕</button></div>`
        : '';
    }
    if (text && (type === 'success' || type === 'error')) {
      const t = document.createElement('div');
      t.className = `toast-pill ${type}`;
      t.textContent = text;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 2800);
    }
  }

  function applyGlobalViewMode(mode) {
    const m = mode === 'cards' ? 'cards' : 'table';
    state.globalViewMode = m;
    state.supViewMode = m;
    state.custViewMode = m;
    state.invViewMode = m;
    localStorage.setItem('nlt_view_mode', m);
    document.body.classList.remove('view-compact');
  }

  function renderViewModeBar(currentMode, idPrefix) {
    const m = currentMode === 'cards' ? 'cards' : 'table';
    return `
      <div class="view-mode-bar" role="group" aria-label="View Mode">
        ${[
          ['table', 'Table View'],
          ['cards', 'Card View'],
        ].map(([k, l]) => `<button type="button" class="view-mode-btn ${m === k ? 'active' : ''}" data-vm-${idPrefix}="${k}">${l}</button>`).join('')}
      </div>`;
  }

  function updateOnlinePill() {
    const pill = $('sync-pill');
    if (!pill) return;
    if (navigator.onLine) {
      pill.className = 'pill pill-online';
      pill.textContent = '● Synced';
    } else {
      pill.className = 'pill pill-offline';
      pill.textContent = '● Offline';
    }
  }

  function showOnlyView(viewId) {
    ['loading-view', 'auth-view', 'status-view', 'erp-view'].forEach((id) => {
      $(id).classList.toggle('hidden', id !== viewId);
    });
    $('bottom-nav').classList.toggle('hidden', viewId !== 'erp-view');
  }

  async function loadSessionAndProfile() {
    const { data } = await sb.auth.getSession();
    state.session = data.session;
    if (!state.session) {
      showOnlyView('auth-view');
      return;
    }

    const { data: profData, error: profErr } = await sb
      .from('user_profiles')
      .select('*, role:roles(*)')
      .eq('id', state.session.user.id)
      .maybeSingle();

    if (profErr) {
      $('status-title').textContent = 'Database Migration Required';
      $('status-body').textContent =
        'Your Supabase connection is working, but Phase 1 tables were not found. Run 0001_phase1_foundation.sql in your Supabase SQL Editor, then refresh.';
      $('status-detail').textContent = profErr.message;
      $('status-detail').classList.remove('hidden');
      showOnlyView('status-view');
      return;
    }

    let prof = profData;
    if (!prof) {
      await sb.rpc('bootstrap_my_profile');
      const retry = await sb
        .from('user_profiles')
        .select('*, role:roles(*)')
        .eq('id', state.session.user.id)
        .maybeSingle();
      prof = retry.data;
    }

    if (!prof) {
      $('status-title').textContent = 'User Profile Not Found';
      $('status-body').textContent =
        'You are signed in, but your profile row in public.user_profiles is missing. Run FULL_DATABASE_SETUP.sql (or the bootstrap SQL) in Supabase SQL Editor, then refresh.';
      $('status-detail').classList.add('hidden');
      showOnlyView('status-view');
      return;
    }

    state.profile = prof;
    if (!prof.is_active) {
      $('status-title').textContent = 'Account Pending Approval';
      $('status-body').textContent =
        `Your account (${prof.email}) is registered. An Owner or Administrator must assign your role and activate your account in Users & Roles.`;
      $('status-detail').classList.add('hidden');
      showOnlyView('status-view');
      return;
    }

    state.permissions = {};
    if (prof && prof.role_id) {
      const { data: perms } = await sb
        .from('role_permissions')
        .select('*')
        .eq('role_id', prof.role_id);
      (perms || []).forEach((p) => {
        if (!state.permissions[p.module]) state.permissions[p.module] = {};
        state.permissions[p.module][p.action] = p.allowed;
      });
    }

    const { data: settings } = await sb.from('business_settings').select('*').eq('id', 1).maybeSingle();
    state.settings = settings;

    const { data: fxRows } = await sb
      .from('exchange_rates')
      .select('from_currency, rate')
      .eq('to_currency', 'LKR')
      .order('effective_date', { ascending: false })
      .limit(10);
    if ($('fx-pill') && fxRows) {
      const usd = fxRows.find((r) => r.from_currency === 'USD');
      const cny = fxRows.find((r) => r.from_currency === 'CNY');
      const parts = [];
      if (usd) parts.push(`USD ${Number(usd.rate).toFixed(2)}`);
      if (cny) parts.push(`CNY ${Number(cny.rate).toFixed(2)}`);
      $('fx-pill').textContent = parts.length > 0 ? parts.join(' • ') : 'Set FX Rates';
    }

    const bizName = (settings && settings.business_name) || 'NEXUZ LANKA TRADING';
    $('sidebar-biz-name').textContent = bizName;
    $('mobile-biz-name').textContent = bizName;
    const displayName = (prof && (prof.full_name || prof.email)) || 'User';
    $('sidebar-user-name').textContent = displayName;
    if ($('sidebar-user-avatar')) $('sidebar-user-avatar').textContent = displayName.slice(0, 1).toUpperCase();
    if ($('top-user-avatar')) $('top-user-avatar').textContent = displayName.slice(0, 1).toUpperCase();
    if ($('top-user-name')) $('top-user-name').textContent = displayName.split(' ')[0];
    $('sidebar-user-role').textContent = (prof && prof.role && prof.role.name) || 'Pending Role';

    showOnlyView('erp-view');
    const hashRoute = window.location.hash.replace('#', '');
    navigate(hashRoute || 'dashboard', false);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function renderSkeleton() {
    return `
      <div class="grid grid-4" style="margin-bottom:16px;">
        <div class="skeleton" style="height:110px;"></div>
        <div class="skeleton" style="height:110px;"></div>
        <div class="skeleton" style="height:110px;"></div>
        <div class="skeleton" style="height:110px;"></div>
      </div>
      <div class="skeleton" style="height:260px;"></div>`;
  }

  function openModal(title, bodyHtml, footHtml) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    $('modal-foot').innerHTML = footHtml || '<button type="button" class="btn" id="modal-ok-close">Close</button>';
    $('zorvant-modal').classList.remove('hidden');
    if ($('modal-ok-close')) $('modal-ok-close').onclick = closeModal;
    refreshIcons();
  }

  function closeModal() {
    $('zorvant-modal').classList.add('hidden');
  }

  function renderNav() {
    const q = state.search.trim().toLowerCase();
    const visible = MODULES.filter((m) => can(m.perm || m.key, 'view') && (!q || m.label.toLowerCase().includes(q)));
    const groups = {};
    visible.forEach((m) => {
      if (!groups[m.group]) groups[m.group] = [];
      groups[m.group].push(m);
    });

    const collapsedGroups = JSON.parse(localStorage.getItem('nlt_collapsed_groups') || '{}');

    const html = Object.entries(groups)
      .map(([g, items]) => {
        const isClosed = Boolean(collapsedGroups[g]);
        return `
      <div>
        <button type="button" class="nav-group-btn hide-collapsed ${isClosed ? 'is-closed' : ''}" data-group-toggle="${esc(g)}">
          <span>${esc(g)}</span>
          <i data-lucide="chevron-down" class="icon-xs"></i>
        </button>
        <div class="nav-group-items ${isClosed ? 'collapsed-group' : ''}" style="max-height:${items.length * 46}px;">
        ${items
          .map(
            (m) => `
          <button type="button" class="nav-item ${state.route === m.key ? 'active' : ''}" data-route="${m.key}" title="${esc(m.label)}">
            <span class="nav-item-left">
              <i data-lucide="${esc(m.icon)}" class="icon-sm"></i>
              <span class="hide-collapsed">${esc(m.label)}</span>
            </span>
          </button>`
          )
          .join('')}
        </div>
      </div>`;
      })
      .join('');

    $('sidebar-nav').innerHTML = html;
    $('drawer-nav').innerHTML = html;

    document.querySelectorAll('[data-group-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const grp = btn.getAttribute('data-group-toggle');
        const map = JSON.parse(localStorage.getItem('nlt_collapsed_groups') || '{}');
        map[grp] = !map[grp];
        localStorage.setItem('nlt_collapsed_groups', JSON.stringify(map));
        renderNav();
      };
    });

    document.querySelectorAll('[data-route]').forEach((btn) => {
      btn.onclick = () => {
        navigate(btn.getAttribute('data-route'));
        $('mobile-drawer').classList.add('hidden');
      };
      btn.classList.toggle('active', btn.getAttribute('data-route') === state.route);
    });
    refreshIcons();
  }

  // Global Custom Animated Dropdown Enhancer (replaces native Desktop & iPhone pickers)
  let activeSelectMenu = null;
  function closeAllSelectMenus() {
    if (activeSelectMenu) {
      activeSelectMenu.menu.remove();
      if (activeSelectMenu.bg) activeSelectMenu.bg.remove();
      activeSelectMenu.wrap.classList.remove('open');
      activeSelectMenu = null;
    }
  }

  function enhanceSelects(root = document) {
    root.querySelectorAll('select:not([multiple]):not(.nlt-native-select)').forEach((sel) => {
      sel.classList.add('nlt-native-select');
      const wrap = document.createElement('div');
      wrap.className = 'nlt-select';
      if (sel.style.width) wrap.style.width = sel.style.width;
      sel.parentNode.insertBefore(wrap, sel);
      wrap.appendChild(sel);

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'nlt-select-trigger';
      trigger.disabled = sel.disabled;
      if (sel.style.padding) trigger.style.padding = sel.style.padding;
      if (sel.style.fontSize) trigger.style.fontSize = sel.style.fontSize;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'nlt-select-label';
      const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chev.setAttribute('viewBox', '0 0 24 24');
      chev.setAttribute('fill', 'none');
      chev.setAttribute('stroke', 'currentColor');
      chev.setAttribute('stroke-width', '2.2');
      chev.setAttribute('class', 'nlt-select-chev');
      chev.innerHTML = '<polyline points="6 9 12 15 18 9"></polyline>';
      trigger.appendChild(labelSpan);
      trigger.appendChild(chev);
      wrap.appendChild(trigger);

      const syncLabel = () => {
        const opt = sel.selectedOptions[0];
        labelSpan.textContent = opt ? opt.textContent : 'Select...';
        trigger.disabled = sel.disabled;
      };
      syncLabel();
      sel.addEventListener('change', syncLabel);

      trigger.onclick = (e) => {
        e.stopPropagation();
        if (sel.disabled) return;
        const wasOpen = wrap.classList.contains('open');
        closeAllSelectMenus();
        if (wasOpen) return;

        wrap.classList.add('open');
        const isMobile = window.innerWidth <= 768;
        let bg = null;
        if (isMobile) {
          bg = document.createElement('div');
          bg.className = 'nlt-select-sheet-bg';
          bg.onclick = closeAllSelectMenus;
          document.body.appendChild(bg);
        }

        const menu = document.createElement('div');
        menu.className = 'nlt-select-menu';
        const rect = trigger.getBoundingClientRect();
        if (!isMobile) {
          const spaceBelow = window.innerHeight - rect.bottom;
          menu.style.width = `${Math.max(rect.width, 200)}px`;
          menu.style.left = `${Math.min(rect.left, window.innerWidth - Math.max(rect.width, 210) - 10)}px`;
          if (spaceBelow < 220 && rect.top > 240) {
            menu.style.bottom = `${window.innerHeight - rect.top + 6}px`;
          } else {
            menu.style.top = `${rect.bottom + 6}px`;
          }
        }

        const opts = Array.from(sel.options);
        let searchInp = null;
        if (opts.length >= 6 || isMobile) {
          const sWrap = document.createElement('div');
          sWrap.className = 'nlt-select-search';
          searchInp = document.createElement('input');
          searchInp.type = 'search';
          searchInp.placeholder = 'Search options...';
          sWrap.appendChild(searchInp);
          menu.appendChild(sWrap);
        }

        const list = document.createElement('div');
        list.className = 'nlt-select-opts';

        const renderOpts = (q = '') => {
          const term = q.trim().toLowerCase();
          list.innerHTML = '';
          opts
            .filter((o) => !term || o.textContent.toLowerCase().includes(term))
            .forEach((o) => {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `nlt-select-opt ${o.value === sel.value ? 'selected' : ''}`;
              btn.innerHTML = `<span>${esc(o.textContent)}</span>${o.value === sel.value ? '<span>✓</span>' : ''}`;
              btn.onclick = () => {
                sel.value = o.value;
                syncLabel();
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                closeAllSelectMenus();
              };
              list.appendChild(btn);
            });
        };
        renderOpts('');
        menu.appendChild(list);
        document.body.appendChild(menu);
        if (searchInp) {
          searchInp.oninput = (ev) => renderOpts(ev.target.value);
          if (!isMobile) setTimeout(() => searchInp.focus(), 20);
        }
        activeSelectMenu = { menu, bg, wrap };
      };
    });
  }

  window.addEventListener('resize', () => {
    closeAllSelectMenus();
  });

  document.addEventListener('click', (e) => {
    if (activeSelectMenu && !e.target.closest('.nlt-select-menu') && !e.target.closest('.nlt-select')) {
      closeAllSelectMenus();
    }
  });

  // Auto-enhance dynamically inserted <select> elements (e.g. PO/Invoice lines, drawers)
  const selectObserver = new MutationObserver(() => enhanceSelects(document));

  function openSideDrawer(title, subtitle, bodyHtml) {
    closeAllSelectMenus();
    $('side-drawer-title').textContent = title;
    $('side-drawer-sub').textContent = subtitle || '';
    $('side-drawer-body').innerHTML = bodyHtml;
    $('side-drawer-backdrop').classList.remove('hidden');
    enhanceSelects($('side-drawer-body'));
    refreshIcons();
  }

  function closeSideDrawer() {
    $('side-drawer-backdrop').classList.add('hidden');
  }

  function animateCountUps() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll('[data-countup]').forEach((el) => {
      if (el.getAttribute('data-counted') === '1') return;
      el.setAttribute('data-counted', '1');
      const target = Number(el.getAttribute('data-countup')) || 0;
      const prefix = el.getAttribute('data-prefix') || '';
      const suffix = el.getAttribute('data-suffix') || '';
      if (target === 0) return;
      const start = performance.now();
      const dur = 450;
      const tick = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const ease = 1 - Math.pow(1 - t, 3);
        el.textContent = `${prefix}${Math.round(target * ease).toLocaleString()}${suffix}`;
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    let cls = 'status-badge';
    if (['approved', 'completed', 'paid', 'active', 'matched', 'delivered', 'sent', 'released', 'approved_restocked'].includes(s)) cls += ' status-success';
    else if (['draft', 'preparing', 'pending', 'partial', 'pending_inspection', 'in_transit', 'shipped', 'customs_clearance'].includes(s)) cls += ' status-warn';
    else if (['cancelled', 'failed', 'rejected', 'damaged', 'unsellable', 'unpaid'].includes(s)) cls += ' status-danger';
    else cls += ' status-info';
    return `<span class="${cls}">${esc(s.replace(/_/g, ' '))}</span>`;
  }

  function emptyState(icon, title, sub) {
    return `
      <div class="empty-state">
        <div class="empty-state-icon"><i data-lucide="${esc(icon)}" class="icon-sm"></i></div>
        <div style="font-weight:600;color:var(--text);margin-bottom:4px;">${esc(title)}</div>
        <div style="font-size:13px;">${esc(sub)}</div>
      </div>`;
  }

  function openPrintPreview(title, subtitle, bodyHtml) {
    const company = (state.settings && state.settings.business_name) || 'NEXUZ LANKA TRADING (PVT) LTD';
    const address = (state.settings && state.settings.address) || 'Sri Lanka';
    const phone = (state.settings && state.settings.phone) || '';
    const stamp = new Date().toLocaleString();
    const docHtml = `
      <div class="a4-doc">
        <div class="a4-doc-head">
          <div class="a4-doc-brand">
            <img src="./zorvant-logo.png" alt="ZORVANT" />
            <div>
              <div style="font-size:15px;font-weight:800;letter-spacing:0.02em;">${esc(company)}</div>
              <div style="font-size:11px;color:#4b5563;">${esc(address)}${phone ? ' • ' + esc(phone) : ''}</div>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:15px;font-weight:800;color:#111827;">${esc(title)}</div>
            <div style="font-size:11.5px;color:#4b5563;">${esc(subtitle || '')}</div>
            <div style="font-size:10.5px;color:#6b7280;margin-top:2px;">Printed: ${esc(stamp)}</div>
          </div>
        </div>
        ${bodyHtml}
      </div>`;

    const printArea = $('nlt-print-area');
    if (printArea) printArea.innerHTML = docHtml;

    openModal(
      `Print / PDF — ${title}`,
      `<div style="max-height:65vh;overflow:auto;">${docHtml}</div>`,
      `<button type="button" class="btn" onclick="window.NLT.closeModal()">Close</button>
       <button type="button" id="nlt-do-print" class="btn btn-primary"><i data-lucide="printer" class="icon-xs"></i> Print / Save PDF</button>`
    );
    const btn = $('nlt-do-print');
    if (btn) btn.onclick = () => window.print();
    refreshIcons();
  }

  function confirmDelete(label, onConfirm) {
    openModal(
      'Confirm Delete',
      `<p style="margin:0;font-size:14px;">Are you sure you want to delete <strong>${esc(label)}</strong>? This action cannot be undone.</p>`,
      `<button type="button" class="btn" onclick="window.NLT.closeModal()">Cancel</button>
       <button type="button" id="nlt-confirm-del-btn" class="btn btn-danger"><i data-lucide="trash-2" class="icon-xs"></i> Delete</button>`
    );
    const btn = $('nlt-confirm-del-btn');
    if (btn) {
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'Deleting...';
        closeModal();
        await onConfirm();
      };
    }
    refreshIcons();
  }

  function actionButtons({ id, viewCls, editCls, pdfCls, delCls, showView = true, showEdit = true, showPdf = true, showDel = true, extra = '' }) {
    return `<div class="action-btns" onclick="event.stopPropagation()">
      ${showView && viewCls ? `<button type="button" class="btn-xs btn-act-view ${viewCls}" data-id="${esc(id)}" title="View"><i data-lucide="eye" style="width:13px;height:13px;"></i><span>View</span></button>` : ''}
      ${showEdit && editCls ? `<button type="button" class="btn-xs btn-act-edit ${editCls}" data-id="${esc(id)}" title="Edit"><i data-lucide="pencil" style="width:13px;height:13px;"></i><span>Edit</span></button>` : ''}
      ${showPdf && pdfCls ? `<button type="button" class="btn-xs btn-act-pdf ${pdfCls}" data-id="${esc(id)}" title="PDF / Print"><i data-lucide="printer" style="width:13px;height:13px;"></i><span>PDF</span></button>` : ''}
      ${extra}
      ${showDel && delCls ? `<button type="button" class="btn-xs btn-act-del ${delCls}" data-id="${esc(id)}" title="Delete"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>` : ''}
    </div>`;
  }

  const routeHandlers = {};
  const registerRoute = (key, fn) => {
    routeHandlers[key] = fn;
  };

  async function fetchAll(table, selectStr = '*', orderCol = 'created_at', asc = false) {
    const all = [];
    const step = 1000;
    for (let from = 0; from < 10000; from += step) {
      const { data, error } = await sb.from(table).select(selectStr).order(orderCol, { ascending: asc }).range(from, from + step - 1);
      if (error) return { data: all, error };
      if (!data || data.length === 0) break;
      all.push(...data);
      if (data.length < step) break;
    }
    return { data: all, error: null };
  }

  window.NLT = {
    sb, state, can, esc, showBanner, $, registerRoute, refreshIcons,
    openModal, closeModal, openSideDrawer, closeSideDrawer,
    openPrintPreview, confirmDelete, actionButtons, fetchAll,
    animateCountUps, statusBadge, emptyState, renderViewModeBar, applyGlobalViewMode,
    navigate: (r) => navigate(r),
  };

  async function navigate(route, pushHash = true) {
    closeAllSelectMenus();
    closeSideDrawer();
    const mod = MODULES.find((m) => m.key === route);
    if (mod && mod.tabKey) state[mod.tabKey] = mod.tabVal;
    const effectiveRoute = (mod && mod.target) ? mod.target : (MODULES.some((m) => m.key === route) ? route : 'dashboard');
    state.route = mod ? mod.key : effectiveRoute;
    if (pushHash) window.location.hash = state.route;
    if ($('crumb-current')) $('crumb-current').textContent = mod ? mod.label : 'Dashboard';
    if ($('mobile-biz-name')) $('mobile-biz-name').textContent = mod ? mod.label : 'Dashboard';
    renderNav();
    $('page-content').innerHTML = renderSkeleton();

    try {
      if (routeHandlers[effectiveRoute]) await routeHandlers[effectiveRoute]();
      else if (effectiveRoute === 'dashboard') await renderDashboard();
      else if (effectiveRoute === 'settings') await renderSettings();
      else if (effectiveRoute === 'users') await renderUsers();
      else if (effectiveRoute === 'audit_logs') await renderAuditLogs();
      else renderPhasePlaceholder(effectiveRoute);
    } catch (err) {
      $('page-content').innerHTML = `<div class="banner error"><span>${esc(err && err.message ? err.message : String(err))}</span></div>`;
    }
    // Re-trigger page entrance animation cleanly
    if (window.NLT && window.NLT.injectModuleScene) {
      window.NLT.injectModuleScene(effectiveRoute);
    }
    const pc = $('page-content');
    pc.style.animation = 'none';
    void pc.offsetWidth;
    pc.style.animation = '';
    animateCountUps();
    enhanceSelects($('page-content'));
    refreshIcons();
  }

  function renderPhasePlaceholder(key) {
    const mod = MODULES.find((m) => m.key === key);
    $('page-content').innerHTML = `
      <div class="card" style="max-width:640px;">
        <h2 style="margin:0 0 8px;">${esc(mod ? mod.label : key)}</h2>
        <p style="margin:0;color:var(--text-muted);font-size:14px;">
          Scheduled for <strong>Phase ${mod ? mod.phase : ''}</strong>. Phase 1 (Foundation, Auth, RBAC, Settings, Audit Logs) is active now.
        </p>
      </div>`;
  }

  async function renderDashboard() {
    const [w, a, u, r] = await Promise.all([
      sb.from('warehouses').select('*', { count: 'exact', head: true }),
      sb.from('cash_accounts').select('*', { count: 'exact', head: true }),
      sb.from('user_profiles').select('*', { count: 'exact', head: true }),
      sb.from('roles').select('*', { count: 'exact', head: true }),
    ]);
    const s = state.settings || {};

    $('page-content').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:18px;">
        <div>
          <h1 style="margin:0;font-size:24px;">${esc(s.business_name || 'NEXUZ LANKA TRADING')}</h1>
          <p style="margin:4px 0 0;font-size:13.5px;color:var(--text-muted);">Phase 1 Foundation — Live Supabase ERP Environment</p>
        </div>
        <span class="pill pill-online">Signed in as ${esc(state.profile?.role?.name || 'User')}</span>
      </div>

      <div class="grid grid-4" style="margin-bottom:18px;">
        <div class="card">
          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Base Currency &amp; FY</div>
          <div style="font-size:22px;font-weight:700;margin:6px 0 2px;">${esc(s.base_currency || 'LKR')}</div>
          <div style="font-size:12px;color:var(--text-muted);">Valuation: ${esc(s.inventory_valuation_method || 'FIFO')} • FY Month ${esc(s.financial_year_start_month || 4)}</div>
        </div>
        <div class="card">
          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Warehouses</div>
          <div style="font-size:22px;font-weight:700;margin:6px 0 2px;">${w.count ?? 0}</div>
          <div style="font-size:12px;color:var(--text-muted);">Configured storage locations</div>
        </div>
        <div class="card">
          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Cash &amp; Bank Accounts</div>
          <div style="font-size:22px;font-weight:700;margin:6px 0 2px;">${a.count ?? 0}</div>
          <div style="font-size:12px;color:var(--text-muted);">Active financial accounts</div>
        </div>
        <div class="card">
          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">Users &amp; Roles</div>
          <div style="font-size:22px;font-weight:700;margin:6px 0 2px;">${u.count ?? 0} / ${r.count ?? 0}</div>
          <div style="font-size:12px;color:var(--text-muted);">Registered users / RBAC roles</div>
        </div>
      </div>

      <div class="grid grid-3">
        <button type="button" class="card" style="text-align:left;cursor:pointer;" data-jump="settings">
          <strong style="display:block;margin-bottom:6px;">Business Settings</strong>
          <span style="font-size:13px;color:var(--text-muted);">Configure company profile, exchange rates, warehouses, categories, and accounts.</span>
        </button>
        <button type="button" class="card" style="text-align:left;cursor:pointer;" data-jump="users">
          <strong style="display:block;margin-bottom:6px;">Users &amp; Permissions</strong>
          <span style="font-size:13px;color:var(--text-muted);">Approve staff accounts, assign roles, and edit module permissions.</span>
        </button>
        <button type="button" class="card" style="text-align:left;cursor:pointer;" data-jump="audit_logs">
          <strong style="display:block;margin-bottom:6px;">Audit Trail</strong>
          <span style="font-size:13px;color:var(--text-muted);">Review immutable audit logs of configuration and permission changes.</span>
        </button>
      </div>`;

    document.querySelectorAll('[data-jump]').forEach((b) => {
      b.onclick = () => navigate(b.getAttribute('data-jump'));
    });
  }

  async function renderSettings() {
    const [sRes, rRes, wRes, pcRes, ecRes, accRes] = await Promise.all([
      sb.from('business_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('exchange_rates').select('*').order('effective_date', { ascending: false }).limit(50),
      sb.from('warehouses').select('*').order('name'),
      sb.from('product_categories').select('*').order('name'),
      sb.from('expense_categories').select('*').order('name'),
      sb.from('cash_accounts').select('*').order('name'),
    ]);

    const s = sRes.data || {};
    state.settings = s;
    const canEdit = can('settings', 'edit');
    const dis = canEdit ? '' : 'disabled';

    const tabs = [
      ['business', 'Business Profile'],
      ['currencies', 'Exchange Rates'],
      ['warehouses', 'Warehouses'],
      ['categories', 'Categories'],
      ['accounts', 'Cash & Bank'],
    ];

    let tabBody = '';
    if (state.settingsTab === 'business') {
      tabBody = `
        <form id="biz-form" class="card" style="display:flex;flex-direction:column;gap:14px;">
          <div class="grid grid-2">
            <div class="field"><label>Business Name</label><input id="s-bname" ${dis} required value="${esc(s.business_name || '')}" /></div>
            <div class="field"><label>Legal Name</label><input id="s-lname" ${dis} required value="${esc(s.legal_name || '')}" /></div>
            <div class="field"><label>Phone</label><input id="s-phone" ${dis} value="${esc(s.phone || '')}" /></div>
            <div class="field"><label>WhatsApp</label><input id="s-wa" ${dis} value="${esc(s.whatsapp || '')}" /></div>
            <div class="field"><label>Email</label><input id="s-email" type="email" ${dis} value="${esc(s.email || '')}" /></div>
            <div class="field"><label>Tax / VAT Reg No</label><input id="s-taxno" ${dis} value="${esc(s.tax_reg_no || '')}" /></div>
            <div class="field" style="grid-column:1/-1;"><label>Address</label><input id="s-addr" ${dis} value="${esc(s.address || '')}" /></div>
          </div>
          <div class="grid grid-3">
            <div class="field"><label>Inventory Valuation</label>
              <select id="s-val" ${dis}>
                <option value="FIFO" ${s.inventory_valuation_method === 'FIFO' ? 'selected' : ''}>FIFO</option>
                <option value="WEIGHTED_AVERAGE" ${s.inventory_valuation_method === 'WEIGHTED_AVERAGE' ? 'selected' : ''}>Weighted Average</option>
              </select>
            </div>
            <div class="field"><label>Financial Year Start</label>
              <select id="s-fy" ${dis}>
                <option value="4" ${Number(s.financial_year_start_month) === 4 ? 'selected' : ''}>April (Sri Lanka Standard)</option>
                <option value="1" ${Number(s.financial_year_start_month) === 1 ? 'selected' : ''}>January (Calendar Year)</option>
              </select>
            </div>
            <div class="field"><label>Default Tax Rate (%)</label><input id="s-taxrate" type="number" step="0.01" ${dis} value="${esc(s.default_tax_rate ?? 0)}" /></div>
          </div>
          <div class="grid grid-4">
            <div class="field"><label>Invoice Prefix</label><input id="s-pinv" ${dis} value="${esc(s.invoice_prefix || 'INV-')}" /></div>
            <div class="field"><label>PO Prefix</label><input id="s-ppo" ${dis} value="${esc(s.po_prefix || 'PO-')}" /></div>
            <div class="field"><label>Shipment Prefix</label><input id="s-pshp" ${dis} value="${esc(s.shipment_prefix || 'SHP-')}" /></div>
            <div class="field"><label>Delivery Note Prefix</label><input id="s-pdn" ${dis} value="${esc(s.delivery_note_prefix || 'DN-')}" /></div>
          </div>
          ${canEdit ? `<div style="display:flex;justify-content:flex-end;"><button type="submit" class="btn btn-primary">Save Settings</button></div>` : ''}
        </form>`;
    } else if (state.settingsTab === 'currencies') {
      tabBody = `
        ${canEdit ? `
        <form id="rate-form" class="card grid grid-4" style="margin-bottom:14px;align-items:end;">
          <div class="field"><label>From</label><select id="r-from"><option value="CNY">CNY</option><option value="USD">USD</option><option value="EUR">EUR</option></select></div>
          <div class="field"><label>Rate (in LKR)</label><input id="r-val" type="number" step="0.0001" required placeholder="42.50" /></div>
          <div class="field"><label>Effective Date</label><input id="r-date" type="date" required value="${new Date().toISOString().slice(0, 10)}" /></div>
          <button type="submit" class="btn btn-primary">Add Rate</button>
        </form>` : ''}
        <div class="card table-wrap">
          <table>
            <thead><tr><th>Pair</th><th>Rate</th><th>Effective Date</th><th>Source</th></tr></thead>
            <tbody>
              ${(rRes.data || []).length === 0 ? `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">No exchange rates recorded yet.</td></tr>` : (rRes.data || []).map((r) => `<tr><td><strong>${esc(r.from_currency)} → ${esc(r.to_currency)}</strong></td><td>${Number(r.rate).toFixed(4)}</td><td>${esc(r.effective_date)}</td><td>${esc(r.source || '—')}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (state.settingsTab === 'warehouses') {
      tabBody = `
        ${canEdit ? `
        <form id="wh-form" class="card grid grid-4" style="margin-bottom:14px;align-items:end;">
          <div class="field"><label>Code</label><input id="w-code" required placeholder="WH-02" /></div>
          <div class="field"><label>Name</label><input id="w-name" required placeholder="Kandy Warehouse" /></div>
          <div class="field"><label>Address</label><input id="w-addr" placeholder="Address" /></div>
          <button type="submit" class="btn btn-primary">Add Warehouse</button>
        </form>` : ''}
        <div class="grid grid-2">
          ${(wRes.data || []).map((w) => `<div class="card"><strong>${esc(w.name)} (${esc(w.code)})</strong><div style="font-size:12.5px;color:var(--text-muted);margin-top:4px;">${esc(w.address || 'No address')}</div></div>`).join('')}
        </div>`;
    } else if (state.settingsTab === 'categories') {
      tabBody = `
        <div class="grid grid-2">
          <div class="card">
            <h3 style="margin:0 0 10px;">Product Categories</h3>
            ${canEdit ? `<form id="pc-form" style="display:flex;gap:8px;margin-bottom:12px;"><input id="pc-name" required placeholder="New product category..." /><button type="submit" class="btn btn-primary">Add</button></form>` : ''}
            ${(pcRes.data || []).length === 0 ? `<p style="color:var(--text-muted);font-size:13px;">No product categories yet.</p>` : (pcRes.data || []).map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);font-size:13.5px;">${esc(c.name)}</div>`).join('')}
          </div>
          <div class="card">
            <h3 style="margin:0 0 10px;">Expense Categories</h3>
            ${canEdit ? `<form id="ec-form" style="display:flex;gap:8px;margin-bottom:12px;"><input id="ec-name" required placeholder="New expense category..." /><select id="ec-grp" style="width:130px;"><option value="operating">Operating</option><option value="import">Import</option><option value="capital">Capital</option><option value="owner">Owner</option></select><button type="submit" class="btn btn-primary">Add</button></form>` : ''}
            ${(ecRes.data || []).map((c) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;font-size:13.5px;"><span>${esc(c.name)}</span><span class="phase-tag">${esc(c.expense_group)}</span></div>`).join('')}
          </div>
        </div>`;
    } else if (state.settingsTab === 'accounts') {
      tabBody = `
        ${canEdit ? `
        <form id="acc-form" class="card grid grid-4" style="margin-bottom:14px;align-items:end;">
          <div class="field"><label>Account Name</label><input id="a-name" required placeholder="Commercial Bank LKR" /></div>
          <div class="field"><label>Type</label><select id="a-type"><option value="bank">Bank</option><option value="cash">Cash</option><option value="mobile_wallet">Mobile Wallet</option><option value="other">Other</option></select></div>
          <div class="field"><label>Opening Balance</label><input id="a-bal" type="number" step="0.01" value="0" /></div>
          <button type="submit" class="btn btn-primary">Add Account</button>
        </form>` : ''}
        <div class="grid grid-3">
          ${(accRes.data || []).map((a) => `<div class="card"><div style="display:flex;justify-content:space-between;"><strong>${esc(a.name)}</strong><span class="phase-tag">${esc(a.account_type)}</span></div><div style="font-size:18px;font-weight:700;margin-top:6px;">${esc(a.currency)} ${Number(a.current_balance).toLocaleString()}</div></div>`).join('')}
        </div>`;
    }

    $('page-content').innerHTML = `
      <h1 style="margin:0 0 4px;font-size:24px;">Settings</h1>
      <p style="margin:0 0 14px;font-size:13.5px;color:var(--text-muted);">Central ERP configuration, display density, currencies, warehouses, categories, and accounts.</p>
      <div class="card" style="margin-bottom:14px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
        <div>
          <strong style="font-size:14px;">ERP Display Mode (Whole System)</strong>
          <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Choose between balanced Table View (comfortable compact rows) and Card View.</div>
        </div>
        ${renderViewModeBar(state.globalViewMode, 'global')}
      </div>
      <div id="settings-banner"></div>
      <div class="tabs">
        ${tabs.map(([k, l]) => `<button type="button" class="tab-btn ${state.settingsTab === k ? 'active' : ''}" data-stab="${k}">${l}</button>`).join('')}
      </div>
      ${tabBody}`;

    document.querySelectorAll('[data-vm-global]').forEach((b) => {
      b.onclick = () => {
        applyGlobalViewMode(b.getAttribute('data-vm-global'));
        renderSettings();
        showBanner('settings-banner', 'success', `ERP switched to ${state.globalViewMode === 'cards' ? 'Card View' : 'Table View'}.`);
      };
    });

    document.querySelectorAll('[data-stab]').forEach((b) => {
      b.onclick = () => { state.settingsTab = b.getAttribute('data-stab'); renderSettings(); };
    });

    if ($('biz-form')) {
      $('biz-form').onsubmit = async (e) => {
        e.preventDefault();
        const payload = {
          business_name: $('s-bname').value.trim(),
          legal_name: $('s-lname').value.trim(),
          phone: $('s-phone').value.trim(),
          whatsapp: $('s-wa').value.trim(),
          email: $('s-email').value.trim(),
          tax_reg_no: $('s-taxno').value.trim(),
          address: $('s-addr').value.trim(),
          inventory_valuation_method: $('s-val').value,
          financial_year_start_month: Number($('s-fy').value),
          default_tax_rate: Number($('s-taxrate').value) || 0,
          invoice_prefix: $('s-pinv').value.trim(),
          po_prefix: $('s-ppo').value.trim(),
          shipment_prefix: $('s-pshp').value.trim(),
          delivery_note_prefix: $('s-pdn').value.trim(),
        };
        const { error } = await sb.from('business_settings').update(payload).eq('id', 1);
        if (error) return showBanner('settings-banner', 'error', error.message);
        await sb.rpc('log_audit_event', { p_module: 'settings', p_action: 'update', p_record_id: '1', p_record_label: payload.business_name, p_new_values: payload });
        state.settings = { ...state.settings, ...payload };
        $('sidebar-biz-name').textContent = payload.business_name;
        showBanner('settings-banner', 'success', 'Business settings saved to Supabase.');
      };
    }

    if ($('rate-form')) {
      $('rate-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.from('exchange_rates').insert({
          from_currency: $('r-from').value,
          to_currency: 'LKR',
          rate: Number($('r-val').value),
          effective_date: $('r-date').value,
        });
        if (error) return showBanner('settings-banner', 'error', error.message);
        await renderSettings();
        showBanner('settings-banner', 'success', 'Exchange rate added.');
      };
    }

    if ($('wh-form')) {
      $('wh-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.from('warehouses').insert({
          code: $('w-code').value.trim().toUpperCase(),
          name: $('w-name').value.trim(),
          address: $('w-addr').value.trim() || null,
        });
        if (error) return showBanner('settings-banner', 'error', error.message);
        await renderSettings();
        showBanner('settings-banner', 'success', 'Warehouse added.');
      };
    }

    if ($('pc-form')) {
      $('pc-form').onsubmit = async (e) => {
        e.preventDefault();
        const name = $('pc-name').value.trim();
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const { error } = await sb.from('product_categories').insert({ name, slug });
        if (error) return showBanner('settings-banner', 'error', error.message);
        await renderSettings();
      };
    }

    if ($('ec-form')) {
      $('ec-form').onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await sb.from('expense_categories').insert({
          name: $('ec-name').value.trim(),
          expense_group: $('ec-grp').value,
        });
        if (error) return showBanner('settings-banner', 'error', error.message);
        await renderSettings();
      };
    }

    if ($('acc-form')) {
      $('acc-form').onsubmit = async (e) => {
        e.preventDefault();
        const bal = Number($('a-bal').value) || 0;
        const { error } = await sb.from('cash_accounts').insert({
          name: $('a-name').value.trim(),
          account_type: $('a-type').value,
          currency: 'LKR',
          opening_balance: bal,
          current_balance: bal,
        });
        if (error) return showBanner('settings-banner', 'error', error.message);
        await renderSettings();
        showBanner('settings-banner', 'success', 'Account added.');
      };
    }
  }

  async function renderUsers() {
    const [uRes, rRes, pRes] = await Promise.all([
      sb.from('user_profiles').select('*, role:roles(*)').order('created_at'),
      sb.from('roles').select('*').order('name'),
      sb.from('role_permissions').select('*'),
    ]);

    const users = uRes.data || [];
    const roles = rRes.data || [];
    const perms = pRes.data || [];
    const canEdit = can('users', 'edit');
    const selectedRoleId = state.selectedRoleId || (roles.find((r) => r.slug !== 'owner')?.id || roles[0]?.id);
    state.selectedRoleId = selectedRoleId;
    const selectedRole = roles.find((r) => r.id === selectedRoleId);

    const hasPerm = (rid, mod, act) => {
      const role = roles.find((r) => r.id === rid);
      if (role && role.slug === 'owner') return true;
      return Boolean(perms.find((p) => p.role_id === rid && p.module === mod && p.action === act && p.allowed));
    };

    $('page-content').innerHTML = `
      <h1 style="margin:0 0 4px;font-size:24px;">Users &amp; Permissions</h1>
      <p style="margin:0 0 14px;font-size:13.5px;color:var(--text-muted);">Manage staff access, roles, and module permissions enforced by Supabase RLS.</p>
      <div id="users-banner"></div>

      <div class="card table-wrap" style="margin-bottom:16px;">
        <h3 style="margin:0 0 10px;">Registered Users (${users.length})</h3>
        <table>
          <thead><tr><th>User</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            ${users.map((u) => `
              <tr>
                <td><strong>${esc(u.full_name || '—')}</strong><div style="font-size:12px;color:var(--text-muted);">${esc(u.email)}</div></td>
                <td>
                  <select class="u-role" data-uid="${u.id}" ${canEdit ? '' : 'disabled'}>
                    <option value="">Unassigned</option>
                    ${roles.map((r) => `<option value="${r.id}" ${u.role_id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
                  </select>
                </td>
                <td>
                  <button type="button" class="btn u-active" data-uid="${u.id}" data-active="${u.is_active}" ${canEdit ? '' : 'disabled'}>
                    ${u.is_active ? 'Active' : 'Pending / Disabled'}
                  </button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="card">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
          <h3 style="margin:0;">Role Permission Matrix</h3>
          ${canEdit ? `<form id="new-role-form" style="display:flex;gap:8px;"><input id="new-role-name" placeholder="New custom role..." style="width:180px;" /><button type="submit" class="btn btn-primary">Add Role</button></form>` : ''}
        </div>
        <div class="tabs">
          ${roles.map((r) => `<button type="button" class="tab-btn ${r.id === selectedRoleId ? 'active' : ''}" data-rid="${r.id}">${esc(r.name)}</button>`).join('')}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Module</th>${ACTIONS.map((a) => `<th style="text-align:center;">${a}</th>`).join('')}</tr></thead>
            <tbody>
              ${MODULES.map((m) => `
                <tr>
                  <td><strong>${esc(m.label)}</strong></td>
                  ${ACTIONS.map((a) => `<td style="text-align:center;"><input type="checkbox" class="perm-cb" data-mod="${m.key}" data-act="${a}" ${hasPerm(selectedRoleId, m.key, a) ? 'checked' : ''} ${!canEdit || (selectedRole && selectedRole.slug === 'owner') ? 'disabled' : ''} /></td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;

    document.querySelectorAll('.u-role').forEach((sel) => {
      sel.onchange = async () => {
        const uid = sel.getAttribute('data-uid');
        const { error } = await sb.from('user_profiles').update({ role_id: sel.value || null }).eq('id', uid);
        if (error) return showBanner('users-banner', 'error', error.message);
        showBanner('users-banner', 'success', 'User role updated.');
      };
    });

    document.querySelectorAll('.u-active').forEach((btn) => {
      btn.onclick = async () => {
        const uid = btn.getAttribute('data-uid');
        const next = btn.getAttribute('data-active') !== 'true';
        const { error } = await sb.from('user_profiles').update({ is_active: next }).eq('id', uid);
        if (error) return showBanner('users-banner', 'error', error.message);
        await renderUsers();
      };
    });

    document.querySelectorAll('[data-rid]').forEach((b) => {
      b.onclick = () => { state.selectedRoleId = b.getAttribute('data-rid'); renderUsers(); };
    });

    if ($('new-role-form')) {
      $('new-role-form').onsubmit = async (e) => {
        e.preventDefault();
        const name = $('new-role-name').value.trim();
        if (!name) return;
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const { data, error } = await sb.from('roles').insert({ name, slug, is_system: false }).select().single();
        if (error) return showBanner('users-banner', 'error', error.message);
        state.selectedRoleId = data.id;
        await renderUsers();
      };
    }

    document.querySelectorAll('.perm-cb').forEach((cb) => {
      cb.onchange = async () => {
        const { error } = await sb.from('role_permissions').upsert(
          {
            role_id: selectedRoleId,
            module: cb.getAttribute('data-mod'),
            action: cb.getAttribute('data-act'),
            allowed: cb.checked,
          },
          { onConflict: 'role_id,module,action' }
        );
        if (error) showBanner('users-banner', 'error', error.message);
      };
    });
  }

  async function renderAuditLogs() {
    const { data, error } = await sb
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    $('page-content').innerHTML = `
      <h1 style="margin:0 0 4px;font-size:24px;">Audit Logs</h1>
      <p style="margin:0 0 14px;font-size:13.5px;color:var(--text-muted);">Immutable record of critical ERP changes.</p>
      ${error ? `<div class="banner error">${esc(error.message)}</div>` : `
      <div class="card table-wrap">
        <table>
          <thead><tr><th>Timestamp</th><th>User</th><th>Module</th><th>Action</th><th>Record</th></tr></thead>
          <tbody>
            ${(data || []).length === 0 ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No audit events recorded yet.</td></tr>` : (data || []).map((l) => `<tr><td style="font-size:12px;">${esc(new Date(l.created_at).toLocaleString())}</td><td>${esc(l.user_email || 'System')}</td><td><strong>${esc(l.module)}</strong></td><td>${esc(l.action)}</td><td>${esc(l.record_label || l.record_id || '—')}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`}`;
  }

  // Event wiring
  $('auth-toggle-btn').onclick = () => {
    state.authMode = state.authMode === 'signin' ? 'signup' : 'signin';
    const isSignup = state.authMode === 'signup';
    $('auth-name-wrap').classList.toggle('hidden', !isSignup);
    $('auth-submit-btn').textContent = isSignup ? 'Create Account' : 'Sign In';
    $('auth-subtitle').textContent = isSignup
      ? 'Create an ERP account (first user becomes Owner)'
      : 'Sign in to access your Enterprise ERP';
    $('auth-toggle-btn').textContent = isSignup
      ? 'Already have an account? Sign in'
      : 'Need an account? Register here';
    showBanner('auth-banner', 'info', '');
  };

  $('auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const fullName = $('auth-fullname').value.trim();
    $('auth-submit-btn').disabled = true;

    try {
      if (state.authMode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) showBanner('auth-banner', 'error', error.message);
      } else {
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (error) showBanner('auth-banner', 'error', error.message);
        else if (!data.session) {
          showBanner('auth-banner', 'success', 'Account created. Confirm your email, then sign in.');
        }
      }
    } finally {
      $('auth-submit-btn').disabled = false;
    }
  };

  const doSignOut = async () => {
    await sb.auth.signOut();
    showOnlyView('auth-view');
  };
  $('signout-btn').onclick = doSignOut;
  $('drawer-signout-btn').onclick = doSignOut;
  $('status-signout-btn').onclick = doSignOut;

  if (localStorage.getItem('nlt_sidebar_collapsed') === '1') {
    $('sidebar').classList.add('collapsed');
  }
  $('sidebar-toggle-btn').onclick = () => {
    $('sidebar').classList.toggle('collapsed');
    localStorage.setItem('nlt_sidebar_collapsed', $('sidebar').classList.contains('collapsed') ? '1' : '0');
  };
  $('mobile-menu-btn').onclick = () => $('mobile-drawer').classList.remove('hidden');
  if ($('bnav-more-btn')) $('bnav-more-btn').onclick = () => $('mobile-drawer').classList.remove('hidden');
  $('drawer-close-btn').onclick = () => $('mobile-drawer').classList.add('hidden');
  if ($('fx-pill')) {
    $('fx-pill').onclick = () => {
      state.settingsTab = 'currencies';
      navigate('settings');
    };
  }
  $('top-settings-btn').onclick = () => navigate('settings');
  if ($('top-profile-btn')) {
    $('top-profile-btn').onclick = () => {
      const p = state.profile || {};
      openModal('Account & Preferences', `
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="card" style="padding:14px;">
            <strong>${esc(p.full_name || p.email || 'User')}</strong>
            <div style="font-size:12.5px;color:var(--text-muted);">${esc(p.email || '')} • ${esc(p.role?.name || 'Active User')}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn" onclick="window.NLT.closeModal(); window.NLT.navigate('settings');">Open Settings</button>
            <button type="button" class="btn" onclick="window.NLT.closeModal(); window.ZORVANT_PLAY_INTRO();">Replay Intro</button>
          </div>
        </div>
      `, `<button type="button" class="btn btn-danger" id="modal-signout">Sign Out</button><button type="button" class="btn" id="modal-ok-close">Close</button>`);
      if ($('modal-ok-close')) $('modal-ok-close').onclick = closeModal;
      if ($('modal-signout')) $('modal-signout').onclick = () => { closeModal(); doSignOut(); };
    };
  }
  $('modal-close-btn').onclick = closeModal;
  $('zorvant-modal').onclick = (e) => { if (e.target === $('zorvant-modal')) closeModal(); };
  $('side-drawer-close').onclick = closeSideDrawer;
  $('side-drawer-backdrop').onclick = (e) => { if (e.target === $('side-drawer-backdrop')) closeSideDrawer(); };
  $('theme-btn').onclick = () => {
    const next = state.theme === 'light' ? 'dark' : state.theme === 'dark' ? 'system' : 'light';
    applyTheme(next);
  };

  // Command Palette (Ctrl+K) — searches modules & live Supabase records
  let cmdTimer = null;
  async function renderCmdResults(q) {
    const term = q.trim().toLowerCase();
    const modMatches = MODULES.filter((m) => can(m.key, 'view') && (!term || m.label.toLowerCase().includes(term))).slice(0, 6);
    let html = modMatches.map((m) => `
      <button type="button" class="cmd-item" data-cmd-route="${m.key}">
        <span><strong>${esc(m.label)}</strong></span>
        <span class="phase-tag">${esc(m.group)}</span>
      </button>`).join('');

    if (term.length >= 2) {
      const [prods, custs, invs] = await Promise.all([
        sb.from('products').select('product_name, sku').ilike('product_name', `%${term}%`).limit(3),
        sb.from('customers').select('customer_name').ilike('customer_name', `%${term}%`).limit(3),
        sb.from('sales_invoices').select('invoice_number').ilike('invoice_number', `%${term}%`).limit(3),
      ]);
      (prods.data || []).forEach((p) => {
        html += `<button type="button" class="cmd-item" data-cmd-route="inventory"><span>Product: <strong>${esc(p.product_name)}</strong> (${esc(p.sku)})</span><span class="phase-tag">Inventory</span></button>`;
      });
      (custs.data || []).forEach((c) => {
        html += `<button type="button" class="cmd-item" data-cmd-route="customers"><span>Customer: <strong>${esc(c.customer_name)}</strong></span><span class="phase-tag">Customers</span></button>`;
      });
      (invs.data || []).forEach((i) => {
        html += `<button type="button" class="cmd-item" data-cmd-route="sales"><span>Invoice: <strong>${esc(i.invoice_number)}</strong></span><span class="phase-tag">Sales</span></button>`;
      });
    }

    $('cmd-results').innerHTML = html || `<div style="padding:16px;text-align:center;color:var(--text-muted);font-size:13px;">No matching modules or records.</div>`;
    document.querySelectorAll('[data-cmd-route]').forEach((b) => {
      b.onclick = () => {
        $('cmd-modal').classList.add('hidden');
        navigate(b.getAttribute('data-cmd-route'));
      };
    });
  }

  function openCmdPalette() {
    $('cmd-modal').classList.remove('hidden');
    $('cmd-input').value = '';
    renderCmdResults('');
    setTimeout(() => $('cmd-input').focus(), 20);
  }

  $('cmd-trigger-btn').onclick = openCmdPalette;
  $('cmd-modal').onclick = (e) => { if (e.target === $('cmd-modal')) $('cmd-modal').classList.add('hidden'); };
  $('cmd-input').oninput = (e) => {
    clearTimeout(cmdTimer);
    cmdTimer = setTimeout(() => renderCmdResults(e.target.value), 160);
  };

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCmdPalette();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      $('sidebar-toggle-btn').click();
    } else if (e.altKey && ['1', '2', '3', '4', '5'].includes(e.key)) {
      e.preventDefault();
      const map = { '1': 'dashboard', '2': 'purchases', '3': 'landed_cost', '4': 'inventory', '5': 'sales' };
      navigate(map[e.key]);
    } else if (e.key === 'Escape') {
      closeAllSelectMenus();
      $('cmd-modal').classList.add('hidden');
      $('mobile-drawer').classList.add('hidden');
      closeModal();
      closeSideDrawer();
    }
  });

  // Bottom navigation bar horizontal swipe gesture (switches between Home/Imports/Stock/Sales/Reports)
  let bnStartX = null;
  $('bottom-nav').addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) bnStartX = e.touches[0].clientX;
  }, { passive: true });
  $('bottom-nav').addEventListener('touchend', (e) => {
    if (bnStartX === null) return;
    const dx = e.changedTouches[0].clientX - bnStartX;
    if (Math.abs(dx) > 45) {
      const btns = Array.from($('bottom-nav').querySelectorAll('button[data-route]'));
      const idx = btns.findIndex((b) => b.classList.contains('active'));
      const next = dx < 0 ? Math.min(btns.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (btns[next] && next !== idx) btns[next].click();
    }
    bnStartX = null;
  }, { passive: true });

  // Sidebar swipe-left to collapse on touch tablets
  let sbStartX = null;
  $('sidebar').addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) sbStartX = e.touches[0].clientX;
  }, { passive: true });
  $('sidebar').addEventListener('touchend', (e) => {
    if (sbStartX === null) return;
    const dx = e.changedTouches[0].clientX - sbStartX;
    if (dx < -55 && !$('sidebar').classList.contains('collapsed')) $('sidebar-toggle-btn').click();
    else if (dx > 55 && $('sidebar').classList.contains('collapsed')) $('sidebar-toggle-btn').click();
    sbStartX = null;
  }, { passive: true });
  // 1) Edge swipe-right opens mobile drawer; swipe-left on drawer closes it
  // 2) Swipe-down on floating tab sheet closes it
  // 3) Horizontal swipe on page body switches between .tab-btn tabs safely
  let touchStartX = null;
  let touchStartY = null;
  window.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    } else {
      touchStartX = null;
      touchStartY = null;
    }
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    if (touchStartX === null || touchStartY === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;

    if (!$('side-drawer-backdrop').classList.contains('hidden') && dy > 80 && Math.abs(dy) > Math.abs(dx)) {
      closeSideDrawer();
    } else if (touchStartX < 28 && dx > 65 && Math.abs(dx) > Math.abs(dy)) {
      $('mobile-drawer').classList.remove('hidden');
    } else if (!$('mobile-drawer').classList.contains('hidden') && dx < -65 && Math.abs(dx) > Math.abs(dy)) {
      $('mobile-drawer').classList.add('hidden');
    } else if (Math.abs(dx) > 85 && Math.abs(dx) > Math.abs(dy) * 1.8 && !e.target.closest('.table-wrap')) {
      const tabBtns = Array.from(document.querySelectorAll('.tabs .tab-btn'));
      const curIdx = tabBtns.findIndex((b) => b.classList.contains('active'));
      if (curIdx >= 0) {
        const nextIdx = dx < 0 ? curIdx + 1 : curIdx - 1;
        if (tabBtns[nextIdx]) tabBtns[nextIdx].click();
      }
    }
    touchStartX = null;
    touchStartY = null;
  }, { passive: true });
  window.addEventListener('online', updateOnlinePill);
  window.addEventListener('offline', updateOnlinePill);
  window.addEventListener('hashchange', () => {
    if (state.session) {
      const r = window.location.hash.replace('#', '') || 'dashboard';
      navigate(r, false);
    }
  });

  function playZorvantIntro(force) {
    const intro = $('intro-overlay');
    if (!intro) return;
    if (!force && sessionStorage.getItem('zorvant_intro_seen')) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    intro.classList.remove('hidden', 'fade-out');

    let autoTimer = null;
    const finishIntro = () => {
      if (autoTimer) clearTimeout(autoTimer);
      sessionStorage.setItem('zorvant_intro_seen', '1');
      intro.classList.add('fade-out');
      setTimeout(() => intro.classList.add('hidden'), reduced ? 20 : 420);
    };

    const lbl = $('intro-status-label');
    if (lbl && !reduced) {
      lbl.textContent = 'Connecting China → Colombo Trade Corridor...';
      setTimeout(() => { if (lbl) lbl.textContent = 'Loading Inventory, Cargo & Live Financials...'; }, 850);
      setTimeout(() => { if (lbl) lbl.textContent = 'Ready — Welcome to ZORVANT ERP'; }, 1750);
    }

    if ($('intro-skip-btn')) {
      $('intro-skip-btn').onclick = (e) => {
        e.stopPropagation();
        finishIntro();
      };
    }
    intro.onclick = finishIntro;
    autoTimer = setTimeout(finishIntro, reduced ? 250 : 2400);
  }
  window.ZORVANT_PLAY_INTRO = () => playZorvantIntro(true);

  // Global UI Effects: Tactile Button Ripple & Cursor Card Spotlight
  window.addEventListener('resize', () => {
    closeAllSelectMenus();
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    const rip = document.createElement('span');
    const size = Math.max(rect.width, rect.height);
    rip.className = 'btn-ripple';
    rip.style.width = rip.style.height = `${size}px`;
    rip.style.left = `${e.clientX - rect.left - size / 2}px`;
    rip.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(rip);
    setTimeout(() => rip.remove(), 500);
  });

  document.addEventListener('mousemove', (e) => {
    const card = e.target.closest('.card-interactive');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  applyTheme(state.theme);
  applyGlobalViewMode(state.globalViewMode);
  updateOnlinePill();
  window.addEventListener('DOMContentLoaded', () => {
    selectObserver.observe(document.body, { childList: true, subtree: true });
    playZorvantIntro(false);
    sb.auth.onAuthStateChange(() => loadSessionAndProfile());
    loadSessionAndProfile();
  });
})();
