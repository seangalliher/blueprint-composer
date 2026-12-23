/**
 * React Flow 13 reads a unitless padding as pixels and a percentage as a margin on each side. React Flow 12 took a fraction
 * and fitted the bounds into 1 / (1 + p) of the viewport, which leaves p / (2 (1 + p)) of it on each side. This returns that
 * margin as a percentage, so the framing the app was designed with is kept.
 */
export function framePadding(fraction: number): `${number}%` {
  return `${100 * fraction / (2 * (1 + fraction))}%`
}
