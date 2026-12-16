/** Offline OCR of a label photo (Polish). The engine (~6.6 MB, public/ocr) loads only on first use. */
export async function ocrText(img: ImageBitmap | Blob): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const base = new URL('ocr/', document.baseURI).href;
  const w = await createWorker('pol', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    workerBlobURL: false, // CSP: workers only from 'self'
    cacheMethod: 'none', // the service worker caches the files
  });
  try {
    return (await w.recognize(img as Blob)).data.text;
  } finally {
    await w.terminate();
  }
}
