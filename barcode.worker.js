// Dedicated Web Worker using zxing-wasm (C++ ZXing compiled to WebAssembly)
// Uses ImageData + tryHarder/tryRotate/tryInvert/tryDownscale for laptop webcams & mobile cameras.

let readBarcodesFn = null;
let engineName = 'ZXing C++ WASM';

async function init() {
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/zxing-wasm@2/dist/es/reader/index.js');
    if (mod.prepareZXingModule) {
      await mod.prepareZXingModule({ fireImmediately: true });
    }
    readBarcodesFn = mod.readBarcodes || mod.readBarcodesFromImageData;
    if (!readBarcodesFn) throw new Error('readBarcodes export not found');
    engineName = 'ZXing C++ WASM • Active';
    self.postMessage({ type: 'ready', engine: engineName });
  } catch (err) {
    self.postMessage({ type: 'init_error', error: err.message || 'Failed to load zxing-wasm' });
  }
}

init();

self.onmessage = async (e) => {
  const msg = e.data;
  if (!msg || msg.type !== 'detect') return;

  if (!readBarcodesFn || !msg.buffer || !msg.width || !msg.height) {
    self.postMessage({ type: 'result', code: null });
    return;
  }

  try {
    const imgData = new ImageData(new Uint8ClampedArray(msg.buffer), msg.width, msg.height);
    const results = await readBarcodesFn(imgData, {
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      tryDownscale: true,
      maxNumberOfSymbols: 1,
      formats: [
        'EAN-13', 'EAN-8', 'UPC-A', 'UPC-E',
        'Code128', 'Code39', 'Code93', 'ITF', 'Codabar', 'QRCode',
      ],
    });

    if (results && results.length > 0 && results[0].text) {
      self.postMessage({
        type: 'result',
        code: results[0].text,
        format: results[0].format || '',
      });
    } else {
      self.postMessage({ type: 'result', code: null });
    }
  } catch (err) {
    self.postMessage({ type: 'result', code: null, error: err.message || 'Decode error' });
  }
};
