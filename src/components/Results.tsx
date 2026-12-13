import {Activity,Clock3,CloudSun,Coins,Flag,ShieldAlert,Waypoints} from 'lucide-react'
import {metrics} from '../types'
import type {Candidate, Metric, Result} from '../types'
import {riskLabel} from '../services/openweather'
import {formatPlanTime,type PlanTimeZone} from '../utils/time'
import {excessiveWaitMinutes} from '../utils/validation'

export const metricNames:Record<Metric,string> = {duration:'Travel duration',traffic:'Traffic risk',distance:'Travel distance',toll:'Toll charges',weather:'Weather risk',priority:'Destination priority'}
export function duration(seconds:number) {
  const total=Math.round(seconds/60)
  return total>=60 ? Math.floor(total/60)+' h '+total%60+' min' : total+' min'
}
const distance = (meters:number) => (meters/1000).toFixed(1)+' km'
const price = (route:Candidate) => route.toll ? new Intl.NumberFormat(undefined,{style:'currency',currency:route.toll.currency}).format(route.toll.amount) : 'Unavailable'
const closureLabel = (route:Candidate) => route.closure==='blocked'?'Closure reported':route.closure==='unverified'?'Unverified':'No match in feed'
export function MetricCards({route}: {route?:Candidate|null}) {
  const tollRoad=route?.legs.some(item=>item.leg.tollSections.length)
  const late=route?.timeline.filter(item=>item.late).length
  const data = [
    {label:'Travel duration',icon:Clock3,value:route?duration(route.driving):'—',note:route?duration(route.elapsed)+' incl. service and wait':'Driving time'},
    {label:'Traffic delay',icon:Activity,value:route?.delay==null?(route?'Unavailable':'—'):duration(route.delay),note:route?.noTraffic==null?'No-traffic baseline unavailable':duration(route.noTraffic)+' without traffic'},
    {label:'Travel distance',icon:Waypoints,value:route?distance(route.distance):'—',note:'Provider road distance'},
    {label:'Road closures',icon:ShieldAlert,value:route?closureLabel(route):'—',note:'Coverage depends on incident feed'},
    {label:'Estimated tolls',icon:Coins,value:route?price(route):'—',note:tollRoad?'Toll sections detected':route?'No toll section reported':'Geometry-matched estimate'},
    {label:'Weather risk',icon:CloudSun,value:route?.weather==null?(route?'Unavailable':'—'):riskLabel(route.weather),note:route?.weatherComplete?'All selected samples covered':'Incomplete or unavailable coverage'},
    {label:'Priority compliance',icon:Flag,value:route?(late?late+' late':'On schedule'):'—',note:route?route.timeline.filter(item=>['Critical','High'].includes(item.stop.priority)).length+' critical or high-priority stops':'Stop order and deadlines'}
  ]
  return <div className="metric-grid">{data.map(({label,icon:Icon,value,note})=><article className="metric-card" key={label}><Icon size={19}/><small>{label}</small><strong>{value}</strong><span>{note}</span></article>)}</div>
}
export function Comparison({results,active,setActive,common,poolSize}: {results:Result[];active:number;setActive:(index:number)=>void;common:Metric[];poolSize:number}) {
  const original=results[0]?.route
  const chosen=results[active]?.route
  const balanced=results[3]?.route
  const difference = (base:number,value:number) => {
    if (!base) return '—'
    const percent=(base-value)/base*100
    return Math.abs(percent)<0.05?'Same':Math.abs(percent).toFixed(1)+'% '+(percent>0?'less':'more')
  }
  return <>
    <section className="panel">
      <div className="panel-heading"><div><h2>Route comparison</h2><p>Results for the shortlisted sequences and available road alternatives.</p></div></div>
      <div className="table-scroll"><table><thead><tr>{['Route','Driving','Journey','Distance','Tolls','Closure check','Score'].map(cell=><th scope="col" key={cell}>{cell}</th>)}</tr></thead>
        <tbody>{results.map(({label,route},index)=><tr key={label} className={active===index?'active-row':''}>
          <th scope="row"><button className="text-button" disabled={!route||!!route.error} onClick={()=>setActive(index)}>{label}</button>{route?.violations.length ? <small className="danger">{route.violations.join(' ')}</small> : null}{route?.error && <small className="danger">{route.error}</small>}</th>
          {route&&!route.error?<><td>{duration(route.driving)}</td><td>{duration(route.elapsed)}{index>0&&original&&!original.error&&<small>{difference(original.elapsed,route.elapsed)}</small>}</td><td>{distance(route.distance)}{index>0&&original&&!original.error&&<small>{difference(original.distance,route.distance)}</small>}</td><td>{price(route)}</td><td>{closureLabel(route)}</td><td>{route.score?.toFixed(3)??'—'}</td></>:<td colSpan={6}>{route?.error?'Evaluation incomplete':'No eligible result'}</td>}
        </tr>)}</tbody>
      </table></div>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>Optimization explanation</h2><p>Lower weighted scores are preferred within the same evidence set.</p></div></div>
      <div className="panel-content prose-block">
        {balanced ? <>
          <p>The balanced route ranked first among {poolSize} eligible {poolSize===1?'candidate':'candidates'}. Its score is {balanced.score?.toFixed(3)??'unavailable'}, with {Math.round(balanced.coverage*100)}% of the configured weight covered by comparable evidence. {balanced.closure==='unverified'?'Confidence is limited because closure checks could not be completed.':balanced.coverage>=0.8?'Most configured weight is covered.':'Confidence is limited by incomplete metric coverage.'}</p>
          <p>Included metrics · {common.map(metric=>metricNames[metric]).join(', ') || 'None'}. {metrics.filter(metric=>!common.includes(metric)).length>0 && 'Excluded across the comparison · '+metrics.filter(metric=>!common.includes(metric)).map(metric=>metricNames[metric]).join(', ')+'.'}</p>
          {original && chosen && !original.error && !chosen.error && <p>The selected route has {difference(original.elapsed,chosen.elapsed).toLowerCase()} elapsed time and {difference(original.distance,chosen.distance).toLowerCase()} distance versus the original. Traffic scoring measures concentrated delay on the worst leg. Closures and mandatory deadlines can disqualify a route.</p>}
        </>:<p>There is no eligible optimized route. Review the route errors and hard constraints in the comparison.</p>}
        <p>The shortlist uses directed road costs, priority-aware nearest neighbor, 2-opt, swaps and relocations. Small sets also use exhaustive matrix-order search. The final result is best among evaluated candidates.</p>
      </div>
    </section>
  </>
}
export function Timeline({route,zone}: {route:Candidate;zone?:PlanTimeZone}) {
  const time = (timestamp:number) => formatPlanTime(timestamp,zone)
  return <section className="panel">
    <div className="panel-heading"><div><h2>Journey timeline</h2><p>{zone ?? 'Local device time'} · arrival, waiting and service</p></div></div>
    <ol className="timeline panel-content">{route.timeline.map((item,index)=><li key={item.stop.id}><span className="stop-icon">{index+1}</span><div><strong>{item.stop.name||item.stop.address}</strong><small>{time(item.arrival)} → {time(item.departure)} · {item.stop.minutes} min service{item.wait?' · '+duration(item.wait/1000)+' wait':''}{item.late?' · '+duration(item.late/1000)+' late':''}</small></div><span className={'priority '+item.stop.priority.toLowerCase()}>{item.stop.priority}</span></li>)}</ol>
    {route.timeline.some(item=>item.wait>excessiveWaitMinutes*60000)&&<p className="panel-content wait-warning">At least one stop has a predicted wait of more than 2 hours.</p>}
    {route.legs.at(-1)?.end && route.legs.length>route.timeline.length && <p className="panel-content">Return to start · {time(route.legs.at(-1)!.end)}</p>}
    <details className="panel-content leg-details"><summary>Leg details and observations</summary>{route.legs.map((item,index)=><article key={index}>
      <strong>Leg {index+1}</strong><p>{distance(item.leg.meters)} · {duration(item.leg.seconds)} driving · {item.leg.delay===null?'traffic delay unavailable':duration(item.leg.delay)+' traffic delay · '+Math.round(item.leg.delay/Math.max(1,item.leg.seconds)*100)+'% delay share'} · {item.leg.noTraffic===null?'baseline unavailable':duration(item.leg.noTraffic)+' without traffic'}</p>
      {(item.leg.received || item.incidentReceived) && <p>{item.leg.received?'Routing retrieved '+time(item.leg.received):''}{item.incidentReceived?' · Incident feed retrieved '+time(item.incidentReceived):''}</p>}
      {!!item.leg.alternatives.length && <p>Provider alternatives · {item.leg.alternatives.map(distance).join(' · ')}</p>}
      {!!item.incidents.length && <p>{item.incidents.map(incident=>incident.type+(incident.start?' from '+time(Date.parse(incident.start)):'')+(incident.end?' until '+time(Date.parse(incident.end)):'')).join(' · ')}</p>}
      {item.weather.map((sample,j)=><p key={j}>{sample.forecast?'Forecast':'Current observation'} · {time(sample.time)} · {sample.condition} · {sample.temperature} °C · rain {sample.rain===null?'unavailable':sample.rain+' mm/h'} · wind {sample.wind} m/s · visibility {sample.visibility===null?'unavailable':sample.visibility+' m'}</p>)}
    </article>)}</details>
  </section>
}
