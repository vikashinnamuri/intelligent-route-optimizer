import type {Point} from '../types'
export function meters(a: Point, b: Point) {
  const rad = Math.PI / 180
  const x = Math.sin((b[0] - a[0]) * rad / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(x)))
}
export function pointToPath(point: Point, path: Point[]) {
  const scale = Math.cos(point[0] * Math.PI / 180)
  let nearest = Infinity
  for (let index = 0; index < path.length; index++) {
    const a = path[index]
    const b = path[index + 1] ?? a
    const x = (b[1] - a[1]) * scale
    const y = b[0] - a[0]
    const fraction = x || y ? Math.max(0, Math.min(1, ((point[1] - a[1]) * scale * x + (point[0] - a[0]) * y) / (x*x + y*y))) : 0
    nearest = Math.min(nearest, meters(point, [a[0] + fraction * y, a[1] + fraction * (b[1] - a[1])]))
  }
  return nearest
}
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) => (q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
  return side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0
}
export function pathsMeet(a: Point[], b: Point[], tolerance = 22) {
  return a.some(point => pointToPath(point,b) <= tolerance) ||
    b.some(point => pointToPath(point,a) <= tolerance) ||
    a.some((point,i) => i > 0 && b.some((other,j) => j > 0 && crosses(a[i-1],point,b[j-1],other)))
}
export function sample(path: Point[], fraction: number): Point {
  const segments = path.slice(1).map((point, i) => meters(path[i], point))
  let remaining = segments.reduce((a,b) => a+b,0) * fraction
  for (const [i,length] of segments.entries()) {
    if (length > 0 && remaining <= length) return [path[i][0]+(path[i+1][0]-path[i][0])*remaining/length, path[i][1]+(path[i+1][1]-path[i][1])*remaining/length]
    remaining -= length
  }
  return path[path.length-1]
}
