import { expect, test } from '@playwright/test'
import { ADMIN_STATE_FILE } from './helpers/env'
import type { Locator, Page } from '@playwright/test'

function wordleKey(page: Page, letter: string): Locator {
  return page
    .locator('[aria-label="Клавиатура"] button')
    .filter({ hasText: new RegExp(`^\\s*${letter}\\s*$`) })
}

async function dragToPoint(
  page: Page,
  from: Locator,
  point: { x: number; y: number },
): Promise<void> {
  await from.hover()
  await page.mouse.down()
  await page.mouse.move(point.x, point.y, { steps: 10 })
  await page.mouse.up()
}

async function dragOnto(page: Page, from: Locator, to: Locator): Promise<void> {
  const target = await to.boundingBox()
  if (!target) throw new Error('У цели перетаскивания нет bounding box')
  await dragToPoint(page, from, {
    x: target.x + target.width / 2,
    y: target.y + target.height / 2,
  })
}

test('guest lands in playable practice mode and sees the leaderboard', async ({ page }) => {
  await page.goto('/wordle')
  await expect(page.locator('[data-wordle-practice]')).toBeVisible()
  await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()
  await expect(page.locator('[aria-label="Клавиатура"]')).toBeVisible()
  await expect(page.getByRole('tab', { name: /Сегодня/ }).first()).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Лидеры' }).first()).toBeVisible()

  await page.getByRole('tab', { name: /Слово дня/ }).click()
  await expect(page.getByRole('button', { name: 'Войти и сыграть' })).toBeVisible()
})

test.describe('authorized player', () => {
  test.use({
    storageState: ADMIN_STATE_FILE,
    viewport: { width: 1024, height: 900 },
  })

  test('board and stats rail render for an authorized player', async ({ page }) => {
    await page.goto('/wordle')
    await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()
    await expect(page.locator('[aria-label="Клавиатура"]')).toBeVisible()
    await page.getByRole('tab', { name: 'Статистика' }).click()
    await expect(page.getByText('Распределение попыток')).toBeVisible()
  })

  test('tapping a player in the mobile sheet expands their grid inline', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/wordle')
    await page.getByRole('button', { name: /Сегодня/ }).click()
    const dialog = page.getByRole('dialog')

    await dialog.getByRole('button', { name: /e2e-wordle-player/ }).click()

    const grid = dialog.getByRole('img', { name: 'Сетка попыток' })
    await expect(grid).toBeVisible()
    await expect(grid.locator('div')).toHaveCount(6)
    await expect(grid.locator('span')).toHaveCount(30)
  })

  test('physical keyboard drives the board when no input is focused', async ({ page }) => {
    await page.goto('/wordle')
    await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()

    await page.keyboard.press('KeyT')

    const cells = page.locator('[data-wordle-drop]')
    await expect(cells.nth(0)).toHaveText('е')
  })

  test('Backquote physical key inserts ye as an alias for yo', async ({ page }) => {
    await page.goto('/wordle')
    await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()

    const cells = page.locator('[data-wordle-drop]')

    await page.keyboard.press('Backquote')
    await expect(cells.nth(0)).toHaveText('е')
  })

  test('dragging a key onto an empty cell places the letter exactly there', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()
    await wordleKey(page, 'б').click()
    await wordleKey(page, 'в').click()

    const cells = page.locator('[data-wordle-drop]')
    await expect(cells).toHaveCount(5)

    await dragOnto(page, wordleKey(page, 'с'), cells.nth(4))

    await expect(cells.nth(0)).toHaveText('а')
    await expect(cells.nth(1)).toHaveText('б')
    await expect(cells.nth(2)).toHaveText('в')
    await expect(cells.nth(3)).toHaveText('')
    await expect(cells.nth(4)).toHaveText('с')

    await wordleKey(page, 'г').click()
    await expect(cells.nth(3)).toHaveText('г')
  })

  test('dragging a key onto an occupied cell replaces the letter', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()
    await wordleKey(page, 'б').click()
    await wordleKey(page, 'в').click()

    const cells = page.locator('[data-wordle-drop]')

    await dragOnto(page, wordleKey(page, 'с'), cells.nth(1))

    await expect(cells.nth(0)).toHaveText('а')
    await expect(cells.nth(1)).toHaveText('с')
    await expect(cells.nth(2)).toHaveText('в')
    await expect(cells.nth(3)).toHaveText('')
  })

  test('dragging a tile onto an empty cell moves it there and leaves a hole', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()

    const cells = page.locator('[data-wordle-drop]')
    await expect(cells.nth(0)).toHaveText('а')

    await dragOnto(page, cells.nth(0), cells.nth(2))

    await expect(cells.nth(0)).toHaveText('')
    await expect(cells.nth(2)).toHaveText('а')
  })

  test('dragging a tile outside the board removes the letter', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()
    await wordleKey(page, 'б').click()

    const cells = page.locator('[data-wordle-drop]')
    await expect(cells.nth(0)).toHaveText('а')

    const board = await page.getByRole('grid', { name: 'Игровое поле' }).boundingBox()
    if (!board) throw new Error('У доски нет bounding box')
    const outside = { x: board.x + board.width / 2, y: board.y - 60 }

    await dragToPoint(page, cells.nth(0), outside)

    await expect(cells.nth(0)).toHaveText('')
    await expect(cells.nth(1)).toHaveText('б')

    await dragToPoint(page, wordleKey(page, 'в'), outside)

    await expect(cells.nth(0)).toHaveText('')
    await expect(cells.nth(1)).toHaveText('б')
  })

  test('dragging a tile inside the board but not onto a cell changes nothing', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()

    const cells = page.locator('[data-wordle-drop]')
    const board = await page.getByRole('grid', { name: 'Игровое поле' }).boundingBox()
    if (!board) throw new Error('У доски нет bounding box')

    await dragToPoint(page, cells.nth(0), {
      x: board.x + board.width / 2,
      y: board.y + board.height - 30,
    })

    await expect(cells.nth(0)).toHaveText('а')
  })

  test('dragging a tile onto an occupied cell swaps the letters', async ({ page }) => {
    await page.goto('/wordle')

    await wordleKey(page, 'а').click()
    await wordleKey(page, 'б').click()
    await wordleKey(page, 'в').click()

    const cells = page.locator('[data-wordle-drop]')

    await dragOnto(page, cells.nth(0), cells.nth(2))

    await expect(cells.nth(0)).toHaveText('в')
    await expect(cells.nth(1)).toHaveText('б')
    await expect(cells.nth(2)).toHaveText('а')
  })

  test('practice rounds do not touch daily stats', async ({ page }) => {
    type Stats = { played: number; wins: number; currentStreak: number; maxStreak: number }
    const readStats = async (): Promise<Stats> =>
      (await (await page.request.get('/api/wordle/stats')).json()) as Stats

    const statsBefore = await readStats()

    await page.goto('/wordle')
    await page.getByRole('tab', { name: 'Тренировка' }).click()
    await expect(page.locator('[data-wordle-practice]')).toBeVisible()

    // Сессия в Redis переживает прогоны — принудительно начинаем свежий раунд.
    const attemptButton = page.getByRole('button', { name: /Ещё слово|Другое слово/ }).first()
    await attemptButton.click()
    const confirmReset = page.getByRole('button', { name: 'Сменить слово?' })
    if (await confirmReset.isVisible()) {
      await confirmReset.click()
    }

    const keyboard = page.locator('[aria-label="Клавиатура"]')

    for (const word of ['кокос', 'ежики', 'птица', 'кокос', 'ежики', 'птица']) {
      for (const letter of word) {
        await wordleKey(page, letter).click()
      }

      // Ждём именно ответ на догадку: иначе на раннем угадывании клик по
      // заблокированной клавиатуре повиснет до таймаута.
      const [response] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/wordle/practice/guess') && res.request().method() === 'POST',
        ),
        keyboard.getByRole('button', { name: 'Ввод' }).click(),
      ])

      const state = (await response.json()) as { status: string }
      if (state.status !== 'IN_PROGRESS') break
    }

    // После окончания раунда вердикт показывается inline над полем без диалога.
    const playAgainButton = page
      .locator('[role="status"]')
      .getByRole('button', { name: /Ещё слово/ })
    await expect(playAgainButton).toBeVisible()
    await playAgainButton.click()
    await expect(page.getByRole('button', { name: 'Другое слово' }).first()).toBeVisible()

    const statsAfter = await readStats()
    expect(statsAfter.played).toBe(statsBefore.played)
    expect(statsAfter.wins).toBe(statsBefore.wins)
    expect(statsAfter.currentStreak).toBe(statsBefore.currentStreak)
    expect(statsAfter.maxStreak).toBe(statsBefore.maxStreak)

    await page.getByRole('tab', { name: 'Слово дня' }).click()
    await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()
  })
})

test.describe('practice layout', () => {
  test.use({ storageState: ADMIN_STATE_FILE })

  for (const viewport of [
    { width: 1024, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    test.describe(`viewport ${viewport.width}`, () => {
      test.use({ viewport })

      test('daily fits the layout and the practice keyboard is aligned', async ({ page }) => {
        await page.goto('/wordle')
        await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()

        const overflowing = await page.evaluate(
          () =>
            [...document.querySelectorAll('*')].filter((element) => {
              const style = getComputedStyle(element)
              return (
                (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
                element.scrollHeight > element.clientHeight + 1
              )
            }).length,
        )
        expect(overflowing).toBe(0)

        await page.getByRole('tab', { name: 'Тренировка' }).click()
        await expect(page.locator('[data-wordle-practice]')).toBeVisible()

        const board = await page.getByRole('grid', { name: 'Игровое поле' }).boundingBox()
        const keyboard = await page.locator('[aria-label="Клавиатура"]').boundingBox()
        if (!board || !keyboard) throw new Error('Нет bounding box у доски или клавиатуры')

        const boardCenter = board.x + board.width / 2
        const keyboardCenter = keyboard.x + keyboard.width / 2
        expect(Math.abs(boardCenter - keyboardCenter)).toBeLessThanOrEqual(1)
      })
    })
  }
})

test.describe('practice result on desktop', () => {
  test.use({
    storageState: ADMIN_STATE_FILE,
    viewport: { width: 1440, height: 900 },
  })

  test('the finished round reveals the word without the dialog', async ({ page }) => {
    await page.goto('/wordle')
    await page.getByRole('tab', { name: 'Тренировка' }).click()
    await expect(page.locator('[data-wordle-practice]')).toBeVisible()

    const attemptButton = page.getByRole('button', { name: /Ещё слово|Другое слово/ })
    await attemptButton.first().click()

    const keyboard = page.locator('[aria-label="Клавиатура"]')

    for (const word of ['кокос', 'ежики', 'птица', 'кокос', 'ежики', 'птица']) {
      for (const letter of word) {
        await wordleKey(page, letter).click()
      }

      const [response] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes('/api/wordle/practice/guess') && res.request().method() === 'POST',
        ),
        keyboard.getByRole('button', { name: 'Ввод' }).click(),
      ])

      const state = (await response.json()) as { status: string }
      if (state.status !== 'IN_PROGRESS') break
    }

    // На >=1280px диалог не открывается сам, поэтому ответ обязан быть виден на странице.
    await expect(page.locator('[data-wordle-practice]').getByText('Слово:')).toBeVisible()
  })
})

test.describe('green letter hints', () => {
  test.use({
    storageState: ADMIN_STATE_FILE,
    viewport: { width: 1440, height: 900 },
  })

  // Живая тренировка выдаёт случайное слово, а тесту нужна гарантированная зелёная
  // буква, поэтому состояние партии подменяется фикстурой: «зебра», «е» на 2-й позиции.
  const practiceState = {
    status: 'IN_PROGRESS',
    attempts: 1,
    maxAttempts: 6,
    wordLength: 5,
    guesses: [{ word: 'зебра', states: ['ABSENT', 'CORRECT', 'ABSENT', 'ABSENT', 'ABSENT'] }],
    answer: null,
  }

  test('shows the guessed green letter in gray in the next row', async ({ page }) => {
    await page.route('**/api/wordle/practice', (route) => route.fulfill({ json: practiceState }))

    await page.goto('/wordle')
    await page.getByRole('tab', { name: 'Тренировка' }).click()
    await expect(page.locator('[data-wordle-practice]')).toBeVisible()

    const hint = page.locator('[data-wordle-hint]')
    await expect(hint).toHaveCount(1)
    await expect(hint).toHaveText('е')
    await expect(hint).toHaveClass(/text-zinc-500/)

    // Подсказка — не буква: набор идёт в первую пустую клетку и не заполняет строку.
    const activeCells = page.locator('[data-wordle-drop]')
    await wordleKey(page, 'а').click()
    await expect(activeCells.nth(0)).toHaveText('а')
    await expect(hint).toHaveText('е')

    let guessesSent = 0
    page.on('request', (request) => {
      if (request.url().includes('/api/wordle/practice/guess')) guessesSent += 1
    })

    await page.locator('[aria-label="Клавиатура"]').getByRole('button', { name: 'Ввод' }).click()
    await expect(page.getByText('Серые подсказки тоже нужно ввести')).toBeVisible()
    expect(guessesSent).toBe(0)

    // Настоящая буква в подсказанной клетке перекрывает подсказку.
    await wordleKey(page, 'б').click()
    await expect(activeCells.nth(1)).toHaveText('б')
    await expect(page.locator('[data-wordle-hint]')).toHaveCount(0)
  })
})

test.describe('daily leaderboard preview', () => {
  test.use({
    storageState: ADMIN_STATE_FILE,
    viewport: { width: 1440, height: 900 },
  })

  test('hovering a finished player shows their attempt grid', async ({ page }) => {
    await page.goto('/wordle')

    await page.getByRole('button', { name: /e2e-wordle-player/ }).hover()

    const grid = page.getByRole('img', { name: 'Сетка попыток' })
    await expect(grid).toBeVisible()
    await expect(grid.locator('div')).toHaveCount(6)
    await expect(grid.locator('span')).toHaveCount(30)
  })

  test('moving hover to another player keeps the second grid open', async ({ page }) => {
    await page.goto('/wordle')

    const first = page.getByRole('button', { name: /e2e-wordle-player не угадал/ })
    const second = page.getByRole('button', { name: /e2e-wordle-rival не угадал/ })

    await first.hover()
    await expect(first).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('img', { name: 'Сетка попыток' })).toBeVisible()

    await second.hover()
    await expect(first).toHaveAttribute('aria-expanded', 'false')
    await expect(second).toHaveAttribute('aria-expanded', 'true')

    const visibleGrids = page.locator('div[role="img"][aria-label="Сетка попыток"]:visible')
    await expect(visibleGrids).toHaveCount(1)
    await expect(visibleGrids.locator('..')).toContainText('e2e-wordle-rival')
  })

  test('hover preview keeps physical typing active while rules popover blocks it', async ({
    page,
  }) => {
    await page.goto('/wordle')
    await expect(page.getByRole('grid', { name: 'Игровое поле' })).toBeVisible()

    const cells = page.locator('[data-wordle-drop]')
    await expect(cells).toHaveCount(5)

    // Non-blocking leaderboard preview popover leaves physical keyboard active.
    await page.getByRole('button', { name: /e2e-wordle-player/ }).hover()
    await expect(page.getByRole('img', { name: 'Сетка попыток' })).toBeVisible()

    await page.keyboard.press('KeyT')
    await expect(cells.nth(0)).toHaveText('е')

    // Blocking Rules popover suppresses physical keyboard input.
    await page.getByRole('button', { name: 'Правила игры' }).click()
    await expect(page.getByText('Как играть')).toBeVisible()

    await page.keyboard.press('KeyF')
    await expect(cells.nth(1)).toHaveText('')

    // Closing the Rules popover restores physical keyboard input.
    await page.keyboard.press('Escape')
    await expect(page.getByText('Как играть')).toBeHidden()

    await page.keyboard.press('KeyF')
    await expect(cells.nth(1)).toHaveText('а')
  })
})

test.describe('telegram notification switches', () => {
  test.use({
    storageState: ADMIN_STATE_FILE,
    viewport: { width: 1440, height: 900 },
  })

  test('toggles notification switches off and back on', async ({ page }) => {
    let status = {
      available: true,
      connected: true,
      telegramUsername: 'e2e_bot_user',
      morningEnabled: true,
      eveningEnabled: true,
      morningTime: '12:00',
      eveningTime: '20:00',
    }
    const patchPayloads: Array<Record<string, boolean>> = []

    await page.route('**/api/wordle/notifications', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: status })
        return
      }
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as Record<string, boolean>
        patchPayloads.push(body)
        status = { ...status, ...body }
        await route.fulfill({ json: status })
        return
      }
      await route.continue()
    })

    await page.goto('/wordle')
    await page.getByRole('button', { name: 'Уведомления в Telegram' }).click()

    const morningSwitch = page.getByRole('switch', { name: 'Утреннее напоминание' })
    await expect(morningSwitch).toBeVisible()
    await expect(morningSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(morningSwitch).toHaveAttribute('data-state', 'checked')

    await morningSwitch.click()
    await expect(morningSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(morningSwitch).toHaveAttribute('data-state', 'unchecked')

    await morningSwitch.click()
    await expect(morningSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(morningSwitch).toHaveAttribute('data-state', 'checked')

    expect(patchPayloads).toEqual([{ morningEnabled: false }, { morningEnabled: true }])
  })
})
