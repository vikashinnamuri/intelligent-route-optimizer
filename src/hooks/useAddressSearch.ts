import {useCallback, useEffect, useRef, useState} from 'react'
import type {Mode, Place} from '../types'
import type {ApiClient} from '../services/client'
import {resolveAddress, type AddressLookup} from '../services/geocoding'

export function useAddressSearch(client: ApiClient, mode: Mode, key: string) {
  const [lookups, setLookups] = useState<Record<string, AddressLookup>>({})
  const records = useRef<Record<string, AddressLookup>>({})
  const inflight = useRef(new Map<string, {query: string; controller: AbortController; task: Promise<AddressLookup>}>())
  const put = useCallback((id: string, lookup?: AddressLookup) => {
    const next = {...records.current}
    if (lookup) next[id] = lookup
    else delete next[id]
    records.current = next
    setLookups(next)
  }, [])
  const invalidate = useCallback((id: string) => {
    inflight.current.get(id)?.controller.abort()
    inflight.current.delete(id)
    put(id)
  }, [put])
  const reset = useCallback(() => {
    for (const record of inflight.current.values()) record.controller.abort()
    inflight.current.clear()
    records.current = {}
    setLookups({})
  }, [])
  useEffect(() => {
    const running = inflight.current
    return () => {
      for (const record of running.values()) record.controller.abort()
      running.clear()
    }
  }, [])
  const search = useCallback((place: Place, retry = false, overrideMode?: Mode) => {
    const query = place.address.trim()
    const pending = inflight.current.get(place.id)
    if (pending?.query === query) return pending.task
    const cached = records.current[place.id]
    if (cached?.query === query && !cached.pending && !retry) return Promise.resolve(cached)
    pending?.controller.abort()
    const controller = new AbortController()
    put(place.id, {query, pending: true, matches: []})
    const task = resolveAddress(client, overrideMode ?? mode, key, query, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) put(place.id, result)
        return result
      })
      .catch((): AddressLookup => ({query, matches: [], error: 'Address search cancelled.'}))
      .finally(() => {
        if (inflight.current.get(place.id)?.controller === controller) inflight.current.delete(place.id)
      })
    inflight.current.set(place.id, {query, controller, task})
    return task
  }, [client, key, mode, put])
  return {lookups, search, invalidate, reset}
}
