import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {ApiClient,retryAfterMs} from '../services/client'
import {fetchTravelMatrix} from '../services/tomtom/matrix'
import type {Point} from '../types'

const now = Date.parse('2026-08-15T10:00:00Z')
const url = new URL('https://example.com/?key=never-log-this')
const signal = () => new AbortController().signal
const success = () => Response.json({results:[]})
beforeEach(() => {
  vi.useFakeTimers({now})
  vi.spyOn(Math,'random').mockReturnValue(0)
})
afterEach(() => {vi.useRealTimers();vi.restoreAllMocks()})

describe('API request pacing and quota',()=>{
  it('starts at most one request per second, even with configurable in-flight concurrency',async()=>{
    const starts:number[]=[]
    let active=0
    let peak=0
    const transport=vi.fn(async()=>{
      starts.push(Date.now()-now)
      active++
      peak=Math.max(peak,active)
      await new Promise(resolve=>setTimeout(resolve,1500))
      active--
      return success()
    })
    const client=new ApiClient(()=>{},transport)
    expect([client.maxConcurrency,client.requestsPerSecond]).toEqual([1,1])
    client.configure(2,1)
    const run=Promise.all(['a','b','c'].map(id=>client.get('TomTom','Test',id,url,signal())))
    await vi.runAllTimersAsync()
    await run
    expect(starts).toEqual([0,1000,2000])
    expect(peak).toBe(2)
  })
  it('honors Retry-After and reports one failure and one successful retry',async()=>{
    const times:number[]=[]
    const transport=vi.fn(async()=>{
      times.push(Date.now()-now)
      return times.length===1 ? Response.json({detailedError:{code:'TOO_MANY_MATRIX_REQUESTS',message:'Over QPS'}},{
        status:429,headers:{'Retry-After':'4'}
      }) : success()
    })
    const client=new ApiClient(()=>{},transport)
    const run=client.get('TomTom','Test','retry',url,signal())
    await vi.runAllTimersAsync()
    await run
    expect(times).toEqual([0,4000])
    expect(retryAfterMs('Sat, 15 Aug 2026 10:00:05 GMT',now)).toBe(5000)
    expect(client.usage.TomTom).toMatchObject({attempted:2,successful:1,failed:1,rateLimited:1})
  })
  it('backs off with jitter, stops after three retries and pauses the provider',async()=>{
    vi.mocked(Math.random).mockReturnValue(0.5)
    const times:number[]=[]
    const transport=vi.fn(async()=>{
      times.push(Date.now()-now)
      return Response.json({detailedError:{code:'TOO_MANY_MATRIX_REQUESTS',message:'QPS exceeded for key never-log-this'}},{status:429})
    })
    const client=new ApiClient(()=>{},transport)
    const run=expect(client.get('TomTom','Test','limited',url,signal())).rejects.toMatchObject({code:429,detail:expect.stringContaining('[redacted]')})
    await vi.runAllTimersAsync()
    await run
    expect(times).toEqual([0,1125,3375,7875])
    await expect(client.get('TomTom','Test','other',url,signal())).rejects.toThrow('Provider requests paused')
    expect(transport).toHaveBeenCalledTimes(4)
    expect(JSON.stringify(client.traces)).not.toContain('never-log-this')
  })
  it('pauses immediately for an explicit daily quota, while other providers can proceed',async()=>{
    const transport=vi.fn(async()=>transport.mock.calls.length===1
      ? Response.json({message:'Daily quota exceeded'},{status:429}) : success())
    const client=new ApiClient(()=>{},transport)
    await expect(client.get('TomTom','Test','one',url,signal())).rejects.toMatchObject({hardQuota:true})
    await expect(client.get('TomTom','Test','two',url,signal())).rejects.toThrow('Provider requests paused')
    const other=client.get('OpenWeather','Test','three',url,signal())
    await vi.runAllTimersAsync()
    await other
    expect(transport).toHaveBeenCalledTimes(2)
  })
  it('deduplicates requests, keeps the surviving subscriber and expires cached results',async()=>{
    const transport=vi.fn(async()=>success())
    const client=new ApiClient(()=>{},transport)
    const first=new AbortController()
    const request=(s:AbortSignal)=>client.get('TomTom','Test','same',url,s,undefined,{ttlMs:2000})
    const cancelled=expect(request(first.signal)).rejects.toMatchObject({name:'AbortError'})
    const surviving=request(signal())
    first.abort()
    await cancelled
    await surviving
    await request(signal())
    expect(client.usage.TomTom).toMatchObject({attempted:1,cacheHits:1,deduplicated:1})
    await vi.advanceTimersByTimeAsync(2000)
    await request(signal())
    expect(transport).toHaveBeenCalledTimes(2)
  })
})

const points:Point[]=Array.from({length:11},(_,index)=>[13+index/100,80.2])
function matrixFixture(options:RequestInit|undefined) {
  const request=JSON.parse(String(options?.body)) as {origins: {point:{latitude:number}}[]; destinations: {point:{latitude:number}}[]}
  const data=request.origins.flatMap(({point:from},originIndex)=>request.destinations.map(({point:to},destinationIndex)=>({
    originIndex,destinationIndex,routeSummary:{travelTimeInSeconds:Math.round((from.latitude+to.latitude)*10),lengthInMeters:Math.round(to.latitude*100)}
  })))
  return Response.json({data,statistics:{totalCount:data.length}})
}

describe('TomTom Matrix Routing v2',()=>{
  it('uses one live-options request for Chennai-size points and caches directed costs by time and vehicle',async()=>{
    const transport=vi.fn(async (_url:RequestInfo|URL,options?:RequestInit)=>matrixFixture(options))
    const client=new ApiClient(()=>{},transport)
    const stops=points.slice(0,6)
    const departure=now+600000
    const first=await fetchTravelMatrix(client,'secret',stops,departure,'car',true,signal())
    const cached=await fetchTravelMatrix(client,'secret',stops,departure,'car',true,signal())
    expect(first.data[0][1]?.meters).not.toBe(first.data[1][0]?.meters)
    expect(cached.data).toEqual(first.data)
    const call=transport.mock.calls[0]
    expect(String(call[0])).toContain('/routing/matrix/2')
    expect(JSON.parse(String(call[1]?.body)).options).toMatchObject({traffic:'live',travelMode:'car',avoid:['tollRoads'],departAt:new Date(departure).toISOString()})
    expect(client.usage.TomTom).toMatchObject({attempted:1,matrixElements:36,cacheHits:30})
    for (const [time,vehicle] of [[departure+60000,'car'],[departure,'truck']] as const) {
      const run=fetchTravelMatrix(client,'secret',stops,time,vehicle,true,signal())
      await vi.runAllTimersAsync()
      await run
    }
    expect(client.usage.TomTom.attempted).toBe(3)
  })
  it('preserves the first batch after a later quota failure and only requests missing costs on retry',async()=>{
    let calls=0
    const shapes:number[]=[]
    const transport=vi.fn(async (_url:RequestInfo|URL,options?:RequestInit)=>{
      const body=JSON.parse(String(options?.body))
      shapes.push(body.origins.length*body.destinations.length)
      calls++
      if (calls===2) return Response.json({detailedError:{message:'Busy'}},{status:429,headers:{'Retry-After':'20'}})
      return matrixFixture(options)
    })
    const client=new ApiClient(()=>{},transport)
    const route=()=>fetchTravelMatrix(client,'secret',points,now+600000,'car',false,signal())
    const result=expect(route()).rejects.toMatchObject({code:429})
    await vi.runAllTimersAsync()
    await result
    expect(shapes).toEqual([99,22])
    await vi.advanceTimersByTimeAsync(20000)
    const retry=route()
    await vi.runAllTimersAsync()
    expect((await retry).missing).toBe(0)
    expect(shapes).toEqual([99,22,10,10])
    expect(client.usage.TomTom.cacheHits).toBe(90)
  })
  it('falls back to sequential summary-only calls on matrix permission failure',async()=>{
    const starts:number[]=[]
    const transport=vi.fn(async (request:RequestInfo|URL)=>{
      const target=new URL(String(request))
      starts.push(Date.now()-now)
      if (target.pathname.endsWith('/matrix/2')) return Response.json({message:'Forbidden'},{status:403})
      expect(target.searchParams.get('routeRepresentation')).toBe('summaryOnly')
      return Response.json({routes:[{summary:{lengthInMeters:1200,travelTimeInSeconds:300}}]})
    })
    const client=new ApiClient(()=>{},transport)
    const run=fetchTravelMatrix(client,'secret',points.slice(0,2),now+600000,'car',false,signal())
    await vi.runAllTimersAsync()
    expect(await run).toMatchObject({missing:0,source:expect.stringContaining('Sequential Routing fallback')})
    expect(starts).toEqual([0,1000,2000])
  })
})
