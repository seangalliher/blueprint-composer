import { z } from 'zod'
import { portableHash } from './process-packs'

export const publicCollection = 'sha256:9e6e9325e40498b7d308162d19ed01c62cfad9e915dc16cf082338da5dc1545c'
const review = z.strictObject({
  format: z.literal('composer-review-v1'),
  collection: z.string().min(1),
  selected: z.array(z.enum(['company','process','workflow','agent','app','skill','businessSkill'])).min(1).max(7),
})
export type ReviewSelection = z.infer<typeof review>['selected']

export async function readReview(value: unknown) {
  const file = review.parse(value)
  if (new Set(file.selected).size !== file.selected.length ||
      await portableHash(file.collection) !== publicCollection) {
    throw new Error('Invalid selection or unknown source')
  }
  return file
}
