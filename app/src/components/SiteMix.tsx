import type { siteMix } from '../domain/invoice-impact'

type Mix = ReturnType<typeof siteMix>
const format = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 6 })

export function SiteMix({ mix }: { mix: Mix }) {
  if (!mix) return null
  const { minutes, reopened } = mix
  const reversed = [minutes.reversed && 'handling time', reopened.reversed && 'reopening rate'].filter(Boolean)
  return <div>
    <strong>{reversed.length ? 'Site volumes reverse the trend for ' + reversed.join(' and ') + '.' :
      'The share of cases handled by each site changed.'}</strong>
    <details>
      <summary>What if each site kept its original share of cases?</summary>
      <p>Minutes per case · Baseline {format(minutes.baseline)} · Reported {format(minutes.actual)} · With original shares {format(minutes.fixed)}</p>
      <p>Reopened · Baseline {format(reopened.baseline)}% · Reported {format(reopened.actual)}% · With original shares {format(reopened.fixed)}%</p>
      <small>This estimate uses each site’s follow-up performance and its share of baseline cases.
        It cannot adjust for changes in work within a site. Reported totals and control checks stay unchanged.</small>
    </details>
  </div>
}
