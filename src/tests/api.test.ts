import {describe,expect,it,vi} from 'vitest'
import {ApiClient,classify} from '../services/client'
import {demoPlan} from '../services/demo'
import {parseGeocoding,parseRoutes} from '../services/tomtom'
import {validAddress,validatePlan} from '../utils/validation'

describe('address validation and provider parsing',()=>{
  it('accepts complete and international addresses',()=>{
    expect(validAddress('1 Ferry Building, San Francisco')).toBe(true)
    expect(validAddress('10 rue de l’Église')).toBe(true)
  })
  it('rejects blank, punctuation-only, unconfirmed and invalid coordinates',()=>{
    expect(validAddress('   ')).toBe(false)
    expect(validAddress('----')).toBe(false)
    const plan=demoPlan()
    plan.stops[0].point=undefined
    expect(validatePlan(plan)).toMatch(/Confirm a location/)
    plan.stops[0].point=[91,0]
    expect(validatePlan(plan)).toMatch(/Confirm a location/)
  })
  it('rejects duplicate destinations after location confirmation',()=>{
    const plan=demoPlan()
    plan.stops[0].point=plan.stops[1].point
    expect(validatePlan(plan)).toMatch(/Duplicate/)
  })
  it('converts geocoding results to leaflets lat/lon order and drops invalid results',()=>{
    expect(parseGeocoding({results:[{id:'a',address:{freeformAddress:'Example'},position:{lat:37,lon:-122}},{id:'b',address:{freeformAddress:'Invalid'},position:{lat:110,lon:8}}]})).toEqual([{id:'a',name:'Example',address:'Example',point:[37,-122]}])
    expect(parseGeocoding({})).toEqual([])
  })
  it('extracts road length, delay and provider toll segments without inventing prices',()=>{
    const routes=parseRoutes({routes:[{summary:{lengthInMeters:1000,travelTimeInSeconds:120,trafficDelayInSeconds:25},legs:[{points:[{latitude:37,longitude:-122},{latitude:37.01,longitude:-122.01}]}],sections:[{sectionType:'TOLL_ROAD',startPointIndex:0,endPointIndex:1}]}]})
    expect(routes[0]).toMatchObject({meters:1000,delay:25,noTraffic:null,tollSections:[[[37,-122],[37.01,-122.01]]]})
  })
})
describe('safe API transport',()=>{
  const url=new URL('https://example.com/?key=never-log-this')
  const signal=new AbortController().signal
  it('classifies API permissions, invalid key and quota responses',()=>{
    expect(classify(403,{}).status).toBe('API permission unavailable')
    expect(classify(400,{error:{details:[{reason:'API_KEY_INVALID'}]}}).status).toBe('Invalid credentials')
    expect(classify(429,{}).status).toBe('Quota exceeded')
  })
  it('handles HTTP failure without including credentials or raw response messages in traces',async()=>{
    const client=new ApiClient(()=>{},vi.fn(async()=>Response.json({message:'invalid api key never-log-this'},{status:401})))
    await expect(client.get('TomTom','Test','a',url,signal)).rejects.toMatchObject({status:'Invalid credentials'})
    expect(JSON.stringify(client.traces)).not.toContain('never-log-this')
  })
  it('deduplicates in-flight work, caches results and stops once the quota is exhausted',async()=>{
    const transport=vi.fn(async()=>Response.json({routes:[]}))
    const client=new ApiClient(()=>{},transport)
    client.budget=1
    const request = ()=>client.get('TomTom','Test','a',url,signal)
    await Promise.all([request(),request()])
    await request()
    await expect(client.get('TomTom','Test','b',url,signal)).rejects.toMatchObject({status:'Quota exceeded'})
    expect(transport).toHaveBeenCalledTimes(1)
    expect(client.used).toBe(1)
  })
  it('prevents cancelled work from making a network request',()=>{
    const controller=new AbortController()
    controller.abort()
    const transport=vi.fn(async()=>Response.json({}))
    const client=new ApiClient(()=>{},transport)
    expect(()=>client.get('TomTom','Test','a',url,controller.signal)).toThrow()
    expect(transport).not.toHaveBeenCalled()
  })
  it('calls the browser fetch method with its global receiver',async()=>{
    vi.stubGlobal('fetch',function(this:unknown) {
      if (this!==globalThis) throw new TypeError('Illegal invocation')
      return Promise.resolve(Response.json({routes:[]}))
    })
    try {
      await expect(new ApiClient().get('TomTom','Test','fetch receiver',url,signal)).resolves.toEqual({routes:[]})
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
