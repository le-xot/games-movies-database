#!/usr/bin/env bun
/**
 * Вотчер `Client.txt` Path of Exile 2 для Linux (Steam / Proton).
 *
 * Парсит RU и EN строки лога (`Generating level ...`, входы в локации, апы уровня,
 * смерти) и отправляет события на `POST <API_URL>/api/poe2/ingest`.
 *
 * Использование:
 *   POE2_INGEST_KEY=<ключ> bun scripts/poe2-watcher.ts
 *   POE2_INGEST_KEY=<ключ> POE2_API_URL=https://le-xot.dev bun scripts/poe2-watcher.ts
 *   bun scripts/poe2-watcher.ts --file /path/to/Client.txt --dry-run
 *   POE2_INGEST_KEY=<ключ> bun scripts/poe2-watcher.ts --backfill --since 2026-12-11T19:00:00Z
 */

import { existsSync } from 'node:fs'
import { open, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import {
  createPoe2LogParserState,
  parsePoe2LogLine,
  type Poe2ParsedEvent,
} from '../contract/src/poe2-log-parser'

const POE2_RELATIVE_LOG = join('steamapps', 'common', 'Path of Exile 2', 'logs', 'Client.txt')
const DEFAULT_ENV_FILE = join(homedir(), 'Documents', 'toolbox', 'private', 'poe2-watcher.env')
const STEAM_ROOT_CANDIDATES = [
  join(homedir(), '.local', 'share', 'Steam'),
  join(homedir(), '.steam', 'steam'),
  join(homedir(), '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
]

const POLL_INTERVAL_MS = 1000
const DISCOVERY_INTERVAL_MS = 5000
const FLUSH_DEBOUNCE_MS = 400
const MAX_BATCH_SIZE = 50

interface CliOptions {
  filePath: string | null
  apiUrl: string
  apiKey: string
  dryRun: boolean
  backfill: boolean
  sinceMs: number | null
}

function parseCli(argv: string[]): CliOptions {
  let filePath = process.env.POE2_LOG_PATH?.trim() || null
  let apiUrl = (process.env.POE2_API_URL ?? 'https://le-xot.dev').trim().replace(/\/+$/, '')
  let apiKey = (process.env.POE2_INGEST_KEY ?? '').trim()
  let dryRun = false
  let backfill = false
  let sinceMs: number | null = null

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--file' && argv[i + 1]) {
      filePath = argv[++i] ?? null
    } else if (arg === '--url' && argv[i + 1]) {
      apiUrl = (argv[++i] ?? apiUrl).trim().replace(/\/+$/, '')
    } else if (arg === '--key' && argv[i + 1]) {
      apiKey = (argv[++i] ?? '').trim()
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--backfill') {
      backfill = true
    } else if (arg === '--since' && argv[i + 1]) {
      const parsed = Date.parse(argv[++i] ?? '')
      if (Number.isNaN(parsed)) {
        console.error('[poe2-watcher] Некорректная дата в --since (нужен ISO 8601)')
        process.exit(1)
      }
      sinceMs = parsed
      backfill = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Использование: POE2_INGEST_KEY=<ключ> bun scripts/poe2-watcher.ts [опции]',
          '',
          'Опции:',
          '  --file <путь>      Путь к Client.txt (иначе автопоиск по Steam-библиотекам)',
          '  --url <url>        Адрес сайта (по умолчанию https://le-xot.dev)',
          '  --key <ключ>       Ключ POE2_INGEST_KEY (или через переменную окружения)',
          '  --backfill         Прочитать весь файл с начала, а не с конца',
          '  --since <ISO>      Прочитать события начиная с указанной даты (включает --backfill)',
          '  --dry-run          Не отправлять на сервер, только печатать события в консоль',
        ].join('\n'),
      )
      process.exit(0)
    }
  }

  return { filePath, apiUrl, apiKey, dryRun, backfill, sinceMs }
}

/** Вытаскивает пути дополнительных Steam-библиотек из `libraryfolders.vdf`. */
async function readSteamLibraryPaths(steamRoot: string): Promise<string[]> {
  const vdfPath = join(steamRoot, 'steamapps', 'libraryfolders.vdf')
  const paths = new Set<string>([steamRoot])

  try {
    const content = await readFile(vdfPath, 'utf8')
    for (const match of content.matchAll(/"path"\s+"([^"]+)"/g)) {
      const raw = match[1]?.replaceAll('\\\\', '\\')
      if (raw) paths.add(raw)
    }
  } catch {
    // VDF может отсутствовать, если Steam установлен в другом месте.
  }

  return [...paths]
}

async function discoverClientLog(): Promise<string | null> {
  const seenLibraries = new Set<string>()

  for (const steamRoot of STEAM_ROOT_CANDIDATES) {
    if (!existsSync(steamRoot)) continue
    const libraries = await readSteamLibraryPaths(steamRoot)

    for (const library of libraries) {
      if (seenLibraries.has(library)) continue
      seenLibraries.add(library)

      const candidate = join(library, POE2_RELATIVE_LOG)
      if (existsSync(candidate)) return candidate
    }
  }

  return null
}

async function waitForLogPath(explicitPath: string | null): Promise<string> {
  let announcedWait = false

  for (;;) {
    if (explicitPath) {
      if (existsSync(explicitPath)) return explicitPath
    } else {
      const found = await discoverClientLog()
      if (found) return found
    }

    if (!announcedWait) {
      console.log(
        explicitPath
          ? `[poe2-watcher] Жду файл ${explicitPath}…`
          : '[poe2-watcher] Client.txt пока не найден в Steam-библиотеках — жду установки/запуска PoE 2…',
      )
      announcedWait = true
    }

    await Bun.sleep(DISCOVERY_INTERVAL_MS)
  }
}

async function readChunk(filePath: string, offset: number, length: number): Promise<string> {
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, offset)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

async function sendBatch(
  apiUrl: string,
  apiKey: string,
  events: Poe2ParsedEvent[],
): Promise<{ received: number; inserted: number }> {
  const response = await fetch(`${apiUrl}/api/poe2/ingest`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ events }),
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`HTTP ${response.status}: ${body.slice(0, 200)}`)
  }

  return (await response.json()) as { received: number; inserted: number }
}

async function loadFallbackEnv(): Promise<void> {
  if (process.env.POE2_INGEST_KEY) return
  if (!existsSync(DEFAULT_ENV_FILE)) return

  try {
    const content = await readFile(DEFAULT_ENV_FILE, 'utf8')
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq === -1) continue
      const key = line.slice(0, eq).trim()
      const value = line
        .slice(eq + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
      if (key && process.env[key] === undefined) {
        process.env[key] = value
      }
    }
  } catch {
    // Файл секретов может отсутствовать или быть недоступен.
  }
}

async function main() {
  await loadFallbackEnv()
  const options = parseCli(process.argv.slice(2))

  if (!options.dryRun && !options.apiKey) {
    console.error(
      '[poe2-watcher] Не задан POE2_INGEST_KEY. Передайте переменную окружения, --key или --dry-run.',
    )
    process.exit(1)
  }

  const logPath = await waitForLogPath(options.filePath)
  console.log(`[poe2-watcher] Слежу за ${logPath}`)
  console.log(
    options.dryRun
      ? '[poe2-watcher] Режим --dry-run (без отправки на сервер)'
      : `[poe2-watcher] Отправка в ${options.apiUrl}/api/poe2/ingest`,
  )

  const parserState = createPoe2LogParserState()
  const queue: Poe2ParsedEvent[] = []
  let remainder = ''
  let offset = 0
  let retryDelayMs = 2000
  let flushing = false
  let flushTimer: ReturnType<typeof setTimeout> | null = null

  if (!options.backfill) {
    const info = await stat(logPath)
    offset = info.size
    console.log(`[poe2-watcher] Читаю новые строки с конца файла (offset=${offset})`)
  } else {
    console.log('[poe2-watcher] Режим --backfill: читаю файл с начала')
  }

  const flush = async () => {
    if (flushing || queue.length === 0) return
    flushing = true

    try {
      while (queue.length > 0) {
        const batch = queue.slice(0, MAX_BATCH_SIZE)

        if (options.dryRun) {
          for (const event of batch) {
            console.log('[dry-run]', JSON.stringify(event))
          }
          queue.splice(0, batch.length)
          continue
        }

        const result = await sendBatch(options.apiUrl, options.apiKey, batch)
        queue.splice(0, batch.length)
        retryDelayMs = 2000
        console.log(`[poe2-watcher] Отправлено ${result.received}, новых в БД: ${result.inserted}`)
      }
    } catch (error) {
      console.error(
        `[poe2-watcher] Ошибка отправки (повтор через ${Math.round(retryDelayMs / 1000)}с): ${String(error)}`,
      )
      setTimeout(() => {
        void flush()
      }, retryDelayMs)
      retryDelayMs = Math.min(retryDelayMs * 2, 30_000)
    } finally {
      flushing = false
    }
  }

  const scheduleFlush = () => {
    if (flushTimer) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      void flush()
    }, FLUSH_DEBOUNCE_MS)
  }

  const processText = (chunk: string) => {
    const combined = remainder + chunk
    const lines = combined.split(/\r?\n/)
    remainder = lines.pop() ?? ''

    for (const line of lines) {
      const event = parsePoe2LogLine(line, parserState)
      if (!event) continue
      if (options.sinceMs !== null && Date.parse(event.occurredAt) < options.sinceMs) continue
      queue.push(event)
    }

    if (queue.length > 0) {
      scheduleFlush()
    }
  }

  const poll = async () => {
    try {
      const info = await stat(logPath)
      if (info.size < offset) {
        // Лог был очищен или пересоздан.
        offset = 0
        remainder = ''
      }
      if (info.size === offset) return

      const delta = info.size - offset
      const text = await readChunk(logPath, offset, delta)
      offset = info.size
      processText(text)
    } catch {
      // Файл может быть временно недоступен при обновлении игры.
    }
  }

  await poll()
  const timer = setInterval(() => {
    void poll()
  }, POLL_INTERVAL_MS)

  const shutdown = async () => {
    clearInterval(timer)
    if (flushTimer) clearTimeout(flushTimer)
    await flush()
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

void main()
