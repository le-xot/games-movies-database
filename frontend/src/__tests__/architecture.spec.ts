import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'

const FRONTEND_ROOT = resolve(import.meta.dir, '../..')
const SRC_ROOT = join(FRONTEND_ROOT, 'src')
const SERVER_ROOT = join(FRONTEND_ROOT, 'server')
const E2E_ROOT = join(FRONTEND_ROOT, 'e2e')

/** Точки входа, которые подключаются снаружи (index.html / Vite). */
const ENTRYPOINTS = new Set(['main.ts'])

function stripComments(source: string): string {
  return source.replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quote: string | undefined) => (quote ? match : ''),
  )
}

function extractScriptCode(file: string, source: string): string {
  if (!file.endsWith('.vue')) return source
  const blocks: string[] = []
  for (const match of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (match[1]) blocks.push(match[1])
  }
  return blocks.join('\n')
}

function isTestPath(rel: string): boolean {
  return rel.endsWith('.spec.ts') || rel.endsWith('.check.ts') || /(^|\/)__tests__\//.test(rel)
}

function extractImportSpecifiers(code: string): string[] {
  const specs: string[] = []
  for (const match of code.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (spec) specs.push(spec)
  }
  return specs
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

  it('не объявляет Pinia defineStore вне stores/ и composables/factories/', async () => {
    const files = (await collectFiles(SRC_ROOT)).filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SRC_ROOT, file)
      if (isTestPath(rel)) continue
      if (rel.startsWith('stores/') || rel.startsWith('composables/factories/')) continue

      const code = stripComments(extractScriptCode(file, await readFile(file, 'utf8')))
      if (/\bdefineStore\b/.test(code)) {
        offenders.push(
          `${rel}: Pinia-сторы живут в frontend/src/stores/ (или фабриках composables/factories/)`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('держит все корни query-ключей в composables/query-keys.ts или lib/genre-keys.ts', async () => {
    const files = (await collectFiles(SRC_ROOT)).filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const offenders: string[] = []
    const coladaQueryPattern = /\b(?:useQuery|defineQuery|useInfiniteQuery|useRecordsList)\b/
    const stringLiteralRootPattern = /\bkey\s*:\s*(?:\([^)]*\)\s*=>\s*)?\[\s*['"`]/

    for (const file of files) {
      const rel = relative(SRC_ROOT, file)
      if (isTestPath(rel)) continue

      const code = stripComments(extractScriptCode(file, await readFile(file, 'utf8')))
      if (!coladaQueryPattern.test(code)) continue

      if (stringLiteralRootPattern.test(code)) {
        offenders.push(
          `${rel}: корень query-ключа должен быть импортированной константой из composables/query-keys.ts или lib/genre-keys.ts`,
        )
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('изолирует страницы: pages/<pageA> не импортирует pages/<pageB>', async () => {
    const files = (await collectFiles(SRC_ROOT)).filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const knownFiles = new Set(files)
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SRC_ROOT, file)
      const sourcePage = rel.match(/^pages\/([^/]+)\//)?.[1]
      if (!sourcePage) continue

      const code = stripComments(extractScriptCode(file, await readFile(file, 'utf8')))
      for (const spec of extractImportSpecifiers(code)) {
        const target = resolveFrontendSpecifier(file, spec, knownFiles)
        if (!target) continue
        const targetRel = relative(SRC_ROOT, target)
        const targetPage = targetRel.match(/^pages\/([^/]+)\//)?.[1]
        if (targetPage && targetPage !== sourcePage) {
          offenders.push(
            `${rel} -> ${targetRel} (вынеси общий модуль в components/, composables/, stores/ или lib/)`,
          )
        }
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('использует useClipboard вместо прямого navigator.clipboard', async () => {
    const files = (await collectFiles(SRC_ROOT)).filter(
      (file) => file.endsWith('.ts') || file.endsWith('.vue'),
    )
    const offenders: string[] = []

    for (const file of files) {
      const rel = relative(SRC_ROOT, file)
      if (isTestPath(rel)) continue

      const raw = await readFile(file, 'utf8')
      const code = file.endsWith('.vue')
        ? `${stripComments(extractScriptCode(file, raw))}\n${raw.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')}`
        : stripComments(raw)
      if (/\bnavigator\.clipboard\b/.test(code)) {
        offenders.push(`${rel}: используй useClipboard из @vueuse/core вместо navigator.clipboard`)
      }
    }

    expect(offenders.sort()).toEqual([])
  })

  it('не использует waitForTimeout в E2E-тестах', async () => {
    const files = (await collectFiles(E2E_ROOT)).filter((file) => file.endsWith('.ts'))
    const offenders: string[] = []

    for (const file of files) {
      const code = stripComments(await readFile(file, 'utf8'))
      if (/\bwaitForTimeout\b/.test(code)) {
        offenders.push(
          `${relative(FRONTEND_ROOT, file)}: замени waitForTimeout на детерминированный expect(...)`,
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
      const rel = relative(SRC_ROOT, file)
      if (isTestPath(rel)) continue
      const code = stripComments(extractScriptCode(file, await readFile(file, 'utf8')))
      for (const spec of extractImportSpecifiers(code)) {
        const target = resolveFrontendSpecifier(file, spec, knownFiles)
        if (target && target !== file) imported.add(target)
      }
    }

    const orphans = files
      .map((file) => relative(SRC_ROOT, file))
      .filter(
        (rel) =>
          !isTestPath(rel) &&
          !rel.endsWith('.d.ts') &&
          !rel.startsWith('components/ui/') &&
          !ENTRYPOINTS.has(rel) &&
          !imported.has(join(SRC_ROOT, rel)),
      )
      .sort()

    expect(orphans).toEqual([])
  })

  it('держит единого владельца @font-face, канонический порядок сабсетов и формат woff2', async () => {
    const indexHtml = await readFile(join(FRONTEND_ROOT, 'index.html'), 'utf8')
    const indexCss = await readFile(join(SRC_ROOT, 'assets', 'index.css'), 'utf8')
    const publicFonts = (await readdir(join(FRONTEND_ROOT, 'public', 'fonts')))
      .filter((name) => name.endsWith('.woff2'))
      .sort()

    const preloadFontLinks = Array.from(indexHtml.matchAll(/<link\b[^>]*>/gi), (m) => m[0]).filter(
      (tag) => /\brel=['"]preload['"]/i.test(tag) && /\bas=['"]font['"]/i.test(tag),
    )
    expect(preloadFontLinks).toEqual([])
    expect(indexHtml).not.toContain('woff2-variations')
    expect(indexCss).not.toContain('woff2-variations')

    const extractFontUrls = (css: string) =>
      Array.from(
        css.matchAll(/url\(['"]\/fonts\/([^'"]+\.woff2)['"]\)/g),
        (match) => match[1] ?? '',
      )

    const declared = [...extractFontUrls(indexHtml), ...extractFontUrls(indexCss)]
    const uniqueDeclared = [...new Set(declared)].sort()

    expect(declared.length).toBe(uniqueDeclared.length)
    expect(uniqueDeclared).toEqual(publicFonts)

    // По CSS Fonts 4 при пересечении unicode-range выигрывает последнее правило,
    // поэтому расширенный сабсет (*-ext) обязан идти до базового.
    for (const file of declared) {
      if (!file.includes('-ext-')) continue
      const baseFile = file.replace('-ext-', '-')
      expect(declared.indexOf(file)).toBeLessThan(declared.indexOf(baseFile))
    }
  })
})
