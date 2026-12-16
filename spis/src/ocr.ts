/** Offline OCR of a label photo (Polish). The engine (~6.6 MB, public/ocr) loads only on first use. */
export async function ocrText(img: HTMLCanvasElement | Blob): Promise<string> {
  const { createWorker, PSM } = await import('tesseract.js');
  const base = new URL('ocr/', document.baseURI).href;
  const w = await createWorker('pol', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    workerBlobURL: false, // CSP: workers only from 'self'
    cacheMethod: 'none', // the service worker caches the files
  });
  try {
    // Two layouts: auto (3) reads big separate lines (OP-933-D labels), single block (6) reads dense ones (Sztuk:200).
    // The parser takes the first match, so pass 3 comes first.
    let text = '';
    for (const psm of [PSM.AUTO, PSM.SINGLE_BLOCK]) {
      await w.setParameters({ tessedit_pageseg_mode: psm });
      text += (await w.recognize(img)).data.text + '\n';
    }
    return text;
  } finally {
    await w.terminate();
  }
}

/** The photo as the user sees it (EXIF rotation applied; OCR ignores EXIF) and at most 2400 px: phone photos are ~4000 px. */
export function upright(img: ImageBitmap) {
  const k = Math.min(1, 2400 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
