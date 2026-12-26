import { describe, expect, it } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const SRC_DIR = join(import.meta.dir, '../..')

async function collectVueFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectVueFiles(full)))
    } else if (entry.name.endsWith('.vue')) {
      files.push(full)
    }
  }
  return files
}

/**
 * Ловушка против XSS: пользовательские поля (логины, названия записей) не должны
 * попадать в сырой `v-html` без санитизации. В проекте `v-html` не используется.
 */
describe('XSS guard', () => {
  it('не использует v-html в Vue-компонентах', async () => {
    const files = await collectVueFiles(SRC_DIR)
    const offenders: string[] = []

    for (const file of files) {
      const source = await readFile(file, 'utf8')
      if (/\bv-html\b/.test(source)) {
        offenders.push(relative(SRC_DIR, file))
      }
    }

    expect(offenders).toEqual([])
  })
})

describe('Confirm dialog safety', () => {
  it('использует Button вместо AlertDialogAction и не дублирует closeConfirm на AlertDialogCancel', async () => {
    const dialogSource = await readFile(join(import.meta.dir, 'Dialog.vue'), 'utf8')

    expect(dialogSource).not.toContain('AlertDialogAction')
    expect(dialogSource).toMatch(
      /import\s+\{[^}]*\bButton\b[^}]*\}\s+from\s+'@\/components\/ui\/button'/,
    )
    expect(dialogSource).toMatch(/<AlertDialog\b[^>]*@update:open=/)

    const cancelTag = dialogSource.match(/<AlertDialogCancel\b[^>]*>/)?.[0] ?? ''
    expect(cancelTag).toContain(':disabled="dialog.isPending"')
    expect(cancelTag).not.toContain('closeConfirm')
    expect(cancelTag).not.toMatch(/@click\b/)

    const confirmButtonTag = dialogSource.match(/<Button\b[\s\S]*?>/)?.[0] ?? ''
    expect(confirmButtonTag).toContain(':disabled="dialog.isPending"')
    expect(confirmButtonTag).toContain('@click="dialog.confirm()"')
  })
})
