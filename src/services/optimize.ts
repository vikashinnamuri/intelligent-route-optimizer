import type {Candidate, Incident, Leg, LegDetail, Mode, Plan, Point, Provider, Timeline, Weather, WeatherRules} from '../types'
import {incidentMatch, visitStop} from '../optimization/constraints'
import {buildMatrix, type Matrix} from '../optimization/matrix'
import {edgeOrder} from '../optimization/routeOptimizer'
import {priorityPenalty} from '../optimization/scoring'
import {sample} from '../utils/geo'
import {ApiClient, ApiError} from './client'
import {demoIncidents,demoLeg} from './demo'
import {googleRoute,toll} from './google'
import {weather,weatherRisk} from './openweather'
import {geocode,incidents,route} from './tomtom'
import {stageTask,type StartStage} from './stages'
import {planTime} from '../utils/time'

export type Keys = Record<Provider,string>
export const providers: Provider[] = ['TomTom','Google Routes','OpenWeather']
export const emptyKeys: Keys = {'TomTom':'','Google Routes':'','OpenWeather':''}
export async function testConnection(client:ApiClient,keys:Keys,provider:Provider,signal:AbortSignal) {
  const a:Point = [37.7955,-122.3937]
  if (provider==='TomTom') {
    const matches = await geocode(client,keys[provider],'Ferry Building, San Francisco',signal)
    if (!matches.length) throw new ApiError('Request rejected')
  } else if (provider==='Google Routes') {
    await googleRoute(client,keys[provider],a,[37.8008,-122.411],Date.now(),false,signal,true)
  } else if (!await weather(client,keys[provider],a,Date.now(),{rain:6,wind:18,visibility:1500},signal,true)) {
    throw new ApiError('Request rejected')
  }
}
function workerShortlist(plan:Plan,matrix:Matrix,limit:number,signal:AbortSignal):Promise<number[][]> {
  signal.throwIfAborted()
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL('../workers/optimizer.ts',import.meta.url),{type:'module'})
    const finish = () => {worker.terminate(); signal.removeEventListener('abort',abort)}
    const abort = () => {finish(); reject(signal.reason)}
    signal.addEventListener('abort',abort,{once:true})
    worker.onmessage = ({data}) => {finish(); resolve(data)}
    worker.onerror = () => {finish(); reject(new Error('The optimization worker could not complete the search.'))}
    worker.postMessage({plan,matrix,limit})
  })
}
function isFatal(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted()
  return error instanceof ApiError && ['Invalid credentials','API permission unavailable','Not configured','Quota exceeded','CORS or network failure'].includes(error.status)
}
async function optional<T>(task:Promise<T>,signal:AbortSignal):Promise<T|null> {
  try {return await task} catch {signal.throwIfAborted();return null}
}
export async function optimize(plan:Plan,mode:Mode,client:ApiClient,keys:Keys,rules:WeatherRules,limit:number,signal:AbortSignal,progress:(text:string)=>void,startStage:StartStage) {
  const points = [plan.start,...plan.stops].map(place => place.point!)
  const start = planTime(plan.departure,plan.timeZone)
  if (mode==='Live' && start < Date.now()) throw new Error('Departure is now in the past. Choose a new departure time.')
  const lookup = async (from:number,to:number,time:number,detailed = false) => mode==='Demo'
    ? [demoLeg(points[from],points[to],time),...(detailed?[demoLeg(points[from],points[to],time,true)]:[])]
    : route(client,keys.TomTom,points[from],points[to],time,plan.vehicle,plan.avoidTolls,signal,detailed)
  let fatal:unknown
  const matrix = await stageTask(startStage,'matrix',signal,async () => {
    let missing = 0
    const data = await buildMatrix(points.length,async (from,to) => {
      if (fatal) return null
      try {return (await lookup(from,to,start))[0]} catch (error) {
        if (isFatal(error,signal)) fatal=error
        missing++
        return null
      }
    },signal)
    if (fatal) throw fatal
    return {data,missing}
  },'Some directed legs were unavailable.',result=>result.missing>0)
  const orders = await stageTask(startStage,'sequence',signal,()=>workerShortlist(plan,matrix.data,limit,signal))
  const routes:Candidate[] = []
  for (const [index,order] of orders.entries()) {
    signal.throwIfAborted()
    progress('Evaluating candidate '+(index+1)+' of '+orders.length+'…')
    const timeline:Timeline[] = []
    const legs:LegDetail[] = []
    let time = start
    const violations:string[] = []
    if (plan.fixedEnd && plan.stops[order.at(-1)!-1].id!==plan.fixedEnd) violations.push('Fixed final stop is out of order.')
    let error:string|undefined
    for (const [from,to] of edgeOrder(order,plan.returnToStart)) {
      try {
        const paths = await stageTask(startStage,'traffic',signal,()=>lookup(from,to,time,true),
          'Routing returned geometry but no complete traffic baseline.',
          paths=>paths.every(path=>path.delay===null || path.noTraffic===null))
        let chosen: {leg:Leg; incidents:Incident[]; incidentReceived?:number; closure:LegDetail['closure']} | undefined
        let fallback: typeof chosen
        const acceptable = paths.filter(leg => !plan.avoidTolls || !leg.tollSections.length)
        for (const leg of (acceptable.length ? acceptable : paths)) {
          const feed = await optional(stageTask(startStage,'closures',signal,async () => mode==='Demo'
            ? {items:demoIncidents(),complete:true,received:undefined}
            : incidents(client,keys.TomTom,leg.geometry,signal),
          'Some incident geometry was unavailable.',result=>!result.complete),signal)
          const match = incidentMatch(leg,feed?.items ?? [],time,time+leg.seconds*1000)
          const closure = match.blocked ? 'blocked' : (!feed?.complete || match.uncertain || (mode==='Live' && time>Date.now()+3600000)) ? 'unverified' : 'clear'
          const candidate = {leg,incidents:match.matches,incidentReceived:feed?.received,closure} as NonNullable<typeof chosen>
          fallback ??= candidate
          if (closure==='unverified' && fallback.closure==='blocked') fallback=candidate
          if (closure==='clear') {chosen=candidate;break}
        }
        chosen ??= fallback!
        const {leg,closure} = chosen
        if (closure==='blocked') violations.push('A reported closure intersects leg '+(legs.length+1)+'.')
        if (plan.avoidTolls && leg.tollSections.length) violations.push('Toll road found on leg '+(legs.length+1)+'.')
        const end = time+leg.seconds*1000
        const fractions = leg.meters>=80000 ? [0.25,0.75] : [0.5]
        const samplesPending = Promise.all(fractions.map(fraction => {
          const point = sample(leg.geometry,fraction)
          const at = time+(end-time)*fraction
          return optional(stageTask(startStage,'weather',signal,async () => {
            if (mode==='Live') return keys.OpenWeather ? weather(client,keys.OpenWeather,point,at,rules,signal) : null
            const observation = {point,time:at,forecast:true,temperature:16,rain:0.4,visibility:9000,wind:5,condition:'Light rain (simulated)',complete:true}
            return {...observation,risk:weatherRisk(observation,rules)} satisfies Weather
          },keys.OpenWeather?'No complete weather sample for the predicted passage time.':'OpenWeather key is not configured.',
          value=>!value?.complete),signal)
        }))
        const tollReason = !leg.tollSections.length ? 'TomTom reported no toll section on this leg.'
          : !keys['Google Routes'] ? 'Google Routes key is not configured.'
          : plan.vehicle!=='car' ? 'Google toll pricing is supported for cars in this app.'
          : 'No price was returned for matching route geometry.'
        const [samples,price] = await Promise.all([
          samplesPending,
          optional(stageTask(startStage,'tolls',signal,()=>mode==='Live'
            ? toll(client,keys['Google Routes'],points[from],points[to],leg,time,plan.vehicle,plan.avoidTolls,signal)
            : Promise.resolve(null),tollReason),signal)
        ])
        legs.push({leg,start:time,end,incidents:chosen.incidents,incidentReceived:chosen.incidentReceived,closure,weather:samples.filter(item => item!==null),toll:price})
        time=end
        if (to) {
          const visit=visitStop(plan.stops[to-1],time,plan.timeZone)
          timeline.push(visit)
          if (visit.late && visit.stop.hard) violations.push('Mandatory deadline missed at '+(visit.stop.name || visit.stop.address)+'.')
          time=visit.departure
        }
      } catch (failure) {
        signal.throwIfAborted()
        error = failure instanceof ApiError ? failure.status : 'Detailed routing failed.'
        break
      }
    }
    const final = startStage('final')
    const sum = (metric:'seconds'|'meters') => legs.reduce((total,item) => total+item.leg[metric],0)
    const optionalSum = (metric:'delay'|'noTraffic') => legs.length && legs.every(item => item.leg[metric]!==null)
      ? legs.reduce((total,item) => total+(item.leg[metric] ?? 0),0) : null
    const paid = legs.filter(item => item.leg.tollSections.length)
    const currency = paid[0]?.toll?.currency
    const exact = currency && paid.every(item => item.toll?.currency===currency) && legs.every(item => item.leg.tollKnown)
      ? {currency,amount:paid.reduce((sum,item) => sum+(item.toll?.amount ?? 0),0)} : null
    const observations = legs.flatMap(item => item.weather)
    routes.push({order,legs,timeline,elapsed:(time-start)/1000,driving:sum('seconds'),distance:sum('meters'),delay:optionalSum('delay'),noTraffic:optionalSum('noTraffic'),toll:exact,
      weather:observations.length ? Math.max(...observations.map(item => item.risk)) : null,
      weatherComplete:legs.length>0 && legs.every(item => item.weather.length===(item.leg.meters>=80000?2:1) && item.weather.every(sample => sample.complete)),
      priority:priorityPenalty(timeline,start),violations,error,
      closure:legs.some(item => item.closure==='blocked') ? 'blocked' : error || legs.some(item => item.closure==='unverified') ? 'unverified':'clear',score:null,coverage:0})
    final(error?'Failed':'Complete',error)
    if (mode==='Live' && client.used>=client.budget) break
  }
  return routes
}
