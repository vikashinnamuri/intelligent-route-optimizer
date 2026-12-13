import type {Provider, Trace} from '../types'

export type Connection = 'Connected' | 'Invalid credentials' | 'API permission unavailable' | 'Quota exceeded' | 'CORS or network failure' | 'Not configured'
export class ApiError extends Error {
  constructor(public status: Connection | 'Request rejected', public code?: number) { super(status); this.name = 'ApiError' }
}
export function classify(code: number, body: unknown): ApiError {
  const content = JSON.stringify(body ?? '').toLowerCase()
  if (code === 429 || /resource_exhausted|quota/.test(content)) return new ApiError('Quota exceeded', code)
  if (code === 401 || /api_key_invalid|invalid api key|invalid key|key is invalid/.test(content)) return new ApiError('Invalid credentials', code)
  if (code === 403 || /service_disabled|permission_denied/.test(content)) return new ApiError('API permission unavailable', code)
  return new ApiError('Request rejected', code)
}
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal.throwIfAborted()
  const abort = () => { clearTimeout(timer); reject(signal.reason) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
  signal.addEventListener('abort', abort, {once: true})
})

export class ApiClient {
  budget = 160
  counts: Record<Provider, number> = {'TomTom': 0, 'Google Routes': 0, 'OpenWeather': 0}
  traces: Trace[] = []
  private cache = new Map<string, {until: number; value: unknown}>()
  private received = new WeakMap<object, number>()
  private pending = new Map<string, Promise<unknown>>()
  private active = 0
  private queue: (() => void)[] = []
  constructor(private update: () => void = () => {}, private transport: typeof fetch = fetch.bind(globalThis)) {}
  get used() { return Object.values(this.counts).reduce((a, b) => a + b, 0) }
  clearCache() { this.cache.clear() }
  timestamp(response: object) { return this.received.get(response) }
  get<T>(provider: Provider, operation: string, identity: string, url: URL, signal: AbortSignal, options?: RequestInit): Promise<T> {
    signal.throwIfAborted()
    const id = provider + ':' + operation + ':' + identity
    const cached = this.cache.get(id)
    if (cached && cached.until > Date.now()) return Promise.resolve(cached.value as T)
    const pending = this.pending.get(id)
    if (pending) return pending as Promise<T>
    const result = this.run(provider, operation, url, signal, options).then(value => {
      if (this.cache.size >= 400) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(id, {until: Date.now() + 180000, value})
      return value as T
    }).finally(() => this.pending.delete(id))
    this.pending.set(id, result)
    return result
  }
  private async run(provider: Provider, operation: string, url: URL, signal: AbortSignal, options?: RequestInit) {
    if (this.active >= 3) await new Promise<void>(resolve => this.queue.push(resolve))
    else this.active++
    try {
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted()
        if (this.used >= this.budget) {
          this.log(provider, operation, 'Quota exceeded', performance.now(), 'Session request budget reached')
          throw new ApiError('Quota exceeded')
        }
        this.counts[provider]++
        this.update()
        const start = performance.now()
        const controller = new AbortController()
        const abort = () => controller.abort()
        const timer = setTimeout(abort, 11000)
        signal.addEventListener('abort', abort, {once: true})
        let retryDelay = 300 * 2 ** attempt
        try {
          const response = await this.transport(url, {...options, signal: controller.signal, redirect: 'error'})
          const body: unknown = await response.json().catch(() => null)
          signal.throwIfAborted()
          if (!response.ok) {
            const retryAfter = response.headers.get('retry-after')
            if (retryAfter) {
              const seconds = Number(retryAfter)
              const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now()
              if (Number.isFinite(delay)) retryDelay = Math.max(retryDelay, delay)
            }
            throw classify(response.status, body)
          }
          if (body === null) throw new ApiError('Request rejected', response.status)
          if (typeof body === 'object') this.received.set(body, Date.now())
          const fields = typeof body === 'object' ? Object.keys(body).filter(key => /^[a-zA-Z]{1,35}$/.test(key)).slice(0, 9).join(', ') : ''
          this.log(provider, operation, 'Connected', start, 'HTTP ' + response.status + ' · JSON ' + (fields || 'received'))
          return body
        } catch (error) {
          signal.throwIfAborted()
          const failure = error instanceof ApiError ? error : new ApiError('CORS or network failure')
          this.log(provider, operation, failure.status, start, failure.code ? 'HTTP ' + failure.code : 'Browser request failed or timed out')
          const retryable = !failure.code || failure.code === 429 || failure.code >= 500
          if (!retryable || attempt >= 1 || retryDelay > 4000) throw failure
        } finally {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
        }
        await sleep(retryDelay, signal)
      }
    } finally {
      const next = this.queue.shift()
      if (next) next()
      else this.active--
    }
  }
  private log(provider: Provider, operation: string, status: string, start: number, summary: string) {
    this.traces = [{provider, operation, status, ms: Math.round(performance.now() - start), time: new Date().toISOString(), summary}, ...this.traces].slice(0, 350)
    this.update()
  }
}
export function endpoint(base: string, params: Record<string, string>) {
  const url = new URL(base)
  url.search = new URLSearchParams(params).toString()
  return url
}
