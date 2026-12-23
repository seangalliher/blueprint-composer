/** C0 controls, DEL and C1 controls. None belong in a name, a token or text printed to a terminal. */
function isControl(code: number): boolean {
  return code < 0x20 || (code >= 0x7f && code <= 0x9f)
}

export function hasControlCharacters(text: string): boolean {
  for (const char of text) if (isControl(char.codePointAt(0) ?? 0)) return true
  return false
}

/** Host-provided text is untrusted. Control characters are removed so it cannot drive a terminal. */
export function cleanText(value: unknown, max = 120): string {
  if (typeof value !== 'string') return ''
  let result = ''
  for (const char of value) if (!isControl(char.codePointAt(0) ?? 0)) result += char
  return result.slice(0, max)
}
