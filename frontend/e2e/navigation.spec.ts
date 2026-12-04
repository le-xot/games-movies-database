import { expect, test } from '@playwright/test'

const dbSections: Array<[string, string]> = [
  ['Советы', '/db/suggestion'],
  ['Игры', '/db/games'],
  ['Аниме', '/db/anime'],
  ['Фильмы', '/db/movie'],
  ['Сериалы', '/db/series'],
  ['Мультфильмы', '/db/cartoon'],
  ['Друзья', '/db/friends'],
  ['Статистика', '/db/stats'],
]

test('sidebar navigates across all Кладовка sections', async ({ page }) => {
  await page.goto('/db/suggestion')
  for (const [label, path] of dbSections) {
    await page.getByRole('link', { name: label, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
  }
})

test('workspace switcher moves between Кладовка, Бар and Вордли', async ({ page }) => {
  await page.goto('/db/suggestion')

  await page.getByTestId('workspace-switcher').click()
  await page
    .getByRole('navigation', { name: 'Разделы сайта' })
    .getByRole('link', { name: /Бар/ })
    .click()
  await expect(page).toHaveURL(/\/bar$/)

  await page.getByTestId('workspace-switcher').click()
  await page
    .getByRole('navigation', { name: 'Разделы сайта' })
    .getByRole('link', { name: /Вордли/ })
    .click()
  await expect(page).toHaveURL(/\/wordle$/)

  await page.getByTestId('workspace-switcher').click()
  await page
    .getByRole('navigation', { name: 'Разделы сайта' })
    .getByRole('link', { name: /Кладовка/ })
    .click()
  await expect(page).toHaveURL(/\/db\/suggestion$/)
})

test('legacy /db/wordle and /db/cocktails links redirect to top-level spaces', async ({ page }) => {
  await page.goto('/db/wordle')
  await expect(page).toHaveURL(/\/wordle$/)

  await page.goto('/db/cocktails')
  await expect(page).toHaveURL(/\/bar$/)

  await page.goto('/cocktails')
  await expect(page).toHaveURL(/\/bar$/)
})

test('home link returns to the landing page', async ({ page }) => {
  await page.goto('/db/stats')
  await page.getByRole('link', { name: 'На главную' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('unknown routes redirect to home', async ({ page }) => {
  await page.goto('/definitely-missing')
  await expect(page).toHaveURL(/\/$/)
})

test('studio and legacy admin routes redirect guests to home', async ({ page }) => {
  await page.goto('/studio')
  await expect(page).toHaveURL(/\/$/)

  await page.goto('/admin')
  await expect(page).toHaveURL(/\/$/)

  await page.goto('/db/admin')
  await expect(page).toHaveURL(/\/$/)
})
