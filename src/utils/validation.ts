import type {Plan, Point} from '../types'

export function validAddress(address: string) {
  return address.trim().length >= 4 && /[\p{L}\p{N}]/u.test(address)
}
export function validPoint(point: Point | undefined): point is Point {
  return !!point && point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180
}

export function inspectPlan(plan: Plan, coordinates = true) {
  const issues: Record<string, string[]> = {}
  const add = (id: string, issue: string) => (issues[id] ??= []).push(issue)
  if (plan.stops.length < 1 || plan.stops.length > 10) add('plan', 'Enter 1–10 destinations.')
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

  return issues
}
export function validatePlan(plan: Plan) {
  return Object.values(inspectPlan(plan))[0]?.[0] ?? ''
}
