import type {Plan} from '../types'
import type {Matrix} from './matrix'

export function nearestNeighbor(plan: Plan, matrix: Matrix, emphasis: number, seed?:number) {
  const fixedEnd = plan.stops.findIndex(stop => stop.id===plan.fixedEnd) + 1
  const remaining = new Set(plan.stops.map((_,index) => index+1).filter(index => index!==fixedEnd))
  const result: number[] = []
  let previous = 0
  while (remaining.size) {
    const rank = (index:number) => {
      const leg = matrix[previous][index]
      return leg ? leg.seconds+emphasis*leg.meters/9 : Infinity
    }
    const next = !result.length && seed && remaining.has(seed) ? seed : [...remaining].sort((a,b) => rank(a)-rank(b))[0]
    result.push(next)
    remaining.delete(next)
    previous = next
  }
  return fixedEnd ? [...result,fixedEnd] : result
}
