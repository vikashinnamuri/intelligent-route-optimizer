import type {Provider, Trace} from '../types'

export type Connection = 'Connected' | 'Invalid credentials' | 'API permission unavailable' | 'Quota exceeded' | 'Provider unavailable' | 'CORS or network failure' | 'Not configured'
export class ApiError extends Error {
  constructor(public status: Connection | 'Request rejected', public code?: number, public detail?: string, public hardQuota = false) {
    super([status + (code ? ' (HTTP ' + code + ')' : ''), detail].filter(Boolean).join(' · '))
    this.name = 'ApiError'
  }
}

function providerDetail(body: unknown, secrets: string[]) {
  const record = (value: unknown) => value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const data = record(body)
  const detail = record(data.detailedError ?? data.error)
  const code = detail.code ?? detail.status ?? data.code
  const message = detail.message ?? data.message ?? data.errorText ?? (typeof body === 'string' ? body : undefined)
  return [code, message].filter((value): value is string => typeof value === 'string')
    .map(value => {
      for (const secret of secrets.filter(Boolean)) value = value.replaceAll(secret,'[redacted]').replaceAll(encodeURIComponent(secret),'[redacted]')
      const sanitized = value.replace(/https?:\/\/[^\s<>]+/gi,'[URL]').replace(/\b(?:key|api[_ -]?key|token|appid|authorization)\s*[:=]\s*[^\s&,;]+/gi,'[credential]')
        .replace(/\bBearer\s+[\w.~-]+/gi,'[credential]').replace(/\s+/g,' ')
      return [...sanitized].filter(character=>character.charCodeAt(0)>=32 && character.charCodeAt(0)!==127).join('').trim()
    }).join(' · ').slice(0,240) || undefined
}

export function classify(code: number, body: unknown, secrets: string[] = []): ApiError {
  const content = JSON.stringify(body ?? '').toLowerCase()
  const detail = providerDetail(body,secrets)
  if (code >= 500) return new ApiError('Provider unavailable',code,detail)
  if (code === 429 || /resource_exhausted|quota/.test(content)) {
    const hard = /(?:daily|monthly|billing|credits|usage_limit).{0,60}(?:quota|limit|exhausted|exceeded)|(?:quota|limit).{0,40}(?:daily|monthly)/.test(content)
    return new ApiError('Quota exceeded',code,detail,hard)
  }
  if (code === 401 || /api_key_invalid|invalid api key|invalid key|key is invalid/.test(content)) return new ApiError('Invalid credentials',code,detail)
  if (code === 403 || /service_disabled|permission_denied/.test(content)) return new ApiError('API permission unavailable',code,detail)
  return new ApiError('Request rejected',code,detail)
}
export function retryAfterMs(value: string | null, now = Date.now()) {
  if (!value?.trim()) return 0
  const seconds = Number(value)
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now
  return Number.isFinite(delay) ? Math.max(0,delay) : 0
}
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal.throwIfAborted()
  const abort = () => { clearTimeout(timer); reject(signal.reason) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
  signal.addEventListener('abort', abort, {once: true})
})
const providers = ['TomTom','Google Routes','OpenWeather'] as const
const providerRecord = <T>(create: () => T) => Object.fromEntries(providers.map(provider => [provider,create()])) as Record<Provider,T>
type NetworkUsage = {attempted: number; successful: number; failed: number; matrixElements: number; cacheHits: number; rateLimited: number; deduplicated: number}
const blankUsage = ():NetworkUsage => ({attempted:0,successful:0,failed:0,matrixElements:0,cacheHits:0,rateLimited:0,deduplicated:0})
type QueueEntry = {provider: Provider; grant: () => void; fail: (error: unknown) => void; abort: () => void}
type Pending = {controller: AbortController; promise: Promise<unknown>; listeners: number}
type Policy = {ttlMs?: number; timeoutMs?: number}
const MAX_RETRIES = 3
const MAX_AUTOMATIC_WAIT = 15000

export class ApiClient {
  budget = 160
  maxConcurrency = 1
  requestsPerSecond = 1
  usage = providerRecord(blankUsage)
  traces: Trace[] = []
  private cache = new Map<string, {until: number; value: unknown}>()
  private received = new WeakMap<object, number>()
  private matrixResponses = new WeakSet<object>()
  private pending = new Map<string, Pending>()
  private generation = providerRecord(() => 0)
  private active = 0
  private lastStart = -Infinity
  private queue: QueueEntry[] = []
  private timer?: ReturnType<typeof setTimeout>
  private cooldown = new Map<Provider, {until: number; error: ApiError; blocked: boolean}>()

  constructor(private update: () => void = () => {}, private transport: typeof fetch = fetch.bind(globalThis)) {}
  get used() { return this.totalUsage.attempted }
  get totalUsage() {
    const total = blankUsage()
    for (const provider of providers) for (const field of Object.keys(total) as (keyof NetworkUsage)[]) total[field] += this.usage[provider][field]
    return total
  }
  configure(maxConcurrency: number, requestsPerSecond: number) {
    this.maxConcurrency = Math.max(1,Math.min(4,Math.floor(maxConcurrency || 1)))
    this.requestsPerSecond = Math.max(0.25,Math.min(1,requestsPerSecond || 1))
    this.pump()
    this.update()
  }
  clearProvider(provider: Provider) {
    this.generation[provider]++
    this.cooldown.delete(provider)
    for (const id of this.cache.keys()) if (id.startsWith(provider+':')) this.cache.delete(id)
    for (const [id, request] of this.pending) if (id.startsWith(provider+':')) request.controller.abort()
    this.pump()
  }
  paused(provider: Provider) {
    const limit = this.cooldown.get(provider)
    return limit?.blocked && limit.until > Date.now() ? limit.until : undefined
  }
  timestamp(response: object) { return this.received.get(response) }
  noteMatrixElements(response: object,elements: number) {
    if (this.matrixResponses.has(response)) return
    this.matrixResponses.add(response)
    this.usage.TomTom.matrixElements += elements
    this.update()
  }
  private id(provider: Provider, key: string) { return provider+':'+this.generation[provider]+':'+key }
  read<T>(provider: Provider, key: string): T|undefined {
    return this.readById<T>(provider,this.id(provider,key))
  }
  private readById<T>(provider: Provider,id: string): T|undefined {
    const cached = this.cache.get(id)
    if (!cached) return
    if (cached.until <= Date.now()) { this.cache.delete(id); return }
    this.usage[provider].cacheHits++
    this.update()
    return cached.value as T
  }
  remember(provider: Provider,key: string,value: unknown,ttlMs: number) {
    this.store(this.id(provider,key),value,ttlMs)
  }
  private store(id: string,value: unknown,ttlMs: number) {
    if (ttlMs <= 0) return
    if (this.cache.size >= 1200) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(id,{until:Date.now()+ttlMs,value})
  }

  get<T>(provider: Provider, operation: string, identity: string, url: URL, signal: AbortSignal, options?: RequestInit, policy: Policy = {}): Promise<T> {
    signal.throwIfAborted()
    const id = this.id(provider,operation+':'+identity)
    const cached = this.readById<T>(provider,id)
    if (cached !== undefined) return Promise.resolve(cached)
    let request = this.pending.get(id)
    if (request && !request.controller.signal.aborted) {
      this.usage[provider].deduplicated++
      this.update()
    } else {
      const controller = new AbortController()
      const promise = this.run(provider,operation,url,controller.signal,options,policy)
        .then(value => {
          controller.signal.throwIfAborted()
          this.store(id,value,policy.ttlMs ?? 60000)
          return value
        }).finally(() => {
          if (this.pending.get(id)?.controller === controller) this.pending.delete(id)
        })
      request = {controller,promise,listeners:0}
      this.pending.set(id,request)
    }
    return this.subscribe<T>(request,signal)
  }
  private subscribe<T>(request: Pending, signal: AbortSignal) {
    return new Promise<T>((resolve,reject) => {
      request.listeners++
      const detach = () => {
        signal.removeEventListener('abort',abort)
        request.listeners--
      }
      const abort = () => {
        detach()
        if (!request.listeners) request.controller.abort(signal.reason)
        reject(signal.reason)
      }
      signal.addEventListener('abort',abort,{once:true})
      request.promise.then(value => {
        if (!signal.aborted) { detach(); resolve(value as T) }
      }, error => {
        if (!signal.aborted) { detach(); reject(error) }
      })
    })
  }
  private acquire(provider: Provider, signal: AbortSignal) {
    signal.throwIfAborted()
    return new Promise<void>((resolve,reject) => {
      const drop = () => signal.removeEventListener('abort',entry.abort)
      const entry: QueueEntry = {
        provider,
        grant: () => { drop(); resolve() },
        fail: error => { drop(); reject(error) },
        abort: () => {
          this.queue = this.queue.filter(item => item!==entry)
          entry.fail(signal.reason)
          this.pump()
        }
      }
      signal.addEventListener('abort',entry.abort,{once:true})
      this.queue.push(entry)
      this.pump()
    })
  }
  private pump() {
    clearTimeout(this.timer)
    const now = Date.now()
    let ready = Infinity
    for (const entry of [...this.queue]) {
      const limit = this.cooldown.get(entry.provider)
      if (limit?.blocked && limit.until > now) {
        this.queue.splice(this.queue.indexOf(entry),1)
        const resume = Number.isFinite(limit.until) ? ' Try again after '+new Date(limit.until).toLocaleTimeString()+'.' : ' Check the provider quota before retrying in a new session.'
        entry.fail(new ApiError(limit.error.status,limit.error.code,[limit.error.detail,'Provider requests paused.'+resume].filter(Boolean).join(' '),limit.error.hardQuota))
        continue
      }
      if (this.active >= this.maxConcurrency) continue
      const earliest = Math.max(this.lastStart+Math.ceil(1000/this.requestsPerSecond),limit?.until ?? 0)
      if (earliest > now) { ready = Math.min(ready,earliest); continue }
      this.queue.splice(this.queue.indexOf(entry),1)
      this.lastStart = now
      this.active++
      entry.grant()
    }
    if (Number.isFinite(ready) && this.active < this.maxConcurrency) this.timer = setTimeout(()=>this.pump(),Math.max(0,ready-now))
  }
  private async run(provider: Provider, operation: string, url: URL, signal: AbortSignal, options: RequestInit | undefined, policy: Policy) {
    for (let attempt=0; ; attempt++) {
      await this.acquire(provider,signal)
      let retryDelay = Math.round(1000*2**attempt*(1+Math.random()*0.25))
      try {
        signal.throwIfAborted()
        if (this.used >= this.budget) {
          const failure = new ApiError('Quota exceeded',undefined,'Session request budget reached.')
          this.log(provider,operation,failure.status,performance.now(),failure.message)
          throw failure
        }
        const usage = this.usage[provider]
        usage.attempted++
        this.update()
        const start = performance.now()
        const controller = new AbortController()
        const abort = () => controller.abort()
        const timer = setTimeout(abort,policy.timeoutMs ?? 11000)
        signal.addEventListener('abort',abort,{once:true})
        try {
          const response = await this.transport(url,{...options,signal:controller.signal,redirect:'error'})
          const raw = await response.text()
          let body:unknown
          try { body = JSON.parse(raw) } catch { body = response.ok ? null : raw.slice(0,600) }
          signal.throwIfAborted()
          if (!response.ok) {
            const headers = new Headers(options?.headers)
            const secrets = [url.searchParams.get('key'),url.searchParams.get('appid'),headers.get('x-goog-api-key'),headers.get('authorization')].filter((key): key is string => !!key)
            retryDelay = Math.max(retryDelay,retryAfterMs(response.headers.get('retry-after')))
            const failure = classify(response.status,body,secrets)
            if (failure.status==='Quota exceeded') {
              if (response.status===429) usage.rateLimited++
              const blocked = failure.hardQuota || attempt>=MAX_RETRIES || retryDelay>MAX_AUTOMATIC_WAIT
              const prior = this.cooldown.get(provider)
              const until = failure.hardQuota && !response.headers.get('retry-after') ? Infinity
                : Date.now()+Math.max(retryDelay,attempt>=MAX_RETRIES?60000:0)
              this.cooldown.set(provider,{until:Math.max(until,prior?.until ?? 0),error:failure,blocked:blocked || !!(prior?.blocked && prior.until>Date.now())})
            }
            throw failure
          }
          if (body === null) throw new ApiError('Request rejected',response.status,'The provider returned no JSON result.')
          if (typeof body === 'object') this.received.set(body,Date.now())
          usage.successful++
          const fields = typeof body === 'object' ? Object.keys(body).filter(key => /^[a-zA-Z]{1,35}$/.test(key)).slice(0,9).join(', ') : ''
          this.log(provider,operation,'Connected',start,'HTTP '+response.status+' · JSON '+(fields || 'received'))
          return body
        } catch (error) {
          usage.failed++
          if (signal.aborted) { this.update(); throw signal.reason }
          const failure = error instanceof ApiError ? error : new ApiError('CORS or network failure',undefined,'Browser request failed or timed out.')
          this.log(provider,operation,failure.status,start,failure.message)
          const retryable = failure.status==='Quota exceeded' || !failure.code || failure.code>=500
          if (!retryable || attempt>=MAX_RETRIES || retryDelay>MAX_AUTOMATIC_WAIT || this.paused(provider)) throw failure
        } finally {
          clearTimeout(timer)
          signal.removeEventListener('abort',abort)
        }
      } finally {
        this.active--
        this.pump()
      }
      await sleep(retryDelay,signal)
    }
  }
  private log(provider: Provider, operation: string, status: string, start: number, summary: string) {
    this.traces = [{provider,operation,status,ms:Math.round(performance.now()-start),time:new Date().toISOString(),summary}, ...this.traces].slice(0,350)
    this.update()
  }
}
export function endpoint(base: string, params: Record<string, string>) {
  const url = new URL(base)
  url.search = new URLSearchParams(params).toString()
  return url
}
