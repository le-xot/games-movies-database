import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib'
import { isCompressiblePath } from './compression'

/** Файлы меньше этого порога почти не выигрывают от сжатия и часто становятся длиннее. */
const MIN_COMPRESS_BYTES = 256

export interface PrecompressSummary {
  filesProcessed: number
  rawBytes: number
  brFiles: number
  brBytes: number
  gzFiles: number
  gzBytes: number
}

/**
 * Рекурсивно создаёт рядом со статическими файлами `.br` (Brotli quality 11) и `.gz` (level 9).
 * Сжатый вариант записывается только если он строго меньше оригинала.
 */
export async function precompressDirectory(rootDir: string): Promise<PrecompressSummary> {
  const summary: PrecompressSummary = {
    filesProcessed: 0,
    rawBytes: 0,
    brFiles: 0,
    brBytes: 0,
    gzFiles: 0,
    gzBytes: 0,
  }

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
        continue
      }
      if (!entry.isFile() || !isCompressiblePath(fullPath)) continue

      const raw = new Uint8Array(await Bun.file(fullPath).arrayBuffer())
      if (raw.byteLength < MIN_COMPRESS_BYTES) continue

      summary.filesProcessed += 1
      summary.rawBytes += raw.byteLength

      const br = brotliCompressSync(raw, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
          [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        },
      })
      if (br.byteLength < raw.byteLength) {
        await Bun.write(`${fullPath}.br`, br)
        summary.brFiles += 1
        summary.brBytes += br.byteLength
      }

      const gz = Bun.gzipSync(raw, { level: 9 })
      if (gz.byteLength < raw.byteLength) {
        await Bun.write(`${fullPath}.gz`, gz)
        summary.gzFiles += 1
        summary.gzBytes += gz.byteLength
      }
    }
  }

  await walk(rootDir)
  return summary
}

if (import.meta.main) {
  const targetDir = resolve(process.argv[2] ?? 'dist')
  const summary = await precompressDirectory(targetDir)

  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`
  console.log(
    `[precompress] ${summary.filesProcessed} files (${kb(summary.rawBytes)}): br=${summary.brFiles} (${kb(summary.brBytes)}), gz=${summary.gzFiles} (${kb(summary.gzBytes)})`,
  )
}
