import { expect, test } from 'vitest';
import { parseLabel, patternFor, patternInText } from '../../src/core/labelText';

test('reads the fields from real (noisy) OCR text of a carton label', () => {
  const ocr = '8:47 © WASZE\nKOMPLET; OP-1003-D,E biały\n2026.12.09 13:11 MasaR: 24.36g\nGranulat Sa 4! |MasaW: 31.68g |\nBarwnik: ” «u Tara: 247,6 g |\nSzuk:200 Juma ŻE |';
  expect(parseLabel(ocr)).toEqual({ base: 'KOMPLET OP-1003-D,E biały', name: 'KOMPLET OP-1003-D,E biały', pcs: '200', unitMassG: '24.36', runnerMassG: '31.68', taraG: '247.6' });
  expect(parseLabel('Sztuk200 Jr maszyny\nMasaW: 31.689 |')).toMatchObject({ pcs: '200', runnerMassG: '31.68' });
  expect(parseLabel('Sztuk: 48')).toMatchObject({ pcs: '48', name: undefined, base: undefined, unitMassG: undefined });
});

test('label without a barcode (OP-933-D): name and pieces from „Ilość : 400 sztuk”', () => {
  expect(parseLabel('Nazwa detalu:\nOP-933-D\nGranulat : ABS BIAŁY\nIlość : 400 sztuk\nData: 30/09/2026')).toMatchObject({ base: 'OP-933-D', name: 'OP-933-D biały', pcs: '400' });
});

test('a label is found by its code, a part code or its name; in OCR text the longest name wins', () => {
  const list = [
    { code: '02000000137254', name: 'KOMPLET OP-1003-D,E biały', parts: [{ code: 'P_008.01.01296.07.01', name: '' }] },
    { code: 'OP-933-D', name: 'OP-933-D' },
    { code: 'OP-933-DE', name: 'OP-933-DE' },
  ];
  expect(patternFor('2000000137254', list)?.name).toBe('KOMPLET OP-1003-D,E biały');
  expect(patternFor('p_008.01.01296.07.01', list)?.name).toBe('KOMPLET OP-1003-D,E biały');
  expect(patternFor('op 933 d', list)?.code).toBe('OP-933-D');
  expect(patternFor('L-A01', list)).toBeUndefined();
  expect(patternInText('Nazwa detalu;\n0P-933-D\nIlość : 400 sztuk', list)?.code).toBe('OP-933-D'); // O read as 0
  expect(patternInText('OP-933-DE', list)?.code).toBe('OP-933-DE');
  expect(patternInText('Granulat ABS', list)).toBeUndefined();
});

test('colour from any line goes into the name once', () => {
  expect(parseLabel('OP-12-A\nwer: [CZARNY PC+ABS]').name).toBe('OP-12-A czarny');
  expect(parseLabel('KOMPLET OP-7 szary\nGranulat: ABS BIAŁY').name).toBe('KOMPLET OP-7 szary');
  expect(parseLabel('OP-12-A\nGranulat: ABS').name).toBe('OP-12-A');
  expect(parseLabel('OP-1 Żółty').name).toBe('OP-1 Żółty');
});
