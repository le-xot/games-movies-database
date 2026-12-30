import { describe, expect, it } from 'bun:test'
import { effectScope, nextTick, reactive } from 'vue'
import {
  usePracticeConfirm,
  type PracticeConfirmTarget,
} from '@/pages/wordle/composables/use-practice-confirm'

function createWordleDouble(overrides: Partial<PracticeConfirmTarget> = {}) {
  let giveUpCalls = 0
  let nextCalls = 0

  const state = reactive<PracticeConfirmTarget>({
    mode: 'practice',
    isPractice: true,
    practiceState: { attempts: 0, sessionStreak: 0 },
    isFinished: false,
    isPracticeLoading: false,
    isStartingPractice: false,
    giveUpCurrentPractice: () => {
      giveUpCalls += 1
    },
    startNewPracticeRound: () => {
      nextCalls += 1
    },
    ...overrides,
  })

  return {
    state,
    get giveUpCalls() {
      return giveUpCalls
    },
    get nextCalls() {
      return nextCalls
    },
  }
}

describe('usePracticeConfirm', () => {
  it('executes immediately when there are no attempts and no session streak', () => {
    const wordle = createWordleDouble({
      practiceState: { attempts: 0, sessionStreak: 0 },
    })

    const scope = effectScope()
    const confirm = scope.run(() => usePracticeConfirm(wordle.state, 30))!

    expect(confirm.canGiveUp.value).toBe(true)

    confirm.handleGiveUp()
    expect(wordle.giveUpCalls).toBe(1)
    expect(confirm.pendingAction.value).toBeNull()

    confirm.handleNextPractice()
    expect(wordle.nextCalls).toBe(1)
    expect(confirm.pendingAction.value).toBeNull()

    scope.stop()
  })

  it('arms two-step confirmation when progress exists and executes on second call', () => {
    const wordle = createWordleDouble({
      practiceState: { attempts: 2, sessionStreak: 0 },
    })

    const scope = effectScope()
    const confirm = scope.run(() => usePracticeConfirm(wordle.state, 200))!

    confirm.handleGiveUp()
    expect(confirm.pendingAction.value).toBe('give-up')
    expect(wordle.giveUpCalls).toBe(0)

    confirm.handleGiveUp()
    expect(confirm.pendingAction.value).toBeNull()
    expect(wordle.giveUpCalls).toBe(1)

    // Session streak alone also requires two-step confirmation.
    wordle.state.practiceState = { attempts: 0, sessionStreak: 3 }
    confirm.handleNextPractice()
    expect(confirm.pendingAction.value).toBe('next')
    expect(wordle.nextCalls).toBe(0)

    confirm.handleNextPractice()
    expect(confirm.pendingAction.value).toBeNull()
    expect(wordle.nextCalls).toBe(1)

    scope.stop()
  })

  it('auto-resets armed confirmation after timeout', async () => {
    const wordle = createWordleDouble({
      practiceState: { attempts: 1, sessionStreak: 0 },
    })

    const scope = effectScope()
    const confirm = scope.run(() => usePracticeConfirm(wordle.state, 30))!

    confirm.handleGiveUp()
    expect(confirm.pendingAction.value).toBe('give-up')

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(confirm.pendingAction.value).toBeNull()

    scope.stop()
  })

  it('resets pending confirmation reactively when mode, attempts, or finished state changes', async () => {
    const wordle = createWordleDouble({
      practiceState: { attempts: 1, sessionStreak: 1 },
    })

    const scope = effectScope()
    const confirm = scope.run(() => usePracticeConfirm(wordle.state, 500))!

    confirm.handleGiveUp()
    expect(confirm.pendingAction.value).toBe('give-up')
    wordle.state.mode = 'daily'
    await nextTick()
    expect(confirm.pendingAction.value).toBeNull()

    wordle.state.mode = 'practice'
    await nextTick()
    confirm.handleNextPractice()
    expect(confirm.pendingAction.value).toBe('next')
    wordle.state.practiceState = { attempts: 2, sessionStreak: 1 }
    await nextTick()
    expect(confirm.pendingAction.value).toBeNull()

    confirm.handleGiveUp()
    expect(confirm.pendingAction.value).toBe('give-up')
    wordle.state.isFinished = true
    await nextTick()
    expect(confirm.pendingAction.value).toBeNull()

    scope.stop()
  })
})
