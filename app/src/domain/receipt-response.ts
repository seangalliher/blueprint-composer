import { parseBoundedJson } from './process-packs'
import single from './split-receipts.json'
import multiple from './invoice-lines.json'

type Expected = (typeof single)[number]['expected'] | (typeof multiple.cases)[number]['expected']

// Traverse only the bundled contract. Never reflect pasted keys or values in feedback.
function difference(expected: unknown, actual: unknown, field: string): string | undefined {
  if (expected === actual) return
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return 'Check the number of invoice lines.'
    for (const [index, line] of expected.entries()) {
      const issue = difference(line, actual[index], 'Line ' + (index + 1))
      if (issue) return issue
    }
    return
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return field + ' must be a JSON object.'
    for (const [key, value] of Object.entries(expected)) {
      const issue = difference(value, (actual as Record<string, unknown>)[key], field + ' · ' + key)
      if (issue) return issue
    }
    if (Object.keys(actual).length !== Object.keys(expected).length) return field + ' contains unexpected fields.'
    return
  }
  return field + ' differs from the example or is missing.'
}

export function checkReceiptResponse(raw: string, expected: Expected) {
  if (!raw.trim()) return 'No result. If the run timed out or failed, send the case to AP for investigation.'
  if (raw.length > 8192) return 'Response too long. Use only the sample result.'
  try {
    const actual = parseBoundedJson(raw)
    if (!actual || typeof actual !== 'object' || Array.isArray(actual))
      return 'Use the JSON object returned by the Code node.'
    if (!Object.hasOwn(actual, 'requiresReview') || (actual as Record<string, unknown>).requiresReview !== true)
      return 'Stop. The response must require human review.'
    // A decimal too close to an integer can round to the expected cent in JavaScript.
    const tokens = raw.replace(/"(?:[^"\\]|\\.)*"/g, '')
    if (/\d[.eE]/.test(tokens))
      return 'Use whole numbers for quantities and cents.'
    return difference(expected, actual, 'Result')
  } catch {
    return 'Check the JSON for invalid values or repeated fields.'
  }
}
