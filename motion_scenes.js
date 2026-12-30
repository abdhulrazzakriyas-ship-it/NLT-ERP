(function () {
  if (!window.NLT) return;

  // Compact, silky-smooth 60fps SVG cinematic scenes tailored to each Import/Export ERP module
  const SCENES = {
    ship_sea: {
      badge: 'LIVE MARITIME CORRIDOR',
      title: 'China → Colombo Sea Freight',
      sub: 'Container vessel transit & port arrival tracking',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <defs>
            <linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#1b3b6f"/>
              <stop offset="100%" stop-color="#2e6cf6"/>
            </linearGradient>
            <linearGradient id="sea1" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#1fb6d5"/>
              <stop offset="100%" stop-color="#2dd4bf"/>
            </linearGradient>
          </defs>
          <rect width="420" height="96" fill="url(#skyG)"/>
          <!-- Drifting clouds -->
          <g class="anim-cloud-1" opacity="0.28" fill="#ffffff">
            <ellipse cx="70" cy="22" rx="22" ry="7"/><ellipse cx="84" cy="20" rx="14" ry="6"/>
            <ellipse cx="290" cy="18" rx="26" ry="7"/><ellipse cx="308" cy="16" rx="15" ry="6"/>
          </g>
          <!-- Distant Port Cranes -->
          <g opacity="0.22" stroke="#ffffff" stroke-width="1.5" fill="none">
            <path d="M362 66 L362 34 L388 34 M362 42 L378 34 M356 66 L368 66"/>
            <path d="M392 66 L392 38 L412 38 M392 45 L406 38"/>
          </g>
          <!-- Sailing Container Ship -->
          <g class="anim-ship-sail">
            <g class="anim-ship-bob">
              <!-- Smoke puffs -->
              <circle class="anim-smoke-1" cx="76" cy="25" r="3.5" fill="#ffffff" opacity="0.55"/>
              <circle class="anim-smoke-2" cx="68" cy="18" r="4.5" fill="#ffffff" opacity="0.35"/>
              <!-- Bridge & Funnel -->
              <rect x="72" y="29" width="8" height="12" rx="1.5" fill="#f59e0b"/>
              <rect x="64" y="34" width="22" height="18" rx="2" fill="#f8fafc"/>
              <rect x="68" y="38" width="14" height="4" rx="1" fill="#1b3b6f"/>
              <!-- Stacked Shipping Containers -->
              <rect x="90" y="42" width="18" height="10" rx="1.5" fill="#ef4444"/>
              <rect x="110" y="42" width="18" height="10" rx="1.5" fill="#2dd4bf"/>
              <rect x="130" y="42" width="18" height="10" rx="1.5" fill="#f59e0b"/>
              <rect x="150" y="42" width="18" height="10" rx="1.5" fill="#38bdf8"/>
              <rect x="98" y="31" width="18" height="10" rx="1.5" fill="#3b82f6"/>
              <rect x="118" y="31" width="18" height="10" rx="1.5" fill="#fb7185"/>
              <rect x="138" y="31" width="18" height="10" rx="1.5" fill="#10b981"/>
              <!-- Ship Hull -->
              <path d="M56 52 L178 52 L170 67 L64 67 Z" fill="#0f172a"/>
              <path d="M62 63 L172 63 L170 67 L64 67 Z" fill="#e11d48"/>
            </g>
          </g>
          <!-- Animated Ocean Waves -->
          <path class="anim-wave-back" d="M-40 68 Q 0 60 40 68 T 120 68 T 200 68 T 280 68 T 360 68 T 440 68 L 440 96 L -40 96 Z" fill="#0ea5e9" opacity="0.55"/>
          <path class="anim-wave-front" d="M-40 74 Q 0 66 40 74 T 120 74 T 200 74 T 280 74 T 360 74 T 440 74 L 440 96 L -40 96 Z" fill="url(#sea1)" opacity="0.88"/>
        </svg>`,
    },

    crane_port: {
      badge: 'PORT CONTAINER LOADING',
      title: 'Purchase Orders & Vessel Loading',
      sub: 'Gantry crane loading confirmed supplier cartons',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <rect width="420" height="96" fill="#173463"/>
          <!-- Gantry Crane Structure -->
          <g stroke="#38bdf8" stroke-width="2.5" fill="none">
            <path d="M120 74 L132 18 L275 18"/>
            <path d="M168 74 L156 18"/>
            <line x1="126" y1="44" x2="162" y2="44"/>
          </g>
          <!-- Animated Crane Trolley + Container -->
          <g class="anim-crane-lift">
            <rect x="206" y="16" width="16" height="6" rx="2" fill="#f8fafc"/>
            <line x1="214" y1="22" x2="214" y2="40" stroke="#cbd5e1" stroke-width="1.5"/>
            <rect x="196" y="40" width="36" height="16" rx="2.5" fill="#f59e0b"/>
            <line x1="204" y1="43" x2="204" y2="53" stroke="#b45309" stroke-width="1.5"/>
            <line x1="214" y1="43" x2="214" y2="53" stroke="#b45309" stroke-width="1.5"/>
            <line x1="224" y1="43" x2="224" y2="53" stroke="#b45309" stroke-width="1.5"/>
          </g>
          <!-- Docked Ship Hull & Containers -->
          <rect x="242" y="54" width="24" height="12" rx="2" fill="#2dd4bf"/>
          <rect x="269" y="54" width="24" height="12" rx="2" fill="#ef4444"/>
          <rect x="296" y="54" width="24" height="12" rx="2" fill="#3b82f6"/>
          <path d="M190 66 L342 66 L332 80 L200 80 Z" fill="#0f172a"/>
          <path class="anim-wave-front" d="M-40 78 Q 0 72 40 78 T 120 78 T 200 78 T 280 78 T 360 78 T 440 78 L 440 96 L -40 96 Z" fill="#1fb6d5" opacity="0.85"/>
        </svg>`,
    },

    yiwu_sourcing: {
      badge: 'GLOBAL SOURCING HUB',
      title: 'Suppliers & Yiwu District 3 Dispatch',
      sub: 'Direct factory cartons moving to China cargo warehouse',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <rect width="420" height="96" fill="#1b3b6f"/>
          <!-- Yiwu Trade Mart Buildings -->
          <g fill="#255299">
            <rect x="26" y="24" width="54" height="50" rx="4"/>
            <rect x="90" y="34" width="44" height="40" rx="4"/>
            <rect x="310" y="28" width="70" height="46" rx="4"/>
          </g>
          <g fill="#38bdf8" opacity="0.7">
            <rect x="34" y="32" width="12" height="6" rx="1"/><rect x="56" y="32" width="12" height="6" rx="1"/>
            <rect x="34" y="44" width="12" height="6" rx="1"/><rect x="56" y="44" width="12" height="6" rx="1"/>
            <rect x="322" y="38" width="18" height="7" rx="1"/><rect x="348" y="38" width="18" height="7" rx="1"/>
          </g>
          <!-- Animated Cargo Van -->
          <g class="anim-truck-drive">
            <rect x="140" y="46" width="52" height="24" rx="4" fill="#2dd4bf"/>
            <path d="M192 52 L210 52 L218 62 L218 70 L192 70 Z" fill="#f8fafc"/>
            <circle cx="154" cy="72" r="5" fill="#0f172a"/><circle cx="204" cy="72" r="5" fill="#0f172a"/>
          </g>
          <rect x="0" y="74" width="420" height="22" fill="#0f172a" opacity="0.55"/>
          <line class="anim-road-dash" x1="0" y1="84" x2="420" y2="84" stroke="#38bdf8" stroke-width="2" stroke-dasharray="14 14"/>
        </svg>`,
    },

    landed_flow: {
      badge: 'LANDED COST PIPELINE',
      title: 'CNY → Freight → Customs → LKR Batch Cost',
      sub: 'Multi-currency allocation by CBM, Weight & Value',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <rect width="420" height="96" fill="#163260"/>
          <line x1="52" y1="48" x2="368" y2="48" stroke="#38bdf8" stroke-width="2" stroke-dasharray="6 6" opacity="0.55"/>
          <circle class="anim-flow-dot" cx="52" cy="48" r="5" fill="#2dd4bf"/>
          <circle class="anim-flow-dot-2" cx="52" cy="48" r="4" fill="#f59e0b"/>
          <g font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="700" text-anchor="middle">
            <rect x="24" y="30" width="60" height="36" rx="10" fill="#2e6cf6"/><text x="54" y="52" fill="#fff">CNY PO</text>
            <rect x="128" y="30" width="68" height="36" rx="10" fill="#1fb6d5"/><text x="162" y="52" fill="#fff">FREIGHT</text>
            <rect x="236" y="30" width="68" height="36" rx="10" fill="#2563eb"/><text x="270" y="52" fill="#fff">CUSTOMS</text>
            <rect x="336" y="30" width="64" height="36" rx="10" fill="#10b981"/><text x="368" y="52" fill="#fff">LKR COST</text>
          </g>
        </svg>`,
    },

    warehouse_scan: {
      badge: 'SMART WAREHOUSE & FIFO',
      title: 'Batch Inventory & Barcode Control',
      sub: 'Live stock valuation, FIFO batches & barcode scanning',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <rect width="420" height="96" fill="#183566"/>
          <!-- Warehouse Racks -->
          <g fill="#255299">
            <rect x="32" y="22" width="76" height="54" rx="4"/>
            <rect x="124" y="22" width="76" height="54" rx="4"/>
            <rect x="304" y="22" width="84" height="54" rx="4"/>
          </g>
          <g fill="#f59e0b">
            <rect x="40" y="30" width="18" height="14" rx="2"/><rect x="64" y="30" width="18" height="14" rx="2"/>
            <rect x="132" y="30" width="18" height="14" rx="2"/><rect x="156" y="50" width="18" height="14" rx="2"/>
            <rect x="314" y="30" width="20" height="14" rx="2"/><rect x="342" y="50" width="20" height="14" rx="2"/>
          </g>
          <!-- Animated Barcode Laser Sweep -->
          <rect class="anim-wh-laser" x="220" y="20" width="64" height="2.5" rx="1" fill="#2dd4bf"/>
          <g fill="#f8fafc" opacity="0.85">
            <rect x="230" y="34" width="3" height="28"/><rect x="236" y="34" width="6" height="28"/>
            <rect x="246" y="34" width="2" height="28"/><rect x="252" y="34" width="5" height="28"/>
            <rect x="261" y="34" width="3" height="28"/><rect x="268" y="34" width="6" height="28"/>
          </g>
          <rect x="0" y="76" width="420" height="20" fill="#0f172a" opacity="0.5"/>
        </svg>`,
    },

    sales_dispatch: {
      badge: 'WHOLESALE & RETAIL DISPATCH',
      title: 'Sales, Invoicing & Cash Flow',
      sub: 'Sri Lanka distribution, B2B supply & real-time receivables',
      svg: `
        <svg viewBox="0 0 420 96" class="scene-svg" aria-hidden="true">
          <rect width="420" height="96" fill="#1b3b6f"/>
          <g class="anim-truck-drive">
            <rect x="118" y="42" width="68" height="28" rx="5" fill="#2e6cf6"/>
            <text x="152" y="60" fill="#ffffff" font-size="10" font-weight="800" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif">NEXUZ</text>
            <path d="M186 48 L206 48 L216 59 L216 70 L186 70 Z" fill="#2dd4bf"/>
            <circle cx="136" cy="72" r="5.5" fill="#0f172a"/><circle cx="202" cy="72" r="5.5" fill="#0f172a"/>
          </g>
          <rect x="0" y="74" width="420" height="22" fill="#0f172a" opacity="0.55"/>
          <line class="anim-road-dash" x1="0" y1="84" x2="420" y2="84" stroke="#2dd4bf" stroke-width="2" stroke-dasharray="14 14"/>
        </svg>`,
    },
  };

  const ROUTE_TO_SCENE = {
    dashboard: 'ship_sea',
    cargo: 'ship_sea',
    purchases: 'crane_port',
    suppliers: 'yiwu_sourcing',
    yiwu: 'yiwu_sourcing',
    landed_cost: 'landed_flow',
    inventory: 'warehouse_scan',
    pricing: 'warehouse_scan',
    sales: 'sales_dispatch',
    customers: 'sales_dispatch',
    finance: 'sales_dispatch',
    expenses: 'landed_flow',
    reports: 'ship_sea',
  };

  function injectModuleScene(routeKey) {
    const pc = document.getElementById('page-content');
    if (!pc) return;
    const old = document.getElementById('nlt-module-scene');
    if (old) old.remove();

    const sceneKey = ROUTE_TO_SCENE[routeKey];
    if (!sceneKey || !SCENES[sceneKey]) return;
    const sc = SCENES[sceneKey];

    const wrap = document.createElement('div');
    wrap.id = 'nlt-module-scene';
    wrap.className = 'scene-banner';
    wrap.innerHTML = `
      <div class="scene-banner-text">
        <span class="scene-badge">${sc.badge}</span>
        <div class="scene-title">${sc.title}</div>
        <div class="scene-sub">${sc.sub}</div>
      </div>
      <div class="scene-banner-art">${sc.svg}</div>`;
    pc.prepend(wrap);
  }

  window.NLT.injectModuleScene = injectModuleScene;
})();
