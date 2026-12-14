import type {Leg, Point, Toll, Vehicle} from '../../types'
import {meters, pointToPath, sample} from '../../utils/geo'
import {ApiClient, ApiError} from '../client'

type GoogleResponse = {routes?: {distanceMeters?: number; polyline?: {encodedPolyline?: string}; travelAdvisory?: {tollInfo?: {estimatedPrice?: {currencyCode: string; units?: string; nanos?: number}[]}}}[]}
export function decodePolyline(encoded: string): Point[] {
  const result: Point[] = []
  let index = 0
  let latitude = 0
  let longitude = 0
  function next() {
    let value = 0
    let shift = 0
    let byte: number
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid route polyline')
      byte = encoded.charCodeAt(index++) - 63
      value |= (byte & 31) << shift
      shift += 5
    } while (byte >= 32)
    return value & 1 ? ~(value >> 1) : value >> 1
  }
  while (index < encoded.length) {
    latitude += next()
    longitude += next()
    result.push([latitude/1e5,longitude/1e5])
  }
  return result
}
function matching(a: Point[], b: Point[], distance: number) {
  if (a.length < 2 || b.length < 2 || meters(a[0], b[0]) > 20 || meters(a.at(-1)!, b.at(-1)!) > 20) return false
  // Require the complete polylines and ordered, distance-based samples to agree in both directions.
  const tolerance = 12
  const samples = Math.max(10, Math.min(80, Math.ceil(distance/60)))
  for (let i=0; i <= samples; i++) {
    if (meters(sample(a,i/samples),sample(b,i/samples)) > tolerance * 2) return false
  }
  return a.every(p => pointToPath(p,b) <= tolerance) && b.every(p => pointToPath(p,a) <= tolerance)
}
export function parseToll(data: GoogleResponse, leg: Leg): Toll | null {
  for (const route of data.routes ?? []) {
    const prices = route.travelAdvisory?.tollInfo?.estimatedPrice
    if (!prices || prices.length !== 1 || !route.polyline?.encodedPolyline || !route.distanceMeters) continue
    if (Math.abs(route.distanceMeters-leg.meters) > Math.max(20,leg.meters*0.035)) continue
    try {
      if (!matching(leg.geometry, decodePolyline(route.polyline.encodedPolyline),leg.meters)) continue
    } catch { continue }
    const price = prices[0]
    const amount = Number(price.units ?? 0) + (price.nanos ?? 0) / 1e9
    if (/^[A-Z]{3}$/.test(price.currencyCode) && Number.isFinite(amount) && amount >= 0) return {amount, currency:price.currencyCode}
  }
  return null
}
export async function googleRoute(client: ApiClient,key: string,a: Point,b: Point,time: number,avoid: boolean,signal: AbortSignal, test = false) {
  if (!key) throw new ApiError('Not configured')
  const point = ([latitude,longitude]: Point) => ({location:{latLng:{latitude,longitude}}})
  const body = JSON.stringify({
    origin:point(a),destination:point(b),travelMode:'DRIVE',routingPreference:'TRAFFIC_AWARE',routeModifiers:{avoidTolls:avoid},
    ...(time > Date.now()+60000 ? {departureTime:new Date(Math.ceil(time/60000)*60000).toISOString()} : {}),
    ...(test ? {} : {extraComputations:['TOLLS'],polylineQuality:'HIGH_QUALITY',computeAlternativeRoutes:true})
  })
  const request = await client.get<GoogleResponse>('Google Routes',test?'Connection test':'Toll estimate',body,new URL('https://routes.googleapis.com/directions/v2:computeRoutes'),signal,{
    method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':test?'routes.distanceMeters':'routes.distanceMeters,routes.polyline.encodedPolyline,routes.travelAdvisory.tollInfo'},body
  },{ttlMs:test?0:60000})
  if (!request.routes?.length) throw new ApiError('Request rejected')
  return request
}
export async function toll(client: ApiClient,key: string,a: Point,b: Point,leg: Leg,time: number,vehicle: Vehicle,avoid: boolean,signal: AbortSignal) {
  if (!key || vehicle !== 'car' || !leg.tollSections.length) return null
  return parseToll(await googleRoute(client,key,a,b,time,avoid,signal),leg)
}
