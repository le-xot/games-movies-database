import { describe, expect, it, spyOn } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import {
  BadGatewayError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'

/** Порт погоды — самый дешёвый способ бросить ошибку из реального роута. */
function gatewayThrowing(error: unknown) {
  return createTestGateway({
    weather: {
      getWeatherData: async () => {
        throw error
      },
    },
  })
}

async function requestWeather(error: unknown): Promise<{ status: number; body: unknown }> {
  const response = await gatewayThrowing(error).handle(new Request('http://localhost/weather'))

  return { status: response.status, body: await response.json() }
}

/**
 * Ловушка на конверт: каждый подкласс `HttpError` превращается в `ApiErrorDto`
 * со своим статусом, generic `Error` — в 500 без утечки текста.
 */
const MAPPED_ERRORS = [
  [new BadRequestError('bad input'), 400, 'Bad Request'],
  [new UnauthorizedError('who are you'), 401, 'Unauthorized'],
  [new ForbiddenError('not allowed'), 403, 'Forbidden'],
  [new NotFoundError('missing'), 404, 'Not Found'],
  [new ConflictError('already linked'), 409, 'Conflict'],
  [new TooManyRequestsError('slow down'), 429, 'Too Many Requests'],
  [new BadGatewayError('upstream failed'), 502, 'Bad Gateway'],
  [new ServiceUnavailableError('maintenance'), 503, 'Service Unavailable'],
] as const

describe('gateway onError envelope', () => {
  for (const [error, status, errorText] of MAPPED_ERRORS) {
    it(`maps ${error.constructor.name} to ${status}`, async () => {
      const { status: actualStatus, body } = await requestWeather(error)

      expect(actualStatus).toBe(status)
      expect(body).toEqual({ statusCode: status, message: error.message, error: errorText })
    })
  }

  it('keeps retry-after header on 429', async () => {
    const response = await gatewayThrowing(
      new TooManyRequestsError('slow down', { 'retry-after': '5' }),
    ).handle(new Request('http://localhost/weather'))

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('5')
  })

  it('turns an unknown error into 500 without leaking details', async () => {
    const errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
    try {
      const { status, body } = await requestWeather(new Error('secret database detail'))

      expect(status).toBe(500)
      expect(body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
        error: 'Internal Server Error',
      })
      expect(JSON.stringify(body)).not.toContain('secret')
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy.mock.calls[0]?.[0]).toBe('unhandled error on GET /weather')
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('logs 5xx HttpError with request context, skips 4xx and readiness probe 503', async () => {
    const errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
    try {
      await requestWeather(new BadRequestError('bad input'))
      expect(errorSpy).not.toHaveBeenCalled()

      await requestWeather(new BadGatewayError('upstream failed'))
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy.mock.calls[0]?.[0]).toBe('GET /weather -> 502: upstream failed')

      errorSpy.mockClear()
      const readyResponse = await createTestGateway({
        health: { isReady: async () => false },
      }).handle(new Request('http://localhost/health/ready'))
      expect(readyResponse.status).toBe(503)
      expect(errorSpy).not.toHaveBeenCalled()

      errorSpy.mockClear()
      const weatherResponse = await createTestGateway({
        weather: { getWeatherData: async () => null },
      }).handle(new Request('http://localhost/weather'))
      expect(weatherResponse.status).toBe(503)
      expect(errorSpy).not.toHaveBeenCalled()
    } finally {
      errorSpy.mockRestore()
    }
  })
})
