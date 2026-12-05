import { afterEach, describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { parseApiError } from '../utils/api-error'
import { api, assertOk, unwrap } from './api'

const FRONTEND_ROOT = join(import.meta.dir, '..', '..')
const API_FILE = join(import.meta.dir, 'api.ts')
const ALLOWED_BACKEND_ENTRYPOINTS = new Set(['@backend/gateway', '@backend/api-types'])

const BACKEND_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|(?:^|[;\n])\s*import\s+)['"](@backend(?:\/[^'"]*)?|(?:\.\.\/)+backend(?:\/[^'"]*)?)['"]/g

async function collectFrontendFiles(dir: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectFrontendFiles(fullPath)))
      continue
    }
    if (/\.(ts|vue)$/.test(entry.name)) files.push(fullPath)
  }

  return files
}

function isBackendPath(specifier: string): boolean {
  return (
    specifier === '@backend' ||
    specifier.startsWith('@backend/') ||
    /^(?:\.\.\/)+backend(?:\/|$)/.test(specifier)
  )
}

/**
 * Клиент Eden — единственное место, где форма ответа превращается в исключение.
 * Ошибки здесь стоят дорого: `parseApiError` получает уже испорченное тело, а
 * `unwrap` решает, считать ли пустой ответ ошибкой.
 */
const realFetch = globalThis.fetch

function stubFetch(status: number, body: string): void {
  globalThis.fetch = (async () =>
    body === ''
      ? new Response(null, { status })
      : new Response(body, {
          status,
          headers: { 'content-type': 'application/json' },
        })) as unknown as typeof fetch
}

afterEach(() => {
  globalThis.fetch = realFetch
})

describe('unwrap', () => {
  it('returns the body of a successful response', async () => {
    stubFetch(200, JSON.stringify({ records: [], total: 0 }))

    const page = await unwrap(api.records.get({ query: { limit: 1 } }))

    expect(page).toEqual({ records: [], total: 0 })
  })

  it('treats a null body as a valid answer', async () => {
    // `GET /wordle/practice` отдаёт ровно `null`, когда раунда нет.
    stubFetch(200, 'null')

    expect(await unwrap(api.wordle.practice.get())).toBeNull()
  })

  it('rejects an empty body instead of returning it as data', async () => {
    stubFetch(200, '')

    const error = await unwrap(api.auth.me.get()).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('пустой ответ')
  })

  it('throws a Response carrying the server envelope', async () => {
    stubFetch(409, JSON.stringify({ statusCode: 409, message: 'Ник уже занят' }))

    const error = await unwrap(api.auth.me.get()).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Response)
    expect(await parseApiError(error, 'fallback')).toBe('Ник уже занят')
  })
})

describe('assertOk', () => {
  it('resolves for a successful mutation', async () => {
    stubFetch(204, '')

    await expect(assertOk(api.records({ id: 1 }).delete())).resolves.toBeUndefined()
  })

  it('throws for a failed mutation so the caller can report it', async () => {
    stubFetch(403, JSON.stringify({ statusCode: 403, message: 'Нет прав' }))

    const error = await assertOk(api.records({ id: 1 }).delete()).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Response)
    expect(await parseApiError(error, 'fallback')).toBe('Нет прав')
  })
})

/**
 * `frontend/tsconfig.json` держит широкий алиас `@backend/* -> ../backend/src/*`,
 * потому что сам `backend/src/gateway` внутри импортирует свои модули через
 * `@backend/*` и `tsc` фронта резолвит их тем же `paths`.
 *
 * Границу контракта держат эта ловушка и правило `eslint/no-restricted-imports`
 * в `.oxlintrc.json`: весь фронт ходит за типами только через `src/lib/api.ts`,
 * а сам `api.ts` берёт строго type-only точки входа (`@backend/gateway` и
 * `@backend/api-types`), чтобы `frontend/Dockerfile` собирался без `backend/`.
 */
describe('граница @backend/*', () => {
  it('запрещает импорты из @backend/* во всех файлах фронта, кроме src/lib/api.ts', async () => {
    const dirs = ['src', 'server', 'e2e'].map((dir) => join(FRONTEND_ROOT, dir))
    const files = (await Promise.all(dirs.map(collectFrontendFiles))).flat()
    const selfFile = join(import.meta.dir, 'api.spec.ts')
    const offenders: string[] = []

    for (const file of files) {
      if (file === API_FILE || file === selfFile) continue

      const text = await readFile(file, 'utf8')
      for (const match of text.matchAll(BACKEND_SPECIFIER)) {
        offenders.push(`${relative(FRONTEND_ROOT, file)} -> ${match[1]}`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('разрешает src/lib/api.ts только type-only точки входа @backend/gateway и @backend/api-types', async () => {
    const source = await readFile(API_FILE, 'utf8')

    const specifiers = Array.from(source.matchAll(BACKEND_SPECIFIER), (match) => match[1] ?? '')
    const disallowed = specifiers.filter((specifier) => !ALLOWED_BACKEND_ENTRYPOINTS.has(specifier))
    expect(disallowed).toEqual([])

    const runtimeBackendImports = new Bun.Transpiler({ loader: 'ts' })
      .scanImports(source)
      .map((entry) => entry.path)
      .filter(isBackendPath)
    expect(runtimeBackendImports).toEqual([])
  })
})
