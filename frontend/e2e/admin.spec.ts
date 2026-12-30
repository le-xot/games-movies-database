import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE, LOGOUT_STATE_FILE } from './helpers/env'

// Seed выполняется один раз за прогон: ретрай после удаления фикстуры не восстановит её.
test.describe.configure({ retries: 0 })

test.use({ storageState: ADMIN_STATE_FILE })

test('studio workspace splits records, suggestions, users, merge and steam sync', async ({
  page,
}) => {
  await page.goto('/studio')
  await expect(page).toHaveURL(/\/studio\/records$/)
  await expect(page.getByRole('heading', { name: 'Записи' })).toBeVisible()

  await page.getByRole('link', { name: 'Разбор советов' }).click()
  await expect(page).toHaveURL(/\/studio\/suggestions$/)
  await expect(page.getByRole('heading', { name: 'Разбор советов' })).toBeVisible()

  const limitInput = page.getByLabel('Лимит предложек')
  await expect(limitInput).toHaveValue('3')
  await limitInput.fill('7')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('button', { name: 'Сохранить' })).toBeDisabled()
  await page.reload()
  await expect(page.getByLabel('Лимит предложек')).toHaveValue('7')

  await page.getByRole('link', { name: 'Пользователи' }).click()
  await expect(page).toHaveURL(/\/studio\/users$/)
  await expect(page.getByRole('heading', { name: 'Пользователи' })).toBeVisible()

  const victim = page.getByTestId('user-card').filter({ hasText: 'e2e-victim' })
  await expect(victim).toBeVisible()
  await victim.getByTestId('user-delete').click()
  await expect(page.getByRole('alertdialog').getByText('Удалить пользователя?')).toBeVisible()
  await page.getByRole('button', { name: 'Подтвердить' }).click()
  await expect(page.getByTestId('user-card').filter({ hasText: 'e2e-victim' })).toBeHidden()
  await expect(page.getByTestId('user-card').filter({ hasText: 'e2e-admin' })).toBeVisible()

  await page.getByRole('link', { name: 'Склейка аккаунтов' }).click()
  await expect(page).toHaveURL(/\/studio\/merge$/)
  await expect(page.getByRole('heading', { name: 'Склейка аккаунтов' })).toBeVisible()

  await page.getByRole('link', { name: 'Steam Sync' }).click()
  await expect(page).toHaveURL(/\/studio\/steam$/)
  await expect(page.getByRole('heading', { name: 'Steam Sync' })).toBeVisible()
})

test('top bar studio button and account dialog navigate to studio', async ({ page }) => {
  await page.goto('/db/games')
  await expect(page.getByTestId('studio-link')).toBeVisible()
  await expect(page.getByTestId('record-action-delete')).toHaveCount(0)

  await page.getByText('e2e-admin').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Аккаунт' })).toBeVisible()
  await expect(dialog.getByText('Админ', { exact: true }).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Студия' }).click()
  await expect(page).toHaveURL(/\/studio\/records$/)
})

test.describe('logout', () => {
  // Одноразовый пользователь: logout инкрементирует tokenVersion в БД и не должен отзывать общий ADMIN_STATE_FILE.
  test.use({ storageState: LOGOUT_STATE_FILE })

  test('logout returns to the guest state', async ({ page }) => {
    await page.goto('/db/games')
    await page.getByText('e2e-logout').first().click()
    await page.getByRole('button', { name: 'Выйти' }).click()
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible()
  })
})
