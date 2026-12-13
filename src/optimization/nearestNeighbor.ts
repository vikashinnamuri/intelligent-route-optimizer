import {priorityValue} from '../types'
import type {Plan} from '../types'
import type {Matrix} from './matrix'

export function nearestNeighbor(plan: Plan, matrix: Matrix, emphasis: number, seed?:number) {
  const fixedEnd = plan.stops.findIndex(stop => stop.id===plan.fixedEnd) + 1
  const remaining = new Set(plan.stops.map((_,index) => index+1).filter(index => index!==fixedEnd))
  const result: number[] = []
  let previous = 0
  let time = Date.parse(plan.departure)
  while (remaining.size) {
    const rank = (index:number) => {
      const stop = plan.stops[index-1]
      const leg = matrix[previous][index]
      if (!leg) return Infinity
      const arrival = time + leg.seconds*1000
      const deadline = Date.parse(stop.deadline)
      const urgency = Number.isFinite(deadline) ? Math.max(0, 1-(deadline-arrival)/3600000) : 0
      return (leg.seconds+emphasis*leg.meters/9)/(priorityValue[stop.priority]**(emphasis/3)) - urgency*300
    }
    const next = !result.length && seed && remaining.has(seed) ? seed : [...remaining].sort((a,b) => rank(a)-rank(b))[0]
    result.push(next)
    remaining.delete(next)
    const stop = plan.stops[next-1]
    time = Math.max(time+(matrix[previous][next]?.seconds ?? 3600)*1000,Date.parse(stop.ready)||0)+stop.minutes*60000
    previous = next
  }
  return fixedEnd ? [...result,fixedEnd] : result
}
