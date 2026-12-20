import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE } from './helpers/env'

test('public user ratings page renders rated records and redirects guests from /db/ratings/my', async ({
  page,
}) => {
  await page.goto('/db/users/e2e-wordle-player/ratings')

  await expect(page.getByRole('heading', { name: /Оценки e2e-wordle-player/ })).toBeVisible()
  await expect(page.getByText('Seeded Stats Movie')).toBeVisible()

  await page.goto('/db/ratings/my')
  await expect(page).toHaveURL(/\/$/)
})

test.describe('admin guard on /db/ratings/my', () => {
  test.use({ storageState: ADMIN_STATE_FILE })

  test('redirects admin away from personal ratings page', async ({ page }) => {
    await page.goto('/db/ratings/my')
    await expect(page).toHaveURL(/\/$/)
  })
})
