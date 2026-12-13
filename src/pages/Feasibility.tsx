import {ClipboardCheck,Terminal} from 'lucide-react'
import type {Workspace} from '../hooks/useWorkspace'
import type {Candidate,Provider,Trace} from '../types'
import {stages,type Stage,type StageLog} from '../services/stages'

const report: {label:string;provider:Provider|null;operations:string[];lookup:(route:Candidate)=>boolean;partial:(route:Candidate)=>boolean;limits:string}[] = [
  {label:'Travel duration',provider:'TomTom',operations:['Detailed routing'],lookup:r=>r.legs.length>0,partial:r=>r.legs.some(l=>l.leg.coarseTraffic),limits:'Route estimates depend on departure time, vehicle and traffic coverage.'},
  {label:'Real-time traffic',provider:'TomTom',operations:['Detailed routing','Traffic incidents'],lookup:r=>r.delay!==null||r.noTraffic!==null,partial:r=>r.delay===null||r.noTraffic===null||r.closure==='unverified',limits:'Congestion concentration scores only the highest-share leg. Future estimates can rely on historical patterns.'},
  {label:'Travel distance',provider:'TomTom',operations:['Detailed routing'],lookup:r=>r.legs.length>0,partial:()=>false,limits:'Provider road geometry and metre distances. Alternative routes depend on provider availability.'},
  {label:'Road closures',provider:'TomTom',operations:['Traffic incidents'],lookup:r=>r.legs.some(l=>l.closure!=='unverified'||l.incidents.length>0),partial:r=>r.closure==='unverified',limits:'The feed covers reported current incidents. Nearby parallel roads or grade-separated crossings can be ambiguous. Future coverage is unverified.'},
  {label:'Toll charges',provider:'Google Routes',operations:['Toll estimate'],lookup:r=>!!r.toll||r.legs.some(l=>l.leg.tollSections.length>0),partial:r=>!r.toll,limits:'Google pricing requires a compatible car route, equivalent geometry and regional coverage. TomTom supplies toll sections.'},
  {label:'Weather conditions',provider:'OpenWeather',operations:['Current weather','3-hour forecast'],lookup:r=>r.weather!==null,partial:r=>!r.weatherComplete,limits:'5-day forecasts arrive in 3-hour periods. Spatial and time sampling can miss localized changes.'},
  {label:'Destination priority',provider:null,operations:[],lookup:r=>r.timeline.length>0,partial:r=>r.timeline.length!==r.order.length,limits:'The browser evaluates weighted arrivals and hard deadlines using routed durations.'}
]
function stamp(value:string) {return new Date(value).toLocaleString()}
export function Feasibility({workspace,active}:{workspace:Workspace;active:number}) {
  const route=workspace.selection.results[active]?.route
  const {mode,client}=workspace
  return <div className="stack">
    <section className="panel"><div className="panel-heading"><div><h2>Feasibility report</h2><p>{mode==='Demo'?'Demo mode · simulated fixtures. Live validation is pending in this view.':'Live mode · evidence from browser requests and the selected route.'}</p></div><ClipboardCheck size={21}/></div>
      <div className="report-grid">{report.map(item=>{
        const traces=mode==='Live'?client.traces.filter(trace=>trace.provider===item.provider && item.operations.includes(trace.operation)):[]
        const latest=traces[0]
        const successful=traces.find(trace=>trace.status==='Connected')
        const fallback=item.label==='Toll charges' && mode==='Live' ? client.traces.find(trace=>trace.operation==='Detailed routing'&&trace.status==='Connected') : undefined
        const evidence=successful ?? fallback
        const available=!!route && !route.error && item.lookup(route)
        const validation=mode==='Demo'?'Not tested':available && (!item.provider || evidence) ? item.partial(route!) || (!successful && !!item.provider) ? 'Partially verified':'Verified' : latest && latest.status!=='Connected'?'Failed':successful?'Partially verified':'Not tested'
        const weatherTimes=route?.legs.flatMap(leg=>leg.weather.map(sample=>sample.time)) ?? []
        const time=item.label==='Weather conditions'&&weatherTimes.length ? stamp(new Date(Math.max(...weatherTimes)).toISOString()) : evidence?stamp(evidence.time):'Unavailable'
        return <article key={item.label}><div className="section-line"><h3>{item.label}</h3><span className={'chip '+(validation==='Verified'?'selected':'')}>{validation}</span></div>
          <dl><dt>Provider</dt><dd>{item.provider ?? 'Browser optimizer'}{item.label==='Toll charges'?' + TomTom':''}</dd><dt>Request status</dt><dd>{latest?.status ?? (fallback?'TomTom routing connected':item.provider?'No metric request':'Local calculation')}</dd><dt>Data</dt><dd>{available?(mode==='Demo'?'Simulated data':'Available'):'Unavailable'}</dd><dt>Response time</dt><dd>{latest ? latest.ms+' ms':fallback ? fallback.ms+' ms':'—'}</dd><dt>Data timestamp</dt><dd>{mode==='Demo'?'Fixture':time}</dd></dl>
          <p className="muted small">{item.limits}</p></article>
      })}</div>
    </section>
    <ProcessingStages log={workspace.stageLog} demo={mode==='Demo'}/>
    <Debug traces={client.traces}/>
  </div>
}
export function ProcessingStages({log,demo}:{log:StageLog;demo:boolean}) {
  return <section className="panel">
    <div className="panel-heading"><div><h2>Processing stages</h2><p>Elapsed work per stage for the current or most recent run.</p></div><Terminal size={21}/></div>
    <dl className="stage-list panel-content">{(Object.keys(stages) as Stage[]).map(stage=>{
      const [label,provider] = stages[stage]
      const entry = log[stage]
      return <div key={stage}>
        <dt>{label}<small>{demo && !provider.startsWith('Browser') ? 'Simulated fixtures' : provider}</small></dt>
        <dd><span className={'chip '+(entry?.status==='Complete'?'selected':'')}>{entry?.status ?? 'Pending'}</span>
          <small>{entry ? entry.ms+' ms' : '—'}</small></dd>
        {entry?.error&&<dd className="stage-detail">{entry.error}</dd>}
      </div>
    })}</dl>
  </section>
}
function Debug({traces}:{traces:Trace[]}) {
  return <section className="panel"><div className="panel-heading"><div><h2>API debugging</h2><p>Sanitized response summaries from this session.</p></div><Terminal size={21}/></div>
    {traces.length ? <div className="table-scroll debug"><table><thead><tr>{['Time','Provider','Operation','Status','Response','Details'].map(item=><th key={item}>{item}</th>)}</tr></thead><tbody>{traces.map((trace,index)=><tr key={trace.time+index}><td>{stamp(trace.time)}</td><td>{trace.provider}</td><td>{trace.operation}</td><td>{trace.status}</td><td>{trace.ms} ms</td><td>{trace.summary}</td></tr>)}</tbody></table></div>:<p className="panel-content muted">No API requests recorded.</p>}
  </section>
}
