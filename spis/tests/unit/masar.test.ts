import { expect, test } from 'vitest';
import { masaRCheck } from '../../src/core/weigh';

test('MasaR kartonu względem wzorca: 24 → 26 jeszcze w tolerancji, 26,1 już nie', () => {
  expect(masaRCheck('24', '24').level).toBe('same');
  expect(masaRCheck('24', '26')).toEqual({ level: 'tol', pct: 8.3 });
  expect(masaRCheck('24', '22').level).toBe('tol');
  expect(masaRCheck('24', '26.1').level).toBe('over');
  expect(masaRCheck('24.36', '25.1').level).toBe('tol');
});
