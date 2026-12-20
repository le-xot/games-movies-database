import process from 'node:process'
import {
  configureSync,
  getConsoleSink,
  getLogger,
  type LogLevel as LogTapeLevel,
  type Logger as LogTapeLogger,
} from '@logtape/logtape'
import { getPrettyFormatter } from '@logtape/pretty'
import { getActiveTraceContext } from '@backend/utils/tracing'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const LOGTAPE_LEVEL: Record<LogLevel, LogTapeLevel> = {
  debug: 'debug',
  info: 'info',
  warn: 'warning',
  error: 'error',
}

const PRETTY_ICONS = {
  trace: '🔍',
  debug: '🐛',
  info: '✨',
  warning: '⚠️',
  error: '❌',
  fatal: '💀',
} as const

let configured = false

/**
 * `@types/node` types `WriteStream.isTTY` as `true`, whereas at runtime it is
 * `undefined` in containers/pipes; widening the parameter keeps strict checks
 * accurate without disabling ANSI-free non-TTY output.
 */
function isTtyStream(stream: { isTTY?: boolean }): boolean {
  return stream.isTTY === true
}

function formatError(error: Error, seen: Set<unknown>): string {
  if (seen.has(error)) return '[Circular Error]'
  seen.add(error)

  const parts = [error.stack?.trim() || `${error.name}: ${error.message}`]

  if (error instanceof AggregateError && error.errors.length > 0) {
    const nested = error.errors.map((inner) => formatParam(inner, seen)).join('; ')
    parts.push(`[errors: ${nested}]`)
  }

  if (error.cause !== undefined) {
    parts.push(`[cause: ${formatParam(error.cause, seen)}]`)
  }

  return parts.join(' ')
}

function formatParam(param: unknown, seen = new Set<unknown>()): string {
  if (param instanceof Error) {
    return formatError(param, seen)
  }
  if (typeof param === 'string') return param
  if (param instanceof RegExp || param instanceof Map || param instanceof Set) {
    return Bun.inspect(param)
  }
  if (typeof param === 'object' && param !== null) {
    try {
      return JSON.stringify(param) ?? Bun.inspect(param)
    } catch {
      return Bun.inspect(param)
    }
  }
  return String(param)
}

function formatMessage(message: unknown, params: unknown[]): string {
  const head = typeof message === 'string' ? message : formatParam(message)
  const base =
    params.length === 0 ? head : `${head} ${params.map((param) => formatParam(param)).join(' ')}`
  const trace = getActiveTraceContext()
  return trace ? `${base} [trace_id=${trace.traceId}]` : base
}

/**
 * Configures LogTape once at startup (`main.ts` from `env.LOG_LEVEL`).
 * Defaults to `info` on first use when not explicitly configured (e.g. in tests).
 */
export function configureLogger(level: LogLevel): void {
  configured = true

  configureSync({
    reset: true,
    sinks: {
      console: getConsoleSink({
        formatter: getPrettyFormatter({
          timestamp: 'none',
          colors: isTtyStream(process.stdout) && isTtyStream(process.stderr),
          wordWrap: false,
          value: 'bare',
          categoryWidth: 24,
          categoryTruncate: false,
          icons: PRETTY_ICONS,
        }),
      }),
    },
    loggers: [
      { category: ['logtape', 'meta'], lowestLevel: 'warning', sinks: ['console'] },
      { category: ['gmd'], lowestLevel: LOGTAPE_LEVEL[level], sinks: ['console'] },
    ],
  })
}

function ensureConfigured(): void {
  if (!configured) {
    configureLogger('info')
  }
}

/**
 * Application logger backed by `@logtape/logtape` + `@logtape/pretty`.
 */
export class Logger {
  private readonly logtape: LogTapeLogger

  constructor(context?: string) {
    this.logtape = getLogger(context ? ['gmd', context] : ['gmd'])
  }

  log(message: unknown, ...params: unknown[]): void {
    ensureConfigured()
    this.logtape.info('{message}', () => ({ message: formatMessage(message, params) }))
  }

  debug(message: unknown, ...params: unknown[]): void {
    ensureConfigured()
    this.logtape.debug('{message}', () => ({ message: formatMessage(message, params) }))
  }

  warn(message: unknown, ...params: unknown[]): void {
    ensureConfigured()
    this.logtape.warn('{message}', () => ({ message: formatMessage(message, params) }))
  }

  error(message: unknown, ...params: unknown[]): void {
    ensureConfigured()
    this.logtape.error('{message}', () => ({ message: formatMessage(message, params) }))
  }
}
