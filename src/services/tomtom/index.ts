import type {Incident, Leg, Place, Point, Vehicle} from '../../types'
import {validPoint} from '../../utils/validation'
import {ApiClient, ApiError, endpoint} from '../client'

type TomPoint = {latitude: number; longitude: number}
type SearchResponse = {results?: {id: string; address?: {freeformAddress?: string}; position?: {lat: number; lon: number}}[]}
type RoutingResponse = {routes?: {
  summary: {lengthInMeters: number; travelTimeInSeconds: number; trafficDelayInSeconds?: number; noTrafficTravelTimeInSeconds?: number; historicTrafficTravelTimeInSeconds?: number; liveTrafficIncidentsTravelTimeInSeconds?: number}
  legs: {points: TomPoint[]}[]
  sections?: {sectionType: string; startPointIndex: number; endPointIndex: number}[]
}[]}
type IncidentResponse = {incidents?: {geometry?: {type: string; coordinates: number[] | number[][]}; properties?: {
  id: string; iconCategory: number; startTime?: string; endTime?: string
}}[]}
const base = 'https://api.tomtom.com'
export function parseGeocoding(data: SearchResponse): Place[] {
  if (!Array.isArray(data.results)) return []
  return data.results.flatMap(item => {
    const address = item.address?.freeformAddress
    const point: Point | undefined = item.position && [item.position.lat,item.position.lon]
    return address && validPoint(point) ? [{id: item.id, name: address, address, point}] : []
  })
}
export function parseRoutes(data: RoutingResponse): Leg[] {
  const routes = data.routes ?? []
  const result = routes.flatMap(route => {
    const {summary} = route
    const geometry: Point[] = route.legs.flatMap(leg => leg.points.map(({latitude,longitude}): Point => [latitude,longitude]))
    if (geometry.length < 2 || !geometry.every(validPoint) || !Number.isFinite(summary.travelTimeInSeconds) || !Number.isFinite(summary.lengthInMeters)) return []
    const tollSections = (route.sections ?? []).filter(s => ['TOLL','TOLL_ROAD'].includes(s.sectionType)).map(s => geometry.slice(s.startPointIndex,s.endPointIndex+1))
    const leg: Leg = {geometry, seconds: summary.travelTimeInSeconds, meters: summary.lengthInMeters, delay: summary.trafficDelayInSeconds ?? null, noTraffic: summary.noTrafficTravelTimeInSeconds ?? null, tollSections, tollKnown: true, alternatives: []}
    return [leg]
  })
  for (const leg of result) leg.alternatives = result.filter(other => other !== leg).map(other => other.meters)
  return result
}
export async function geocode(client: ApiClient, key: string, query: string, signal: AbortSignal, test = false) {
  if (!key) throw new ApiError('Not configured')
  const params: Record<string,string> = {key,limit:'5'}
  if (/,\s*India$/i.test(query)) params.countrySet='IN'
  const url = endpoint(base + '/search/2/geocode/' + encodeURIComponent(query) + '.json', params)
  return parseGeocoding(await client.get<SearchResponse>('TomTom',test?'Geocoding connection test':'Address search',query.toLowerCase(),url,signal,undefined,{ttlMs:test?0:15*60000}))
}
async function routingRequest(client: ApiClient, key: string, a: Point, b: Point, time: number, vehicle: Vehicle, avoid: boolean, signal: AbortSignal, detailed: boolean) {
  if (!key) throw new ApiError('Not configured')
  const path = [a,b].map(p => p.join(',')).join(':')
  // TomTom refuses past departAt values. Omit departAt for departures within the next minute.
  const bucket = time > Date.now()+60000 ? new Date(Math.ceil(time/60000)*60000).toISOString() : ''
  const params: Record<string,string> = {key,traffic:'true',travelMode:vehicle,routeType:'fastest',maxAlternatives:detailed?'2':'0'}
  if (detailed) {
    params.computeTravelTimeFor = 'all'
    params.sectionType = 'tollRoad'
  } else params.routeRepresentation = 'summaryOnly'
  if (bucket) params.departAt = bucket
  if (avoid) params.avoid = 'tollRoads'
  const url = endpoint(base + '/routing/1/calculateRoute/' + path + '/json',params)
  return client.get<RoutingResponse>('TomTom',detailed?'Detailed routing':'Routing fallback pair',[path,bucket,vehicle,avoid].join('|'),url,signal,undefined,{ttlMs:detailed?60000:0})
}
export async function routingCost(client: ApiClient,key: string,a: Point,b: Point,time: number,vehicle: Vehicle,avoid: boolean,signal: AbortSignal) {
  const summary = (await routingRequest(client,key,a,b,time,vehicle,avoid,signal,false)).routes?.[0]?.summary
  if (!summary || !Number.isFinite(summary.travelTimeInSeconds) || summary.travelTimeInSeconds<0 ||
      !Number.isFinite(summary.lengthInMeters) || summary.lengthInMeters<0) return null
  return {seconds:summary.travelTimeInSeconds,meters:summary.lengthInMeters}
}
export async function route(client: ApiClient, key: string, a: Point, b: Point, time: number, vehicle: Vehicle, avoid: boolean, signal: AbortSignal): Promise<Leg[]> {
  const response = await routingRequest(client,key,a,b,time,vehicle,avoid,signal,true)
  const legs = parseRoutes(response)
  if (!legs.length) throw new ApiError('Request rejected')
  return legs.map(leg => ({...leg,received:client.timestamp(response),coarseTraffic: time < Date.now()-60000}))
}
const incidentNames: Record<number,string> = {1:'Accident',6:'Congestion',7:'Lane closed',8:'Road closure',9:'Roadworks',14:'Broken-down vehicle'}
export async function incidents(client: ApiClient, key: string, geometry: Point[], signal: AbortSignal) {
  const lats = geometry.map(p => p[0])
  const lons = geometry.map(p => p[1])
  const bbox = [Math.floor((Math.min(...lons)-0.002)*100)/100,Math.floor((Math.min(...lats)-0.002)*100)/100,Math.ceil((Math.max(...lons)+0.002)*100)/100,Math.ceil((Math.max(...lats)+0.002)*100)/100].join(',')
  const data = await client.get<IncidentResponse>('TomTom','Traffic incidents',bbox,endpoint(base+'/traffic/services/5/incidentDetails',{key,bbox,fields:'{incidents{type,geometry{type,coordinates},properties{id,iconCategory,startTime,endTime}}}',timeValidityFilter:'present'}),signal)
  if (!Array.isArray(data.incidents)) throw new ApiError('Request rejected')
  let complete = true
  const items: Incident[] = data.incidents.flatMap(({geometry,properties}) => {
    if (!geometry || !properties || !Array.isArray(geometry.coordinates) || !['Point','LineString'].includes(geometry.type)) {
      complete = false
      return []
    }
    const coords = geometry.type === 'Point' ? [geometry.coordinates as number[]] : geometry.coordinates as number[][]
    const path = coords.map(([lon,lat]): Point => [lat,lon]).filter(validPoint)
    if (!path.length || !Number.isFinite(properties.iconCategory)) { complete = false; return [] }
    return [{id:properties.id,type:incidentNames[properties.iconCategory] ?? 'Traffic restriction / incident', closure:properties.iconCategory===8,path,start:properties.startTime,end:properties.endTime}]
  })
  return {items,complete,received:client.timestamp(data)}
}
