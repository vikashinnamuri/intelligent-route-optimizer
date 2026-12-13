import type {Mode, Place} from '../types'
import {validPoint} from '../utils/validation'
import {ApiClient, ApiError} from './client'
import {demoMatches} from './demo'
import {geocode} from './tomtom'

export type AddressLookup = {query: string; matches: Place[]; pending?: boolean; error?: string}
export function distinctMatches(matches: Place[]) {
  const coordinates = new Set<string>()
  return matches.filter(({point}) => {
    if (!validPoint(point)) return false
    const key = point.map(value => value.toFixed(5)).join(',')
    if (coordinates.has(key)) return false
    coordinates.add(key)
    return true
  })
}

export function confirmAddress<T extends Place>(place: T, match: Place): T {
  return {...place, address: match.address, point: match.point}
}

export function unambiguousMatch(query:string, matches:Place[], chennai:boolean) {
  if (matches.length===1) return matches[0]
  if (!chennai) return undefined
  // The Chennai fixture supplies neighborhood names. TomTom also lists nearby streets
  // and sub-neighborhoods. Accept only a unique exact locality in the requested city.
  const name = query.split(',')[0].trim().toLowerCase()
  const exact = matches.filter(match => {
    const [locality,...region] = match.address.toLowerCase().split(',')
    return name===locality.trim() && /\bchennai\b/.test(region.join(','))
  })
  return exact.length===1 ? exact[0] : undefined
}

export async function resolveAddress(client: ApiClient, mode: Mode, key: string, query: string, signal: AbortSignal): Promise<AddressLookup> {
  try {
    const matches = distinctMatches(mode === 'Demo' ? demoMatches(query) : await geocode(client, key, query, signal))
    return {query, matches, error: matches.length ? undefined : 'No matching addresses. Check the spelling or enter coordinates manually.'}
  } catch (error) {
    signal.throwIfAborted()
    const detail = error instanceof ApiError ? error.status + (error.code ? ' (HTTP ' + error.code + ')' : '') : 'Address search failed'
    return {query, matches: [], error: detail + '. Try again or enter coordinates manually.'}
  }
}
