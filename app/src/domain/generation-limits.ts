export const MAX_DOCUMENTS = 5
export const MAX_DOCUMENT_CHARACTERS = 50_000
export const MAX_DOCUMENT_UTF8_BYTES = MAX_DOCUMENT_CHARACTERS * 3 + 3
export const MAX_DOCUMENT_BINARY_BYTES = 5 * 1024 * 1024
export const MAX_PDF_PAGES = 100
/** The most JSON that the Composer reads in one request, and so the most that a blueprint is saved with through the API. */
export const MAX_JSON_BYTES = 512 * 1024
/**
 * Wording that holds a link, code or markup. Every alternative takes time linear in the text, so a long field cannot stall the thread
 * that tests it (issue 116). Three of them are written in a form that only looks different from the obvious one:
 * - a tag is read from its first opener only, because a later opener has fewer closing brackets after it than the first has;
 * - `\s*\w*\s*` is `\s*(?:\w+\s*)?`, which cannot split a run of blanks between two quantifiers;
 * - a dotted call `a.b.c(` is found at its parenthesis by looking back for two dotted identifiers, since a longer chain contains a
 *   match if and only if its last two segments do.
 * The tests compare this pattern with the previous one on random text.
 */
export const UNSAFE_NARRATIVE_PATTERN = /(?:https?:\/\/|www\.|(?:javascript|vbscript|data|file):|^(?:(?!<\s*(?:\/\s*)?[A-Za-z])[\s\S])*<\s*(?:\/\s*)?[A-Za-z][^>]*>|```|~~~|=>|\$\(|\b(?:eval|exec|require|Function)\s*\(|\bfunction\s*(?:\w+\s*)?\(|\b(?:const|let|var)\s+[\w$]+\s*=|\((?<=(?<![\w$])[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*\s*\()|\b(?:curl|wget|powershell|cmd\.exe)\b)/i

export function generationDocumentsError(documents: readonly { text: string }[]): string | undefined {
  if (documents.length > MAX_DOCUMENTS) return `Up to ${MAX_DOCUMENTS} documents are allowed, including catalog metadata.`
  if (documents.reduce((total, document) => total + document.text.length, 0) > MAX_DOCUMENT_CHARACTERS) {
    return `Document text must total at most ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')} characters across all generation inputs, including catalog metadata.`
  }
  return undefined
}

/**
 * Whether the compact JSON of a value is certainly longer than `budget` bytes. Every string, key, bracket and comma adds what it
 * takes at the least, a value that is referred to twice is counted twice, as JSON writes it twice, and every step adds at least a
 * byte, so the walk does at most `budget` steps of work whatever the shape of the value, even when it refers to itself.
 */
export function jsonBytesExceed(value: unknown, budget: number): boolean {
  let bytes = 0
  const pending: unknown[] = [value]
  while (pending.length > 0) {
    const current = pending.pop()
    if (typeof current === 'string') bytes += current.length + 2
    else if (typeof current !== 'object' || current === null) bytes += 1
    else {
      bytes += 2
      if (Array.isArray(current)) {
        for (let index = 0; index < current.length; index += 1) {
          // The comma that comes before an element.
          if (index > 0) bytes += 1
          if (bytes > budget) return true
          pending.push(current[index])
        }
      } else {
        for (const key in current) {
          if (!Object.hasOwn(current, key)) continue
          const entry = (current as Record<string, unknown>)[key]
          // JSON leaves these out.
          if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') continue
          bytes += key.length + 3
          if (bytes > budget) return true
          pending.push(entry)
        }
      }
    }
    if (bytes > budget) return true
  }
  return false
}

/** A copy of a value made through its compact JSON, or nothing when that JSON is longer than `budget` bytes of UTF-8. */
export function copyWithinJsonBudget<T>(value: T, budget: number): T | undefined {
  if (jsonBytesExceed(value, budget)) return undefined
  const json = JSON.stringify(value) as string | undefined
  if (json === undefined || new TextEncoder().encode(json).length > budget) return undefined
  return JSON.parse(json) as T
}