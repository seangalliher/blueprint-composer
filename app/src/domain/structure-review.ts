function names(text?:string|null) {
  return text?.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean) ?? []
}

export function structureReview(plan:string, recorded?:string|null) {
  const wanted=names(plan)
  const seen=names(recorded)
  const rows=[...new Set([...wanted,...seen])].map(name=>{
    const planned=wanted.includes(name)
    const listed=seen.includes(name)
    const ambiguous=[wanted,seen].some(list=>list.filter(x=>x.toLowerCase()===name.toLowerCase()).length>1)
      || [...wanted,...seen].some(x=>x!==name && x.toLowerCase()===name.toLowerCase())
    const status=ambiguous?'Review name':!planned?'Recorded only':listed?'Recorded as planned':
      recorded===null?'Reported absent':seen.length?'Not in recorded list':'Not checked'
    return {name,status}
  })
  return {rows, matches:!!rows.length && rows.every(r=>r.status==='Recorded as planned')}
}
