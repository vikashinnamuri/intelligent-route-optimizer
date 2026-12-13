import type {Leg} from '../types'
export type Matrix = (Pick<Leg,'seconds'|'meters'> | null)[][]
export async function buildMatrix(size: number, fetchLeg: (from:number,to:number) => Promise<Pick<Leg,'seconds'|'meters'> | null>, signal: AbortSignal) {
  const matrix: Matrix = Array.from({length:size},() => Array(size).fill(null))
  const pairs = matrix.flatMap((row,from) => row.map((_,to) => [from,to]).filter(([,to]) => from!==to))
  let cursor = 0
  await Promise.allSettled(Array.from({length:3}, async () => {
    while (cursor < pairs.length) {
      signal.throwIfAborted()
      const [from,to] = pairs[cursor++]
      matrix[from][to] = await fetchLeg(from,to)
    }
  })).then(results => {
    for (const result of results) if (result.status === 'rejected') throw result.reason
  })
  return matrix
}
