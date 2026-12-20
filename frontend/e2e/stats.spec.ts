import { expect, test } from '@playwright/test'

test('stats page renders archive summary, switches breakdown modes, and navigates to genre', async ({
  page,
}) => {
  await page.goto('/db/stats')

  await expect(page.getByRole('heading', { name: 'По жанрам' })).toBeVisible()
  await expect(page.getByText('Пока нечего считать')).toBeHidden()

  await page.getByRole('tab', { name: 'Статусы' }).click()
  await expect(page.getByText('Статусы внутри жанра')).toBeVisible()

  await page.getByRole('tab', { name: 'Друзья' }).click()
  await expect(page.getByText('Оценки друзей внутри жанра')).toBeVisible()

  await page.getByRole('tab', { name: 'Мои оценки' }).click()
  await expect(page.getByText('Мои оценки внутри жанра')).toBeVisible()

  await page.getByRole('table').getByRole('button', { name: 'Фильмы', exact: true }).click()
  await expect(page).toHaveURL(/\/db\/movie$/)
})
