import type {Mode, Plan, Point} from '../types'
import {planTime} from './time'

export const excessiveWaitMinutes = 120
export function validAddress(address: string) {
  return address.trim().length >= 4 && /[\p{L}\p{N}]/u.test(address)
}
export function validPoint(point: Point | undefined): point is Point {
  return !!point && point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180
}

export function inspectPlan(plan: Plan, mode: Mode, coordinates = true, now = Date.now()) {
  const issues: Record<string, string[]> = {}
  const warnings: Record<string, string> = {}
  const add = (id: string, issue: string) => (issues[id] ??= []).push(issue)
  const departure = planTime(plan.departure, plan.timeZone)
  if (plan.stops.length < 1 || plan.stops.length > 10) add('plan', 'Enter 1–10 destinations.')
  if (!Number.isFinite(departure)) add('departure', 'Enter a valid departure date and time.')
  else if (mode === 'Live' && departure < now) add('departure', 'Departure must be in the future in Live mode.')
  if (plan.fixedEnd && !plan.stops.some(stop => stop.id === plan.fixedEnd)) add('plan', 'Select an existing final stop.')
  if (plan.fixedEnd && plan.returnToStart) add('plan', 'Choose either a fixed final stop or a return to start.')

  const seen = new Map<string, string>()
  for (const place of [plan.start, ...plan.stops]) {
    if (!validPoint(place.point)) {
      if (!validAddress(place.address)) add(place.id, 'Enter a complete address or provide manual coordinates.')
      else if (coordinates) add(place.id, 'Confirm a location or enter valid coordinates.')
      continue
    }
    const key = place.point.map(number => number.toFixed(5)).join(',')
    const previous = seen.get(key)
    if (previous) add(place.id, 'Duplicate coordinates match ' + previous + '.')
    else seen.set(key, place.name || place.address)
  }

  for (const stop of plan.stops) {
    if (!Number.isFinite(stop.minutes) || stop.minutes < 0 || stop.minutes > 1440) add(stop.id, 'Service time must be 0–1440 minutes.')
    const ready = planTime(stop.ready, plan.timeZone)
    const deadline = planTime(stop.deadline, plan.timeZone)
    if (stop.ready && !Number.isFinite(ready)) add(stop.id, 'Enter a valid earliest service time.')
    if (stop.deadline && !Number.isFinite(deadline)) add(stop.id, 'Enter a valid arrival deadline.')
    if (deadline <= departure) add(stop.id, 'Arrival deadline must be after departure.')
    if (ready >= deadline) add(stop.id, 'Earliest service time must be before the arrival deadline.')
    if (stop.hard && !stop.deadline) add(stop.id, 'Enter an arrival deadline for a mandatory deadline.')
    if (ready - departure > excessiveWaitMinutes * 60000) warnings[stop.id] = 'Service starts more than 2 hours after departure. An early arrival may require a long wait.'
  }

  return {issues, warnings}
}
export function validatePlan(plan: Plan) {
  return Object.values(inspectPlan(plan, 'Demo').issues)[0]?.[0] ?? ''
}
