export interface SkillFileCapture {
  uri: string
  /** Size the service declared for the file. */
  size: number
  /** SHA-256 digest the service declared for the file. */
  digest: string
  outcome: 'read' | 'skipped' | 'failed'
  reason?: string
  /** True when the size and digest of the bytes received matched the declaration. */
  verified?: boolean
  text?: string
  truncated?: boolean
}

export interface SkillCapture {
  name: string
  description: string
  uri: string
  /** A dynamic skill lists no files, so only its SKILL.md is read and it cannot be verified. */
  dynamic: boolean
  files: SkillFileCapture[]
}

export interface SkillsReading {
  supported: boolean
  skills: SkillCapture[]
  invalid: { index: number; reason: string }[]
  /** True when a limit stopped the reading before every skill or file was captured. */
  incomplete: boolean
}

export interface SkillReadOptions {
  timeoutMs?: number
  signal?: AbortSignal
  /** Largest file whose text is kept. Larger files record their declared size and digest only. */
  maxFileBytes?: number
  /** Total text kept across every skill. */
  maxTotalBytes?: number
  maxSkills?: number
  /**
   * A dynamic skill declares no size or digest, so its text cannot be verified. Keep it anyway, marked
   * unverified, so a person can review it. Never treat that text as verified guidance.
   */
  keepUnverifiedText?: boolean
}
