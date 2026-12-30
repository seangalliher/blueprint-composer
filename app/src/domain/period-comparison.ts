export type WindowReading = {start:string;end:string;eligible:number|null}

const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
function calendar({start,end}:WindowReading){
  const first=new Date(start), last=new Date(end)
  const days=1+(last.getTime()-first.getTime())/86400000
  if(!Number.isInteger(days) || days<=0)return
  // Count month boundaries up to the exclusive end. A fiscal close may differ.
  const next=new Date(last.getTime()+86400000)
  const month=(d:Date)=>d.getUTCFullYear()*12+d.getUTCMonth()
  const counts=weekdays.map((_,i)=>Math.floor(days/7)+Number((7+i-first.getUTCDay())%7<days%7))
  return {days,counts,months:month(next)-month(first),
    quarters:Math.floor(month(next)/3)-Math.floor(month(first)/3),
    years:next.getUTCFullYear()-first.getUTCFullYear()}
}

export function periodSignals(before:WindowReading,after:WindowReading){
  const a=calendar(before),b=calendar(after)
  if(!a||!b)return ['Check reporting dates']
  const signals:string[]=[]
  if(before.eligible!==null && after.eligible!==null && before.eligible!==after.eligible)
    signals.push('Eligible cases '+before.eligible+' → '+after.eligible)
  if(a.days!==b.days)signals.push('Period length in days '+a.days+' → '+b.days)
  else {
    const shifts=weekdays.flatMap((name,i)=>a.counts[i]===b.counts[i]?[]:[name+' '+a.counts[i]+' → '+b.counts[i]])
    if(shifts.length)signals.push('Days of the week differ ('+shifts.join(', ')+')')
  }
  for(const [key,label] of [['months','Month'],['quarters','Quarter'],['years','Year']] as const){
    if(a[key]!==b[key])signals.push(label+' ends '+a[key]+' → '+b[key])
  }
  return signals
}
