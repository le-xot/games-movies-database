import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { createGateway, type GatewayDeps } from '@backend/gateway/index'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

/**
 * Файлы, которые не импортируются из прод-кода, но живут намеренно:
 * entrypoints, типы для фронта и тестовые харнессы/общие тест-гарды.
 */
const ENTRYPOINTS = new Set([
  'main.ts',
  'api-types.ts',
  'utils/assert-test-database.ts',
  '__e2e__/seed.ts',
  '__integration__/setup-db.ts',
  '__tests__/setup.ts',
])

const SOURCE_ROOT = resolve(import.meta.dir, '..')

function stripTsComments(source: string): string {
  return source.replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quote: string | undefined) => (quote ? match : ''),
  )
}

function isTestPath(rel: string): boolean {
  return (
    rel.endsWith('.spec.ts') ||
    rel.endsWith('.check.ts') ||
    /(^|\/)(__tests__|__integration__|__e2e__)\//.test(rel)
  )
}

function extractSpecifiers(code: string, options?: { skipTypeOnly?: boolean }): string[] {
  const specs: string[] = []
  const cleaned = options?.skipTypeOnly
    ? code.replace(
        /^\s*(?:import\s+type\s+(?:\{[^}]*\}|[^;{}=\n]+)|export\s+type\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\}))\s+from\s*['"][^'"]+['"]/gm,
        '',
      )
    : code
  for (const match of cleaned.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (spec) specs.push(spec)
  }
  return specs
}

type JsonSchemaLike = {
  const?: unknown
  type?: string
  pattern?: string
  minLength?: number
  minimum?: number
  items?: JsonSchemaLike
  properties?: Record<string, JsonSchemaLike>
  anyOf?: JsonSchemaLike[]
}

function sampleValueForSchema(schema: JsonSchemaLike | undefined): unknown {
  if (!schema || typeof schema !== 'object') return 'test'
  if ('const' in schema) return schema.const
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const numeric = schema.anyOf.find((s) => s.type === 'integer' || s.type === 'number')
    const literal = schema.anyOf.find((s) => 'const' in s)
    const nonNull = schema.anyOf.find((s) => s.type !== 'null')
    return sampleValueForSchema(numeric ?? literal ?? nonNull ?? schema.anyOf[0])
  }
  if (schema.type === 'string') {
    if (typeof schema.pattern === 'string') {
      if (schema.pattern.includes('https?')) return 'https://example.com/item'
      if (schema.pattern.includes('[0-2]')) return '12:00'
      if (schema.pattern.includes('0-9')) return '2026-12-26'
      return 'abcde12345'
    }
    return 'a'.repeat(Math.max(1, schema.minLength ?? 5))
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    return schema.minimum ?? 1
  }
  if (schema.type === 'boolean') return true
  if (schema.type === 'array') return [sampleValueForSchema(schema.items)]
  if (schema.type === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, prop] of Object.entries(schema.properties ?? {})) {
      out[key] = sampleValueForSchema(prop)
    }
    return out
  }
  return 'test'
}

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
  it('не содержит файлов без импортёров (исключая self-import из *.spec.ts)', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const importedByNonSpec = new Set<string>()
    const importedByAny = new Set<string>()

    for (const file of files) {
      const code = stripTsComments(await readFile(file, 'utf8'))
      const isSpec = isTestPath(relative(SOURCE_ROOT, file))
      for (const spec of extractSpecifiers(code)) {
        const target = resolveSpecifier(file, spec)
        if (!target) continue
        importedByAny.add(target)
        if (!isSpec) importedByNonSpec.add(target)
      }
    }

    const orphans = files
      .map((file) => relative(SOURCE_ROOT, file))
      .filter((rel) => {
        if (rel.endsWith('.spec.ts') || rel.endsWith('.check.ts')) return false
        if (ENTRYPOINTS.has(rel)) return false
        const fullPath = join(SOURCE_ROOT, rel)
        return isTestPath(rel) ? !importedByAny.has(fullPath) : !importedByNonSpec.has(fullPath)
      })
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
   * Направление зависимостей: `server → gateway → modules`, `database/` и `utils/` — листья.
   * Доступ к БД — только через репозитории (`modules/<домен>/repositories/`).
   */
  it('соблюдает границы слоёв (modules, gateway, database, utils)', async () => {
    const modulesDir = join(SOURCE_ROOT, 'modules')
    const gatewayDir = join(SOURCE_ROOT, 'gateway')
    const serverDir = join(SOURCE_ROOT, 'server')
    const dbDir = join(SOURCE_ROOT, 'database')

    const allFiles = (await collectTypeScriptFiles(SOURCE_ROOT)).filter(
      (file) => !isTestPath(relative(SOURCE_ROOT, file)),
    )
    const offenders: string[] = []

    const isInside = (target: string, dir: string): boolean => target.startsWith(`${dir}/`)

    for (const file of allFiles) {
      const rel = relative(SOURCE_ROOT, file)
      const code = stripTsComments(await readFile(file, 'utf8'))
      const specs = extractSpecifiers(code)

      if (rel.startsWith('modules/')) {
        const inRepository = /\/repositories\//.test(rel)
        const runtimeSpecs = inRepository ? specs : extractSpecifiers(code, { skipTypeOnly: true })
        for (const spec of runtimeSpecs) {
          if (!inRepository && (spec === '@gmdb/database' || spec.startsWith('@gmdb/database/'))) {
            offenders.push(`${rel} -> ${spec} (БД вне repositories/)`)
            continue
          }
          const target = resolveSpecifier(file, spec)
          if (!target) continue
          if (!inRepository && isInside(target, dbDir)) {
            offenders.push(`${rel} -> ${relative(SOURCE_ROOT, target)} (БД вне repositories/)`)
          }
        }
        for (const spec of specs) {
          const target = resolveSpecifier(file, spec)
          if (!target) continue
          if (isInside(target, gatewayDir) || isInside(target, serverDir)) {
            offenders.push(`${rel} -> ${relative(SOURCE_ROOT, target)} (обратная зависимость)`)
          }
        }
      } else if (rel.startsWith('gateway/')) {
        for (const spec of specs) {
          if (spec === '@gmdb/database' || spec.startsWith('@gmdb/database/')) {
            offenders.push(`${rel} -> ${spec} (гейтвей не ходит в БД)`)
            continue
          }
          const target = resolveSpecifier(file, spec)
          if (!target) continue
          const targetRel = relative(SOURCE_ROOT, target)
          if (isInside(target, serverDir) || isInside(target, dbDir)) {
            offenders.push(`${rel} -> ${targetRel} (нарушение границы gateway)`)
          } else if (
            isInside(target, modulesDir) &&
            (targetRel.endsWith('.service.ts') || /\/repositories\//.test(targetRel))
          ) {
            offenders.push(`${rel} -> ${targetRel} (гейтвей знает только порты)`)
          }
        }
      } else if (rel.startsWith('database/')) {
        for (const spec of specs) {
          const target = resolveSpecifier(file, spec)
          if (!target) continue
          if (
            isInside(target, modulesDir) ||
            isInside(target, gatewayDir) ||
            isInside(target, serverDir)
          ) {
            offenders.push(
              `${rel} -> ${relative(SOURCE_ROOT, target)} (database/ не знает верхние слои)`,
            )
          }
        }
      } else if (rel.startsWith('utils/')) {
        for (const spec of specs) {
          if (spec === '@gmdb/database' || spec.startsWith('@gmdb/database/')) {
            offenders.push(`${rel} -> ${spec} (utils/ не знает БД)`)
            continue
          }
          const target = resolveSpecifier(file, spec)
          if (!target) continue
          if (
            isInside(target, modulesDir) ||
            isInside(target, gatewayDir) ||
            isInside(target, serverDir) ||
            isInside(target, dbDir)
          ) {
            offenders.push(
              `${rel} -> ${relative(SOURCE_ROOT, target)} (utils/ не знает верхние слои)`,
            )
          }
        }
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  /**
   * Конфигурация читается в одном месте — `utils/env.ts`. Тестовые
   * харнессы (`__tests__`, `__integration__`, `__e2e__`) — исключение: они
   * получают DSN из окружения раннера, а не из конфигурации приложения.
   */
  it('читает process.env и Bun.env только через utils/env.ts', async () => {
    const files = await collectTypeScriptFiles(SOURCE_ROOT)
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SOURCE_ROOT, file)
      if (rel === 'utils/env.ts' || isTestPath(rel)) {
        continue
      }

      const code = stripTsComments(await readFile(file, 'utf8'))
      if (/\b(?:process|Bun)\.env\b/.test(code)) offenders.push(rel)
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
   * Глобальная рантайм-ловушка на порядок `rateLimitGuard -> auth` и ключ `ctx.route`:
   * каждый роут (кроме K8s-проб `/health/live` и `/health/ready`) обязан вернуть 429
   * до вызова `authenticator.verify` и построить ключ по шаблону `route.path`.
   */
  it('ставит rateLimitGuard до auth на всех роутах (кроме K8s-проб)', async () => {
    const recordedKeys: string[] = []
    const app = createTestGateway({
      rateLimit: {
        hit: async (key) => {
          recordedKeys.push(key)
          return { allowed: false, retryAfterSeconds: 42 }
        },
      },
      auth: {
        resolve: async () => {
          throw new Error('AUTH_RAN_BEFORE_RATE_LIMIT')
        },
      },
    })

    const unthrottled = new Set(['GET /health/live', 'GET /health/ready'])
    const violations: string[] = []

    for (const route of app.routes) {
      const label = `${route.method} ${route.path}`
      recordedKeys.length = 0

      const sampleParams = route.hooks.params
        ? (sampleValueForSchema(route.hooks.params as JsonSchemaLike) as Record<string, unknown>)
        : {}
      let concretePath = route.path
      for (const [key, value] of Object.entries(sampleParams)) {
        concretePath = concretePath.replace(`:${key}`, encodeURIComponent(String(value)))
      }
      concretePath = concretePath.replace(/:([A-Za-z0-9_]+)/g, '1')

      const url = new URL(`http://localhost${concretePath}`)
      if (route.hooks.query) {
        const sampleQuery = sampleValueForSchema(route.hooks.query as JsonSchemaLike) as Record<
          string,
          unknown
        >
        for (const [key, value] of Object.entries(sampleQuery)) {
          if (Array.isArray(value)) {
            for (const item of value) url.searchParams.append(key, String(item))
          } else {
            url.searchParams.set(key, String(value))
          }
        }
      }

      const headers: Record<string, string> = {
        cookie: 'token=fake.jwt.token',
        'x-api-key': 'fake',
        'x-telegram-bot-api-secret-token': 'fake',
      }
      let body: BodyInit | undefined
      if (route.hooks.body) {
        if (
          label === 'POST /auth/me/avatar' ||
          label === 'POST /prints/:id/covers' ||
          label === 'POST /prints/:id/files'
        ) {
          const fd = new FormData()
          fd.set(
            'file',
            new File([new Uint8Array([137, 80, 78, 71])], 'a.png', { type: 'image/png' }),
          )
          body = fd
        } else {
          headers['content-type'] = 'application/json'
          body = JSON.stringify(sampleValueForSchema(route.hooks.body as JsonSchemaLike))
        }
      }

      const res = await app.handle(
        new Request(url.toString(), {
          method: route.method,
          headers,
          ...(body !== undefined ? { body } : {}),
        }),
      )

      if (unthrottled.has(label)) {
        if (recordedKeys.length > 0) {
          violations.push(
            `${label}: проба не должна вызывать rateLimit.hit (${recordedKeys.join(', ')})`,
          )
        }
        continue
      }

      const expectedKey = `rl:${label}:unknown`
      if (res.status !== 429) {
        violations.push(`${label}: ожидали 429 до auth/валидации, получили ${res.status}`)
      } else if (recordedKeys.length !== 1 || recordedKeys[0] !== expectedKey) {
        violations.push(
          `${label}: ожидали ключ [${expectedKey}], получили [${recordedKeys.join(', ')}]`,
        )
      }
    }

    expect(violations).toEqual([])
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
