// Synthetic alternatives for the short-delivery fixture. All paths stop at human review.
export function replay(facts, event, proposed, decision) {
  if (!['split', 'reversal', 'short'].includes(event) || !['', 'retain', 'reject'].includes(decision))
    throw Error('Unknown rehearsal')
  const { received, invoiced, ordered } = facts
  if (
    ![received, invoiced, ordered].every((n) => Number.isSafeInteger(n) && n > 0) ||
    received >= invoiced ||
    ordered !== invoiced
  )
    throw Error('Expected short delivery')
  const extra = invoiced - received
  const net = event === 'split' ? received + extra : received
  const history =
    event === 'short'
      ? String(received)
      : received + ' + ' + extra + (event === 'reversal' ? ' − ' + extra : '')
  const difference = invoiced - net
  const stop = decision === 'reject'
  const status = !decision
    ? 'Waiting for independent review'
    : stop
      ? 'Sent back for revision'
      : 'Draft retained for follow-up'
  return [
    [
      'Warehouse team',
      history + ' units received',
      event === 'reversal'
        ? 'The second receipt was reversed. Exclude it from the posted total.'
        : 'The supplier billed ' + invoiced + ' units against an order for ' + ordered + '.',
    ],
    [
      proposed ? 'Matching rule' : 'AP analyst',
      invoiced + ' billed · ' + net + ' received',
      (proposed ? 'A rule totals active receipts. ' : 'An analyst checks each receipt. ') +
        (difference
          ? difference + ' units are missing.'
          : 'The quantities now match. The earlier exception still needs review.'),
    ],
    [
      proposed ? 'AI agent' : 'AP analyst',
      proposed ? 'Agent drafts the evidence brief' : 'Analyst prepares the brief',
      (event === 'reversal'
        ? 'Flag the reversal and verify the remaining shortage. '
        : difference
          ? 'Record the shortage and request evidence. '
          : 'Explain the second receipt. ') +
        (proposed ? 'Agent advice cannot release the invoice.' : 'A separate reviewer must decide.'),
    ],
    [
      'Independent reviewer',
      status,
      'Check the receipt history and the brief. Only a person can retain a draft or send it back.',
    ],
    [
      'Process owner',
      status,
      stop
        ? 'The exception stays open. The analyst must revise the brief.'
        : decision
          ? 'The review is recorded. No posting or payment. No measured savings.'
          : 'No decision recorded. No business outcome can be inferred.',
    ],
  ]
}
