import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE } from './helpers/env'

test('guest adds ingredients, matches a cocktail, searches catalog, and removes chips', async ({
  page,
}) => {
  await page.goto('/bar')
  await expect(page.getByRole('heading', { name: 'Бар' })).toBeVisible()
  await expect(page.getByText('Бар пока пуст')).toBeVisible()

  await page.getByRole('button', { name: 'Добавить ингредиент…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Мой бар' })).toBeVisible()

  const ingredientSearch = dialog.getByLabel('Найти ингредиент')
  await ingredientSearch.fill('Джин')
  await dialog.getByRole('button', { name: 'Джин', exact: true }).click()

  await ingredientSearch.fill('Тоник')
  await dialog.getByRole('button', { name: 'Тоник', exact: true }).click()

  await ingredientSearch.fill('Лайм')
  await dialog.getByRole('button', { name: 'Лайм', exact: true }).click()

  await dialog.getByRole('button', { name: 'Готово' }).click()
  await expect(dialog).toBeHidden()

  await expect(page.getByText('Джин-тоник', { exact: true })).toBeVisible()

  const searchInput = page.getByLabel('Найти коктейль')
  await searchInput.fill('Негрони')
  await expect(page.getByText('Негрони', { exact: true })).toBeVisible()
  await searchInput.fill('')

  await page.getByRole('button', { name: 'Убрать ингредиент «Тоник»' }).click()
  await expect(page.getByText('Джин-тоник', { exact: true })).toBeHidden()
})

test('guest switching to personal bar sees sign-in prompt', async ({ page }) => {
  await page.goto('/bar')
  await page.getByRole('button', { name: 'Мой бар' }).click()
  await expect(page.getByText('Мой бар доступен после входа')).toBeVisible()
})

test.describe('authenticated user bar', () => {
  test.use({ storageState: ADMIN_STATE_FILE })

  test('persists bar ingredients across page reload', async ({ page }) => {
    const reset = await page.request.put('/api/cocktails/bar', { data: { ingredientIds: [] } })
    expect(reset.ok()).toBe(true)

    await page.goto('/bar')
    await expect(page.getByRole('button', { name: 'Мой бар' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    const savePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().includes('/api/cocktails/bar'),
    )
    await page.getByRole('button', { name: 'Добавить ингредиент…' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Найти ингредиент').fill('Джин')
    await dialog.getByRole('button', { name: 'Джин', exact: true }).click()
    expect((await savePromise).ok()).toBe(true)
    await dialog.getByRole('button', { name: 'Готово' }).click()

    await page.reload()
    await expect(page.getByRole('button', { name: 'Убрать ингредиент «Джин»' })).toBeVisible()
  })
})
