import type {Point, Weather, WeatherRules} from '../../types'
import {ApiClient, ApiError, endpoint} from '../client'

type Observation = {dt:number; main?:{temp:number}; rain?:{'1h'?:number;'3h'?:number}; visibility?:number; wind?:{speed:number}; weather?:{main:string}[]; pop?:number}
export function weatherRisk(input: {rain:number | null;wind:number;visibility:number | null;condition:string}, rules: WeatherRules) {
  const severe = /thunderstorm|tornado|squall/i.test(input.condition)
  const precipitation = /snow|freezing/i.test(input.condition) ? 0.72 : 0
  return Math.max(0,Math.min(1,Math.max(severe?0.95:0,precipitation,(input.rain ?? 0)/rules.rain,input.wind/rules.wind, input.visibility===null ? 0 : 1-input.visibility/rules.visibility)))
}
export function riskLabel(value: number) {
  if (value >= 0.85) return 'Severe'
  if (value >= 0.6) return 'High'
  if (value >= 0.3) return 'Moderate'
  return 'Low'
}
export async function weather(client: ApiClient,key: string,point: Point,time: number,rules: WeatherRules,signal: AbortSignal, test = false): Promise<Weather | null> {
  if (!key) throw new ApiError('Not configured')
  const forecast = !test && time > Date.now()+60*60000
  if (!test && (time < Date.now()-60*60000 || time > Date.now()+5*86400000)) return null
  const [lat,lon] = point.map(x => x.toFixed(2))
  const url = endpoint('https://api.openweathermap.org/data/2.5/'+(forecast?'forecast':'weather'),{lat,lon,units:'metric',appid:key})
  const response = await client.get<Observation & {list?:Observation[]}>('OpenWeather',test?'Connection test':forecast?'3-hour forecast':'Current weather',lat+','+lon,url,signal,undefined,{ttlMs:test?0:60000})
  const data = forecast ? response.list?.reduce<Observation | undefined>((best,item) => !best || Math.abs(item.dt*1000-time)<Math.abs(best.dt*1000-time) ? item:best,undefined) : response
  if (!data || !data.main || !data.wind || !Number.isFinite(data.dt) || Math.abs(data.dt*1000-time) > (forecast ? 2: 2.5)*3600000) return null
  const condition = data.weather?.[0]?.main ?? 'Unknown'
  const rain = data.rain?.['1h'] ?? (data.rain?.['3h'] !== undefined ? data.rain['3h']/3 : /rain|drizzle|thunderstorm|unknown/i.test(condition) ? null : 0)
  const value = {point,time:data.dt*1000,forecast,temperature:data.main.temp,rain,visibility:data.visibility ?? null,wind:data.wind.speed,condition}
  return {...value,risk:weatherRisk(value,rules),complete:value.visibility!==null && rain!==null && condition!=='Unknown'}
}
