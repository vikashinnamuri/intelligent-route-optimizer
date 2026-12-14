import type {Point, Vehicle} from '../../types'
import type {Matrix} from '../../optimization/matrix'
import {ApiClient,ApiError,endpoint} from '../client'
import {routingCost} from './index'

type Cost = NonNullable<Matrix[number][number]>
type MatrixCell = {originIndex: number; destinationIndex: number; routeSummary?: {lengthInMeters: number; travelTimeInSeconds: number}; detailedError?: {code?: string}}
type MatrixResponse = {data?: MatrixCell[]; statistics?: {totalCount?: number}}
const maxCells = 100 // TomTom's unrestricted synchronous limit for live, time-specific options.
const edgeTtlMs = 120000
const matrixUnsupported = new WeakMap<ApiClient,{until: number; reason: string; key: string}>()
const canFallback = (error: unknown): error is ApiError => error instanceof ApiError
  && (error.status==='CORS or network failure' || (error.status!=='Quota exceeded' && [403,404,405,415,501].includes(error.code ?? 0)))

export function parseMatrix(data: MatrixResponse, originCount: number, destinationCount: number) {
  if (!Array.isArray(data.data)) throw new ApiError('Request rejected',undefined,'Matrix response did not contain any cell records.')
  return data.data.flatMap(cell => {
    const {originIndex,destinationIndex,routeSummary} = cell
    if (cell.detailedError || !Number.isInteger(originIndex) || !Number.isInteger(destinationIndex) ||
      originIndex<0 || originIndex>=originCount || destinationIndex<0 || destinationIndex>=destinationCount ||
      !routeSummary || !Number.isFinite(routeSummary.lengthInMeters) || routeSummary.lengthInMeters<0 ||
      !Number.isFinite(routeSummary.travelTimeInSeconds) || routeSummary.travelTimeInSeconds<0) return []
    return [{originIndex,destinationIndex,cost:{meters:routeSummary.lengthInMeters,seconds:routeSummary.travelTimeInSeconds}}]
  })
}

export async function fetchTravelMatrix(client: ApiClient,key: string,points: Point[],departure: number,vehicle: Vehicle,avoid: boolean,signal: AbortSignal,progress: (status: string)=>void = ()=>{}) {
  const indices = points.map((_,index)=>index)
  const departAt = departure > Date.now()+1000 ? new Date(departure).toISOString() : 'now'
  const departureKey = departAt==='now' ? ['now',Math.floor(departure/60000)] : departAt
  const edgeId = (from:number,to:number) => 'travel-cost:'+JSON.stringify([points[from],points[to],departureKey,vehicle,avoid])
  const data: Matrix = indices.map(from=>indices.map(to=>from===to?null:client.read<Cost>('TomTom',edgeId(from,to)) ?? null))
  const missing = () => indices.flatMap(from=>indices.filter(to=>from!==to && !data[from][to]).map(to=>[from,to] as const))
  const save = (from:number,to:number,cost:Cost) => {
    if (from===to) return
    data[from][to]=cost
    client.remember('TomTom',edgeId(from,to),cost,edgeTtlMs)
  }
  const pending = missing()
  if (!pending.length) return {data,missing:0,source:'Cached travel costs.'}

  let fallback = vehicle==='motorcycle' ? 'Matrix Routing v2 does not support motorcycle mode.' : undefined
  const capability = matrixUnsupported.get(client)
  if (capability?.key===key && capability.until>Date.now()) fallback ??= capability.reason
  let requested = 0
  if (!fallback) {
    const groups = new Map<string,{origins: number[]; destinations: number[]}>()
    // A fresh plan uses rectangular batches. A partial plan only requests missing cells.
    if (pending.length===points.length*(points.length-1)) groups.set('all',{origins:indices,destinations:indices})
    else for (const from of indices) {
      const destinations = indices.filter(to=>to!==from && !data[from][to])
      if (!destinations.length) continue
      const id = destinations.join(',')
      const group = groups.get(id) ?? {origins:[],destinations}
      group.origins.push(from)
      groups.set(id,group)
    }
    try {
      const point = (index:number) => ({point:{latitude:points[index][0],longitude:points[index][1]}})
      for (const {origins,destinations} of groups.values()) {
        const batchSize = Math.max(1,Math.floor(maxCells/destinations.length))
        for (let offset=0; offset<origins.length; offset+=batchSize) {
          const batch = origins.slice(offset,offset+batchSize)
          const body = JSON.stringify({
            origins:batch.map(point),destinations:destinations.map(point),
            options:{departAt,travelMode:vehicle,traffic:'live',routeType:'fastest',...(avoid?{avoid:['tollRoads']}:{})}
          })
          progress('Fetching travel matrix · batch '+(requested+1)+'…')
          const response = await client.get<MatrixResponse>('TomTom','Matrix Routing v2',body,
            endpoint('https://api.tomtom.com/routing/matrix/2',{key}),signal,
            {method:'POST',headers:{'Content-Type':'application/json'},body},{ttlMs:0,timeoutMs:25000})
          requested++
          const reported = response.statistics?.totalCount
          client.noteMatrixElements(response,typeof reported==='number' && Number.isInteger(reported) && reported>=0 ? reported : (response.data?.length ?? 0))
          for (const cell of parseMatrix(response,batch.length,destinations.length)) save(batch[cell.originIndex],destinations[cell.destinationIndex],cell.cost)
        }
      }
    } catch (error) {
      signal.throwIfAborted()
      if (!canFallback(error)) throw error
      fallback = error.message
      if (error.code) matrixUnsupported.set(client,{until:Date.now()+5*60000,reason:fallback,key})
    }
  }
  if (!fallback) {
    return {data,missing:missing().length,source:requested+' Matrix Routing v2 '+(requested===1?'request':'requests')+'.'}
  }

  const remaining = missing()
  for (const [index,[from,to]] of remaining.entries()) {
    signal.throwIfAborted()
    progress('Fetching travel matrix · sequential pair '+(index+1)+' of '+remaining.length+'…')
    try {
      const cost = await routingCost(client,key,points[from],points[to],departure,vehicle,avoid,signal)
      if (cost) save(from,to,cost)
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof ApiError && error.code===400)) throw error
    }
  }
  return {data,missing:missing().length,source:'Sequential Routing fallback. '+fallback}
}
