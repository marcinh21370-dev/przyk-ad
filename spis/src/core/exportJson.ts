export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON file with an embedded SHA-256 of the payload (DAN-4, DAN-9). */
export async function wrapJson(format: string, payload: unknown): Promise<{ text: string; sha256: string }> {
  const body = JSON.stringify(payload);
  const sha256 = await sha256Hex(body);
  return { text: `{"format":${JSON.stringify(format)},"version":1,"sha256":"${sha256}","payload":${body}}`, sha256 };
}

export async function unwrapJson<T>(text: string, format: string): Promise<{ payload: T; sha256: string }> {
  let o: { format?: string; sha256?: string; payload?: unknown };
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('To nie jest plik JSON');
  }
  if (o.format !== format) throw new Error(`Zły rodzaj pliku: oczekiwano „${format}”, jest „${o.format ?? '?'}”`);
  // JSON.parse → stringify reproduces the writer's bytes for this data (strings, ints, plain objects).
  if ((await sha256Hex(JSON.stringify(o.payload))) !== o.sha256) throw new Error('Suma SHA-256 nie zgadza się: plik uszkodzony lub zmieniony');
  return { payload: o.payload as T, sha256: o.sha256 };
}
