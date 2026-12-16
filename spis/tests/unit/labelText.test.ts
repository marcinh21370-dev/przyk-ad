import { expect, test } from 'vitest';
import { parseLabel } from '../../src/core/labelText';

test('reads the fields from real (noisy) OCR text of a carton label', () => {
  const ocr = '8:47 © WASZE\nKOMPLET; OP-1003-D,E biały\n2026.12.09 13:11 MasaR: 24.36g\nGranulat Sa 4! |MasaW: 31.68g |\nBarwnik: ” «u Tara: 247,6 g |\nSzuk:200 Juma ŻE |';
  expect(parseLabel(ocr)).toEqual({ name: 'KOMPLET OP-1003-D,E biały', pcs: '200', unitMassG: '24.36', runnerMassG: '31.68', taraG: '247.6' });
  expect(parseLabel('Sztuk200 Jr maszyny\nMasaW: 31.689 |')).toMatchObject({ pcs: '200', runnerMassG: '31.68' });
  expect(parseLabel('Sztuk: 48')).toMatchObject({ pcs: '48', name: undefined, unitMassG: undefined });
});
