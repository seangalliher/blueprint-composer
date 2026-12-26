import { expect, it } from 'vitest'
import { readReview } from './review-selection'

const input = { format: 'composer-review-v1', collection: '{}', selected: ['agent'] }

it('rejects an unrecognized collection even when the review keys are valid', async () => {
  await expect(readReview(input)).rejects.toThrow('unknown source')
})

it('rejects instructions, unexpected keys, empty lists and duplicate priorities', async () => {
  for (const changes of [{ url: 'https://example.invalid' }, { selected: [] },
    { selected: ['approve'] }, { selected: ['agent', 'agent'] }, { selected: ['__proto__'] }]) {
    await expect(readReview({ ...input, ...changes })).rejects.toThrow()
  }
})
