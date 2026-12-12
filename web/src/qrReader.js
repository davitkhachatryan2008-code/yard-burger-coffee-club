// Strong QR reader (zxing-cpp compiled to WebAssembly). Reads slightly blurry, small, tilted or
// low-contrast codes, so staff don't have to keep moving the phone — important on iPhone, which
// has no built-in QR reader for web pages. The engine file is served from our own site.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

let ready = null;
/** Load the engine once (≈1 MB, cached by the browser after the first time). */
export function loadQrReader() {
  ready ||= prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  return ready;
}

const OPTIONS = { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 1 };

/** Text of the first QR code in the image, or null. `image` is ImageData or a Blob/File. */
export async function readQr(image) {
  await loadQrReader();
  const [hit] = await readBarcodes(image, OPTIONS);
  return hit?.isValid ? hit.text : null;
}
