import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE } from './helpers/env'

// Seed выполняется один раз за прогон: ретрай после удаления фикстуры не восстановит её.
test.describe.configure({ retries: 0 })

test.use({ storageState: ADMIN_STATE_FILE })

test('admin updates status and deletes the seeded record from studio', async ({ page }) => {
  await page.goto('/studio/records')
  const row = page.getByTestId('studio-record-row').filter({ hasText: 'Studio Delete Target' })
  await expect(row).toBeVisible()

  const patchResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && response.url().includes('/api/records'),
  )
  await row.getByText('В очереди').click()
  await page.getByRole('button', { name: 'В процессе' }).click()
  expect((await patchResponse).ok()).toBe(true)

  await page.reload()
  const reloaded = page.getByTestId('studio-record-row').filter({ hasText: 'Studio Delete Target' })
  await expect(reloaded.getByText('В процессе')).toBeVisible()

  await reloaded.getByTestId('record-action-delete').click()
  await expect(page.getByRole('alertdialog').getByText('Удалить игру?')).toBeVisible()
  await page.getByRole('button', { name: 'Подтвердить' }).click()
  await expect(
    page.getByTestId('studio-record-row').filter({ hasText: 'Studio Delete Target' }),
  ).toBeHidden()
  await expect(page.getByPlaceholder('Искать по названию')).toBeVisible()
})
