import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'

const FRONTEND_ROOT = resolve(import.meta.dir, '../..')
const SRC_ROOT = join(FRONTEND_ROOT, 'src')
const SERVER_ROOT = join(FRONTEND_ROOT, 'server')

/** Точки входа, которые подключаются снаружи (index.html / Vite). */
const ENTRYPOINTS = new Set(['main.ts'])

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

function resolveFrontendSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: ReadonlySet<string>,
): string | null {
  let base: string
  if (specifier.startsWith('@/')) {
    base = join(SRC_ROOT, specifier.slice(2))
  } else if (specifier.startsWith('.')) {
    base = resolve(dirname(fromFile), specifier)
  } else {
    return null
  }

  const candidates = [base, `${base}.ts`, `${base}.vue`, join(base, 'index.ts')]
  return candidates.find((candidate) => knownFiles.has(candidate)) ?? null
}

async function collectFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)))
    } else {
      files.push(full)
    }
  }

  return files
}

describe('архитектура frontend', () => {
  it('соблюдает нейминг: .vue в PascalCase (кроме app.vue), .ts в kebab-case', async () => {
    const files = [...(await collectFiles(SRC_ROOT)), ...(await collectFiles(SERVER_ROOT))]
    const offenders: string[] = []

    for (const file of files) {
      const name = basename(file)
      const rel = relative(FRONTEND_ROOT, file)

      if (name.endsWith('.vue')) {
        if (name !== 'app.vue' && !/^[A-Z][A-Za-z0-9]*\.vue$/.test(name)) {
          offenders.push(`${rel}: переименуй компонент .vue в PascalCase`)
        }
      } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
        if (!/^[a-z0-9][a-z0-9.-]*\.ts$/.test(name)) {
          offenders.push(`${rel}: переименуй модуль .ts в kebab-case`)
        }
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не объявляет Pinia defineStore в корневом src/composables (вне factories/)', async () => {
    const composablesDir = join(SRC_ROOT, 'composables')
    const files = (await collectFiles(composablesDir)).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'),
    )
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SRC_ROOT, file)
      if (rel.startsWith('composables/factories/')) continue

      const text = await readFile(file, 'utf8')
      if (/\bdefineStore\b/.test(text)) {
        offenders.push(
          `${rel}: Pinia-сторы живут в frontend/src/stores/, не в корневом src/composables/`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не содержит @ts-ignore, @ts-expect-error, @ts-nocheck и eslint/oxlint-disable в прод-коде', async () => {
    const files = [...(await collectFiles(SRC_ROOT)), ...(await collectFiles(SERVER_ROOT))].filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const offenders: string[] = []
    const suppressionPattern =
      /@(?:ts-ignore|ts-expect-error|ts-nocheck)\b|\b(?:eslint|oxlint)-disable\b/

    for (const file of files) {
      const rel = relative(FRONTEND_ROOT, file)
      if (rel.endsWith('.spec.ts') || rel.endsWith('.check.ts') || rel.includes('__tests__/')) {
        continue
      }

      const text = await readFile(file, 'utf8')
      if (suppressionPattern.test(text)) {
        offenders.push(`${rel}: убери подавление и исправь тип или правило по первопричине`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не содержит файлов без импортёров в src/ (кроме entrypoints и components/ui)', async () => {
    const files = (await collectFiles(SRC_ROOT)).filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const knownFiles = new Set(files)
    const imported = new Set<string>()

    for (const file of files) {
      if (file.endsWith('.spec.ts') || file.endsWith('.check.ts')) continue
      const code = stripComments(await readFile(file, 'utf8'))
      for (const match of code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const target = resolveFrontendSpecifier(file, match[1] ?? '', knownFiles)
        if (target) imported.add(target)
      }
    }

    const orphans = files
      .map((file) => relative(SRC_ROOT, file))
      .filter(
        (rel) =>
          !rel.endsWith('.spec.ts') &&
          !rel.endsWith('.check.ts') &&
          !rel.endsWith('.d.ts') &&
          !rel.startsWith('components/ui/') &&
          !ENTRYPOINTS.has(rel) &&
          !imported.has(join(SRC_ROOT, rel)),
      )
      .sort()

    expect(orphans).toEqual([])
  })
})
