// Reading and writing a GLB as its two parts: the glTF JSON and the binary buffer. The tools here change a VRM
// at this level, because the libraries that optimise glTF files drop the VRM extensions they do not know.
import { readFile } from 'node:fs/promises'

const MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

/** @returns {Promise<{ gltf: any, bin: Buffer }>} */
export async function readGlb(file) {
  const bytes = await readFile(file)
  if (bytes.readUInt32LE(0) !== MAGIC) throw new Error(`${file} is not a GLB file`)
  let at = 12
  let gltf = null
  let bin = Buffer.alloc(0)
  while (at < bytes.length) {
    const size = bytes.readUInt32LE(at)
    const kind = bytes.readUInt32LE(at + 4)
    const body = bytes.subarray(at + 8, at + 8 + size)
    if (kind === JSON_CHUNK) gltf = JSON.parse(body.toString('utf8'))
    else if (kind === BIN_CHUNK) bin = body
    at += 8 + size
  }
  return { gltf, bin }
}

/** The bytes of a GLB file with this glTF JSON and this binary part. */
export function encodeGlb(gltf, bin) {
  const pad = (buffer, fill) => {
    const rest = (4 - (buffer.length % 4)) % 4
    return rest ? Buffer.concat([buffer, Buffer.alloc(rest, fill)]) : buffer
  }
  const json = pad(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20)
  const body = pad(bin, 0)
  const head = Buffer.alloc(12)
  head.writeUInt32LE(MAGIC, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8)
  const chunk = (kind, size) => { const b = Buffer.alloc(8); b.writeUInt32LE(size, 0); b.writeUInt32LE(kind, 4); return b }
  return Buffer.concat([head, chunk(JSON_CHUNK, json.length), json, chunk(BIN_CHUNK, body.length), body])
}

export const COMPONENTS = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
export const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }

/** The bytes an accessor reads, as a copy without stride (dense accessors only). */
export function accessorBytes(gltf, bin, index) {
  const a = gltf.accessors[index]
  const v = gltf.bufferViews[a.bufferView]
  const size = COMPONENTS[a.componentType] * WIDTH[a.type]
  const stride = v.byteStride ?? size
  const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
  if (stride === size) return Buffer.from(bin.subarray(start, start + size * a.count))
  const out = Buffer.alloc(size * a.count)
  for (let i = 0; i < a.count; i += 1) bin.copy(out, i * size, start + i * stride, start + i * stride + size)
  return out
}
