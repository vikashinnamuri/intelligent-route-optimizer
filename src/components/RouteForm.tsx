import {useEffect,useRef,type ReactNode} from 'react'
import {ArrowDown,ArrowUp,LocateFixed,MapPin,Plus,Search,Trash2} from 'lucide-react'
import type {Place, Plan, Priority, Stop, Vehicle} from '../types'
import type {Workspace} from '../hooks/useWorkspace'
import {newStop} from '../services/demo'
import {confirmAddress} from '../services/geocoding'
import {localTime} from '../utils/time'
import {validAddress,validPoint} from '../utils/validation'


function Address({place,onChange,workspace}: {place:Place;onChange:(place:Place,confirmed?:boolean)=>void;workspace:Workspace}) {
  const {search,lookups} = workspace.address
  const confirmed = validPoint(place.point)
  const query = place.address.trim()
  const lookup = lookups[place.id]?.query===query ? lookups[place.id] : undefined
  const canSearch = (workspace.mode==='Demo' || !!workspace.keys.TomTom) && validAddress(query)
  const inputId = 'address-'+place.id
  const messageId = 'address-status-'+place.id
  const invalid = !!workspace.issues[place.id]?.length

  useEffect(() => {
    if (confirmed || lookup || !canSearch || workspace.progress) return
    const timer = window.setTimeout(() => void search({id:place.id,name:'',address:query}),650)
    return () => window.clearTimeout(timer)
  },[confirmed,lookup,canSearch,workspace.progress,query,place.id,search])

  return <>
    <div className="field">
      <label htmlFor={inputId}>Address</label>
      <span className="input-action">
        <input id={inputId} value={place.address} placeholder="Street address, city, country" autoComplete="off"
          aria-invalid={invalid || undefined} aria-describedby={messageId} onChange={event => onChange({...place,address:event.target.value,point:undefined})}/>
        <button type="button" className="icon-button" title="Find address" aria-label={'Find address for '+(place.name||'location')}
          disabled={!canSearch || lookup?.pending} onClick={() => void search(place,true)}><Search size={17}/></button>
      </span>
    </div>
    <div className="address-feedback" id={messageId} aria-live="polite">
      {confirmed ? <p className="small confirmed">Coordinates confirmed</p>
        : lookup?.pending ? <p className="muted small">Finding matching addresses…</p>
        : lookup?.error ? <p className="danger small">{lookup.error}</p>
        : lookup?.matches.length ? <p className="small muted">Select the correct address.</p>
        : query && !validAddress(query) ? <p className="small muted">Enter more of the address to search.</p>
        : query && !canSearch ? <p className="small muted">Add a TomTom key to search or enter coordinates below.</p> : null}
    </div>
    {!confirmed && !!lookup?.matches.length && <ul className="matches" aria-label="Matching addresses">{lookup.matches.map((match,index) =>
      <li key={match.id+index}><button type="button" onClick={() => onChange(confirmAddress(place,match),true)}>
        {match.address} · {match.point!.map(value => value.toFixed(5)).join(', ')}
      </button></li>)}</ul>}
    <details className="coordinates"><summary>{confirmed ? 'View or edit coordinates' : 'Enter coordinates manually'}</summary>
      <div className="field-grid">
        {(['Latitude','Longitude'] as const).map((label,index) => <label key={label} className="field">{label}<input type="number" step="any" inputMode="decimal"
          min={index===0?-90:-180} max={index===0?90:180} value={Number.isFinite(place.point?.[index]) ? place.point![index] : ''} onChange={event => {
          const point: [number,number] = place.point ? [...place.point] : [NaN,NaN]
          point[index]=event.target.value===''?NaN:Number(event.target.value)
          onChange({...place,point},true)
        }}/></label>)}
      </div>
    </details>
  </>
}

function StopDisclosure({attention,invalid,children}: {attention:boolean;invalid:boolean;children:ReactNode}) {
  const details=useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (attention && details.current) details.current.open=true
  },[attention])
  return <details ref={details} className={'stop-card'+(invalid?' invalid-card':'')}>{children}</details>
}
function FieldIssues({items}: {items?:string[]}) {
  return items?.length ? <ul className="field-issues" role="alert">{items.map(item => <li key={item}>{item}</li>)}</ul> : null
}
export function RouteForm({workspace}: {workspace:Workspace}) {
  const {plan,updatePlan,mode,progress,issues,warnings} = workspace
  const set = (patch:Partial<Plan>, resolvedId?:string) => updatePlan({...plan,...patch},resolvedId)
  const change = (id:string,patch:Partial<Stop>,confirmed?:boolean) => set({stops:plan.stops.map(stop => stop.id===id?{...stop,...patch}:stop)},confirmed?id:undefined)
  function move(index:number,direction:number) {
    const stops=[...plan.stops]
    const [stop]=stops.splice(index,1)
    stops.splice(index+direction,0,stop)
    set({stops})
  }
  return <section className="panel route-config">
    <div className="panel-heading"><div><h2>Route configuration</h2><p>Set your departure and confirm each stop.</p></div><MapPin size={21}/></div>
    <fieldset disabled={!!progress}>
      <button className="button secondary" type="button" disabled={!!workspace.testing} onClick={() => void workspace.loadChennai()}><MapPin size={16}/> Load Chennai Test Route</button>
      <FieldIssues items={issues.plan}/>
      <div className={'start-card'+(issues[plan.start.id]?' invalid-card':'')}><div className="stop-title"><span className="stop-icon start"><LocateFixed size={16}/></span><strong>Starting location</strong></div>
        <Address key={mode} place={plan.start} onChange={(start,confirmed) => set({start},confirmed?start.id:undefined)} workspace={workspace}/>
        <FieldIssues items={issues[plan.start.id]}/>
      </div>
      <div className="section-line"><h3>Destinations</h3><span className="muted small">{plan.stops.length} / 10</span></div>
      <div className="stop-list">{plan.stops.map((stop,index) => <StopDisclosure key={stop.id} attention={!validPoint(stop.point) || !!issues[stop.id]} invalid={!!issues[stop.id]}>
        <summary><span className="stop-icon">{index+1}</span><span className="stop-label"><strong>{stop.name || 'Destination '+(index+1)}</strong><small>{stop.address || 'Enter an address'}</small>{validPoint(stop.point)&&<small className="confirmed">Coordinates confirmed</small>}</span><span className={'priority '+stop.priority.toLowerCase()}>{stop.priority}</span></summary>
        <div className="stop-fields">
          <label className="field">Destination name<input value={stop.name} onChange={event => change(stop.id,{name:event.target.value})}/></label>
          <Address place={stop} onChange={(place,confirmed) => change(stop.id,place,confirmed)} workspace={workspace}/>
          <FieldIssues items={issues[stop.id]}/>
          {warnings[stop.id] && <p className="small wait-warning">{warnings[stop.id]}</p>}
          <div className="field-grid">
            <label className="field">Priority<select value={stop.priority} onChange={event => change(stop.id,{priority:event.target.value as Priority})}>{['Critical','High','Medium','Low'].map(priority => <option key={priority}>{priority}</option>)}</select></label>
            <label className="field">Service (min)<input type="number" min="0" max="1440" value={stop.minutes} onChange={event => change(stop.id,{minutes:Number(event.target.value)})}/></label>
          </div>
          <label className="field">Earliest service time<input type="datetime-local" value={stop.ready} onChange={event => change(stop.id,{ready:event.target.value})}/></label>
          <label className="field">Arrival deadline<input type="datetime-local" value={stop.deadline} onChange={event => change(stop.id,{deadline:event.target.value,hard:!!event.target.value && stop.hard})}/></label>
          <label className="check"><input type="checkbox" checked={stop.hard} disabled={!stop.deadline} onChange={event => change(stop.id,{hard:event.target.checked})}/> Mandatory deadline</label>
          <div className="stop-actions">
            <button type="button" className="icon-button" aria-label={'Move stop '+(index+1)+' up'} disabled={!index} onClick={()=>move(index,-1)}><ArrowUp size={16}/></button>
            <button type="button" className="icon-button" aria-label={'Move stop '+(index+1)+' down'} disabled={index===plan.stops.length-1} onClick={()=>move(index,1)}><ArrowDown size={16}/></button>
            <button type="button" className="icon-button danger" aria-label={'Delete stop '+(index+1)} onClick={()=>set({stops:plan.stops.filter(item => item.id!==stop.id),fixedEnd:plan.fixedEnd===stop.id?'':plan.fixedEnd})}><Trash2 size={16}/></button>
          </div>
        </div>
      </StopDisclosure>)}</div>
      <button className="button dashed" type="button" disabled={plan.stops.length>=10} onClick={()=>set({stops:[...plan.stops,newStop()]})}><Plus size={17}/> Add destination</button>
      <div className="plan-options">
        <label className="field">Departure date and time ({plan.timeZone ?? 'device local time'})<input type="datetime-local" value={plan.departure} min={mode==='Live'?localTime(new Date(),plan.timeZone):undefined} aria-invalid={!!issues.departure || undefined} onChange={event => set({departure:event.target.value})}/></label>
        <FieldIssues items={issues.departure}/>
        <label className="field">Vehicle<select value={plan.vehicle} onChange={event => set({vehicle:event.target.value as Vehicle})}><option value="car">Car</option><option value="truck">Truck</option><option value="motorcycle">Motorcycle</option></select></label>
        <label className="field">Fixed final destination<select value={plan.fixedEnd} disabled={plan.returnToStart} onChange={event => set({fixedEnd:event.target.value})}><option value="">Any destination</option>{plan.stops.map((stop,index) => <option key={stop.id} value={stop.id}>{stop.name||'Destination '+(index+1)}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={plan.returnToStart} onChange={event => set({returnToStart:event.target.checked,fixedEnd:''})}/> Return to starting location</label>
        <label className="check"><input type="checkbox" checked={plan.avoidTolls} onChange={event => set({avoidTolls:event.target.checked})}/> Avoid toll roads</label>
      </div>
    </fieldset>
  </section>
}
