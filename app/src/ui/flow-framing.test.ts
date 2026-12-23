import { getViewportForBounds } from '@xyflow/react'
import { expect, it } from 'vitest'
import { framePadding } from './flow-framing'

it('frames bounds as React Flow 12 did, to within the pixel rounding of the padding', () => {
  for (const fraction of [0.06, 0.16]) {
    for (const [width, height] of [[800, 431], [1180, 640], [390, 300]]) {
      for (const bounds of [{ x: 0, y: 0, width: 584, height: 500 }, { x: 40, y: -20, width: 2400, height: 900 }]) {
        const before = Math.min(width / (bounds.width * (1 + fraction)), height / (bounds.height * (1 + fraction)))
        const { zoom } = getViewportForBounds(bounds, width, height, 0, 10, framePadding(fraction))
        expect(Math.abs(zoom - before) / before).toBeLessThan(0.01)
      }
    }
  }
})
