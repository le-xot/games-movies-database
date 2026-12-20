import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE } from './helpers/env'

test('guest sees seeded suggestion, toggles sorting, and gets login prompt on suggest', async ({
  page,
}) => {
  await page.goto('/db/suggestion')

  await expect(page.getByRole('heading', { name: 'Советы' })).toBeVisible()
  await expect(page.getByText('Seeded Suggestion')).toBeVisible()

  const sortButton = page.getByRole('button', { name: 'Дата' })
  await sortButton.click()
  await expect(page.getByRole('button', { name: 'Лайки' })).toBeVisible()

  await page.getByRole('button', { name: /Войти, чтобы посоветовать/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test.describe('authenticated suggestions', () => {
  test.use({ storageState: ADMIN_STATE_FILE })

  test('opens supported services suggestion dialog', async ({ page }) => {
    await page.goto('/db/suggestion')
    await expect(page.getByText('Seeded Suggestion')).toBeVisible()

    await page.getByRole('button', { name: 'Посоветовать' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog.getByRole('heading', { name: 'Поддерживаемые сервисы' })).toBeVisible()
  })
})
