/** Fields read from the OCR text of a production label. OCR is fuzzy (e.g. „Szuk:200” for „Sztuk:200”), so the user checks them.
 * Masses keep at most 2 decimals: OCR often reads the unit „g” as a 9 („31.689”). */
export interface LabelFields { name?: string; pcs?: string; unitMassG?: string; runnerMassG?: string; taraG?: string }

const num = (re: RegExp, t: string) => t.match(re)?.[1].replace(',', '.');

export function parseLabel(text: string): LabelFields {
  const name = text.split('\n').find((l) => /KOMPLET|OP-\d/i.test(l));
  return {
    name: name?.replace(/[;|]/g, ' ').replace(/\s+/g, ' ').trim() || undefined,
    pcs: text.match(/\bS[zt]{0,2}u?k[a-ząę]*\s*[:;]?\s*(\d+)/i)?.[1],
    unitMassG: num(/Masa\s*R\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
    runnerMassG: num(/Masa\s*W\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
    taraG: num(/Tara\s*[:;]?\s*(\d+(?:[.,]\d{1,2})?)/i, text),
  };
}
