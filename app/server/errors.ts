const errors = {
  INVALID_REQUEST: [400, 'Invalid request. Supply a name, domain, and one to five uniquely identified documents totaling at most 50000 text characters.'],
  INVALID_BLUEPRINT: [422, 'The blueprint is invalid. Check its structure, graph, and source evidence references.'],
  STUDIO_DEPLOYMENT_HISTORY: [409, 'Check retained draft history and restore any missing workflow links before deploying this selection.'],
  VERSION_CONFLICT: [409, 'The blueprint has changed. Reload it before saving your edits.'],
  IMMUTABLE_BLUEPRINT: [422, 'Original sources and blueprint identity, creation date, and generator cannot be changed.'],
  NOT_FOUND: [404, 'The requested resource was not found.'],
  HOST_REJECTED: [403, 'This API accepts only configured local hosts.'],
  ORIGIN_REJECTED: [403, 'This request origin is not allowed.'],
  CONTENT_TYPE_REQUIRED: [415, 'Mutating requests require uncompressed application/json content.'],
  BODY_TOO_LARGE: [413, 'The JSON request body exceeds the 512 KiB limit.'],
  INVALID_CATALOG_UPLOAD: [400, 'Supply only filename (ending in .xlsx, at most 255 characters) and workbookBase64 using canonical, padded base64 without whitespace or a data URL prefix.'],
  CATALOG_TOO_LARGE: [413, 'The decoded catalog workbook exceeds 5 MiB. Export a smaller XLSX workbook.'],
  CATALOG_BODY_TOO_LARGE: [413, 'The catalog JSON request body exceeds 7 MiB. Upload an XLSX workbook of at most 5 MiB.'],
  CATALOG_PARSE_FAILED: [422, 'The catalog could not be parsed. Use an unencrypted .xlsx workbook with one worksheet containing ID and Title headers in its first row.'],
  INVALID_DOCUMENT_UPLOAD: [400, 'Supply only filename (ending in .pdf or .docx, at most 240 characters) and contentBase64 using canonical, padded base64 without whitespace or a data URL prefix.'],
  DOCUMENT_TOO_LARGE: [413, 'The uploaded document exceeds the 5 MiB size limit.'],
  DOCUMENT_BODY_TOO_LARGE: [413, 'The document upload request body exceeds 7 MiB. Upload a .pdf or .docx file of at most 5 MiB.'],
  DOCUMENT_EXTRACT_FAILED: [422, 'The document could not be extracted. Upload an unencrypted .pdf or .docx document containing readable text within the size, page, and character limits.'],
  INVALID_JSON: [400, 'The request body must contain valid JSON.'],
  AUTH_HEADER_REJECTED: [400, 'Do not send authentication credentials to this local API.'],
  METHOD_REJECTED: [405, 'This method is not supported.'],
  QUEUE_FULL: [429, 'The generation queue is full. Wait for a pending job to finish.'],
  GENERATOR_NOT_CONFIGURED: [503, 'A dedicated native browser generator has not been configured correctly.'],
  WORKER_UNAVAILABLE: [503, 'The native worker is unavailable. Check the dedicated workflow and restart the API before submitting another job.'],
  NATIVE_AUTH_REQUIRED: [503, 'Sign in to Copilot Studio in the dedicated browser, then submit a new job.'],
  NATIVE_CONNECTION_FAILED: [503, 'The dedicated local browser is unavailable. Check its loopback debugging endpoint.'],
  NATIVE_UI_CHANGED: [502, 'The native generator controls or save confirmation could not be verified. Check the dedicated workflow UI before retrying.'],
  NATIVE_UNSAFE_WORKFLOW: [422, 'The generator must be a dedicated workflow containing only the inline Agent, with no tools or attachments.'],
  NATIVE_BUSY: [409, 'The dedicated native Agent is already running. Wait for it to stop before submitting another job.'],
  STUDIO_APPROVAL_CONFLICT: [422, 'Resolve the approval role conflict in the workflow before creating a Studio draft.'],
  STUDIO_APPROVAL_UNKNOWN: [422, 'Check the workflow paths and missing approval roles before creating a Studio draft.'],
  INVALID_STUDIO_DRAFT: [422, 'Select a saved process and its current blueprint version with one to four explicit agent roles.'],
  STUDIO_DRAFT_AGENT_STEPS: [422, 'A Copilot Studio draft is built from one to four agent steps, and this blueprint has none or more than four. In the Blueprint view, select a read or rule step and choose Add a review agent, save the blueprint, and try again.'],
  INVALID_STUDIO_RECONCILIATION: [422, 'Describe what you checked in Copilot Studio in one line of up to 500 characters, and record that no draft was found.'],
  STUDIO_RECONCILIATION_NOT_ALLOWED: [409, 'Only a failed creation that kept no workflow link, and that has not been reconciled yet, can be reconciled.'],
  STUDIO_DRAFT_FAILED: [502, 'Native draft authoring could not be verified. Inspect any retained workflow URL before creating another draft.'],
  STUDIO_DRAFT_TIMEOUT: [504, 'Native draft authoring exceeded its deadline. Any partial draft URL is retained; inspect it before retrying.'],
  STUDIO_MCP_UNAVAILABLE: [503, 'The Copilot Studio MCP bridge could not be started or is not a supported version. Run "npm run studio:install --prefix app -- --force" to reinstall the pinned version, then try again. If PBC_STUDIO_BRIDGE_DIR is set, update that copy or remove the setting, then restart the API.'],
  STUDIO_BRIDGE_NOT_INSTALLED: [503, 'The Copilot Studio MCP bridge is not installed. It is a separate Microsoft package that this project does not bundle. Run "npm run studio:install --prefix app", then try again.'],
  INVALID_STUDIO_CONNECTION_REQUEST: [400, 'Supply a valid environment identifier or name, or an empty JSON object for actions that take no input.'],
  STUDIO_SIGNIN_REQUIRED: [409, 'Sign in to Copilot Studio from the Composer, then select a development environment.'],
  STUDIO_SIGNOUT_INCOMPLETE: [502, 'You are signed out of Copilot Studio, but the bridge could not remove the sign-in that it remembered on this computer. Delete the .copilot-studio-mcp folder in your user folder, or sign in and select Disconnect again.'],
  STUDIO_ENVIRONMENT_REQUIRED: [409, 'Select a Copilot Studio environment before using the service.'],
  STUDIO_ENVIRONMENT_NOT_FOUND: [404, 'The requested Copilot Studio environment was not found or is ambiguous. Choose one from the list.'],
  STUDIO_ENVIRONMENT_REFUSED: [403, 'This environment type is not permitted for authoring. Choose an allowed environment or ask the operator to allow its type.'],
  STUDIO_CONTRACT_CHANGED: [502, 'The Copilot Studio service contract changed. Run the contract probe and review the differences before authoring.'],
  STUDIO_CALL_REFUSED: [403, 'The Composer refused this Copilot Studio call because it is not on the permitted list.'],
  STUDIO_CALL_FAILED: [502, 'The Copilot Studio service call failed. Check the current state before trying again; writes are never retried automatically.'],
  STUDIO_CALL_TIMEOUT: [504, 'The Copilot Studio service call exceeded its deadline. Check the current state before trying again.'],
  STUDIO_CONNECTION_BUSY: [409, 'Another action is using the connection to Copilot Studio. Wait for it to finish, then try again.'],
  STUDIO_WRITE_UNCERTAIN: [409, 'A previous Copilot Studio write has an uncertain outcome. Inspect the service state and acknowledge it before another write.'],
  STUDIO_WRITE_BLOCKED: [409, 'Another Copilot Studio write has an unconfirmed outcome, so this one was not sent. Settle that one first, then try again.'],
  STUDIO_INPUT_REQUIRED: [409, 'The Copilot Studio service asked for input that the Composer does not answer automatically. Complete that step in Copilot Studio.'],
  STUDIO_CAPACITY_EXHAUSTED: [409, 'Environment prepaid Copilot Credit capacity is exhausted and pay-as-you-go is not enabled. Add capacity or enable pay-as-you-go before authoring.'],
  STUDIO_ENVIRONMENT_MISMATCH: [409, 'The selected Copilot Studio environment does not match this workflow link. Switch to the matching environment first.'],
  INVALID_PROVISIONING_REQUEST: [422, 'Check the name, type, region, currency, language and domain of the environment.'],
  PROVISIONING_DISABLED: [403, 'Creating environments from the Composer is turned off. An administrator can turn it on with PBC_PROVISIONING_TYPES.'],
  PROVISIONING_TYPE_REFUSED: [403, 'The Composer is not set to create this type of environment. Choose one of the types that it offers, or ask an administrator to list the type in PBC_PROVISIONING_TYPES.'],
  PROVISIONING_PLAN_EXPIRED: [409, 'This plan has expired, or it was used already. Review a new plan before creating.'],
  PROVISIONING_CONFIRMATION_MISMATCH: [409, 'The confirmation does not match the plan that was shown. Type the name of the environment exactly as the plan shows it.'],
  PROVISIONING_BLOCKED: [409, 'The plan has a blocker, so it cannot be confirmed. Resolve it and review the plan again.'],
  PROVISIONING_BUSY: [409, 'An environment is already being created. Wait for it to finish, then try again.'],
  PROVISIONING_PLAN_STALE: [409, 'Something that the plan was made for has changed: the sign-in of the Composer or of the tool that creates environments, or an environment with this name now exists. Review a new plan.'],
  PROVISIONING_ACCOUNT_CHANGED: [409, 'The Composer is signed in as a different account or tenant than when this environment was requested, so it will not look for the environment in that list. Sign in as the account that requested it, or look for the environment in the Power Platform admin center.'],
  PROVISIONING_LIST_INCOMPLETE: [409, 'Copilot Studio did not list all of your environments, so the Composer cannot tell whether one with this name exists or whether the new one is there. Try again, or look in the Power Platform admin center.'],
  AGENT_HOST_NOT_FOUND: [404, 'No persistent Copilot agent host is running. Start one with "code agent host", or give the Composer a loopback endpoint.'],
  AGENT_HOST_ENDPOINT_REFUSED: [400, 'Only a loopback agent host endpoint is allowed, for example ws://127.0.0.1:<port>.'],
  AGENT_HOST_PROXY_BLOCKED: [409, 'Node.js is set to send HTTP requests through a proxy, which would carry the agent host token. Add the host\'s exact address, for example 127.0.0.1, to NO_PROXY, or turn the proxy settings off for the Composer.'],
  AGENT_HOST_UNREACHABLE: [502, 'The agent host could not be reached or refused the connection. It may have stopped, or its token may have changed.'],
  AGENT_HOST_PROTOCOL_UNSUPPORTED: [502, 'The agent host does not speak a supported version of the Agent Host Protocol.'],
  AGENT_HOST_TIMEOUT: [504, 'The agent host did not answer in time. Check that it is running and try again.'],
  AGENT_HOST_CREDENTIAL_SOURCE_INVALID: [400, 'Name the credential source as "env" or "gh:<account>", with the exact GitHub account for the GitHub CLI.'],
  AGENT_HOST_CREDENTIAL_UNAVAILABLE: [409, 'No GitHub token could be read from the source you named. Set AGENT_HOST_GITHUB_TOKEN, or sign in the named account with "gh auth login".'],
  AGENT_HOST_AUTH_REFUSED: [403, 'The agent host did not accept the credential. It may be invalid, expired or without GitHub Copilot access.'],
  AGENT_HOST_CONSENT_REQUIRED: [409, 'Confirm that the agent host may use your GitHub credential before it is sent.'],
  AGENT_HOST_OUTPUT_REJECTED: [502, 'The Copilot host answered, but its blueprint was rejected and nothing was saved. A model can break a rule that every blueprint must keep, quote text that is not in your documents, or stop before it finishes, and a second try often passes. Trying again sends your documents to GitHub Copilot again. The terminal where the Composer runs says which check failed.'],
  AGENT_HOST_TURN_FAILED: [502, 'The Copilot host stopped with an error before it finished the blueprint, and nothing was saved. Try again, which sends your documents to GitHub Copilot again. The terminal where the Composer runs says what kind of error it was.'],
  NATIVE_OUTPUT_INVALID: [502, 'The native Agent did not return a valid, bounded JSON blueprint with valid source references.'],
  NATIVE_STOP_UNCONFIRMED: [503, 'The native run could not be confirmed stopped. Check the dedicated workflow and restart the API before trying again.'],
  GENERATION_TIMEOUT: [504, 'Native generation exceeded its deadline. No blueprint was saved.'],
  GENERATION_INTERRUPTED: [503, 'Generation was interrupted by an API restart. Submit a new job.'],
  SERVER_SHUTDOWN: [503, 'Generation was interrupted by API shutdown. Submit a new job.'],
  INTERNAL_ERROR: [500, 'The local service could not complete this request.'],
} as const

export type ErrorCode = keyof typeof errors

export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    const [status, message] = errors[code]
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

/** An ApiError that also carries a developer-only detail. The detail never reaches an API response. */
export class DetailedApiError extends ApiError {
  readonly detail: string

  constructor(code: ErrorCode, detail: string) {
    super(code)
    this.name = 'DetailedApiError'
    this.detail = detail
  }
}

export function safeError(error: unknown): ApiError {
  return error instanceof ApiError ? new ApiError(error.code) : new ApiError('INTERNAL_ERROR')
}
