import { expect, test } from '@playwright/test';
import { counts, keypad, msg, newInventory, save, scan, startSession, toSummary } from './helpers';

const ITEMS = 'indeks;nazwa;jednostka\nM-006;Nakrętka M6;szt\n';

test('P2 drobnica: próbki → całość → „n ± U (szacunek)” → Zapisz; kolejne ważenie z próbki z profilu; suma wg KAL-5', async ({ page }) => {
  await newInventory(page, { items: ITEMS, scales: [{ name: 'Waga A', unit: 'kg', d: '0,002' }] });
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, 'M-006');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();

  // AK-5 (third case) in the UI: three samples of 50 pcs, no CV in the profile → CV from the samples.
  await page.getByTestId('ns').click();
  await keypad(page, '50');
  await page.getByTestId('m1').click();
  await keypad(page, '0,600');
  for (const [i, m] of [[2, '0,606'], [3, '0,594']] as const) {
    await page.getByRole('button', { name: /kolejna próbka/ }).click();
    await page.getByTestId(`m${i}`).click();
    await keypad(page, m);
  }
  await page.getByTestId('mnet').click();
  await keypad(page, '12');
  await expect(page.getByTestId('weigh-result')).toHaveText('= 1000 ± 13 szt. (szacunek; U orientacyjna)');
  await expect(page.getByText(/CV z próbek: 7,07% \(3 próbek\)/)).toBeVisible();
  await save(page);
  await expect(msg(page)).toHaveText('Zapisano: M-006 1000 ± 13 szt. (szacunek; U orientacyjna)');

  // Next location: the same item, the sample comes from the profile → only the whole is weighed.
  await scan(page, 'L-A01-02');
  await scan(page, 'M-006');
  await page.getByRole('button', { name: 'Waga', exact: true }).click();
  await expect(page.getByTestId('sample')).toContainText('Z profilu: 150 szt. = 1,8 kg');
  await keypad(page, '6');
  await expect(page.getByTestId('weigh-result')).toHaveText('= 500 ± 7 szt. (szacunek; U orientacyjna)');
  await save(page);

  const e = await counts(page);
  expect(e.map((x) => [x.method, x.qty])).toEqual([['weight', '1000'], ['weight', '500']]);
  const sample = (e[0].inputs.profileIds as string[])[0];
  expect(e[1].inputs.profileIds).toContain(sample); // KAL-5: shared sample
  expect(e[0].inputs).toMatchObject({ uRes: true, weight: { ns: 150, k: 3, nRaw: '1000', cvSrc: 'z próbek' } });

  // KAL-5: the shared sample adds linearly → ± 19 (± 15 if everything were added in quadrature).
  await toSummary(page);
  await expect(page.getByTestId('sum-row')).toContainText('1500 ± 19 szt. (szacunek; U orientacyjna)');
});
