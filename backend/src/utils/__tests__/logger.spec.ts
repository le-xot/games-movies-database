import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { Logger, configureLogger } from '@backend/utils/logger'

function capture(level: 'debug' | 'info' | 'warn' | 'error') {
  return spyOn(console, level).mockImplementation(() => {})
}

function renderedOutput(spy: ReturnType<typeof capture>): string {
  return spy.mock.calls.map((args) => args.map(String).join(' ')).join('\n')
}

afterEach(() => configureLogger('info'))

describe('Logger', () => {
  it('formats non-TTY info messages cleanly without ANSI codes or surrounding quotes', () => {
    const info = capture('info')

    new Logger('Weather').log('fetched')

    const line = renderedOutput(info)
    expect(line).toBe('✨ info    gmd·Weather              fetched')
    expect(line).not.toContain('\x1b[')
    info.mockRestore()
  })

  it('routes warn and error to their level-specific console methods with icons', () => {
    const error = capture('error')
    const warn = capture('warn')

    new Logger('X').error('boom')
    new Logger('X').warn('hmm')

    expect(renderedOutput(error)).toBe('❌ error   gmd·X                    boom')
    expect(renderedOutput(warn)).toBe('⚠️ warning gmd·X                    hmm')
    error.mockRestore()
    warn.mockRestore()
  })

  it('logs debug messages when debug level is enabled, including pre-constructed loggers', () => {
    const moduleLevelLogger = new Logger('S3')
    configureLogger('debug')
    const debug = capture('debug')

    moduleLevelLogger.debug('uploaded')

    expect(renderedOutput(debug)).toBe('🐛 debug   gmd·S3                   uploaded')
    debug.mockRestore()
  })

  it('filters out messages below the configured level and skips formatting lazily', () => {
    configureLogger('warn')
    const debug = capture('debug')
    const info = capture('info')
    const warn = capture('warn')
    const toJSON = mock(() => ({ expensive: true }))

    new Logger('X').debug('hidden', { toJSON })
    new Logger('X').log('hidden', { toJSON })
    new Logger('X').warn('shown')

    expect(debug).not.toHaveBeenCalled()
    expect(info).not.toHaveBeenCalled()
    expect(toJSON).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    debug.mockRestore()
    info.mockRestore()
    warn.mockRestore()
  })

  it('hides debug by default', () => {
    configureLogger('info')
    const debug = capture('debug')

    new Logger('X').debug('hidden')

    expect(debug).not.toHaveBeenCalled()
    debug.mockRestore()
  })

  it('sanitizes newlines and ANSI escape sequences onto a single log line', () => {
    const warn = capture('warn')

    new Logger('Upstream').warn('bad body:\n\x1b[31mred\x1b[0m')

    const line = renderedOutput(warn)
    expect(line).not.toContain('\n')
    expect(line).not.toContain('\x1b[')
    expect(line).toContain('bad body:\\n\\x1b[31mred\\x1b[0m')
    warn.mockRestore()
  })

  it('preserves Error stack, cause chain, and AggregateError details', () => {
    const error = capture('error')
    const rootCause = new Error('ECONNREFUSED')
    const wrapped = new Error('Failed query: select 1', { cause: rootCause })
    const aggregate = new AggregateError([new Error('v4 failed'), new Error('v6 failed')], '')

    new Logger('Db').error('query failed', wrapped)
    new Logger('Net').error('connect failed', aggregate)

    const output = renderedOutput(error)
    expect(output).toContain('Error: Failed query: select 1')
    expect(output).toContain('logger.spec.ts')
    expect(output).toContain('[cause: Error: ECONNREFUSED')
    expect(output).toContain('[errors: Error: v4 failed')
    expect(output).toContain('Error: v6 failed')
    error.mockRestore()
  })

  it('handles circular objects, toJSON->undefined, null/undefined, and literal braces', () => {
    const info = capture('info')
    const circular: Record<string, unknown> = { ok: true }
    circular.self = circular

    new Logger().log({ a: 1 })
    new Logger('Api').log('raw {braces}', null, undefined, { toJSON: () => undefined }, circular)

    const output = renderedOutput(info)
    expect(output).toContain('✨ info    gmd                      {"a":1}')
    expect(output).toContain('raw {braces} null undefined')
    expect(output).toContain('toJSON')
    expect(output).toContain('[Circular]')
    info.mockRestore()
  })
})
