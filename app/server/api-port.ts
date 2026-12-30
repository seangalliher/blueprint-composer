export function apiPort(value = '4174') {
  if (!/^[1-9][0-9]{0,4}$/.test(value) || Number(value) > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }
  return Number(value)
}
