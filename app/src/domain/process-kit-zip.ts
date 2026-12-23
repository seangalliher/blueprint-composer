import JSZip from 'jszip'
import type { ProcessKit } from './process-kit'

const encoder = new TextEncoder()

/**
 * The kit as a ZIP archive with one folder, so that extracting it makes one folder. The same kit gives the same bytes. Each file is
 * encoded as a whole before it is given to JSZip, which would otherwise encode a string in chunks and could split a character
 * outside the Basic Multilingual Plane, so that the bytes in the archive would differ from the ones that the manifest hashes.
 */
export async function zipProcessKit(kit: ProcessKit): Promise<Uint8Array> {
  const date = new Date(kit.builtAt)
  const archive = new JSZip()
  for (const file of kit.files) archive.file(`${kit.folder}/${file.path}`, encoder.encode(file.content), { date, createFolders: false })
  return archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 }, platform: 'UNIX' })
}
