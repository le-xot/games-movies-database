import { afterEach, describe, expect, it, spyOn } from 'bun:test'
import { Logger, configureLogger } from '@backend/utils/logger'

function capture(level: 'debug' | 'info' | 'warn' | 'error') {
  return spyOn(console, level).mockImplementation(() => {})
}

function renderedOutput(spy: ReturnType<typeof capture>): string {
  return spy.mock.calls.map((args) => args.map(String).join(' ')).join('\n')
}

afterEach(() => configureLogger('info'))

describe('Logger', () => {
  it('formats info messages with emoji icon, level, and category', () => {
    const info = capture('info')

    new Logger('Weather').log('fetched')

    const line = renderedOutput(info)
    expect(line).toContain('✨')
    expect(line).toContain('info')
    expect(line).toContain('gmd·Weather')
    expect(line).toContain('fetched')
    info.mockRestore()
  })

  it('routes warn and error to their level-specific console methods with icons', () => {
    const error = capture('error')
    const warn = capture('warn')

    new Logger('X').error('boom')
    new Logger('X').warn('hmm')

    expect(renderedOutput(error)).toContain('❌')
    expect(renderedOutput(error)).toContain('boom')
    expect(renderedOutput(warn)).toContain('⚠️')
    expect(renderedOutput(warn)).toContain('hmm')
    error.mockRestore()
    warn.mockRestore()
  })

  it('logs debug messages when debug level is enabled', () => {
    configureLogger('debug')
    const debug = capture('debug')

    new Logger('S3').debug('uploaded')

    const line = renderedOutput(debug)
    expect(line).toContain('🐛')
    expect(line).toContain('gmd·S3')
    expect(line).toContain('uploaded')
    debug.mockRestore()
  })

  it('filters out messages below the configured level', () => {
    configureLogger('warn')
    const debug = capture('debug')
    const info = capture('info')
    const warn = capture('warn')

    new Logger('X').debug('hidden')
    new Logger('X').log('hidden')
    new Logger('X').warn('shown')

    expect(debug).not.toHaveBeenCalled()
    expect(info).not.toHaveBeenCalled()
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

  it('formats objects, extra error params, and preserves literal braces', () => {
    const info = capture('info')
    const error = capture('error')

    new Logger().log({ a: 1 })
    new Logger('Api').error('failed on {raw}', new Error('timeout'))

    expect(renderedOutput(info)).toContain('{"a":1}')
    expect(renderedOutput(error)).toContain('failed on {raw} Error: timeout')
    info.mockRestore()
    error.mockRestore()
  })
})
