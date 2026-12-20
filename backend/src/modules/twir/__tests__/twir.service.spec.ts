import { describe, expect, it, mock } from 'bun:test'
import { TwirService } from '@backend/modules/twir/twir.service'
import { NotFoundError } from '@backend/utils/errors'
import type { SuggestionService } from '@backend/modules/suggestion/suggestion.service'
import type { UserService } from '@backend/modules/user/user.service'

describe('TwirService', () => {
  it('creates a suggestion for an existing user', async () => {
    const getUserById = mock(async (id: string) => ({ id, login: 'viewer' }))
    const userSuggest = mock(async () => ({ title: 'Paprika', genre: 'ANIME' as const }))
    const service = new TwirService(
      { getUserById } as unknown as UserService,
      { userSuggest } as unknown as SuggestionService,
    )

    const result = await service.createSuggestionWithTwir({
      userId: 'user-1',
      link: 'https://www.kinopoisk.ru/film/195394/',
    })

    expect(getUserById).toHaveBeenCalledWith('user-1')
    expect(userSuggest).toHaveBeenCalledWith({
      link: 'https://www.kinopoisk.ru/film/195394/',
      userId: 'user-1',
    })
    expect(result).toEqual({ title: 'Paprika', genre: 'ANIME' })
  })

  it('throws NotFoundError when user does not exist', async () => {
    const getUserById = mock(async () => null)
    const userSuggest = mock(async () => ({ title: 'unused', genre: 'ANIME' as const }))
    const service = new TwirService(
      { getUserById } as unknown as UserService,
      { userSuggest } as unknown as SuggestionService,
    )

    await expect(
      service.createSuggestionWithTwir({ userId: 'missing', link: 'https://example.com' }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(userSuggest).not.toHaveBeenCalled()
  })
})
