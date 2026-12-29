// A flat four-member package. Do not extract files or resolve paths.
export const packageLimit = 512 * 1024
const bad = () => { throw Error('Unsupported Finance archive') }

function checksum(bytes: Uint8Array) {
  let crc = -1
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}

async function expand(data: Uint8Array<ArrayBuffer>, size: number, signal: AbortSignal) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'), {signal})
  const reader = stream.getReader()
  const result = new Uint8Array(size)
  let offset = 0
  try {
    for (;;) {
      const {done, value} = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (offset + value.length > size) bad()
      result.set(value, offset)
      offset += value.length
    }
    if (offset !== size) bad()
    return result
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

export async function financeArchive(bytes: ArrayBuffer, signal: AbortSignal) {
  signal.throwIfAborted()
  if (bytes.byteLength > packageLimit || bytes.byteLength < 22) bad()
  const view = new DataView(bytes)
  const word = (at: number) => view.getUint16(at,true)
  const int = (at: number) => view.getUint32(at,true)
  const end = bytes.byteLength - 22
  const directory = int(end+16)
  if (int(end) !== 0x06054b50 || int(end+4) || word(end+8) !== 4 || word(end+10) !== 4 ||
    directory + int(end+12) !== end || word(end+20)) bad()
  let at = directory
  const names = new Set<string>()
  const entries = []
  for (let i = 0; i < 4; i++) {
    const flags = word(at+8), method = word(at+10), length = int(at+20), size = int(at+24)
    const crc = int(at+16), nameLength = word(at+28), local = int(at+42)
    if (int(at) !== 0x02014b50 || (flags & ~0x800) || ![0,8].includes(method) || word(at+34) ||
      !nameLength || nameLength > 100 || !length || !size || size > 128 * 1024) bad()
    const nameBytes = new Uint8Array(bytes,at+46,nameLength)
    const name = String.fromCharCode(...nameBytes)
    if (!/^(PackageHeader\.xml|Manifest\.xml|[A-Za-z0-9][A-Za-z0-9 _-]*\.csv)$/i.test(name) ||
      names.has(name.toLowerCase())) bad()
    names.add(name.toLowerCase())
    if (int(local) !== 0x04034b50 || word(local+6) !== flags || word(local+8) !== method ||
      int(local+14) !== crc || int(local+18) !== length || int(local+22) !== size ||
      word(local+26) !== nameLength || nameBytes.some((b,j) => b !== view.getUint8(local+30+j))) bad()
    const from = local + 30 + nameLength + word(local+28)
    if (from + length > directory || (!method && length !== size)) bad()
    entries.push({name,local,from,length,size,crc,method})
    at += 46 + nameLength + word(at+30) + word(at+32)
  }
  if (at !== end || !names.has('manifest.xml') || !names.has('packageheader.xml')) bad()
  const parts = new Map<string,string>()
  let offset = 0
  for (const entry of entries.sort((a,b) => a.local-b.local)) {
    signal.throwIfAborted()
    if (entry.local !== offset) bad()
    offset = entry.from + entry.length
    const input = new Uint8Array(bytes,entry.from,entry.length)
    const data = entry.method ? await expand(input,entry.size,signal) : input
    if (checksum(data) !== entry.crc) bad()
    const encoding = data[0] === 255 && data[1] === 254 ? 'utf-16le' : 'utf-8'
    const text = new TextDecoder(encoding,{fatal:true}).decode(data)
    if (text.includes('\0')) bad()
    parts.set(entry.name.toLowerCase(),text)
  }
  if (offset !== directory) bad()
  return parts
}
