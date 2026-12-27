import { useEffect, useState } from 'react'
import { requestJson } from '../ui/workbench'
import { BuildReference } from './BuildReference'

type Reference = {
  packaged: boolean
  build: { version:string; commit?:string; label:string } | null
}

export function InstalledVersion() {
  const [info,set] = useState<Reference | null>()
  useEffect(() => {
    const controller = new AbortController()
    void requestJson<Reference>('/api/build-reference',{signal:controller.signal})
      .then(data => { if (!controller.signal.aborted) set(data) })
      .catch(() => { if (!controller.signal.aborted) set(null) })
    return () => controller.abort()
  },[])
  if (info === undefined) return <small>Checking version…</small>
  if (info?.packaged === false) return <small>Source workspace</small>
  if (!info?.build) return <small>Installed version unavailable</small>
  const {version,commit,label} = info.build
  return <details>
    <summary>Version {version} · {commit ? 'Build ' + commit.slice(0,7) : 'Local build'}</summary>
    <BuildReference label={label}/>
  </details>
}
