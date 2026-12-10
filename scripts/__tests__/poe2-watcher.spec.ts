import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Poe2EventType } from '../../contract/src/enums'
import { HttpStatusError, createPoe2Watcher, isNonRetriableError, parseCli } from '../poe2-watcher'
import type { Poe2ParsedEvent } from '../../contract/src/poe2-log-parser'

const utcParser = {
  parseLocalTimestamp: (y: number, m: number, d: number, h: number, min: number, s: number) =>
    new Date(Date.UTC(y, m - 1, d, h, min, s)),
}

let tempDirs: string[] = []

async function makeTempLog(content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'poe2-watcher-test-'))
  tempDirs.push(dir)
  const filePath = join(dir, 'Client.txt')
  await writeFile(filePath, content, 'utf8')
  return filePath
}

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })))
  tempDirs = []
})

describe('poe2-watcher', () => {
  it('decodes multi-byte UTF-8 Cyrillic cleanly across arbitrary chunk boundaries', async () => {
    const logPath = await makeTempLog(
      [
        '2026/12/11 19:01:00 1000 cff [INFO Client 1] Generating level 1 area "G1_1" with seed 42',
        '2026/12/11 19:01:02 1002 cff [INFO Client 1] : Вы вошли в область Берег реки.',
        '2026/12/11 19:04:00 2000 cff [INFO Client 1] : Лексот (Дуэлянт) теперь 2 уровня.',
        '',
      ].join('\n'),
    )

    const sent: Poe2ParsedEvent[] = []
    const watcher = createPoe2Watcher({
      logPath,
      initialOffset: 0,
      sinceMs: null,
      characterName: null,
      dryRun: false,
      chunkSize: 7, // гарантированно режет кириллицу посередине байтов
      flushDebounceMs: 10,
      parserOptions: utcParser,
      send: async (batch) => {
        sent.push(...batch)
        return { received: batch.length, inserted: batch.length }
      },
      log: () => {},
      logError: () => {},
    })

    await watcher.poll()
    await watcher.flush()

    expect(sent).toHaveLength(2)
    expect(sent[0]?.zoneName).toBe('Берег реки')
    expect(sent[0]?.zoneName).not.toContain('\uFFFD')
    expect(sent[1]?.characterName).toBe('Лексот')
    expect(sent[1]?.characterClass).toBe('Дуэлянт')
  })

  it('guards concurrent poll() calls and recovers cleanly on log truncation', async () => {
    const line1 = '2026/12/11 19:01:02 1002 cff [INFO Client 1] : You have entered The Riverbank.\n'
    const logPath = await makeTempLog(line1)

    const sent: Poe2ParsedEvent[] = []
    const watcher = createPoe2Watcher({
      logPath,
      initialOffset: 0,
      sinceMs: null,
      characterName: null,
      dryRun: false,
      flushDebounceMs: 1000,
      parserOptions: utcParser,
      send: async (batch) => {
        sent.push(...batch)
        return { received: batch.length, inserted: batch.length }
      },
      log: () => {},
      logError: () => {},
    })

    await Promise.all([watcher.poll(), watcher.poll(), watcher.poll()])
    await watcher.flush()
    expect(sent).toHaveLength(1)

    // Усечение/пересоздание файла (размер меньше текущего offset)
    const shortLine = '2026/12/11 19:05:00 1005 cff [INFO Client 1] : Lexot погиб.\n'
    await writeFile(logPath, shortLine, 'utf8')
    await watcher.poll()
    await watcher.flush()

    expect(sent).toHaveLength(2)
    expect(sent[1]?.type).toBe(Poe2EventType.DEATH)
  })

  it('drops non-retriable 4xx batches while keeping 5xx/429 in queue', async () => {
    expect(isNonRetriableError(new HttpStatusError(400, 'bad'))).toBe(true)
    expect(isNonRetriableError(new HttpStatusError(408, 'timeout'))).toBe(false)
    expect(isNonRetriableError(new HttpStatusError(425, 'too early'))).toBe(false)
    expect(isNonRetriableError(new HttpStatusError(429, 'rate limit'))).toBe(false)
    expect(isNonRetriableError(new HttpStatusError(503, 'down'))).toBe(false)

    const logPath = await makeTempLog(
      [
        '2026/12/11 19:01:00 1 cff [INFO Client 1] : You have entered Zone A.',
        '2026/12/11 19:02:00 2 cff [INFO Client 1] : You have entered Zone B.',
        '',
      ].join('\n'),
    )

    let attempt = 0
    const delivered: string[] = []
    const watcher = createPoe2Watcher({
      logPath,
      initialOffset: 0,
      sinceMs: null,
      characterName: null,
      dryRun: false,
      maxBatchSize: 1,
      flushDebounceMs: 5000,
      parserOptions: utcParser,
      send: async (batch) => {
        attempt += 1
        if (attempt === 1) throw new HttpStatusError(400, 'validation error')
        delivered.push(batch[0]?.zoneName ?? '')
        return { received: batch.length, inserted: batch.length }
      },
      log: () => {},
      logError: () => {},
    })

    await watcher.poll()
    await watcher.flush()

    expect(delivered).toEqual(['Zone B'])
    expect(watcher.getQueueLength()).toBe(0)
  })

  it('awaits in-flight flush during shutdown without dropping the batch', async () => {
    const logPath = await makeTempLog(
      '2026/12/11 19:01:00 1 cff [INFO Client 1] : You have entered Augury.\n',
    )

    let completed = false
    let releaseSend!: () => void
    const sendStarted = new Promise<void>((resolve) => {
      releaseSend = resolve
    })

    let resolveHttp!: () => void
    const watcher = createPoe2Watcher({
      logPath,
      initialOffset: 0,
      sinceMs: null,
      characterName: null,
      dryRun: false,
      flushDebounceMs: 5000,
      parserOptions: utcParser,
      send: async (batch) => {
        releaseSend()
        await new Promise<void>((resolve) => {
          resolveHttp = resolve
        })
        completed = true
        return { received: batch.length, inserted: batch.length }
      },
      log: () => {},
      logError: () => {},
    })

    await watcher.poll()
    const inflight = watcher.flush()
    await sendStarted

    const shutdownPromise = watcher.shutdown()
    expect(completed).toBe(false)

    resolveHttp()
    await Promise.all([inflight, shutdownPromise])
    expect(completed).toBe(true)
    expect(watcher.getQueueLength()).toBe(0)
  })

  it('filters foreign character deaths/level-ups when --character is set', async () => {
    const cli = parseCli(['--character', 'Lexot', '--dry-run'], {})
    expect(cli.characterName).toBe('Lexot')

    const logPath = await makeTempLog(
      [
        '2026/12/11 19:00:00 0 cff [INFO Client 1] : Lexot (Duelist) is now level 15.',
        '2026/12/11 19:00:30 1 cff [INFO Client 1] : PartyCarry (Monk) is now level 90.',
        '2026/12/11 19:01:00 2 cff [INFO Client 1] : You have entered Augury.',
        '2026/12/11 19:02:00 3 cff [INFO Client 1] : RandomTrader has been slain.',
        '2026/12/11 19:03:00 4 cff [INFO Client 1] : Lexot has been slain.',
        '',
      ].join('\n'),
    )

    const sent: Poe2ParsedEvent[] = []
    const watcher = createPoe2Watcher({
      logPath,
      initialOffset: 0,
      sinceMs: null,
      characterName: 'lexot',
      dryRun: false,
      flushDebounceMs: 5000,
      parserOptions: utcParser,
      send: async (batch) => {
        sent.push(...batch)
        return { received: batch.length, inserted: batch.length }
      },
      log: () => {},
      logError: () => {},
    })

    await watcher.poll()
    await watcher.flush()

    expect(sent.map((e) => `${e.type}:${e.characterName ?? e.zoneName}:${e.level ?? ''}`)).toEqual([
      `${Poe2EventType.LEVEL_UP}:Lexot:15`,
      `${Poe2EventType.ZONE_ENTER}:Augury:15`,
      `${Poe2EventType.DEATH}:Lexot:15`,
    ])
  })
})
