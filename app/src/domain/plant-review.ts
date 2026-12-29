import {z} from 'zod'
import type {CompanyView} from './company-design'
import {patterns, type ShiftDesign} from './production-calendar'

export const access = {
  shared:'Uses shared hours', local:'Site-specific hours', denied:'Access denied',
  partial:'Incomplete read', missing:'Calendar assignment missing',
}
export type Plant = {id:string; site:string; station:string; mode:keyof typeof access; hours:string;
  approved:string; reference:string; from:string; through:string}
export const emptyPlant:Plant = {id:'',site:'',station:'',mode:'shared',hours:'',approved:'',reference:'',from:'',through:''}

export function plantTarget(view:CompanyView,id:string) {
  const {company}=view.current
  const latest=view.history[0]
  const core=latest?.draft.core
  if(company.id!==id || latest?.company!==id || latest.draft.environment!=='Dynamics 365' ||
    !company.entity || !core || core.entity!==company.entity || !z.guid().safeParse(core.environmentId).success)
    throw Error('Select companies with saved Finance targets in Core setup.')
  return {id,entity:company.entity,name:company.name,environment:core.environmentId.toLowerCase(),
    version:latest.version,mode:core.mode}
}

type Period=readonly [number,number]
function normalize(hours:readonly Period[]) {
  const result:[number,number][]=[]
  for(const [start,end] of [...hours].sort(([a],[b])=>a-b)){
    const last=result.at(-1)
    if(start>=end|| (last && start<last[1]))throw Error('Use nonoverlapping working hours within one day.')
    if(last && last[1]===start)last[1]=end
    else result.push([start,end])
  }
  return {key:JSON.stringify(result),minutes:result.reduce((n,[a,b])=>n+b-a,0)}
}
function intervals(text:string){
  if(!text.trim()||text.length>200)throw Error('Enter working hours for the calendar.')
  return normalize(text.split(',').map(part=>{
    const time=part.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):([0-5]\d)$/)
    if(!time)throw Error('Use 24-hour periods such as 08:00-12:00, 13:00-17:00.')
    return [+time[1]*60 + +time[2],+time[3]*60 + +time[4]] as const
  }))
}

export type Observations={calendar:string;day:string;checked:string;shared:string;plants:Plant[]}
export function reviewPlants(design:ShiftDesign,input:Observations,targets:ReturnType<typeof plantTarget>[]) {
  const {day,checked,calendar,plants}=input
  if(!calendar.trim()||!z.iso.date().safeParse(day).success||!z.iso.date().safeParse(checked).success||
    checked>new Date().toISOString().slice(0,10))throw Error('Name the shared calendar and check both dates. The read date cannot be in the future.')
  if(targets.length!==2 || plants.length!==2 || targets[0].environment!==targets[1].environment ||
    targets[0].entity.toUpperCase()===targets[1].entity.toUpperCase() || targets[0].id===targets[1].id)
    throw Error('Choose different legal entities in the same environment.')
  const plan=normalize(patterns[design.pattern])
  const shared=plants.some(p=>p.mode==='shared')?intervals(input.shared):undefined
  const rows=plants.map((plant,i)=>{
    const target=targets[i]
    if(target.id!==plant.id||!plant.site.trim()||!plant.station.trim()||!Object.hasOwn(access,plant.mode))
      throw Error('Check each company, site and station.')
    const observed=plant.mode==='shared'?shared:plant.mode==='local'?intervals(plant.hours):undefined
    let finding:string=access[plant.mode]
    if(observed){
      finding=observed.key===plan.key?'Matches shift design':'Change needs review'
      if(plant.mode==='local' && (plant.reference.trim()||plant.approved||plant.from||plant.through)){
        if(!plant.reference.trim()||!z.iso.date().safeParse(plant.from).success||
          !z.iso.date().safeParse(plant.through).success||plant.from>plant.through)
          throw Error('Check the exception reference and its effective dates.')
        const approved=intervals(plant.approved)
        finding=day<plant.from?'Exception not yet effective':day>plant.through?'Expired exception':
          approved.key!==observed.key?'Outside approved hours':'Matches reported site exception'
      }
    }
    return {target,site:plant.site,station:plant.station,finding,minutes:observed?.minutes,
      shortage:observed?Math.max(0,design.required-observed.minutes):undefined}
  })
  return {rows,covered:rows.filter(r=>r.minutes!==undefined).length,planned:plan.minutes,
    affected:shared&&shared.key!==plan.key?plants.filter(p=>p.mode==='shared').length:0}
}
