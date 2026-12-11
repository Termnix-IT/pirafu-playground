// Reads a VRM (a GLB with VRM extensions) and reports what is really in it: version, size, meshes, materials,
// textures, the humanoid's bones, spring bones and colliders, expressions, animations, height, and the licence
// fields of its metadata. Nothing is written to the model.
//   node tools/audit.mjs [path-to.vrm] [--json out.json]
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const jsonAt = args.indexOf('--json')
const out = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : null
const file = args[0] ?? path.join(here, '..', 'source', 'wakaba-hiyori.vrm')

const bytes = await readFile(file)
if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB file')
let at = 12
let gltf = null
let bin = null
while (at < bytes.length) {
  const size = bytes.readUInt32LE(at)
  const kind = bytes.readUInt32LE(at + 4)
  const body = bytes.subarray(at + 8, at + 8 + size)
  if (kind === 0x4e4f534a) gltf = JSON.parse(body.toString('utf8'))
  else if (kind === 0x004e4942) bin = body
  at += 8 + size
}

const ext = gltf.extensions ?? {}
const vrm0 = ext.VRM
const vrm1 = ext.VRMC_vrm
const accessor = (index) => gltf.accessors[index]
const view = (index) => gltf.bufferViews[index]

// --- geometry
let vertices = 0
let triangles = 0
let primitives = 0
let morphTargets = 0
const meshes = []
for (const mesh of gltf.meshes ?? []) {
  let v = 0
  let t = 0
  for (const prim of mesh.primitives) {
    primitives += 1
    const count = accessor(prim.attributes.POSITION).count
    v += count
    t += prim.indices === undefined ? count / 3 : accessor(prim.indices).count / 3
    morphTargets = Math.max(morphTargets, prim.targets?.length ?? 0)
  }
  vertices += v
  triangles += t
  meshes.push({ name: mesh.name, primitives: mesh.primitives.length, vertices: v, triangles: t, morphs: mesh.primitives[0].targets?.length ?? 0 })
}

// --- height: the world position of every joint, from the node hierarchy at rest
const parents = new Map()
gltf.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parents.set(child, index)))
const local = (node) => {
  if (node.matrix) return node.matrix
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}
const mul = (a, b) => {
  const m = new Array(16)
  for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return m
}
const world = (index) => (parents.has(index) ? mul(world(parents.get(index)), local(gltf.nodes[index])) : local(gltf.nodes[index]))
const place = (index) => world(index).slice(12, 15).map((n) => Math.round(n * 1000) / 1000)

// The bounds of the mesh at rest: skinned vertices are stored in the mesh's own space, which for a VRM is the
// model's space at rest.
const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
for (const mesh of gltf.meshes ?? []) {
  for (const prim of mesh.primitives) {
    const a = accessor(prim.attributes.POSITION)
    for (let i = 0; i < 3; i += 1) {
      bounds.min[i] = Math.min(bounds.min[i], a.min[i])
      bounds.max[i] = Math.max(bounds.max[i], a.max[i])
    }
  }
}

// --- textures
const images = []
for (const [index, image] of (gltf.images ?? []).entries()) {
  // inside the file, or (in the copy made for the web) a file beside it
  const v = image.bufferView === undefined ? null : view(image.bufferView)
  const data = v ? bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) : await readFile(path.join(path.dirname(file), image.uri))
  const meta = await sharp(data).metadata()
  images.push({ index, name: image.name, type: image.mimeType, file: image.uri ?? '(inside)', width: meta.width, height: meta.height, alpha: meta.hasAlpha, bytes: data.length })
}

// --- materials
const mtoon0 = vrm0?.materialProperties ?? []
const materials = (gltf.materials ?? []).map((material, index) => {
  const one = material.extensions?.VRMC_materials_mtoon
  const old = mtoon0[index]
  const tex = material.pbrMetallicRoughness?.baseColorTexture?.index
  return {
    name: material.name,
    shader: one ? 'MToon (VRM 1.0)' : old ? old.shader : material.extensions?.KHR_materials_unlit ? 'unlit' : 'PBR',
    alpha: material.alphaMode ?? 'OPAQUE',
    doubleSided: Boolean(material.doubleSided),
    base: tex === undefined ? null : gltf.textures[tex].source,
    outline: one ? one.outlineWidthMode ?? 'none' : old ? old.floatProperties?._OutlineWidthMode : undefined,
    outlineWidth: one ? one.outlineWidthFactor : old?.floatProperties?._OutlineWidth,
    shade: one ? one.shadeColorFactor : old?.vectorProperties?._ShadeColor,
    rim: one ? one.parametricRimColorFactor : old?.vectorProperties?._RimColor,
    renderQueue: old?.renderQueue,
  }
})

// --- humanoid
const humanBones = vrm1
  ? Object.entries(vrm1.humanoid.humanBones).map(([bone, { node }]) => [bone, node])
  : (vrm0?.humanoid?.humanBones ?? []).map(({ bone, node }) => [bone, node])
const bone = Object.fromEntries(humanBones.map(([name, node]) => [name, { node: gltf.nodes[node].name, at: place(node) }]))

// --- springs
const spring1 = ext.VRMC_springBone
const springs = spring1
  ? (spring1.springs ?? []).map((s) => ({ name: s.name, joints: s.joints.length, root: gltf.nodes[s.joints[0].node].name, stiffness: s.joints[0].stiffness, drag: s.joints[0].dragForce, gravity: s.joints[0].gravityPower, radius: s.joints[0].hitRadius, colliderGroups: s.colliderGroups ?? [] }))
  : (vrm0?.secondaryAnimation?.boneGroups ?? []).map((g) => ({ name: g.comment, roots: g.bones.map((n) => gltf.nodes[n].name), stiffness: g.stiffiness, drag: g.dragForce, gravity: g.gravityPower, radius: g.hitRadius, colliderGroups: g.colliderGroups ?? [] }))
const colliders = spring1
  ? (spring1.colliders ?? []).map((c) => ({ node: gltf.nodes[c.node].name, shape: Object.keys(c.shape)[0], ...Object.values(c.shape)[0] }))
  : (vrm0?.secondaryAnimation?.colliderGroups ?? []).flatMap((g) => g.colliders.map((c) => ({ node: gltf.nodes[g.node].name, shape: 'sphere', radius: c.radius, offset: c.offset })))
const colliderGroups = spring1 ? (spring1.colliderGroups ?? []).map((g) => ({ name: g.name, colliders: g.colliders.length })) : (vrm0?.secondaryAnimation?.colliderGroups ?? []).map((g) => ({ node: gltf.nodes[g.node].name, colliders: g.colliders.length }))

// --- expressions
const expressions = vrm1
  ? Object.entries({ ...(vrm1.expressions?.preset ?? {}), ...(vrm1.expressions?.custom ?? {}) }).map(([name, e]) => ({ name, binds: e.morphTargetBinds?.length ?? 0, materialBinds: (e.materialColorBinds?.length ?? 0) + (e.textureTransformBinds?.length ?? 0), binary: Boolean(e.isBinary) }))
  : (vrm0?.blendShapeMaster?.blendShapeGroups ?? []).map((g) => ({ name: g.name, preset: g.presetName, binds: g.binds?.length ?? 0, materialBinds: g.materialValues?.length ?? 0, binary: Boolean(g.isBinary) }))

const report = {
  file: path.basename(file),
  bytes: bytes.length,
  generator: gltf.asset.generator,
  gltf: gltf.asset.version,
  vrm: vrm1 ? `1.0 (specVersion ${vrm1.specVersion})` : vrm0 ? `0.x (specVersion ${vrm0.specVersion}, exporter ${vrm0.exporterVersion})` : 'none',
  extensionsUsed: gltf.extensionsUsed,
  extensionsRequired: gltf.extensionsRequired ?? [],
  meta: vrm1 ? vrm1.meta : vrm0?.meta,
  counts: { nodes: gltf.nodes.length, meshes: gltf.meshes.length, primitives, vertices, triangles, materials: gltf.materials.length, textures: gltf.textures?.length ?? 0, images: gltf.images?.length ?? 0, skins: gltf.skins?.length ?? 0, joints: (gltf.skins ?? []).map((s) => s.joints.length), animations: gltf.animations?.length ?? 0, morphTargets },
  meshes,
  bounds,
  height: Math.round((bounds.max[1] - bounds.min[1]) * 1000) / 1000,
  images,
  materials,
  humanoid: { bones: Object.keys(bone).length, list: bone },
  lookAt: vrm1 ? vrm1.lookAt : { type: vrm0?.firstPerson?.lookAtTypeName, firstPersonBoneOffset: vrm0?.firstPerson?.firstPersonBoneOffset, horizontalInner: vrm0?.firstPerson?.lookAtHorizontalInner, horizontalOuter: vrm0?.firstPerson?.lookAtHorizontalOuter, verticalDown: vrm0?.firstPerson?.lookAtVerticalDown, verticalUp: vrm0?.firstPerson?.lookAtVerticalUp },
  springs,
  colliderGroups,
  colliders,
  expressions,
  binary: { bufferBytes: bin.length, imageBytes: images.reduce((sum, i) => sum + i.bytes, 0) },
}

if (out) await writeFile(out, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
