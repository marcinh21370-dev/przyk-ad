import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildXlsx } from '../../src/core/xlsx';
import { parseCsv, mapHeader, toCsv, decodeText } from '../../src/core/csv';
import { wrapJson, unwrapJson } from '../../src/core/exportJson';
import { resolveHits } from '../../src/core/resolve';
import { checkTestScan, TEST_GS1, TEST_MH10, suggestGap } from '../../src/core/scannerCheck';

describe('AK-13 XLSX keeps codes as text', () => {
  it('05901234123457 and 1E5 are inlineStr cells, quantities numeric', () => {
    const bytes = buildXlsx([{ name: 'Wpisy', rows: [['Kod', 'Partia', 'Ilość'], ['05901234123457', '1E5', 295]] }]);
    const files = unzipSync(bytes);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const cell = (ref: string) => new RegExp(`<c r="${ref}"([^>]*)>(.*?)</c>`).exec(sheet)!;
    expect(cell('A2')[1]).toContain('t="inlineStr"');
    expect(cell('A2')[2]).toContain('05901234123457');
    expect(cell('B2')[1]).toContain('t="inlineStr"');
    expect(cell('B2')[2]).toContain('1E5');
    expect(cell('C2')[1]).not.toContain('t=');
    expect(cell('C2')[2]).toBe('<v>295</v>');
    expect(strFromU8(files['xl/styles.xml'])).toContain('numFmtId="49"');
    expect(Object.keys(files)).toContain('[Content_Types].xml');
  });
});

describe('CSV', () => {
  it('parses ; with quotes and detects delimiter', () => {
    expect(parseCsv('indeks;nazwa\r\n"A;1";"Rezystor ""10k"""\r\nB;Kondensator\r\n')).toEqual([
      ['indeks', 'nazwa'], ['A;1', 'Rezystor "10k"'], ['B', 'Kondensator'],
    ]);
    expect(parseCsv('alias,indeks,przelicznik\n15901234123454,X,12')).toEqual([['alias', 'indeks', 'przelicznik'], ['15901234123454', 'X', '12']]);
  });
  it('maps Polish headers, rejects quantity columns', () => {
    const m = mapHeader(['Indeks', 'Nazwa', 'Jednostka bazowa', 'Właściciel', 'Stan'], {
      key: ['indeks'], name: ['nazwa'], unit: ['jednostka', 'jednostkabazowa'], owner: ['wlasciciel'],
    }, ['key']);
    expect(m.idx).toEqual({ key: 0, name: 1, unit: 2, owner: 3 });
    expect(m.rejected).toEqual(['Stan']);
    expect(m.missing).toEqual([]);
  });
  it('decodes Windows-1250 when not UTF-8', () => {
    const cp1250 = new Uint8Array([0x5a, 0xb3, 0xf3, 0xb3, 0x74, 0x79]); // "Żółty" fragments: Z ł ó ł t y
    expect(decodeText(cp1250.buffer)).toBe('Złółty');
  });
  it('quotes code columns', () => {
    expect(toCsv([['kod', 'ilość'], ['05901234123457', '7,5']], new Set([0]))).toBe('"kod";ilość\r\n"05901234123457";7,5\r\n');
  });
});

describe('JSON with SHA-256', () => {
  it('round-trips and detects tampering', async () => {
    const { text, sha256 } = await wrapJson('spis-eksport', { a: 1, s: 'ąę⟨GS⟩\x1d' });
    expect((await unwrapJson(text, 'spis-eksport')).payload).toEqual({ a: 1, s: 'ąę⟨GS⟩\x1d' });
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(unwrapJson(text.replace('"a":1', '"a":2'), 'spis-eksport')).rejects.toThrow(/SHA-256/);
    await expect(unwrapJson(text, 'spis-pakiet')).rejects.toThrow(/Zły rodzaj/);
  });
});

describe('POZ-2 resolution', () => {
  it('single, ambiguous, intersected, none', () => {
    expect(resolveHits([[{ itemKey: 'A', factor: '12' }]])).toEqual({ kind: 'one', itemKey: 'A', factor: '12' });
    expect(resolveHits([[{ itemKey: 'A', factor: '1' }, { itemKey: 'K-A', factor: '1' }]])).toEqual({ kind: 'many', options: ['A', 'K-A'] });
    expect(resolveHits([[{ itemKey: 'A', factor: '1' }, { itemKey: 'K-A', factor: '1' }], [{ itemKey: 'A', factor: '1' }]])).toMatchObject({ kind: 'one', itemKey: 'A' });
    expect(resolveHits([[], []])).toEqual({ kind: 'none' });
  });
});

describe('SKN-11 scanner check', () => {
  it('recognises ok / missing / replacement', () => {
    expect(checkTestScan(TEST_MH10, '')).toMatchObject({ label: 'MH10', result: 'ok' });
    expect(checkTestScan(']d2' + TEST_GS1, '')).toMatchObject({ label: 'GS1', result: 'ok', aim: ']d2' });
    expect(checkTestScan(TEST_MH10.replace(/[\x1d\x1e\x04]/g, ''), '')).toMatchObject({ result: 'missing' });
    expect(checkTestScan(TEST_MH10.replace(/[\x1e\x04]/g, '').replace(/\x1d/g, '|'), '|')).toMatchObject({ result: 'replacement' });
    expect(checkTestScan('XYZ', '')).toMatchObject({ result: 'unknown' });
    expect(suggestGap([3, 5, 12])).toBe(30);
    expect(suggestGap([60])).toBe(90);
  });
});
