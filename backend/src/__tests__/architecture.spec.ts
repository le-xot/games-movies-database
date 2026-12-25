import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { createGateway, type GatewayDeps } from '@backend/gateway/index'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

/**
 * Файлы, которые не импортируются, но живут намеренно:
 * entrypoints, скрипты, файлы для внешних раннеров и типы для фронта.
 */
const ENTRYPOINTS = new Set([
  'main.ts',
  'api-types.ts',
  '__e2e__/seed.ts',
  '__integration__/setup-db.ts',
  '__tests__/setup.ts',
])

const SOURCE_ROOT = resolve(import.meta.dir, '..')

async function collectTypeScriptFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectTypeScriptFiles(fullPath)))
      continue
    }
    if (entry.name.endsWith('.ts')) files.push(fullPath)
  }

  return files
}

/** Разрешает спецификатор импорта в путь файла внутри `src`. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith('@backend/')) {
    base = join(SOURCE_ROOT, specifier.slice('@backend/'.length))
  } else if (specifier.startsWith('.')) {
    base = resolve(fromFile, '..', specifier)
  } else {
    return null
  }

  const candidates = base.endsWith('.ts') ? [base] : [`${base}.ts`, join(base, 'index.ts')]

  return (
    candidates.find((candidate) => {
      try {
        return Bun.file(candidate).size > 0
      } catch {
        return false
      }
    }) ?? null
  )
}

describe('архитектура backend', () => {
  /**
   * Ловушка на мёртвый код: файл, который никто не импортирует, — это либо
   * забытая реализация (как Nest-era DTO), либо намеренная точка входа.
   * Первое правим, второе добавляем в `ENTRYPOINTS` с комментарием.
   */
  it('не содержит файлов без импортёров (кроме entrypoints)', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const imported = new Set<string>()

    for (const file of files) {
      const text = await readFile(file, 'utf8')
      for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const target = resolveSpecifier(file, match[1] ?? '')
        if (target) imported.add(target)
      }
    }

    const orphans = files
      .filter((file) => !file.endsWith('.spec.ts'))
      .map((file) => relative(SOURCE_ROOT, file))
      .filter((file) => !ENTRYPOINTS.has(file) && !imported.has(join(SOURCE_ROOT, file)))
      .sort()

    expect(orphans).toEqual([])
  })

  /**
   * Class-DTO и class-Entity — наследие Nest: инстансов не было, формы
   * дублировали TypeBox. Доменные формы живут интерфейсами в `{module}.types.ts`;
   * новые `.dto.ts`, `.entity.ts` или `export class *(DTO|Dto|Entity)` — регресс.
   */
  it('в домене нет class-DTO и class-Entity', async () => {
    const files = await collectTypeScriptFiles(join(SOURCE_ROOT, 'modules'))
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SOURCE_ROOT, file)
      if (rel.endsWith('.dto.ts') || rel.endsWith('.entity.ts')) {
        offenders.push(rel)
        continue
      }

      const text = await readFile(file, 'utf8')
      if (
        /export class \w+(?:DTO|Dto|Entity)\b/.test(text) ||
        /new \w+(?:DTO|Dto|Entity)\(/.test(text)
      ) {
        offenders.push(rel)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * Доступ к БД — только через репозитории: сервис с `DrizzleService` или
   * импортом схемы снова открывает второй путь к таблицам.
   */
  it('сервисы домена не импортируют БД напрямую', async () => {
    const modulesDir = join(SOURCE_ROOT, 'modules')
    const files = (await collectTypeScriptFiles(modulesDir)).filter(
      (file) => file.endsWith('.service.ts') && !file.endsWith('.spec.ts'),
    )
    const offenders: string[] = []

    const dbDir = `${join(SOURCE_ROOT, 'database')}/`
    for (const file of files) {
      const text = await readFile(file, 'utf8')
      let hasDirectDbImport = text.includes('@gmdb/database')
      if (!hasDirectDbImport) {
        for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
          const target = resolveSpecifier(file, match[1] ?? '')
          if (target?.startsWith(dbDir)) {
            hasDirectDbImport = true
            break
          }
        }
      }
      if (hasDirectDbImport) {
        offenders.push(relative(SOURCE_ROOT, file))
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * Гейтвей знает только порты: из `modules/` ему разрешены чистые функции и
   * константы (`auth.oauth-state`, `telegram.constants`, `cocktail.types`),
   * но не классы сервисов — иначе HTTP-слой тянет весь домен.
   */
  it('гейтвей не импортирует доменные сервисы', async () => {
    const gatewayFiles = (await collectTypeScriptFiles(join(SOURCE_ROOT, 'gateway'))).filter(
      (file) => !file.endsWith('.spec.ts'),
    )
    const offenders: string[] = []

    for (const file of gatewayFiles) {
      const text = await readFile(file, 'utf8')
      for (const match of text.matchAll(/from '(@backend\/modules\/[^']+)'/g)) {
        const specifier = match[1] ?? ''
        if (/\.service$/.test(specifier)) {
          offenders.push(`${relative(SOURCE_ROOT, file)} -> ${specifier}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })

  /**
   * Конфигурация читается в одном месте — `utils/env.ts`. Тестовые
   * харнессы (`__tests__`, `__integration__`, `__e2e__`) — исключение: они
   * получают DSN из окружения раннера, а не из конфигурации приложения.
   */
  it('читает process.env только через utils/env.ts', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SOURCE_ROOT, file)
      // Тестовые харнессы — в любом вложенном каталоге (`modules/x/__tests__`).
      if (rel === 'utils/env.ts' || /(^|\/)(__tests__|__integration__|__e2e__)\//.test(rel)) {
        continue
      }

      const text = await readFile(file, 'utf8')
      if (/\bprocess\.env\b/.test(text)) offenders.push(rel)
    }

    expect(offenders.sort()).toEqual([])
  })

  it('в гейтвее нет t.Ref и реестров .model(...)', async () => {
    const gatewayFiles = (await collectTypeScriptFiles(join(SOURCE_ROOT, 'gateway'))).filter(
      (file) => !file.endsWith('.spec.ts'),
    )
    const offenders: string[] = []

    for (const file of gatewayFiles) {
      const text = await readFile(file, 'utf8')
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      if (/\b(?:t|Type)\.Ref\s*\(|\.\s*model\s*\(/.test(code)) {
        offenders.push(relative(SOURCE_ROOT, file))
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('импортирует utils/env.ts только в main.ts и server/container.ts', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const allowed = new Set(['main.ts', 'server/container.ts', 'utils/env.ts'])
    const envFile = join(SOURCE_ROOT, 'utils/env.ts')
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SOURCE_ROOT, file)
      if (
        allowed.has(rel) ||
        rel.endsWith('.spec.ts') ||
        /(^|\/)(__tests__|__integration__|__e2e__)\//.test(rel)
      ) {
        continue
      }

      const text = await readFile(file, 'utf8')
      for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        if (resolveSpecifier(file, match[1] ?? '') === envFile) {
          offenders.push(rel)
          break
        }
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * `t.Unsafe` / `Type.Unsafe` отключает рантайм-валидацию TypeBox: вместо него
   * описываем форму через `t.Object` / `t.Enum` / `t.Union`.
   */
  it('не использует t.Unsafe / Type.Unsafe в схемах', async () => {
    const files = (await collectTypeScriptFiles(SOURCE_ROOT)).filter(
      (file) => !file.endsWith('.spec.ts'),
    )
    const offenders: string[] = []

    for (const file of files) {
      const text = await readFile(file, 'utf8')
      if (/\b(?:t|Type)\.Unsafe\b/.test(text)) {
        offenders.push(`${relative(SOURCE_ROOT, file)}: замени Unsafe на явную схему TypeBox`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * Подавления компилятора и линтера скрывают реальные баги. В прод-коде
   * держим их на нуле (разрешены только в `*.check.ts` для негативных type-тестов).
   */
  it('не содержит @ts-ignore, @ts-expect-error, @ts-nocheck и eslint/oxlint-disable в прод-коде', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const offenders: string[] = []
    const suppressionPattern =
      /@(?:ts-ignore|ts-expect-error|ts-nocheck)\b|\b(?:eslint|oxlint)-disable\b/

    for (const file of files) {
      const rel = relative(SOURCE_ROOT, file)
      if (
        rel.endsWith('.spec.ts') ||
        rel.endsWith('.check.ts') ||
        /(^|\/)(__tests__|__integration__|__e2e__)\//.test(rel)
      ) {
        continue
      }

      const text = await readFile(file, 'utf8')
      if (suppressionPattern.test(text)) {
        offenders.push(`${rel}: убери подавление и исправь тип или правило по первопричине`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * Ловушка на doc-drift: все прод-роуты гейтвея и пресеты RATE_LIMITS
   * должны быть отражены в `docs/api.md`, а удалённые — вычищены.
   */
  it('держит docs/api.md в паритете с маршрутами гейтвея и RATE_LIMITS', async () => {
    const repoRoot = resolve(SOURCE_ROOT, '../..')
    const apiDoc = await readFile(join(repoRoot, 'docs/api.md'), 'utf8')

    const devOnlyRoutes = new Set(['POST /auth/dev'])
    const app = createGateway({ oauthConfig: { production: true } } as GatewayDeps)
    const gatewayRoutes = app.routes
      .map((route) => `${route.method} ${route.path}`)
      .filter((route) => !devOnlyRoutes.has(route))
      .sort()

    const docRoutes = [...apiDoc.matchAll(/\|\s*`(GET|POST|PUT|PATCH|DELETE)`\s*\|\s*`([^?`]+)/g)]
      .map((match) => `${match[1]} ${match[2]}`)
      .sort()

    const missingInDoc = gatewayRoutes.filter((route) => !docRoutes.includes(route))
    const staleInDoc = docRoutes.filter((route) => !gatewayRoutes.includes(route))

    expect({ missingInDoc, staleInDoc }).toEqual({ missingInDoc: [], staleInDoc: [] })

    const documentedPresets = new Map<string, number>()
    for (const match of apiDoc.matchAll(/\|\s*`([a-zA-Z0-9_-]+)`\s*\|\s*(\d+)\s*\|/g)) {
      const name = match[1]
      const limit = Number.parseInt(match[2] ?? '', 10)
      if (name && Number.isFinite(limit)) {
        documentedPresets.set(name, limit)
      }
    }

    const codePresetKeys = Object.keys(RATE_LIMITS) as (keyof typeof RATE_LIMITS)[]
    const missingPresets = codePresetKeys.filter((key) => !documentedPresets.has(key))
    const stalePresets = [...documentedPresets.keys()].filter((key) => !(key in RATE_LIMITS))
    const mismatchedLimits = codePresetKeys
      .filter(
        (key) =>
          documentedPresets.has(key) && documentedPresets.get(key) !== RATE_LIMITS[key].limit,
      )
      .map((key) => `${key}: doc=${documentedPresets.get(key)} vs code=${RATE_LIMITS[key].limit}`)

    expect({ missingPresets, stalePresets, mismatchedLimits }).toEqual({
      missingPresets: [],
      stalePresets: [],
      mismatchedLimits: [],
    })
  })
})
