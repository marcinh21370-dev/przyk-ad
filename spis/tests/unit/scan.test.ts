import { describe, expect, it } from 'vitest';
import { classify, labelOf, visible, fromVisible, type Parsed } from '../../src/core/scan';
import { gs1Date, aiDecimal } from '../../src/core/gs1';
import { toGtin14, upcEToA, lookupKey } from '../../src/core/gtin';

const ok = { separatorsOk: true };
const p = (raw: string, src: 'wedge' | 'camera' | 'manual' = 'wedge', opts: { separatorsOk: boolean; replacement?: string } = ok, fmt?: string): Parsed =>
  classify(raw, src, opts, fmt).parsed;

describe('AK-1 EAN / ITF-14 / check digit (SKN-5)', () => {
  it('accepts EAN-13, also with ]E0', () => {
    expect(p('5901234123457')).toEqual({ kind: 'gtin', gtin: '05901234123457' });
    expect(p(']E05901234123457')).toEqual({ kind: 'gtin', gtin: '05901234123457' });
    expect(p('5901234123457', 'camera', ok, 'ean_13')).toEqual({ kind: 'gtin', gtin: '05901234123457' });
  });
  it('rejects a wrong check digit', () => {
    expect(p('5901234123458')).toMatchObject({ kind: 'error', reason: 'check' });
    expect(p(']E05901234123458')).toMatchObject({ kind: 'error', reason: 'check' });
    expect(p('5901234123458', 'manual')).toMatchObject({ kind: 'error', reason: 'check' });
  });
  it('accepts ITF-14', () => {
    expect(p('15901234123454')).toEqual({ kind: 'gtin', gtin: '15901234123454' });
    expect(p(']I115901234123454')).toEqual({ kind: 'gtin', gtin: '15901234123454' });
  });
  it('D2: 8/12 digits with a bad check digit stay plain codes', () => {
    expect(p('12345678')).toEqual({ kind: 'text', text: '12345678' });
    expect(p('96385074')).toEqual({ kind: 'gtin', gtin: '00000096385074' });
  });
  it('UPC-E expands to UPC-A', () => {
    expect(upcEToA('04252614')).toBe('042100005264');
    expect(toGtin14('042100005264')).toBe('00042100005264');
    expect(p('04252614', 'camera', ok, 'upc_e')).toEqual({ kind: 'gtin', gtin: '00042100005264' });
  });
  it('D1: lookup key normalizes GTIN-13 and GTIN-14 to one form', () => {
    expect(lookupKey('5901234123457')).toBe(lookupKey('05901234123457'));
    expect(lookupKey(' rc0603 ')).toBe('RC0603');
  });
});

describe('AK-2 GS1', () => {
  const expected = { '01': '05901234123457', '10': 'ABC123', '17': '261231', '30': '250' };
  const variants = {
    raw: '0105901234123457' + '10ABC123\x1d' + '17261231' + '30250',
    aim: ']d20105901234123457' + '10ABC123\x1d' + '17261231' + '30250',
    hri: '(01)05901234123457(10)ABC123(17)261231(30)250',
    visibleMarkers: '010590123412345710ABC123⟨GS⟩1726123130250',
  };
  for (const [name, raw] of Object.entries(variants)) {
    it(`parses ${name}`, () => {
      const r = p(raw);
      expect(r).toEqual({ kind: 'gs1', ai: expected });
      const l = labelOf(r);
      expect(l).toMatchObject({ codes: ['05901234123457'], lot: 'ABC123', expiry: '2026-12-31', qty: { value: '250', src: '30' } });
    });
  }
  it('parses with the | replacement instead of GS', () => {
    expect(p('010590123412345710ABC123|1726123130250', 'wedge', { separatorsOk: true, replacement: '|' })).toEqual({ kind: 'gs1', ai: expected });
  });
  it('17 = 261231 → 2026-12-31; DD=00 → last day', () => {
    expect(gs1Date('261231', new Date('2026-12-15'))).toBe('2026-12-31');
    expect(gs1Date('260200', new Date('2026-12-15'))).toBe('2026-02-28');
    expect(gs1Date('991231', new Date('2026-12-15'))).toBe('1999-12-31');
    expect(gs1Date('261301')).toBeNull();
  });
  it('310n decimals', () => {
    expect(aiDecimal('3102', '001250')).toBe('12.5');
    expect(aiDecimal('3100', '000012')).toBe('12');
    expect(aiDecimal('3103', '000500')).toBe('0.5');
  });
  it('D8: wedge without verified separators never guesses variable fields', () => {
    expect(p('010590123412345710ABC1231726123130250', 'wedge', { separatorsOk: false })).toMatchObject({ kind: 'error', reason: 'separators' });
    // GS actually present → separators evidently arrive → parse
    expect(p(variants.raw, 'wedge', { separatorsOk: false })).toEqual({ kind: 'gs1', ai: expected });
    // only fixed-length AIs need no separator
    expect(p('0105901234123457', 'wedge', { separatorsOk: false })).toEqual({ kind: 'gs1', ai: { '01': '05901234123457' } });
  });
  it('rejects bad GTIN check digit inside AI 01 when the symbology says GS1 or HRI is typed', () => {
    expect(p(']C10105901234123458' + '10ABC')).toMatchObject({ kind: 'error' });
    expect(p('(01)05901234123458', 'manual')).toMatchObject({ kind: 'error' });
    // without AIM an unparseable digit string stays a plain code (could be an internal number)
    expect(p('0105901234123458' + '10ABC')).toMatchObject({ kind: 'text' });
  });
  it('logistic label: SSCC + AI 02 + AI 37', () => {
    const l = labelOf(p('00' + '059012341234567895' + '02' + '05901234123457' + '37' + '24'));
    expect(l).toMatchObject({ codes: ['05901234123457'], qty: { value: '24', src: '37' }, uniqueId: 'SSCC:059012341234567895' });
  });
  it('AI 21 serial is a unique ID', () => {
    expect(labelOf(p('0105901234123457' + '21SN0001')).uniqueId).toBe('SN:SN0001');
  });
});

describe('AK-3 MH10.8.2 / EIGP-114', () => {
  const mh = '[)>\x1e06\x1dP12345-ABC\x1d1PRC0603FR-0710KL\x1dQ5000\x1d1T2412A\x1d10D2448\x1e\x04';
  const di = { P: '12345-ABC', '1P': 'RC0603FR-0710KL', Q: '5000', '1T': '2412A', '10D': '2448' };
  it('parses the 2D label', () => {
    expect(p(mh)).toEqual({ kind: 'mh10', di, ai: undefined });
  });
  it('parses with ]d1 prefix', () => {
    expect(p(']d1' + mh)).toEqual({ kind: 'mh10', di, ai: undefined });
  });
  it('parses with | replacing GS and RS/EOT lost', () => {
    expect(p('[)>06|P12345-ABC|1PRC0603FR-0710KL|Q5000|1T2412A|10D2448', 'wedge', { separatorsOk: true, replacement: '|' })).toEqual({ kind: 'mh10', di, ai: undefined });
  });
  it('label data', () => {
    expect(labelOf(p(mh))).toMatchObject({ codes: ['RC0603FR-0710KL', '12345-ABC'], qty: { value: '5000', src: 'Q' }, lot: '2412A', dateCode: '2448', mpn: 'RC0603FR-0710KL', cpn: '12345-ABC' });
  });
  it('separators lost on a wedge → error, not a guess', () => {
    expect(p('[)>06P12345-ABC1PRC0603FR-0710KLQ50001T2412A10D2448', 'wedge', { separatorsOk: false })).toMatchObject({ kind: 'error', reason: 'separators' });
    expect(p('[)>06P12345-ABC1PRC0603FR-0710KLQ50001T2412A10D2448', 'wedge', ok)).toMatchObject({ kind: 'error', reason: 'format' });
  });
  it('three separate 1D codes are DI fields', () => {
    expect(p('1PRC0603FR-0710KL')).toEqual({ kind: 'di', di: '1P', value: 'RC0603FR-0710KL' });
    expect(p('Q5000')).toEqual({ kind: 'di', di: 'Q', value: '5000' });
    expect(p('1T2412A')).toEqual({ kind: 'di', di: '1T', value: '2412A' });
    expect(p('QABC')).toEqual({ kind: 'text', text: 'QABC' });
  });
  it('3S is a unique ID', () => {
    expect(labelOf(p('[)>\x1e06\x1d1PX1\x1dQ10\x1d3SPKG0001\x1e\x04')).uniqueId).toBe('3S:PKG0001');
  });
});

describe('visible markers', () => {
  it('round-trips control characters', () => {
    const s = '[)>\x1e06\x1dP1\x1e\x04';
    expect(visible(s)).toBe('[)>⟨RS⟩06⟨GS⟩P1⟨RS⟩⟨EOT⟩');
    expect(fromVisible(visible(s))).toBe(s);
  });
  it('keeps AIM in raw, strips it from data', () => {
    const s = classify(']E05901234123457', 'wedge', ok);
    expect(s.raw).toBe(']E05901234123457');
    expect(s.data).toBe('5901234123457');
    expect(s.aim).toBe(']E0');
  });
});
