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
 * Ловушки под Tailwind v4 + tailwindcss-animate:
 * 1. В TW v4 `-translate-x-1/2` использует CSS-свойство `translate`, а `tailwindcss-animate`
 *    анимирует `transform`, поэтому v3-хак со сдвигом на половину ширины/высоты в slide-*
 *    складывается с центрированием и уводит модалку в левый верхний угол.
 * 2. В TW v4 `data-[side=*]` генерируется раньше `data-[state=open]:animate-in`, который
 *    сбрасывает `--tw-enter-translate-*` в `initial`. Чтобы направленный slide работал,
 *    его нужно навешивать вместе с `data-[state=open]:` (или `data-[state=closed]:`).
 */
describe('Tailwind v4 animation rules', () => {
  it('не использует v3-хаки slide-*-1/2 и slide-*-[48%] в Vue-компонентах', async () => {
    const files = await collectVueFiles(SRC_DIR)
    const offenders: string[] = []
    const v3DialogSlideHack = /\bslide-(?:in-from|out-to)-(?:left-1\/2|top-\[48%\])/

    for (const file of files) {
      const source = await readFile(file, 'utf8')
      if (v3DialogSlideHack.test(source)) {
        offenders.push(relative(SRC_DIR, file))
      }
    }

    expect(offenders).toEqual([])
  })

  it('не теряет data-[side=*]:slide-in-from-* из-за data-[state=open]:animate-in', async () => {
    const files = await collectVueFiles(SRC_DIR)
    const offenders: string[] = []
    const bareSideSlideIn =
      /(?<!data-\[state=open\]:)data-\[side=(?:top|bottom|left|right)\]:slide-in-from-/

    for (const file of files) {
      const source = await readFile(file, 'utf8')
      if (source.includes('data-[state=open]:animate-in') && bareSideSlideIn.test(source)) {
        offenders.push(relative(SRC_DIR, file))
      }
    }

    expect(offenders).toEqual([])
  })
})
