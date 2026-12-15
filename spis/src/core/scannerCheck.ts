import { GS } from './gs1';
import { RS, EOT } from './mh10';
import { AIM_RE } from './scan';

/** SKN-11 test label (also printed on the test codes page, AK-2 / AK-3 contents). */
export const TEST_GS1 = `0105901234123457` + `10ABC123` + GS + `17261231` + `30250`;
export const TEST_MH10 = `[)>${RS}06${GS}P12345-ABC${GS}1PRC0603FR-0710KL${GS}Q5000${GS}1T2412A${GS}10D2448${RS}${EOT}`;

export type CheckResult = 'ok' | 'replacement' | 'missing' | 'unknown';

const noRsEot = (s: string) => s.replace(/[\x1e\x04]/g, '');
const noCtl = (s: string) => s.replace(/[\x00-\x1f]/g, '');

export function checkTestScan(raw: string, replacement: string): { label: 'GS1' | 'MH10' | null; result: CheckResult; aim?: string } {
  const aim = AIM_RE.exec(raw)?.[0];
  const d = aim ? raw.slice(3) : raw;
  for (const [label, t] of [['GS1', TEST_GS1], ['MH10', TEST_MH10]] as const) {
    if (d === t || noRsEot(d) === noRsEot(t)) return { label, result: 'ok', aim };
    if (replacement && noRsEot(d.split(replacement).join(GS)) === noRsEot(t)) return { label, result: 'replacement', aim };
    if (noCtl(d) === noCtl(t)) return { label, result: 'missing', aim };
  }
  return { label: null, result: 'unknown', aim };
}

/** Suggested inter-key threshold from measured gaps (SKN-11 → SKN-3). */
export function suggestGap(gaps: number[]): number {
  const max = gaps.length ? Math.max(...gaps) : 0;
  return Math.min(200, Math.max(30, Math.ceil((max * 1.5) / 5) * 5));
}
