(function () {
  if (!window.NLT) return;
  const { sb, state, can, esc, $, refreshIcons, fetchAll } = window.NLT;

  // ==========================================================================
  // ZERO-LAG 60FPS WEBASSEMBLY (ZXING C++ WASM) WEB WORKER BARCODE SCANNER
  // + Global USB / Bluetooth HID Keyboard-Wedge Auto-Detector
  // ==========================================================================
  let cache = {
    loadedAt: 0,
    products: [],
    byCode: new Map(),
    stockByProd: {},
    priceByProd: {},
  };

  let worker = null;
  let workerReady = false;
  let workerEngine = 'ZXing C++ WASM • Active';
  let workerBusy = false;
  let frameCounter = 0;
  let onWorkerResult = null;

  let mediaStream = null;
  let scanRafId = null;
  let scanActive = false;
  let scannerOpen = false;
  let activeCameras = [];
  let currentCamIdx = 0;
  let lastCamCode = '';
  let lastCamTs = 0;
  let soundEnabled = localStorage.getItem('nlt_scan_sound') !== '0';

  function getWorker() {
    if (worker) return worker;
    worker = new Worker('./barcode.worker.js', { type: 'module' });
    worker.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.type === 'ready') {
        workerReady = true;
        workerEngine = msg.engine || 'ZXing C++ WASM • Worker';
        const pill = $('scan-engine-pill');
        if (pill && scanActive) pill.textContent = workerEngine;
      } else if (msg.type === 'init_error') {
        workerReady = false;
        const st = $('scan-cam-status');
        if (st) {
          st.style.display = 'block';
          st.innerHTML = `<div class="banner error" style="margin:0;"><span>Scanner engine error: ${esc(msg.error)}. USB/Bluetooth scanner still works.</span></div>`;
        }
      } else if (msg.type === 'result') {
        workerBusy = false;
        frameCounter++;
        const pill = $('scan-engine-pill');
        if (pill && scanActive) {
          pill.textContent = msg.error
            ? `WASM Warn: ${msg.error}`
            : `${workerEngine} • ${frameCounter}f`;
        }
        if (msg.code && onWorkerResult) {
          onWorkerResult(msg.code, msg.format || '');
        }
      }
    };
    return worker;
  }

  function playBeep(ok = true) {
    if (!soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ok ? 'sine' : 'sawtooth';
      osc.frequency.value = ok ? 1320 : 240;
      gain.gain.value = 0.085;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, ok ? 75 : 170);
    } catch (_) {}
  }

  function invalidateCache() {
    cache.loadedAt = 0;
  }

  async function ensureCache(force = false) {
    const age = Date.now() - cache.loadedAt;
    if (!force && cache.loadedAt > 0 && age < 60000) return cache;

    const [prodRes, batchRes, priceRes] = await Promise.all([
      fetchAll('products', '*, category:product_categories(name)', 'product_name', true),
      fetchAll('stock_batches', 'id, product_id, warehouse_id, batch_code, qty_remaining, qty_reserved, unit_landed_cost_lkr', 'arrival_date', true),
      fetchAll('product_pricing', '*', 'product_id', true),
    ]);

    if (prodRes.error) throw new Error(prodRes.error.message);

    const byCode = new Map();
    const stockByProd = {};
    const priceByProd = {};

    (prodRes.data || []).forEach((p) => {
      stockByProd[p.id] = { physical: 0, reserved: 0, available: 0, batches: [] };
      if (p.barcode) byCode.set(String(p.barcode).trim().toLowerCase(), p);
      if (p.sku) byCode.set(String(p.sku).trim().toLowerCase(), p);
      if (p.qr_code) byCode.set(String(p.qr_code).trim().toLowerCase(), p);
    });

    (batchRes.data || []).forEach((b) => {
      const st = stockByProd[b.product_id];
      if (!st) return;
      const rem = Number(b.qty_remaining || 0);
      const res = Number(b.qty_reserved || 0);
      st.physical += rem;
      st.reserved += res;
      st.available += Math.max(0, rem - res);
      st.batches.push(b);
    });

    (priceRes.data || []).forEach((pr) => {
      priceByProd[pr.product_id] = pr;
    });

    cache = {
      loadedAt: Date.now(),
      products: prodRes.data || [],
      byCode,
      stockByProd,
      priceByProd,
    };
    return cache;
  }

  async function lookupProduct(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code || code.length < 2 || code.length > 128) {
      return { status: 'invalid', code, error: 'Invalid barcode format.' };
    }
    try {
      await ensureCache(false);
      let prod = cache.byCode.get(code.toLowerCase());
      if (!prod) {
        const { data, error } = await sb
          .from('products')
          .select('*, category:product_categories(name)')
          .or(`barcode.eq.${code},sku.eq.${code},qr_code.eq.${code}`)
          .limit(1)
          .maybeSingle();
        if (error) return { status: 'error', code, error: error.message };
        if (data) {
          await ensureCache(true);
          prod = cache.byCode.get(code.toLowerCase()) || data;
        }
      }
      if (!prod) return { status: 'not_found', code };
      const st = cache.stockByProd[prod.id] || { physical: 0, reserved: 0, available: 0, batches: [] };
      const pricing = cache.priceByProd[prod.id] || null;
      if (prod.status && prod.status !== 'active') {
        return { status: 'inactive', code, product: prod, ...st, pricing };
      }
      return { status: 'ok', code, product: prod, ...st, pricing };
    } catch (err) {
      return { status: 'error', code, error: err.message || 'Lookup failed' };
    }
  }

  async function checkDuplicateBarcode(barcode, excludeProductId = null) {
    const code = String(barcode || '').trim();
    if (!code) return null;
    let q = sb.from('products').select('id, product_name, sku, barcode').eq('barcode', code);
    if (excludeProductId) q = q.neq('id', excludeProductId);
    const { data } = await q.limit(1).maybeSingle();
    return data || null;
  }

  function stopCamera() {
    scanActive = false;
    workerBusy = false;
    onWorkerResult = null;
    if (scanRafId) {
      cancelAnimationFrame(scanRafId);
      scanRafId = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      mediaStream = null;
    }
  }

  async function closeScanner() {
    scannerOpen = false;
    stopCamera();
    const el = $('nlt-scanner-backdrop');
    if (el) el.remove();
  }

  function renderResultCard(res, opts) {
    if (res.status === 'invalid' || res.status === 'error') {
      return `
        <div class="banner error" style="margin:0;"><span>${esc(res.error || 'Scan error')}</span></div>
        <div style="margin-top:10px;"><button type="button" id="scan-again-btn" class="btn btn-primary" style="width:100%;"><i data-lucide="scan-barcode" class="icon-xs"></i> Return to Barcode Scanning</button></div>`;
    }
    if (res.status === 'not_found') {
      const canAdd = can('inventory', 'create');
      return `
        <div class="scan-result-card scan-res-warn">
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <span class="status-badge status-warn" style="margin-bottom:6px;">New Item — Not in Inventory</span>
              <div style="font-size:16px;font-weight:800;margin-top:2px;">Barcode: <span class="mono">${esc(res.code)}</span></div>
              <div style="font-size:12.5px;color:var(--text-muted);margin-top:3px;">This barcode is not registered yet. Register it as a new product or scan another item.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${canAdd ? `<button type="button" id="scan-register-btn" class="btn btn-primary" style="flex:1;"><i data-lucide="plus" class="icon-xs"></i> Register New Product</button>` : ''}
              <button type="button" id="scan-again-btn" class="btn" style="flex:1;"><i data-lucide="scan-barcode" class="icon-xs"></i> Scan Again</button>
            </div>
          </div>
        </div>`;
    }
    const p = res.product;
    const isInactive = res.status === 'inactive';
    const out = res.available <= 0;
    const retail = res.pricing ? Number(res.pricing.retail_price || 0) : 0;
    const wh = res.pricing ? Number(res.pricing.wholesale_price || 0) : 0;
    const online = res.pricing ? Number(res.pricing.online_price || 0) : 0;

    return `
      <div class="scan-result-card ${isInactive ? 'scan-res-warn' : 'scan-res-ok'}">
        <div style="display:flex;gap:14px;align-items:flex-start;">
          ${p.image_url
            ? `<img src="${esc(p.image_url)}" alt="${esc(p.product_name)}" style="width:76px;height:76px;border-radius:12px;object-fit:cover;flex-shrink:0;border:1px solid var(--border);background:#fff;" />`
            : `<div style="width:68px;height:68px;border-radius:12px;background:var(--z-emerald-soft);color:var(--z-emerald-dark);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px;flex-shrink:0;">${esc(p.product_name.slice(0, 2).toUpperCase())}</div>`}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong style="font-size:16px;line-height:1.25;">${esc(p.product_name)}</strong>
              ${isInactive ? '<span class="status-badge status-danger">Inactive</span>' : out ? '<span class="status-badge status-danger">Out of Stock</span>' : '<span class="status-badge status-success">In Stock</span>'}
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
              SKU: <span class="mono">${esc(p.sku)}</span> • Barcode: <span class="mono">${esc(p.barcode || p.sku)}</span>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
              ${esc(p.category?.name || 'General')}${p.brand ? ' • ' + esc(p.brand) : ''}${p.specifications ? ' • ' + esc(p.specifications) : ''}
            </div>
          </div>
        </div>
        <div class="grid grid-3" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:12.5px;">
          <div><span class="kpi-label">Available Stock</span><div class="num" style="font-size:14px;"><strong>${res.available} ${esc(p.uom || 'pcs')}</strong> <span style="font-size:11px;color:var(--text-muted);">(${res.reserved} res)</span></div></div>
          <div><span class="kpi-label">Packing</span><div><strong>${Number(p.pieces_per_carton || 1)}</strong> pcs / carton</div></div>
          <div><span class="kpi-label">Retail / Wholesale</span><div class="num"><strong>${retail > 0 ? 'LKR ' + retail.toLocaleString() : '—'}</strong> / ${wh > 0 ? wh.toLocaleString() : '—'}${online > 0 ? ` • Onl: ${online.toLocaleString()}` : ''}</div></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
          ${opts.mode === 'lookup' ? `
          <button type="button" id="scan-go-inv" class="btn" style="padding:7px 11px;font-size:12.5px;"><i data-lucide="boxes" class="icon-xs"></i> Open in Inventory</button>
          ${!isInactive && can('sales', 'create') ? `<button type="button" id="scan-go-sale" class="btn btn-primary" style="padding:7px 11px;font-size:12.5px;"><i data-lucide="receipt" class="icon-xs"></i> Bill in Invoice</button>` : ''}` : ''}
          <button type="button" id="scan-again-btn" class="btn" style="padding:7px 11px;font-size:12.5px;border-color:var(--z-emerald);color:var(--z-emerald-dark);"><i data-lucide="scan-barcode" class="icon-xs"></i> Scan Next Barcode</button>
        </div>
      </div>`;
  }

  async function openScanner(options = {}) {
    await closeScanner();
    scannerOpen = true;
    lastCamCode = '';
    lastCamTs = 0;

    // Spin up WebAssembly Worker immediately
    const w = getWorker();

    const opts = {
      mode: options.mode || 'lookup',
      title: options.title || 'Pro WASM Barcode Scanner',
      subtitle: options.subtitle || '60fps WebAssembly Worker • Laptop / Mobile Cam • USB/Bluetooth HID',
      continuous: options.continuous ?? (options.mode === 'cart' || options.mode === 'stocktake'),
      onScan: options.onScan || null,
      onRawCode: options.onRawCode || null,
      autoStartCamera: options.autoStartCamera ?? true,
    };

    const backdrop = document.createElement('div');
    backdrop.id = 'nlt-scanner-backdrop';
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="modal-card scan-modal-card">
        <div class="modal-head">
          <div>
            <h3 style="margin:0;display:flex;align-items:center;gap:8px;"><i data-lucide="scan-barcode" class="icon-sm" style="color:var(--z-emerald);"></i> ${esc(opts.title)}</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(opts.subtitle)}</div>
          </div>
          <button id="scan-close-btn" type="button" class="icon-btn" aria-label="Close">✕</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;">
          <div id="scan-cam-wrap" class="scan-cam-wrap">
            <video id="scan-video" autoplay playsinline muted style="width:100%;height:260px;object-fit:cover;display:block;"></video>
            <div class="scan-reticle" aria-hidden="true">
              <span class="c-tl"></span><span class="c-tr"></span>
              <span class="c-bl"></span><span class="c-br"></span>
              <div class="scan-laser"></div>
            </div>
            <div id="scan-engine-pill" class="scan-engine-pill">${workerReady ? esc(workerEngine) : 'Loading C++ WASM Engine...'}</div>
            <div id="scan-lock-flash" class="scan-lock-flash"></div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" id="scan-cam-toggle" class="btn" style="padding:6px 11px;font-size:12.5px;"><i data-lucide="camera-off" class="icon-xs"></i> Pause Cam</button>
              <button type="button" id="scan-cam-switch" class="btn hidden" style="padding:6px 11px;font-size:12.5px;"><i data-lucide="switch-camera" class="icon-xs"></i> Switch Cam</button>
              <button type="button" id="scan-img-btn" class="btn" style="padding:6px 10px;font-size:12.5px;" title="Scan from Photo"><i data-lucide="image" class="icon-xs"></i> Photo</button>
              <input id="scan-img-file" type="file" accept="image/*" capture="environment" style="display:none;" />
              <button type="button" id="scan-sound-btn" class="btn" style="padding:6px 10px;font-size:12.5px;">${soundEnabled ? '🔊' : '🔇'}</button>
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--text-muted);cursor:pointer;">
              <input id="scan-cont-chk" type="checkbox" ${opts.continuous ? 'checked' : ''} style="width:auto;" />
              <span>Continuous</span>
            </label>
          </div>

          <form id="scan-hid-form" style="display:flex;gap:8px;align-items:center;">
            <div style="position:relative;flex:1;">
              <input id="scan-hid-input" class="mono" autocomplete="off" placeholder="USB / Bluetooth scanner or type barcode + Enter..." style="padding-right:84px;" />
              <span class="scan-hid-badge">HID Ready</span>
            </div>
            <button type="submit" class="btn btn-primary" style="padding:9px 14px;">Go</button>
          </form>

          <div id="scan-cam-status" style="font-size:12.5px;color:var(--text-muted);display:none;"></div>
          <div id="scan-result-area"></div>
        </div>
        <div class="modal-foot" style="justify-content:space-between;">
          <span id="scan-counter" style="font-size:12px;color:var(--text-muted);">Hold barcode steady inside green frame</span>
          <button type="button" id="scan-done-btn" class="btn">Close</button>
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    refreshIcons();

    const videoEl = $('scan-video');
    const hidInput = $('scan-hid-input');
    const resultArea = $('scan-result-area');
    const camWrap = $('scan-cam-wrap');
    const camStatus = $('scan-cam-status');
    const enginePill = $('scan-engine-pill');
    const lockFlash = $('scan-lock-flash');
    const camToggle = $('scan-cam-toggle');
    const camSwitch = $('scan-cam-switch');
    const contChk = $('scan-cont-chk');
    const counterEl = $('scan-counter');
    let scanCount = 0;

    const triggerFlash = (ok) => {
      if (!lockFlash) return;
      lockFlash.style.borderColor = ok ? '#10b981' : '#f59e0b';
      lockFlash.classList.remove('active');
      void lockFlash.offsetWidth;
      lockFlash.classList.add('active');
    };

    const focusHid = () => {
      if (hidInput && document.body.contains(hidInput)) hidInput.focus();
    };
    setTimeout(focusHid, 40);

    const handleCode = async (rawCode, source = 'hid') => {
      const code = String(rawCode || '').trim();
      if (!code) return;

      if (source === 'camera') {
        const now = Date.now();
        if (code === lastCamCode && now - lastCamTs < 1400) return;
        lastCamCode = code;
        lastCamTs = now;
      }

      if (opts.mode === 'capture') {
        playBeep(true);
        triggerFlash(true);
        stopCamera();
        if (opts.onRawCode) await opts.onRawCode(code);
        await closeScanner();
        return;
      }

      // Immediately beep and pause camera on barcode detection (unless Continuous mode is enabled)
      playBeep(true);
      triggerFlash(true);
      if (!contChk.checked && scanActive) {
        stopCamera();
        camWrap.classList.add('hidden');
        camToggle.innerHTML = '<i data-lucide="camera" class="icon-xs"></i> Resume Cam';
      }

      const res = await lookupProduct(code);
      if (res.status === 'ok') {
        scanCount++;
        if (counterEl) counterEl.textContent = `Scanned ${scanCount} item${scanCount === 1 ? '' : 's'} • Last: ${res.product.sku}`;
      } else if (res.status === 'not_found') {
        if (counterEl) counterEl.textContent = `Camera paused • Unknown barcode: ${code}`;
      } else {
        playBeep(false);
        triggerFlash(false);
      }

      if (resultArea) {
        resultArea.innerHTML = renderResultCard(res, opts);
        refreshIcons();
      }

      if ($('scan-again-btn')) {
        $('scan-again-btn').onclick = async () => {
          lastCamCode = '';
          lastCamTs = 0;
          if (resultArea) resultArea.innerHTML = '';
          await startCamera();
          focusHid();
        };
      }

      if (res.status === 'not_found' && $('scan-register-btn')) {
        $('scan-register-btn').onclick = async () => {
          await closeScanner();
          state.invTab = 'products';
          state.pendingRegisterBarcode = res.code;
          state.cameFromScanner = true;
          window.NLT.navigate('inventory');
        };
      }

      if (res.status === 'ok' && opts.mode === 'lookup') {
        if ($('scan-go-inv')) {
          $('scan-go-inv').onclick = async () => {
            await closeScanner();
            state.invTab = 'products';
            state.invSearch = res.product.sku;
            state.pendingOpenProductId = res.product.id;
            state.cameFromScanner = true;
            window.NLT.navigate('inventory');
          };
        }
        if ($('scan-go-sale')) {
          $('scan-go-sale').onclick = async () => {
            await closeScanner();
            state.salesTab = 'bill';
            state.pendingBillProductId = res.product.id;
            window.NLT.navigate('sales');
          };
        }
      }

      if (res.status === 'ok' && opts.onScan) {
        const feedback = await opts.onScan(res);
        if (feedback && resultArea) {
          const note = document.createElement('div');
          note.className = 'banner success';
          note.style.marginTop = '8px';
          note.innerHTML = `<span>${esc(feedback)}</span>`;
          resultArea.prepend(note);
        }
        if (!contChk.checked) {
          await closeScanner();
          return;
        }
      }

      focusHid();
    };

    // Completely non-blocking 60fps camera capture -> transferable ImageBitmap -> WebAssembly Worker
    const startCamera = async (deviceId = null) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        camWrap.classList.add('hidden');
        camStatus.style.display = 'block';
        camStatus.innerHTML = '<div class="banner error" style="margin:0;"><span>Camera requires <strong>localhost</strong> or <strong>HTTPS</strong>. USB/Bluetooth scanner &amp; Photo scan still work.</span></div>';
        return;
      }

      stopCamera();
      camWrap.classList.remove('hidden');
      camStatus.style.display = 'none';
      if (enginePill) enginePill.textContent = workerReady ? workerEngine : 'Loading C++ WASM Engine...';

      try {
        const constraints = {
          audio: false,
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        };

        mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
        videoEl.srcObject = mediaStream;
        await videoEl.play();

        try {
          const track = mediaStream.getVideoTracks()[0];
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          const adv = {};
          if (caps.focusMode && caps.focusMode.includes('continuous')) adv.focusMode = 'continuous';
          if (caps.exposureMode && caps.exposureMode.includes('continuous')) adv.exposureMode = 'continuous';
          if (Object.keys(adv).length > 0 && track.applyConstraints) {
            await track.applyConstraints({ advanced: [adv] });
          }
        } catch (_) {}

        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          activeCameras = devs.filter((d) => d.kind === 'videoinput');
          if (activeCameras.length > 1) camSwitch.classList.remove('hidden');
        } catch (_) {}

        camToggle.innerHTML = '<i data-lucide="camera-off" class="icon-xs"></i> Pause Cam';
        refreshIcons();

        onWorkerResult = (code) => {
          if (scannerOpen && scanActive) handleCode(code, 'camera');
        };

        scanActive = true;
        workerBusy = false;
        frameCounter = 0;

        const capCanvas = document.createElement('canvas');
        const capCtx = capCanvas.getContext('2d', { willReadFrequently: true });
        let lastSendTs = 0;

        const feedWorker = (ts) => {
          if (!scanActive || !scannerOpen) return;
          if (workerReady && !workerBusy && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && ts - lastSendTs >= 80) {
            lastSendTs = ts;
            workerBusy = true;
            try {
              const vw = videoEl.videoWidth;
              const vh = videoEl.videoHeight;
              // Alternate full frame and center-cropped band for maximum 1D + 2D catch rate
              const useCrop = (frameCounter % 2 === 1);
              let sx = 0, sy = 0, sw = vw, sh = vh;
              if (useCrop) {
                sx = Math.round(vw * 0.08);
                sy = Math.round(vh * 0.22);
                sw = Math.round(vw * 0.84);
                sh = Math.round(vh * 0.56);
              }
              const maxW = 960;
              const scale = Math.min(1, maxW / sw);
              const dw = Math.max(1, Math.round(sw * scale));
              const dh = Math.max(1, Math.round(sh * scale));
              capCanvas.width = dw;
              capCanvas.height = dh;
              capCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, dw, dh);
              const imgData = capCtx.getImageData(0, 0, dw, dh);
              w.postMessage({ type: 'detect', buffer: imgData.data.buffer, width: dw, height: dh }, [imgData.data.buffer]);
            } catch (_) {
              workerBusy = false;
            }
          }
          scanRafId = requestAnimationFrame(feedWorker);
        };
        scanRafId = requestAnimationFrame(feedWorker);
      } catch (err) {
        camWrap.classList.add('hidden');
        camStatus.style.display = 'block';
        const msg = String(err && err.message ? err.message : err);
        camStatus.innerHTML = `<div class="banner error" style="margin:0;"><span>Camera unavailable (${esc(msg)}). Check browser camera permissions or use USB/Bluetooth scanner.</span></div>`;
      }
    };

    // Scan from Image / Photo using the same WASM Worker
    $('scan-img-btn').onclick = () => $('scan-img-file').click();
    $('scan-img-file').onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const dw = Math.max(1, Math.round(img.width * scale));
        const dh = Math.max(1, Math.round(img.height * scale));
        c.width = dw;
        c.height = dh;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, dw, dh);
        const imgData = ctx.getImageData(0, 0, dw, dh);
        const prevCb = onWorkerResult;
        let resolved = false;
        onWorkerResult = (code) => {
          resolved = true;
          onWorkerResult = prevCb;
          handleCode(code, 'hid');
        };
        w.postMessage({ type: 'detect', buffer: imgData.data.buffer, width: dw, height: dh }, [imgData.data.buffer]);
        setTimeout(() => {
          if (!resolved) {
            onWorkerResult = prevCb;
            playBeep(false);
            resultArea.innerHTML = '<div class="banner error" style="margin:0;"><span>No barcode detected in that photo. Try a sharper, well-lit image.</span></div>';
          }
        }, 1500);
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(file);
      e.target.value = '';
    };

    $('scan-hid-form').onsubmit = async (e) => {
      e.preventDefault();
      const val = hidInput.value.trim();
      hidInput.value = '';
      await handleCode(val, 'hid');
    };

    $('scan-sound-btn').onclick = () => {
      soundEnabled = !soundEnabled;
      localStorage.setItem('nlt_scan_sound', soundEnabled ? '1' : '0');
      $('scan-sound-btn').textContent = soundEnabled ? '🔊' : '🔇';
      focusHid();
    };

    camToggle.onclick = async () => {
      if (scanActive) {
        stopCamera();
        camWrap.classList.add('hidden');
        camToggle.innerHTML = '<i data-lucide="camera" class="icon-xs"></i> Start Cam';
        refreshIcons();
        focusHid();
      } else {
        await startCamera();
      }
    };

    camSwitch.onclick = async () => {
      if (activeCameras.length < 2) return;
      currentCamIdx = (currentCamIdx + 1) % activeCameras.length;
      await startCamera(activeCameras[currentCamIdx].deviceId);
    };

    $('scan-close-btn').onclick = closeScanner;
    $('scan-done-btn').onclick = closeScanner;
    backdrop.onclick = (e) => { if (e.target === backdrop) closeScanner(); };

    ensureCache(false).catch(() => {});
    if (opts.autoStartCamera) startCamera();
  }

  // Global USB / Bluetooth HID Keyboard-Wedge Detector
  let wedgeBuf = '';
  let wedgeLastTs = 0;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && scannerOpen) {
      closeScanner();
      return;
    }
    if (e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      openScanner({ mode: 'lookup' });
      return;
    }
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const now = Date.now();
    if (now - wedgeLastTs > 60) wedgeBuf = '';
    wedgeLastTs = now;

    if (e.key === 'Enter' && wedgeBuf.length >= 4) {
      const code = wedgeBuf;
      wedgeBuf = '';
      e.preventDefault();
      const inlineInv = $('i-scan-input');
      const inlineStk = $('st-scan-input');
      if (inlineInv && document.body.contains(inlineInv)) {
        inlineInv.value = code;
        inlineInv.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      } else if (inlineStk && document.body.contains(inlineStk)) {
        inlineStk.value = code;
        inlineStk.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      } else {
        openScanner({ mode: 'lookup', autoStartCamera: false }).then(() => {
          if ($('scan-hid-input')) {
            $('scan-hid-input').value = code;
            $('scan-hid-form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }
        });
      }
      return;
    }
    if (e.key.length === 1) wedgeBuf += e.key;
  });

  const topScanBtn = $('top-scan-btn');
  if (topScanBtn) topScanBtn.onclick = () => openScanner({ mode: 'lookup' });

  window.NLT.Barcode = {
    openScanner,
    closeScanner,
    lookupProduct,
    checkDuplicateBarcode,
    invalidateCache,
    ensureCache,
    playBeep,
  };
})();
