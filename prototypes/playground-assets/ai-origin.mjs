// Says inside a file that generative AI made it, or made part of it. The pictures Codex drew and the models Tripo
// made come with such marks, but turning them into the light copies kept here drops them, so they are written anew.
// Only the mark is added: the picture and the shapes stay as they are, byte for byte.
//
//   WebP  an XMP packet with IPTC's Digital Source Type, the field that image tools and search engines read
//   GLB   the same value in asset.extras, with a sentence that tells which parts are meant
//
// usage: node prototypes/playground-assets/ai-origin.mjs     marks every adopted picture and the published space
//        (files that are marked already are left alone; scripts/optimize-space.mjs of the lobby marks what it writes)
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TYPES = 'http://cv.iptc.org/newscodes/digitalsourcetype/'
export const GENERATED = `${TYPES}trainedAlgorithmicMedia`   // made by generative AI
export const COMPOSITE = `${TYPES}compositeSynthetic`        // several elements, at least one of them made by it
export const PICTURE = 'AI-generated image (OpenAI, made with Codex).'
export const TEXTURE = 'Texture of an AI-generated 3D model (Tripo), scaled down and adjusted.'
export const SPACE = 'The materials named Gen_* and the meshes that use them are AI-generated 3D models (Tripo), edited in Blender.'

const here = path.dirname(fileURLToPath(import.meta.url))
const spaceDir = path.resolve(here, '..', 'playground-lobby', 'space')

const packet = (type, text) => Buffer.from(`<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:dc="http://purl.org/dc/elements/1.1/" Iptc4xmpExt:DigitalSourceType="${type}"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="r"?>`)

function webpChunks(bytes) {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') throw new Error('not a WebP file')
  const chunks = []
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4)
    if (at + 8 + size > bytes.length) throw new Error('the WebP file is cut off')
    chunks.push({ id: bytes.toString('latin1', at, at + 4), data: bytes.subarray(at + 8, at + 8 + size) })
    at += 8 + size + (size % 2)
  }
  return chunks
}

// The header a WebP needs before it may hold anything besides the picture.
function extendedHeader(chunks) {
  const [{ id, data }] = chunks
  let width, height, alpha = false
  if (id === 'VP8 ') { width = data.readUInt16LE(6) & 0x3fff; height = data.readUInt16LE(8) & 0x3fff }
  else if (id === 'VP8L') {
    const bits = data.readUInt32LE(1)
    width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; alpha = Boolean((bits >>> 28) & 1)
  } else throw new Error(`a WebP file that begins with ${id} is not supported`)
  const header = Buffer.alloc(10)
  header[0] = alpha ? 0x10 : 0
  header.writeUIntLE(width - 1, 4, 3)
  header.writeUIntLE(height - 1, 7, 3)
  return { id: 'VP8X', data: header }
}

export function markWebp(bytes, type, text) {
  let chunks = webpChunks(bytes).filter(({ id }) => id !== 'XMP ')
  if (chunks[0].id !== 'VP8X') chunks = [extendedHeader(chunks), ...chunks]
  const header = Buffer.from(chunks[0].data)
  header[0] |= 0x04   // "holds XMP"
  chunks = [{ id: 'VP8X', data: header }, ...chunks.slice(1), { id: 'XMP ', data: packet(type, text) }]
  const body = Buffer.concat(chunks.flatMap(({ id, data }) => {
    const head = Buffer.alloc(8)
    head.write(id, 0, 'latin1')
    head.writeUInt32LE(data.length, 4)
    return [head, data, Buffer.alloc(data.length % 2)]
  }))
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'latin1')
  riff.writeUInt32LE(body.length + 4, 4)
  riff.write('WEBP', 8, 'latin1')
  return Buffer.concat([riff, body])
}

export function markGlb(bytes, type, text) {
  if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) throw new Error('not a GLB file')
  const end = 20 + bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.toString('utf8', 20, end))
  gltf.asset.extras = { ...gltf.asset.extras, digitalSourceType: type, description: text }
  let json = Buffer.from(JSON.stringify(gltf))
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')])
  const head = Buffer.from(bytes.subarray(0, 20))
  head.writeUInt32LE(20 + json.length + bytes.length - end, 8)
  head.writeUInt32LE(json.length, 12)
  return Buffer.concat([head, json, bytes.subarray(end)])
}

// What a file says about its origin, or null.
export function originOf(bytes) {
  if (bytes.toString('latin1', 0, 4) === 'glTF') return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))).asset.extras?.digitalSourceType ?? null
  const xmp = webpChunks(bytes).find(({ id }) => id === 'XMP ')
  return xmp?.data.toString('utf8').match(/Iptc4xmpExt:DigitalSourceType="([^"]+)"/)?.[1] ?? null
}

// The files of the repository that must carry a mark, with the mark each one gets.
export async function markedFiles() {
  const files = []
  for (const entry of await readdir(here, { withFileTypes: true })) {
    const dir = path.join(here, entry.name, 'adopted')
    const names = entry.isDirectory() ? await readdir(dir).catch(() => []) : []
    for (const name of names) if (name.endsWith('.webp')) files.push({ file: path.join(dir, name), mark: markWebp, type: GENERATED, text: PICTURE })
  }
  for (const name of await readdir(spaceDir)) if (/^gen_.+\.webp$/.test(name)) files.push({ file: path.join(spaceDir, name), mark: markWebp, type: GENERATED, text: TEXTURE })
  files.push({ file: path.join(spaceDir, 'space.glb'), mark: markGlb, type: COMPOSITE, text: SPACE })
  return files
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = await markedFiles()
  let written = 0
  for (const { file, mark, type, text } of files) {
    const bytes = await readFile(file)
    if (originOf(bytes) === type) continue
    await writeFile(file, mark(bytes, type, text))
    written += 1
  }
  console.log(`AI origin: ${files.length} files, ${written} newly marked`)
}
