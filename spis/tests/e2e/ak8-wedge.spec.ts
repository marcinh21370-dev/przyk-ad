import { expect, test } from '@playwright/test';
import { counts, feedbackSeq, msg, newInventory, scan, startSession } from './helpers';

test('AK-8: znaki co 5 ms + Enter przy fokusie w polu ilości → jeden skan, pole bez zmian; co 150 ms → zwykłe wpisywanie', async ({ page }) => {
  await newInventory(page);
  await startSession(page, { mode: 'b' });
  await scan(page, 'L-A01-01');
  await scan(page, '5901234123457');
  const qty = page.getByTestId('qty');
  await qty.click();
  await page.keyboard.type('15', { delay: 150 }); // a person typing
  await expect(qty).toHaveValue('15');

  const fb = await feedbackSeq(page);
  await scan(page, '4006381333931', 5); // the scanner while the field has focus
  await expect(msg(page)).toHaveText('Zapisz albo anuluj bieżący wpis');
  await expect(qty).toHaveValue('15');
  expect(await feedbackSeq(page)).toBe(fb + 1); // exactly one scan handled

  await page.keyboard.press('Enter'); // a person's Enter in the field saves
  await expect(msg(page)).toHaveText('Zapisano: 05901234123457 15 szt.');
  expect((await counts(page)).map((e) => e.qty)).toEqual(['15']);

  // Empty focused field: the scan does not leave characters behind and starts the next item.
  await scan(page, '5901234123457');
  await qty.click();
  await scan(page, '4006381333931', 5);
  await expect(page.getByTestId('pending')).toContainText('04006381333931');
  await expect(qty).toHaveValue('');
});
