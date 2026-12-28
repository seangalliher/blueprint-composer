import { fetchStudioConnectionStatus } from './studio-mcp-client'

export async function selectedSandbox(signal:AbortSignal) {
  const s = await fetchStudioConnectionStatus(fetch,signal)
  if (!s.ready || !s.signedIn || s.signingIn || s.environmentAllowed === false || !s.contractVerified ||
    !s.environment || !s.account || !s.signInKey || s.environment.type?.toLowerCase() !== 'sandbox' ||
    s.environment.typeConflict || s.environment.isDefault || s.environment.canAuthor === false) throw Error()
  return { name:s.environment.name, environment:s.environment.id,account:s.account,signInKey:s.signInKey,
    contract:s.contractCapturedAt }
}
