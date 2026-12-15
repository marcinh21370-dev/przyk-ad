/** SKN-1/SKN-2: native BarcodeDetector first; ZXing-C++ WASM (bundled, no CDN) for missing formats. */
export interface Detected { rawValue: string; format: string; boundingBox?: { x: number; y: number; width: number; height: number } }
export interface Detector { detect(src: ImageBitmapSource): Promise<Detected[]>; engine: string }

const WANTED = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128', 'code_39', 'databar', 'databar_expanded', 'qr_code', 'data_matrix', 'pdf417'];

interface DetectorLike { detect(src: ImageBitmapSource): Promise<Detected[]> }
type DetectorCtor = { new (o: { formats: string[] }): DetectorLike; getSupportedFormats(): Promise<string[]> };

let cached: Promise<Detector> | null = null;

export function getDetector(): Promise<Detector> {
  return (cached ??= create());
}

async function create(): Promise<Detector> {
  let native: DetectorLike | null = null;
  let missing = WANTED;
  const N = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (N) {
    try {
      const sup = await N.getSupportedFormats();
      const have = WANTED.filter((f) => sup.includes(f));
      if (have.includes('ean_13') && have.includes('data_matrix')) {
        native = new N({ formats: have });
        missing = WANTED.filter((f) => !sup.includes(f));
      }
    } catch {
      /* fall back to WASM */
    }
  }
  let wasm: DetectorLike | null = null;
  if (missing.length) {
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    // Must run before the first detector is constructed, otherwise the library fetches the .wasm from a CDN (NF-1).
    await prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? new URL(wasmUrl, location.href).href : prefix + path) },
      fireImmediately: true,
    });
    wasm = new BarcodeDetector({ formats: missing as never[] }) as unknown as DetectorLike;
  }
  let flip = false;
  return {
    engine: native && wasm ? 'natywny + ZXing (DataBar)' : native ? 'natywny' : 'ZXing WASM',
    detect(src) {
      flip = !flip;
      const d = native && (!wasm || flip) ? native : wasm!;
      return d.detect(src);
    },
  };
}
