import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { hasExplicitPageMeta } from '../../frontend/server/page-meta'
import { ROUTER_PATHS } from '../../frontend/src/router/router-paths'

const REPO_ROOT = resolve(import.meta.dir, '../..')

const AGENT_DOCS = [
  'AGENTS.md',
  'backend/src/AGENTS.md',
  'backend/src/modules/AGENTS.md',
  'backend/src/server/AGENTS.md',
  'frontend/src/AGENTS.md',
] as const

const ROOT_PREFIXES = [
  'backend/',
  'frontend/',
  'database/',
  'contract/',
  'docs/',
  'scripts/',
  'secrets/',
  '.github/',
  '.githooks/',
]

/**
 * Извлекает локальные файловые пути в обратных кавычках (`path/to/file.ts`),
 * пропуская шаблоны с `{placeholder}`, глобы `*`, URL и примеры несуществующих файлов.
 */
function extractRepoPaths(markdown: string): string[] {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, '')
  const found = new Set<string>()

  for (const match of withoutFences.matchAll(/`([^`\n]+)`/g)) {
    const token = (match[1] ?? '').trim()
    if (
      !token ||
      token.includes(' ') ||
      token.includes('*') ||
      token.includes('{') ||
      token.includes('}') ||
      token.includes('<') ||
      token.includes('>') ||
      token.includes('://') ||
      token.startsWith('/') ||
      token.startsWith('@') ||
      token.startsWith('~') ||
      token.startsWith('$')
    ) {
      continue
    }

    const isRootPrefixed = ROOT_PREFIXES.some((prefix) => token.startsWith(prefix))
    const isScopedFile = token.includes('/') && /\.(?:ts|vue|md|json|sh|ya?ml|sql|css)$/.test(token)

    if (isRootPrefixed || isScopedFile) {
      found.add(token.replace(/\/$/, ''))
    }
  }

  return [...found].sort()
}

/**
 * Файлы, упоминаемые в инструкциях намеренно как локальные/незакоммиченные
 * (секреты из .gitignore или явно запрещённые антипаттерны).
 */
const ALLOWED_ABSENT = new Set([
  'backend/.env',
  'database/.env',
  'frontend/src/lib/api-types.ts',
  'src/lib/api-types.ts',
  'frontend/dist',
])

describe('doc-drift: AGENTS.md и scoped-доки', () => {
  it('содержат только существующие файлы и директории', async () => {
    const missing: string[] = []

    for (const docRel of AGENT_DOCS) {
      const docPath = join(REPO_ROOT, docRel)
      expect(existsSync(docPath)).toBe(true)

      const content = await readFile(docPath, 'utf8')
      const docDir = dirname(docPath)

      for (const ref of extractRepoPaths(content)) {
        if (ALLOWED_ABSENT.has(ref)) continue

        const candidates = [
          resolve(REPO_ROOT, ref),
          resolve(docDir, ref),
          resolve(REPO_ROOT, 'frontend', ref),
          resolve(REPO_ROOT, 'frontend/src', ref),
          resolve(REPO_ROOT, 'backend/src', ref),
        ]

        if (!candidates.some((candidate) => existsSync(candidate))) {
          missing.push(`${docRel} -> \`${ref}\``)
        }
      }
    }

    expect(missing).toEqual([])
  })

  it('покрывает каждый маршрут из ROUTER_PATHS в frontend/server/page-meta.ts', () => {
    const uncovered: string[] = []

    for (const [key, rawPath] of Object.entries(ROUTER_PATHS)) {
      if (key === 'notFound') continue
      const samplePath = rawPath.replaceAll(/:[a-zA-Z0-9_]+/g, 'sample')
      if (!hasExplicitPageMeta(samplePath)) {
        uncovered.push(
          `${key} (${rawPath}): добавь запись в frontend/server/page-meta.ts (PAGES или PRIVATE_PATHS)`,
        )
      }
    }

    expect(uncovered).toEqual([])
  })
})
