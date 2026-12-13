export function* neighbors(order: number[], free: number) {
  for (let i=0; i<free; i++) {
    for (let j=i+1; j<free; j++) {
      yield [...order.slice(0,i), ...order.slice(i,j+1).reverse(), ...order.slice(j+1)]
      const swapped = [...order]
      ;[swapped[i],swapped[j]] = [swapped[j],swapped[i]]
      yield swapped
      for (const [from,to] of [[i,j],[j,i]]) {
        const moved = [...order]
        moved.splice(to,0,moved.splice(from,1)[0])
        yield moved
      }
    }
  }
}
export function improve(order: number[], free: number, cost: (order:number[]) => number, visit: (order:number[]) => void) {
  let current = order
  for (let iteration=0; iteration<12; iteration++) {
    let best = current
    let bestCost = cost(current)
    for (const next of neighbors(current,free)) {
      visit(next)
      const value = cost(next)
      if (value < bestCost) {best=next;bestCost=value}
    }
    if (best === current) break
    current = best
  }
  return current
}
