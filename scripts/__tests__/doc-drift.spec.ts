import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dir, '../..')

const ROOT_PREFIXES = [
  'backend/',
  'frontend/',
  'database/',
  'contract/',
  'docs/',
  'scripts/',
  'deploy/',
  '.github/',
  '.githooks/',
  '.agents/',
]

const ROOT_DOTFILES = new Set([
  '.oxlintrc.json',
  '.oxfmtrc.json',
  '.sops.yaml',
  '.editorconfig',
  '.dockerignore',
  '.gitignore',
])

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'test-results'])

async function collectAgentAndPlaybookDocs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const docs: string[] = []

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      docs.push(...(await collectAgentAndPlaybookDocs(join(dir, entry.name))))
    } else if (entry.name === 'AGENTS.md') {
      docs.push(relative(REPO_ROOT, join(dir, entry.name)))
    }
  }

  return docs
}

async function collectTopLevelDocs(): Promise<string[]> {
  const docs: string[] = []
  if (existsSync(join(REPO_ROOT, 'README.md'))) {
    docs.push('README.md')
  }
  const docsDir = join(REPO_ROOT, 'docs')
  if (existsSync(docsDir)) {
    const entries = await readdir(docsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        docs.push(`docs/${entry.name}`)
      }
    }
  }
  return docs
}

async function collectPlaybookDocs(): Promise<string[]> {
  const playbooksDir = join(REPO_ROOT, 'docs/playbooks')
  if (!existsSync(playbooksDir)) return []
  const entries = await readdir(playbooksDir, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => `docs/playbooks/${entry.name}`)
}

async function collectAgentSkillDocs(): Promise<string[]> {
  const skillsDir = join(REPO_ROOT, '.agents/skills')
  if (!existsSync(skillsDir)) return []
  const docs: string[] = []

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        docs.push(relative(REPO_ROOT, fullPath))
      }
    }
  }

  await walk(skillsDir)
  return docs
}

/**
 * Извлекает локальные файловые пути в обратных кавычках, пропуская шаблоны с
 * `{placeholder}`, глобы `*`, URL и аргументы команд.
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
      token.startsWith('$') ||
      token.startsWith('--')
    ) {
      continue
    }

    const isRootPrefixed = ROOT_PREFIXES.some((prefix) => token.startsWith(prefix))
    const isRootDotfile = ROOT_DOTFILES.has(token)
    const isScopedFile = token.includes('/') && /\.(?:ts|vue|md|json|sh|ya?ml|sql|css)$/.test(token)
    const isBarePlaybookDoc = !token.includes('/') && token.endsWith('.md')

    if (isRootPrefixed || isRootDotfile || isScopedFile || isBarePlaybookDoc) {
      found.add(token.replace(/\/$/, ''))
    }
  }

  return [...found].sort()
}

/**
 * Файлы, упоминаемые в инструкциях намеренно как незакоммиченные секреты
 * или запрещённые антипаттерны (которых не должно быть в репо).
 */
const ALLOWED_ABSENT = new Set([
  'backend/.env',
  'database/.env',
  'frontend/src/lib/api-types.ts',
  'src/lib/api-types.ts',
  'frontend/dist',
  'frontend/playwright-report',
  'frontend/test-results',
])

describe('doc-drift: README, docs, AGENTS.md, плейбуки и .agents/skills', () => {
  it('содержат только существующие файлы и директории', async () => {
    const docFiles = [
      ...(await collectTopLevelDocs()),
      ...(await collectAgentAndPlaybookDocs(REPO_ROOT)),
      ...(await collectPlaybookDocs()),
      ...(await collectAgentSkillDocs()),
    ].sort()

    expect(docFiles.length).toBeGreaterThan(0)
    const missing: string[] = []

    for (const docRel of docFiles) {
      const docPath = join(REPO_ROOT, docRel)
      const content = await readFile(docPath, 'utf8')
      const docDir = dirname(docPath)

      for (const ref of extractRepoPaths(content)) {
        if (ALLOWED_ABSENT.has(ref)) continue

        const candidates = [resolve(REPO_ROOT, ref), resolve(docDir, ref)]
        if (!ref.includes('/') && ref.endsWith('.md')) {
          candidates.push(resolve(REPO_ROOT, 'docs', ref))
          candidates.push(resolve(REPO_ROOT, 'docs/playbooks', ref))
        }
        // Scoped docs внутри пакета ссылаются на файлы относительно своего корня (`backend/src` или `frontend[/src]`).
        if (docRel.startsWith('backend/')) {
          candidates.push(resolve(REPO_ROOT, 'backend/src', ref))
        }
        if (docRel.startsWith('frontend/')) {
          candidates.push(resolve(REPO_ROOT, 'frontend', ref))
          candidates.push(resolve(REPO_ROOT, 'frontend/src', ref))
        }

        if (!candidates.some((candidate) => existsSync(candidate))) {
          missing.push(`${docRel} -> \`${ref}\``)
        }
      }
    }

    expect(missing).toEqual([])
  })

  it('удерживает корневой AGENTS.md компактным (<= 120 строк)', async () => {
    const content = await readFile(join(REPO_ROOT, 'AGENTS.md'), 'utf8')
    const lineCount = content.trimEnd().split('\n').length

    expect(lineCount).toBeLessThanOrEqual(120)
  })
})
