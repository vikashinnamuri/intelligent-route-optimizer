import type {Plan} from '../types'
import type {Matrix} from '../optimization/matrix'
import {shortlist} from '../optimization/routeOptimizer'
self.onmessage = ({data}:MessageEvent<{plan:Plan;matrix:Matrix;limit:number}>) => {
  self.postMessage(shortlist(data.plan,data.matrix,data.limit))
}
