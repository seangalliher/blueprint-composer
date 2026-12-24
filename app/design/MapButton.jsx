import React from 'react'
import { Network } from 'lucide-react'
export function MapButton({ open }) {
  return (
    <button className="model-trigger" onClick={open}>
      <Network />
      Process map
    </button>
  )
}
