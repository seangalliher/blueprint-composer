// This module receives only the study's sample projection. Never use a
// browser filter to enforce permission on real data.
function displayDate(iso) {
  return (
    new Date(iso).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    }) + ' UTC'
  )
}
export function operatingStop(model, sample, context, index) {
  if (
    !context.allowed ||
    context.environment !== sample.environment ||
    sample.source !== 'Synthetic invoice replay' ||
    JSON.stringify(model.scope) !== JSON.stringify(sample.scope) ||
    model.layout
  )
    return
  const stop = model.route[index]
  const asset = sample.assets.find((a) => a.id === stop?.id)
  const at = Date.parse(context.at),
    recorded = Date.parse(sample.recorded)
  if (
    !asset ||
    !Number.isFinite(at) ||
    !Number.isFinite(recorded) ||
    at < recorded ||
    sample.count < 1 ||
    sample.population < sample.count
  )
    return
  const stale = at - recorded > 7 * 86400000
  const title = [
    'The receipt was checked twice',
    'Two units are missing',
    'The agent flagged a shortage',
    'The AP owner held the invoice',
    'Did review time improve?',
  ][index]
  const detail = [
    'Two receipt lookups appear in the case. Investigate the repeat before changing the workflow.',
    'The supplier billed ten units. Only eight arrived. A duplicate check alone cannot clear the shortage.',
    'The agent prepared evidence. It had no authority to release the invoice.',
    'The reviewer sent the case back to Receiving. No correction was drafted and no payment was made.',
    sample.goal + ' The sample is incomplete and lacks a comparison period. The outcome is unknown.',
  ][index]
  return {
    title,
    detail,
    canPropose: !stale && index === 0 && asset.events.length > 1,
    asset,
    mark: stale ? 'Stale · older than seven days' : 'Within seven-day example window',
    observed: asset.events.length
      ? asset.events.length +
        (asset.events.length === 1 ? ' recorded visit · ' : ' recorded visits · ') +
        displayDate(asset.events.at(-1))
      : 'No observed result',
    coverage: sample.count + ' of ' + sample.population + ' cases · partial coverage',
    scope:
      model.company +
      ' · ' +
      sample.environment +
      ' · ' +
      model.name +
      ' v' +
      model.revision +
      ' · ' +
      sample.source +
      ' · case ended ' +
      displayDate(sample.recorded),
  }
}
