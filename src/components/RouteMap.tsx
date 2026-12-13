import {useEffect} from 'react'
import {CircleMarker,MapContainer,Marker,Polyline,Popup,TileLayer,useMap} from 'react-leaflet'
import {divIcon} from 'leaflet'
import {Layers3} from 'lucide-react'
import type {Candidate, Plan, Point, Result} from '../types'
import {validPoint} from '../utils/validation'
import {formatPlanTime} from '../utils/time'
import 'leaflet/dist/leaflet.css'

const center: Point = [37.781,-122.409]
const chennai: Point = [13.046,80.239]
const colors=['#65758b','#05765f','#5e57aa','#087c84']
const marker = (value:string,start=false) => divIcon({className:'number-marker '+(start?'map-start':''),html:value,iconSize:[31,31],iconAnchor:[16,16]})
function MapBounds({points,showChennai}: {points:Point[];showChennai:boolean}) {
  const map=useMap()
  const serialized=JSON.stringify(points)
  useEffect(() => {
    const positions: Point[] = JSON.parse(serialized)
    function fit() {
      map.invalidateSize({pan:false})
      if (positions.length>1) map.fitBounds(positions,{padding:[32,32],maxZoom:14,animate:false})
      else if (positions.length===1) map.setView(positions[0],13,{animate:false})
      else map.setView(showChennai?chennai:center,12,{animate:false})
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  },[map,serialized,showChennai])
  return null
}
export function RouteMap({plan,results,active,setActive,mode}: {plan:Plan;results:Result[];active:number;setActive:(index:number)=>void;mode:string}) {
  const chosen=results[active]?.route
  const points=[plan.start,...plan.stops].map(item=>item.point).filter(validPoint)
  const ordered = chosen?.order ?? plan.stops.map((_,index)=>index+1)
  const overlays: {candidate:Candidate;color:string;index:number}[] = []
  results.forEach(({route},index) => {
    if (route && index!==active && (route!==chosen || index===0) && !overlays.some(entry=>entry.candidate===route)) overlays.push({candidate:route,color:colors[index],index})
  })
  if (chosen) overlays.push({candidate:chosen,color:active===0?colors[0]:'#08765a',index:active})
  return <section className="panel map-panel">
    <div className="panel-heading"><div><h2>Route map</h2><p>{mode==='Demo'?'Simulated routes · San Francisco example':'Road geometry and available overlays'}</p></div><Layers3 size={21}/></div>
    <div className="map-wrap"><MapContainer center={center} zoom={12} scrollWheelZoom={false}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' maxZoom={19}/>
      <MapBounds showChennai={plan.timeZone==='Asia/Kolkata'} points={[...points,...(chosen?.legs.flatMap(item=>item.leg.geometry) ?? [])]}/>
      {overlays.flatMap(({candidate,color,index}) => candidate.legs.map((item,j) => <Polyline key={index+'-'+j} positions={item.leg.geometry} pathOptions={{color,weight:index===0 && candidate===chosen && index!==active?8:index===active?5:3,opacity:index===active?0.9:0.56,dashArray:index===0?'7 9':undefined}}><Popup>{results[index].label} · leg {j+1}</Popup></Polyline>))}
      {validPoint(plan.start.point)&&<Marker position={plan.start.point} icon={marker('S',true)}><Popup>{plan.start.address || plan.start.name || 'Starting location'}</Popup></Marker>}
      {ordered.map((value,index) => {
        const stop=plan.stops[value-1]
        return stop && validPoint(stop.point) ? <Marker key={stop.id} position={stop.point} icon={marker(String(index+1))}><Popup>{stop.name||stop.address} · {stop.priority}</Popup></Marker> : null
      })}
      {chosen?.legs.flatMap((item,i) => [
        ...item.incidents.filter(incident=>incident.path.length).map((incident,j)=><CircleMarker key={i+'-i'+j} center={incident.path[0]} radius={7} pathOptions={{color:'#bb3d29',fillOpacity:0.8}}><Popup>{incident.type}{incident.end?' until '+formatPlanTime(Date.parse(incident.end),plan.timeZone):''}</Popup></CircleMarker>),
        ...item.weather.map((weather,j)=><CircleMarker key={i+'-w'+j} center={weather.point} radius={5} pathOptions={{color:'#315dac',fillOpacity:0.8}}><Popup>{weather.condition} · {weather.temperature} °C</Popup></CircleMarker>),
        ...item.leg.tollSections.map((path,j)=><Polyline key={i+'-t'+j} positions={path} pathOptions={{color:'#c77921',weight:6,dashArray:'3 6'}}><Popup>Provider-reported toll section</Popup></Polyline>)
      ])}
    </MapContainer></div>
    <div className="map-legend">{results.map((result,index) => <button key={result.label} type="button" className={'chip '+(active===index?'selected':'')} disabled={!result.route||!!result.route.error} onClick={()=>setActive(index)}>{result.label}</button>)}
      {!chosen && <span className="muted small">Confirm stops and optimize to draw route lines.</span>}
    </div>
    {results.some(result=>result.route&&!result.route.error)&&<p className="map-key small muted">Dashed gray · original route. Solid · optimized routes.</p>}
  </section>
}
