import type {Incident, Leg, Stop} from '../types'
import {pathsMeet} from '../utils/geo'

export function incidentMatch(leg: Leg, incidents: Incident[], start: number, end: number) {
  const matches: Incident[] = []
  let blocked = false
  let uncertain = false
  for (const incident of incidents) {
    const open = Date.parse(incident.start ?? '')
    const close = Date.parse(incident.end ?? '')
    if ((Number.isFinite(open) && open>end) || (Number.isFinite(close) && close<start) || !pathsMeet(leg.geometry,incident.path)) continue
    matches.push(incident)
    if (!incident.closure) continue
    if (!Number.isFinite(close) && start > Date.now()+3600000) uncertain = true
    else blocked = true
  }
  return {matches,blocked,uncertain}
}
export function visitStop(stop:Stop, arrival:number) {
  const start = Math.max(arrival, Date.parse(stop.ready)||0)
  return {stop, arrival, departure:start+stop.minutes*60000, wait:start-arrival, late:Math.max(0,arrival-(Date.parse(stop.deadline)||Infinity))}
}
