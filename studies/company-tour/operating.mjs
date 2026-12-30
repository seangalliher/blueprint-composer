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
    context.allowed !== true ||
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
    !Number.isSafeInteger(sample.count) ||
    !Number.isSafeInteger(sample.population) ||
    sample.count < 1 ||
    sample.population < sample.count
  )
    return
  const labels = new Map(model.nodes.map((node) => [node.id, node.label]))
  const events = sample.timeline
  if (
    !events?.length ||
    events.at(-1).at !== sample.recorded ||
    events.some(
      ({ step, at }, i) =>
        !labels.has(step) ||
        !Number.isFinite(Date.parse(at)) ||
        (i > 0 && Date.parse(at) < Date.parse(events[i - 1].at)),
    )
  )
    return
  const visits = events.filter((event) => event.step === asset.id)
  const timeline = events.map(({ step, at }) => ({
    label: labels.get(step),
    time: new Date(at).toISOString().slice(11, 19),
    selected: asset.id === step,
  }))
  const quality =
    sample.quality === false
      ? 'Marked incorrect'
      : sample.quality === true
        ? 'Marked correct'
        : 'Quality unknown'
  const result =
    quality + '. ' + (sample.difference || 'The route matches the design after grouping consecutive repeats.')
  const stale = at - recorded > 7 * 86400000
  const title = [
    visits.length > 1 ? 'Repeated receipt entries' : 'Receipt lookup',
    'Two units are missing',
    'The agent flagged a shortage',
    'The AP owner held the invoice',
    'Did review time improve?',
  ][index]
  const detail = [
    visits.length > 1 && visits[0].at === visits.at(-1).at
      ? 'The entries have the same timestamp. Check for duplicate logging before assuming the team repeated the work.'
      : 'Check the receipt evidence before changing the workflow.',
    'The supplier billed ten units. Only eight arrived. A duplicate check alone cannot clear the shortage.',
    'The agent prepared evidence. It had no authority to release the invoice.',
    'The reviewer sent the case back to Receiving. No correction was drafted and no payment was made.',
    sample.goal + ' ' + result + ' Without a comparison period the outcome is unknown.',
  ][index]
  return {
    title,
    detail,
    timeline,
    result,
    canPropose: !stale && index === 0 && visits.length > 1,
    asset,
    mark: stale ? 'Stale · older than seven days' : 'Within seven-day example window',
    observed: visits.length
      ? visits.length +
        (visits.length === 1 ? ' recorded visit · ' : ' recorded visits · ') +
        displayDate(visits.at(-1).at)
      : 'No observed result',
    coverage:
      sample.count +
      ' of ' +
      sample.population +
      ' cases' +
      (sample.count < sample.population ? ' · partial coverage' : '') +
      (sample.correct == null
        ? ' · quality incomplete'
        : ' · ' + sample.correct + ' of ' + sample.count + ' marked correct'),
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
