import { expect, test } from '@playwright/test';
import { registerViaApi } from './helpers';

test('пройдені служіння автоматично потрапляють в архів', async ({ page }) => {
  await registerViaApi(page.request, 'archive');
  const day = 24 * 3600 * 1000;
  const create = async (name: string, offsetDays: number) => {
    const res = await page.request.post('/api/v1/setlists', {
      data: { name, date: new Date(Date.now() + offsetDays * day).toISOString() },
    });
    expect(res.status()).toBe(201);
  };
  await create('Минулої неділі', -7);
  await create('Позаминулої неділі', -14);
  await create('Сьогодні', 0);
  await create('Наступної неділі', 7);

  await page.goto('/setlists');
  const current = page.getByRole('tab', { name: /Актуальні/ });
  const archive = page.getByRole('tab', { name: /Архів/ });
  await expect(current).toHaveAttribute('aria-selected', 'true');
  await expect(current).toContainText('2');
  await expect(archive).toContainText('2');

  // актуальні: найближче служіння першим
  const titles = () => page.locator('a .text-lg').allInnerTexts();
  await expect(page.getByText('Сьогодні', { exact: true })).toBeVisible();
  expect(await titles()).toEqual(['Сьогодні', 'Наступної неділі']);
  await expect(page.getByText('Минулої неділі', { exact: true })).toHaveCount(0);

  // архів: останнє пройдене першим
  await archive.click();
  await expect(page.getByText('Минулої неділі', { exact: true })).toBeVisible();
  expect(await titles()).toEqual(['Минулої неділі', 'Позаминулої неділі']);

  // з архіву служіння можна продублювати на наступний раз — копія стає актуальною
  await page.getByRole('button', { name: 'Дублювати «Минулої неділі»' }).click();
  await expect(page).toHaveURL(/\/setlists\/[a-z0-9]+$/);
  await page.goto('/setlists');
  await expect(page.getByRole('tab', { name: /Актуальні/ })).toContainText('3');
  await expect(page.getByRole('tab', { name: /Архів/ })).toContainText('2');
});
