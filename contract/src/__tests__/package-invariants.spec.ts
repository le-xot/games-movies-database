import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const CONTRACT_ROOT = resolve(import.meta.dir, '../..')
const SRC_ROOT = join(CONTRACT_ROOT, 'src')

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(full)))
    } else if (entry.name.endsWith('.ts')) {
      files.push(full)
    }
  }
  return files
}

function stripComments(source: string): string {
  return source.replace(
    /(['"`])(?:\\.|(?!\1)[\s\S])*\1|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, quote: string | undefined) => (quote ? match : ''),
  )
}

describe('@gmdb/contract package invariants', () => {
  it('не объявляет runtime-, peer- и optional-зависимостей', async () => {
    const pkg = JSON.parse(await readFile(join(CONTRACT_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      peerDependencies?: Record<string, string>
      optionalDependencies?: Record<string, string>
    }

    expect(pkg.dependencies).toBeUndefined()
    expect(pkg.peerDependencies).toBeUndefined()
    expect(pkg.optionalDependencies).toBeUndefined()
  })

  it('использует только относительные импорты и не содержит подавлений в прод-коде', async () => {
    const files = (await collectTsFiles(SRC_ROOT)).filter(
      (file) => !file.endsWith('.spec.ts') && !relative(SRC_ROOT, file).includes('__tests__/'),
    )
    const badImports: string[] = []
    const suppressions: string[] = []
    const suppressionPattern =
      /@(?:ts-ignore|ts-expect-error|ts-nocheck)\b|\b(?:eslint|oxlint)-disable\b/

    for (const file of files) {
      const rel = relative(CONTRACT_ROOT, file)
      const text = await readFile(file, 'utf8')
      if (suppressionPattern.test(text)) {
        suppressions.push(rel)
      }

      const code = stripComments(text)
      for (const match of code.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
        const spec = match[1] ?? ''
        if (!spec.startsWith('./') && !spec.startsWith('../')) {
          badImports.push(`${rel} -> ${spec}`)
        }
      }
    }

    expect(badImports).toEqual([])
    expect(suppressions).toEqual([])
  })
})
