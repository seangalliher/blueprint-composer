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
      const confirmed = new Map<string, string>()
      for (const t of c.current) {
        if (
          verdict(t, c.name, c.digest) === 'Reported match' &&
          t.date > (confirmed.get(scope(t)) ?? '')
        )
          confirmed.set(scope(t), t.date)
      }
      const pending = new Map<string, Trial>()
      for (const t of [
        ...c.previous.filter((r) => r.name === selected.name).flatMap((r) => r.trials),
        ...changed,
        ...c.current.filter((t) => verdict(t, c.name, c.digest) !== 'Reported match'),
      ]) {
        const key = scope(t)
        if ((confirmed.get(key) ?? '') <= t.date && (pending.get(key)?.date ?? '') < t.date)
          pending.set(key, t)
      }
      return {
        process: c.process,
        selected: c.id === id,
        stale: c.stale,
        count: pending.size,
        cases:
          c.id === id
            ? Array.from(pending.values(), ({ client, company, role, scenario, date }) => ({
                client,
                company,
                role,
                scenario,
                date,
              }))
            : [],
        clients: [...new Set(Array.from(pending.values(), (t) => t.client))],
        variants: peers.length - exact.length,
      }
    })
    .sort((a, b) => Number(b.selected) - Number(a.selected) || a.process.localeCompare(b.process))
}
export type SkillImpact = ReturnType<typeof skillImpact>
