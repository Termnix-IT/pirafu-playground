// Makes the copy of the character's model that the lobby loads, from the source VRM, and puts it in the lobby's
// character/ folder: the copy that is kept in the repository and that the portal's build publishes. The source is
// never written to, and never leaves this machine. What changes:
//   - the colour textures leave the file and become WebP files of their own, smaller than the 4096 px originals.
//     Inside the file they would be read through blob: addresses, which the portal's policy (CSP) stops.
//     A glTF file names WebP pictures through the extension EXT_texture_webp, which the copy declares.
//   - the shapes of the face (morph targets) are stored as the vertices they move only (sparse accessors).
//     In the source every shape lists every vertex of the face, moved or not.
//   - the notes tools left in the file (`extras`) are taken out: they name a working folder on the machine the
//     model was made on and the files its parts came from, which the lobby does not read and nobody else should.
//     Only the names of the face's shapes stay. If anything that reads like a place on a machine is left after
//     that, nothing is written.
// The files are written only when all of them are ready, and put in place together: a run that fails leaves the
// copy as it was.
// Everything else stays as it is: the mesh, the skeleton, the spring bones, the expressions, the materials and
// the metadata with its terms of use.
//   node tools/build-web.mjs [--size 2048] [--out <dir>] [--source <file.vrm>]
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { readGlb, encodeGlb, accessorBytes } from './glb.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback }
const source = path.resolve(arg('--source', path.join(here, '..', 'source', 'wakaba-hiyori.vrm')))
const out = path.resolve(arg('--out', path.join(here, '..', '..', 'playground-lobby', 'character')))
const size = Number(arg('--size', '2048'))
const MODEL = 'hiyori.vrm'
// What reads like a place on somebody's machine: a drive letter with a path, a network share, a file: address, a
// folder of a user's own or of a system (the same test as scripts/verify-dist.mjs at the repository root).
const LOCAL_PATH = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|^\\\\|^~[\\/]|file:|[\\/](?:Users|home|mnt|media|Volumes|private|tmp|var)[\\/]/i
// the names of the images in the source, and the files they become
const TEXTURES = { upper_body_basecolor: 'hiyori-upper.webp', lower_body_basecolor: 'hiyori-lower.webp', hair_basecolor: 'hiyori-hair.webp', head_basecolor: 'hiyori-head.webp' }

const { gltf, bin } = await readGlb(source)
// what this script does not carry over is refused before anything is made
if (gltf.animations?.length) throw new Error('the source has animations: this script does not carry them over')
if (gltf.accessors.some((a) => a.sparse)) throw new Error('the source already has sparse accessors: this script does not carry them over')
if ((gltf.buffers ?? []).length !== 1 || gltf.buffers[0].uri) throw new Error('the source must keep all its data in the one binary part of the file')
const report = []
const files = new Map()   // what will be written: file name -> bytes

// ---- textures
const dropped = new Set()
for (const image of gltf.images) {
  const file = TEXTURES[image.name]
  if (!file) throw new Error(`the source has an image this script does not know: ${image.name}`)
  const view = gltf.bufferViews[image.bufferView]
  const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
  const made = await sharp(data).resize(size, size, { kernel: 'lanczos3' }).webp({ quality: 88, effort: 6 }).toBuffer()
  files.set(file, made)
  report.push([file, made.length, `${size}px, from ${view.byteLength} bytes`])
  dropped.add(image.bufferView)
  delete image.bufferView
  image.uri = file
  image.mimeType = 'image/webp'
}
// every picture is a WebP now: the textures name theirs through the extension that glTF has for it
for (const texture of gltf.textures ?? []) {
  if (texture.source === undefined) continue
  texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: texture.source } }
  delete texture.source
}
for (const key of ['extensionsUsed', 'extensionsRequired']) gltf[key] = [...new Set([...(gltf[key] ?? []), 'EXT_texture_webp'])]

// ---- morph targets: only the vertices a shape moves
const chunks = []          // the new buffer, piece by piece
const views = []           // the new buffer views
let length = 0
function addView(bytes, extra = {}) {
  const pad = (4 - (length % 4)) % 4
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad }
  views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...extra })
  chunks.push(bytes)
  length += bytes.length
  return views.length - 1
}
const sparse = new Set()
let before = 0, after = 0
for (const mesh of gltf.meshes) for (const prim of mesh.primitives) for (const target of prim.targets ?? []) {
  for (const key of Object.keys(target)) {
    if (key !== 'POSITION') { delete target[key]; continue }   // a toon face does not need its normals to follow
    const index = target[key]
    if (sparse.has(index)) continue
    const a = gltf.accessors[index]
    const dense = accessorBytes(gltf, bin, index)
    const moved = []
    for (let v = 0; v < a.count; v += 1) if (dense.readFloatLE(v * 12) !== 0 || dense.readFloatLE(v * 12 + 4) !== 0 || dense.readFloatLE(v * 12 + 8) !== 0) moved.push(v)
    before += dense.length
    if (!moved.length) { sparse.add(index); delete a.bufferView; delete a.byteOffset; continue }
    const wide = a.count > 65535
    const indices = Buffer.alloc(moved.length * (wide ? 4 : 2))
    const values = Buffer.alloc(moved.length * 12)
    moved.forEach((v, i) => {
      if (wide) indices.writeUInt32LE(v, i * 4); else indices.writeUInt16LE(v, i * 2)
      dense.copy(values, i * 12, v * 12, v * 12 + 12)
    })
    after += indices.length + values.length
    a.sparse = { count: moved.length, indices: { bufferView: `new:${addView(indices)}`, componentType: wide ? 5125 : 5123 }, values: { bufferView: `new:${addView(values)}` } }
    delete a.bufferView
    delete a.byteOffset
    sparse.add(index)
  }
}
report.push(['morph targets', after, `from ${before} bytes`])

// ---- accessors nothing reads are left out. The exporter wrote the normals of every shape of the face and then
// took them off the shapes, so they sat in the file unused: as many bytes as the shapes themselves.
{
  const keep = new Map()
  const use = (index) => { if (index !== undefined && !keep.has(index)) keep.set(index, 0) }
  for (const mesh of gltf.meshes) for (const prim of mesh.primitives) {
    Object.values(prim.attributes).forEach(use)
    use(prim.indices)
    for (const target of prim.targets ?? []) Object.values(target).forEach(use)
  }
  for (const skin of gltf.skins ?? []) use(skin.inverseBindMatrices)
  const order = [...keep.keys()].sort((a, b) => a - b)
  order.forEach((old, next) => keep.set(old, next))
  let unused = 0
  gltf.accessors.forEach((a, index) => { if (!keep.has(index) && a.bufferView !== undefined) unused += gltf.bufferViews[a.bufferView].byteLength })
  report.push(['unused accessors', 0, `${gltf.accessors.length - order.length} left out, ${unused} bytes`])
  gltf.accessors = order.map((old) => gltf.accessors[old])
  const at = (index) => (index === undefined ? undefined : keep.get(index))
  for (const mesh of gltf.meshes) for (const prim of mesh.primitives) {
    for (const key of Object.keys(prim.attributes)) prim.attributes[key] = at(prim.attributes[key])
    if (prim.indices !== undefined) prim.indices = at(prim.indices)
    for (const target of prim.targets ?? []) for (const key of Object.keys(target)) target[key] = at(target[key])
  }
  for (const skin of gltf.skins ?? []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = at(skin.inverseBindMatrices)
}

// ---- the rest of the buffer, in its old order
const moved = new Map()
gltf.bufferViews.forEach((view, index) => {
  if (dropped.has(index)) return
  const used = gltf.accessors.some((a) => a.bufferView === index)
  if (!used) return
  const { byteOffset = 0, byteLength } = view
  const rest = { ...view }
  for (const key of ['buffer', 'byteOffset', 'byteLength']) delete rest[key]
  moved.set(index, addView(Buffer.from(bin.subarray(byteOffset, byteOffset + byteLength)), rest))
})
for (const a of gltf.accessors) {
  if (a.bufferView !== undefined) a.bufferView = moved.get(a.bufferView)
  if (a.sparse) for (const part of [a.sparse.indices, a.sparse.values]) part.bufferView = Number(String(part.bufferView).slice(4))
}
gltf.bufferViews = views
const buffer = Buffer.concat(chunks)
gltf.buffers = [{ byteLength: buffer.length }]
gltf.asset.generator = `${gltf.asset.generator}; web copy by prototypes/playground-character/tools/build-web.mjs`

// ---- the notes tools left in the file (a working folder, the files the parts came from). All of them go, wherever
// they are, but the names of the face's shapes, which are notes on the meshes.
const shapeNames = gltf.meshes.map((mesh) => mesh.extras?.targetNames)
const strip = (value) => {
  if (Array.isArray(value)) value.forEach(strip)
  else if (value && typeof value === 'object') { delete value.extras; Object.values(value).forEach(strip) }
}
strip(gltf)
gltf.meshes.forEach((mesh, index) => { if (Array.isArray(shapeNames[index])) mesh.extras = { targetNames: shapeNames[index] } })

// ---- a last look for anything that names a place on somebody's machine, as a value or as the name of a field.
// Only where it was found is said: what was found stays out of the console.
const local = []
const look = (value, where) => {
  if (typeof value === 'string') { if (LOCAL_PATH.test(value)) local.push(where) }
  else if (Array.isArray(value)) value.forEach((item, index) => look(item, `${where}[${index}]`))
  else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item], index) => {
      const named = LOCAL_PATH.test(key) ? `${where}.<field ${index}>` : `${where}.${key}`
      if (named.endsWith('>')) local.push(`${named} (the name of the field)`)
      look(item, named)
    })
  }
}
look(gltf, 'gltf')
if (local.length) throw new Error(`the model names places on a machine, which must not be published. Nothing was written. Found at:\n${local.join('\n')}`)

// ---- everything is ready: the files are written beside the old ones and then put in their place together
files.set(MODEL, encodeGlb(gltf, buffer))
await mkdir(out, { recursive: true })
try {
  for (const [name, bytes] of files) await writeFile(path.join(out, `${name}.new`), bytes)
  for (const name of files.keys()) await rename(path.join(out, `${name}.new`), path.join(out, name))
} finally {
  for (const name of files.keys()) await rm(path.join(out, `${name}.new`), { force: true })
}
report.unshift([MODEL, files.get(MODEL).length, `from ${(await stat(source)).size} bytes`])
let total = 0
for (const [name, bytes, note] of report) { if (name.includes('.')) total += bytes; console.log(`${name.padEnd(20)} ${String(bytes).padStart(9)}  ${note}`) }
console.log(`${'total to download'.padEnd(20)} ${String(total).padStart(9)}`)
