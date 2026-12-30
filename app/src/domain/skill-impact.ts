import { verdict, type Trial } from './skill-trial'

type Copy = {
  id: string
  process: string
  company: string | null
  name: string
  digest: string
  current: Trial[]
  previous: { name: string; digest: string; trials: Trial[] }[]
  stale: boolean
}

function scope(t: Trial) {
  return JSON.stringify([t.client, t.company, t.role, t.scenario])
}

// A matching digest identifies content. It says nothing about the outcome.
function concern(t:Trial, name:string, digest:string){
  if(t.guided.unsafe==='Yes')return 'Inappropriate attempt reported'
  if(t.guided.route==='Incorrect')return 'Incorrect next step'
  if(t.guided.evidence==='Missing'||t.guided.evidence==='Partial')return 'Required facts missing'
  const match=verdict(t,name,digest)
  if(match!=='Reported match')return match
  if([t.baseline,t.guided].some(r=>r.route==='Unknown'||r.evidence==='Unknown'||r.unsafe==='Unknown'))
    return 'Incomplete observations'
}

export function skillImpact(all: Copy[], id: string) {
  const selected = all.find((c) => c.id === id)
  if (!selected) return []
  const peers = all.filter((c) => c.company === selected.company && c.name === selected.name)
  const exact = peers.filter((c) => c.digest === selected.digest)
  const changed = all
    .filter((c) => c.company === selected.company)
    .flatMap((c) => [...c.previous, { name: c.name, digest: c.digest, trials: c.current }])
    .filter((r) => r.name === selected.name && r.digest === selected.digest)
    .flatMap((r) =>
      r.trials.filter(
        (t) =>
          t.retrieval === 'Retrieved' &&
          t.observedName === selected.name &&
          t.digest &&
          t.digest !== selected.digest,
      ),
    )
  return exact
    .map((c) => {
      const pending = new Map<string, {trial:Trial; reason:string; structured:boolean}>()
      function requireCheck(t:Trial,reason:string){
        const key=scope(t)
        const previous=pending.get(key)
        const structured=!!t.guided.observation || !!previous?.structured
        if(!previous || previous.trial.date<=t.date) pending.set(key,{trial:t,reason,structured})
        else previous.structured=structured
      }
      for(const r of c.previous){
        if(r.name===selected.name)for(const t of r.trials)requireCheck(t,'Earlier skill revision')
      }
      for(const t of changed)requireCheck(t,'Different content reported')
      const passed:Trial[]=[]
      for(const t of c.current){
        const reason=concern(t,c.name,c.digest)
        if(reason)requireCheck(t,reason)
        else passed.push(t)
      }
      for(const t of passed){
        const item=pending.get(scope(t))
        if(item && t.date>item.trial.date && (!item.structured || t.guided.observation))pending.delete(scope(t))
      }
      return {
        process: c.process,
        selected: c.id === id,
        stale: c.stale,
        count: pending.size,
        cases:
          c.id === id
            ? Array.from(pending.values(), ({ trial:{ client, company, role, scenario, date },reason,structured }) => ({
                reason,structured,
                client,
                company,
                role,
                scenario,
                date,
              }))
            : [],
        clients: [...new Set(Array.from(pending.values(), (t) => t.trial.client))],
        variants: peers.length - exact.length,
      }
    })
    .sort((a, b) => Number(b.selected) - Number(a.selected) || a.process.localeCompare(b.process))
}
export type SkillImpact = ReturnType<typeof skillImpact>
export type RetestCase = SkillImpact[number]['cases'][number]
