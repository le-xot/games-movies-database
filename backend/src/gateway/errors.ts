import { t } from 'elysia'

/**
 * Стандартный конверт ошибки (`ApiErrorDto`), на который завязан фронт через `parseApiError`.
 * Сами ошибки — `HttpError`-подклассы из `utils/errors.ts`.
 */
export const ApiErrorModel = t.Object({
  statusCode: t.Number(),
  message: t.Union([t.String(), t.Array(t.String())]),
  error: t.Optional(t.String()),
})

const BASE_ERRORS = {
  400: ApiErrorModel,
  404: ApiErrorModel,
  409: ApiErrorModel,
  429: ApiErrorModel,
  500: ApiErrorModel,
} as const

export type BaseErrorResponses = typeof BASE_ERRORS
export type ProtectedErrorResponses = BaseErrorResponses & {
  401: typeof ApiErrorModel
  403: typeof ApiErrorModel
}

export function standardErrors(): ProtectedErrorResponses {
  return { ...BASE_ERRORS, 401: ApiErrorModel, 403: ApiErrorModel }
}

export function publicErrors(): BaseErrorResponses {
  return BASE_ERRORS
}

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  411: 'Length Required',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
}

export function errorBody(statusCode: number, message: string) {
  return {
    statusCode,
    message,
    error: STATUS_TEXT[statusCode] ?? 'Error',
  }
}
