export interface FetchOptions {
  method?: string | undefined
  headers?: Record<string, string> | undefined
  body?: BodyInit | null | undefined
  redirect?: RequestRedirect | undefined
  timeoutMs?: number | undefined
  fetchImpl?: typeof fetch | undefined
}

export class HttpRequestError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly bodyText: string,
    readonly isNetworkError: boolean,
    readonly isInvalidJson: boolean,
  ) {
    super(message)
    this.name = 'HttpRequestError'
  }

  get isHttpError(): boolean {
    return this.status !== null && !this.isNetworkError && !this.isInvalidJson
  }
}

export class Singleflight<K = string, V = unknown> {
  private readonly inFlight = new Map<K, Promise<V>>()

  run(key: K, fn: () => Promise<V>): Promise<V> {
    const existing = this.inFlight.get(key)
    if (existing) return existing

    const promise = Promise.resolve()
      .then(fn)
      .finally(() => {
        this.inFlight.delete(key)
      })
    this.inFlight.set(key, promise)
    return promise
  }
}

function buildRequestInit(options: FetchOptions): RequestInit {
  const init: RequestInit = {
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  }
  if (options.method !== undefined) init.method = options.method
  if (options.headers !== undefined) init.headers = options.headers
  if (options.body !== undefined) init.body = options.body
  if (options.redirect !== undefined) init.redirect = options.redirect
  return init
}

async function performFetch(url: string | URL, options: FetchOptions): Promise<Response> {
  // Resolve globalThis.fetch at call time so tests can stub fetch after service construction.
  const fetcher = options.fetchImpl ?? globalThis.fetch
  const urlString = typeof url === 'string' ? url : url.toString()

  let response: Response
  try {
    response = await fetcher(urlString, buildRequestInit(options))
  } catch (error) {
    throw new HttpRequestError(
      error instanceof Error ? error.message : String(error),
      null,
      '',
      true,
      false,
    )
  }

  if (!response.ok) {
    const status = typeof response.status === 'number' ? response.status : 500
    const bodyText =
      typeof response.text === 'function'
        ? (await response.text().catch(() => '')).slice(0, 300)
        : ''
    throw new HttpRequestError(
      `HTTP request failed with status ${status}`,
      status,
      bodyText,
      false,
      false,
    )
  }

  return response
}

export async function fetchJson<T = unknown>(
  url: string | URL,
  options: FetchOptions = {},
): Promise<T> {
  const response = await performFetch(url, options)
  const status = typeof response.status === 'number' ? response.status : 200
  try {
    return (await response.json()) as T
  } catch (error) {
    const isInvalidJson = error instanceof SyntaxError
    throw new HttpRequestError(
      error instanceof Error ? error.message : 'Invalid JSON response',
      status,
      '',
      !isInvalidJson,
      isInvalidJson,
    )
  }
}

export async function fetchText(url: string | URL, options: FetchOptions = {}): Promise<string> {
  const response = await performFetch(url, options)
  const status = typeof response.status === 'number' ? response.status : 200
  try {
    return await response.text()
  } catch (error) {
    throw new HttpRequestError(
      error instanceof Error ? error.message : String(error),
      status,
      '',
      true,
      false,
    )
  }
}
