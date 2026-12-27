import { useState } from 'react'

export function BuildReference({label}:{label:string}) {
  const [status,say] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(label)
      say('Build details copied. No workspace or account information included.')
    } catch { say('Select the build details above and copy them manually.') }
  }
  return <div className="boundary-note">
    <p style={{overflowWrap:'anywhere'}}>{label}</p>
    <button type="button" className="button button-secondary" onClick={copy}>Copy build details</button>
    <span role="status">{status}</span>
  </div>
}
