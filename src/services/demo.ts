import type {Incident, Leg, Plan, Point, Stop} from '../types'
import {meters} from '../utils/geo'
export function localTime(date: Date) {
  const shifted = new Date(date.getTime()-date.getTimezoneOffset()*60000)
  return shifted.toISOString().slice(0,16)
}
export const newStop = (): Stop => ({id:crypto.randomUUID(),name:'',address:'',minutes:10,priority:'Medium',deadline:'',ready:'',hard:false})
export function demoPlan(): Plan {
  const departure = localTime(new Date(Date.now()+15*60000))
  return {
    start:{id:'start',name:'Operations hub',address:'1 Ferry Building, San Francisco',point:[37.7955,-122.3937]},
    stops:[
      {...newStop(),name:'Mission District',address:'16th St & Valencia St, San Francisco',point:[37.7651,-122.4219],priority:'Medium',minutes:15},
      {...newStop(),name:'North Beach',address:'600 Columbus Ave, San Francisco',point:[37.8008,-122.411],priority:'Critical',minutes:8},
      {...newStop(),name:'Civic Center',address:'1 Dr Carlton B Goodlett Pl, San Francisco',point:[37.7793,-122.4192],priority:'High',minutes:12},
      {...newStop(),name:'Chase Center',address:'1 Warriors Way, San Francisco',point:[37.7680,-122.3877],priority:'Low',minutes:10}
    ],
    departure,vehicle:'car',returnToStart:false,fixedEnd:'',avoidTolls:false
  }
}
export function emptyPlan():Plan {
  return {...demoPlan(),start:{id:'start',name:'Start',address:''},stops:[newStop()]}
}
export function demoLeg(a:Point,b:Point,time:number,alternative = false): Leg {
  const bend: Point = alternative ? [b[0],a[1]] : [a[0],b[1]]
  const geometry = [a,bend,b]
  const distance = meters(a,bend)+meters(bend,b)
  const direction = b[0]>a[0] ? 1.18 : 1.04
  const seconds = Math.max(30,Math.round(distance/9*direction))
  const delay = Math.round(seconds * (0.1+0.18*((Math.round(time/600000)%5)/4)))
  return {seconds:seconds+delay+(alternative?40:0),meters:Math.round(distance),delay,noTraffic:seconds,geometry,tollSections:[],tollKnown:true,alternatives:alternative?[]:[Math.round(distance)]}
}
export function demoIncidents(): Incident[] {
  return [{id:'demo-works',type:'Simulated roadworks',closure:false,path:[[37.7793,-122.416],[37.7793,-122.4192]]}]
}
export function demoMatches(query:string) {
  const plan = demoPlan()
  return [plan.start,...plan.stops].filter(place => (place.name+' '+place.address).toLowerCase().includes(query.trim().toLowerCase()))
}
