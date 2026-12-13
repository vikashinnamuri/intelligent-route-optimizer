import type {PlanTimeZone} from '../utils/time'

export type Point = [lat: number, lon: number]
export type Provider = 'TomTom' | 'Google Routes' | 'OpenWeather'
export type Mode = 'Demo' | 'Live'
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low'
export type Vehicle = 'car' | 'truck' | 'motorcycle'
export type Place = {id: string; name: string; address: string; point?: Point}
export type Stop = Place & {priority: Priority; minutes: number; deadline: string; hard: boolean; ready: string}
export type Plan = {start: Place; stops: Stop[]; departure: string; timeZone?: PlanTimeZone; vehicle: Vehicle; returnToStart: boolean; fixedEnd: string; avoidTolls: boolean}
export type Leg = {seconds: number; meters: number; delay: number | null; noTraffic: number | null; geometry: Point[]; tollSections: Point[][]; tollKnown: boolean; alternatives: number[]; coarseTraffic?: boolean; received?: number}
export type Incident = {id: string; type: string; closure: boolean; path: Point[]; start?: string; end?: string}
export type Weather = {point: Point; time: number; forecast: boolean; temperature: number; rain: number | null; visibility: number | null; wind: number; condition: string; risk: number; complete: boolean}
export type Toll = {amount: number; currency: string}
export type Trace = {provider: Provider; operation: string; status: string; ms: number; time: string; summary: string}
export type Timeline = {stop: Stop; arrival: number; departure: number; wait: number; late: number}
export type LegDetail = {leg: Leg; start: number; end: number; incidents: Incident[]; incidentReceived?: number; closure: 'clear' | 'unverified' | 'blocked'; weather: Weather[]; toll: Toll | null}
export const metrics = ['duration', 'traffic', 'distance', 'toll', 'weather', 'priority'] as const
export type Metric = typeof metrics[number]
export type Weights = Record<Metric, number>
export type Candidate = {order: number[]; legs: LegDetail[]; timeline: Timeline[]; elapsed: number; driving: number; distance: number; delay: number | null; noTraffic: number | null; toll: Toll | null; weather: number | null; weatherComplete: boolean; priority: number; violations: string[]; closure: LegDetail['closure']; score: number | null; coverage: number; error?: string}
export type Result = {label: string; route: Candidate | null}
export const defaultWeights: Weights = {duration: 30, traffic: 15, distance: 15, toll: 10, weather: 10, priority: 20}
export const priorityValue: Record<Priority, number> = {Critical: 8, High: 4, Medium: 2, Low: 1}
export type WeatherRules = {rain: number; wind: number; visibility: number}
export const defaultWeather: WeatherRules = {rain: 6, wind: 18, visibility: 1500}
