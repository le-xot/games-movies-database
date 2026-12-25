import { describe, expect, test } from 'bun:test'
import {
  AccountPlatform,
  CocktailMethod,
  CocktailTier,
  IngredientCategory,
  LimitType,
  RecordGenre,
  RecordGrade,
  RecordStatus,
  RecordType,
  UserRole,
  WordleGameStatus,
  WordleHistoryStatus,
  WordleLetterState,
} from '@gmdb/contract'
import * as contractEnums from '@gmdb/contract/enums'
import * as dbSchema from '@gmdb/database/schema'
import {
  cocktailMethodEnum,
  cocktailTierEnum,
  ingredientCategoryEnum,
  limitTypeEnum,
  platformEnum,
  recordGenreEnum,
  recordGradeEnum,
  recordStatusEnum,
  recordTypeEnum,
  userRoleEnum,
  wordleGameStatusEnum,
} from '@gmdb/database/schema'
import { UserRoleSchema } from '@backend/gateway/auth'
import {
  CocktailMethodSchema,
  CocktailTierSchema,
  IngredientCategorySchema,
} from '@backend/gateway/cocktails'
import {
  AccountPlatform as AccountPlatformModel,
  LimitType as LimitTypeModel,
  RecordGenre as RecordGenreModel,
  RecordGrade as RecordGradeModel,
  RecordStatus as RecordStatusModel,
  RecordType as RecordTypeModel,
} from '@backend/gateway/models'
import {
  WordleGameStatusSchema,
  WordleHistoryStatusSchema,
  WordleLetterStateSchema,
} from '@backend/gateway/wordle'

/**
 * Инвариант SSOT для перечислений: значения объявлены в `@gmdb/contract`,
 * из них собираются TypeBox-схемы (валидация + типы фронта) и `pgEnum` (БД).
 * Тест ловит добавленное/переименованное значение, забытое в одном из трёх мест.
 */

type JsonSchema = { anyOf?: { const: string }[]; const?: string }

function schemaValues(schema: unknown): string[] {
  const value = schema as JsonSchema

  // TypeBox сворачивает union из одного элемента (`LimitType`) в литерал.
  return value.const ? [value.const] : (value.anyOf ?? []).map((entry) => entry.const).sort()
}

function dictionaryValues(values: Record<string, string>): string[] {
  return Object.values(values).sort()
}

function databaseValues(values: readonly string[]): string[] {
  return [...values].sort()
}

const modelPairs: [string, Record<string, string>, unknown][] = [
  ['AccountPlatform', AccountPlatform, AccountPlatformModel],
  ['LimitType', LimitType, LimitTypeModel],
  ['RecordGenre', RecordGenre, RecordGenreModel],
  ['RecordStatus', RecordStatus, RecordStatusModel],
  ['RecordGrade', RecordGrade, RecordGradeModel],
  ['RecordType', RecordType, RecordTypeModel],
  ['UserRole', UserRole, UserRoleSchema],
  ['WordleGameStatus', WordleGameStatus, WordleGameStatusSchema],
  ['WordleLetterState', WordleLetterState, WordleLetterStateSchema],
  ['WordleHistoryStatus', WordleHistoryStatus, WordleHistoryStatusSchema],
  ['IngredientCategory', IngredientCategory, IngredientCategorySchema],
  ['CocktailTier', CocktailTier, CocktailTierSchema],
  ['CocktailMethod', CocktailMethod, CocktailMethodSchema],
]

const databasePairs: [string, Record<string, string>, readonly string[]][] = [
  ['AccountPlatform', AccountPlatform, platformEnum.enumValues],
  ['LimitType', LimitType, limitTypeEnum.enumValues],
  ['RecordGenre', RecordGenre, recordGenreEnum.enumValues],
  ['RecordStatus', RecordStatus, recordStatusEnum.enumValues],
  ['RecordGrade', RecordGrade, recordGradeEnum.enumValues],
  ['RecordType', RecordType, recordTypeEnum.enumValues],
  ['UserRole', UserRole, userRoleEnum.enumValues],
  ['WordleGameStatus', WordleGameStatus, wordleGameStatusEnum.enumValues],
  ['IngredientCategory', IngredientCategory, ingredientCategoryEnum.enumValues],
  ['CocktailTier', CocktailTier, cocktailTierEnum.enumValues],
  ['CocktailMethod', CocktailMethod, cocktailMethodEnum.enumValues],
]

describe('enum sources', () => {
  for (const [name, dictionary, schema] of modelPairs) {
    test(`${name}: TypeBox-модель повторяет contract`, () => {
      expect(schemaValues(schema)).toEqual(dictionaryValues(dictionary))
    })
  }

  for (const [name, dictionary, values] of databasePairs) {
    test(`${name}: pgEnum повторяет contract`, () => {
      expect(databaseValues(values)).toEqual(dictionaryValues(dictionary))
    })
  }

  test('все enum-словари из @gmdb/contract/enums включены в modelPairs (кроме query-only)', () => {
    // Query-параметры без отдельного pgEnum и экспортируемой TypeBox-константы (подключены через t.Enum напрямую).
    const queryOnlyEnums = new Set(['ImageVariant', 'RecordDirection', 'RecordOrderBy'])
    const registered = new Set(modelPairs.map(([, dict]) => dict))
    const missing = Object.entries(contractEnums)
      .filter(([name]) => !queryOnlyEnums.has(name))
      .filter(([, value]) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false
        const entries = Object.values(value)
        return entries.length > 0 && entries.every((entry) => typeof entry === 'string')
      })
      .filter(([, value]) => !registered.has(value as Record<string, string>))
      .map(([name]) => name)

    expect(missing).toEqual([])
  })

  test('все pgEnum из @gmdb/database/schema включены в databasePairs', () => {
    const registered = new Set(databasePairs.map(([, , values]) => values))
    const missing = Object.entries(dbSchema)
      .filter(([, value]) => {
        return (
          typeof value === 'function' &&
          Array.isArray((value as unknown as { enumValues?: unknown }).enumValues)
        )
      })
      .filter(([, value]) => {
        const enumValues = (value as unknown as { enumValues: readonly string[] }).enumValues
        return !registered.has(enumValues)
      })
      .map(([name]) => name)

    expect(missing).toEqual([])
  })

  /**
   * Порядок в `pgEnum` — исторический (миграции не переупорядочивают значения),
   * поэтому сравниваем множества. Порядок отображения задаёт `contract`.
   */
  test('RecordStatus: порядок БД отличается от contract осознанно', () => {
    expect(Object.values(RecordStatus)).toEqual([
      'QUEUE',
      'PROGRESS',
      'DROP',
      'NOTINTERESTED',
      'UNFINISHED',
      'DONE',
    ])
    expect(recordStatusEnum.enumValues).toEqual([
      'QUEUE',
      'PROGRESS',
      'DROP',
      'UNFINISHED',
      'DONE',
      'NOTINTERESTED',
    ])
  })
})
