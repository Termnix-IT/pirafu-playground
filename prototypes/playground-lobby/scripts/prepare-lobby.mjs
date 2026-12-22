// Writes everything the lobby shows, from the portal's own data:
//   public/assets/lobby.json           works, topics, updates and counts
//   public/assets/media/<id>/...       the works' key visuals, as the portal publishes them
//   public/assets/topics/<id>.webp     the banners of the topics (topics/<id>.json), in two sizes
//   public/assets/space.glb, ao_*.webp the 3D space: a smaller web copy of the model built in prototypes/playground-3d
//   public/assets/character/...        the resident of the room: the web copy of her model, as character/ holds it
// Works come through the portal's validateCatalog(), so hidden records never reach the lobby, and updates come
// from src/data/changelog.ts. Nothing here is written by hand: no invented versions, dates or works.
// usage: node scripts/prepare-lobby.mjs      (run from prototypes/playground-lobby)
//   --out <dir>        where to write, instead of public/assets
//   --space published  take the 3D space and the stills from space/ (the copy kept in the repository, see
//                      publish-space.mjs) instead of the model built on this machine. The portal's build uses
//                      this, because Blender and the generated models are not there.
import { createRequire } from 'node:module'
import { copyFile, cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const assets = path.resolve(arg('--out', path.join(here, '..', 'public', 'assets')))
const published = arg('--space', 'local') === 'published' ? path.resolve(here, '..', 'space') : null
const space = path.resolve(here, '..', '..', 'playground-3d', 'public', 'assets')
const require = createRequire(path.join(repoRoot, 'package.json'))
const sharp = require('sharp')
const { validateCatalog } = await import(pathToFileURL(path.join(repoRoot, 'scripts', 'catalog.mjs')))
const { changelog, changelogText, latestUpdates } = await import(pathToFileURL(path.join(repoRoot, 'src', 'data', 'changelog.ts')))
const { KIND_LABEL, loadTopics, stateAt, topicsDir } = await import('./topics-lib.mjs')

// Which lobby area shows each category of the data contract (contracts/v1: apps, games, tools, other).
// The contract has nothing that means "experiment" or "media" yet, so Lab and Media stay empty: a work is not
// moved to Lab just because it is still in development. Anything unmapped falls back to Tools so that every
// listed work stays reachable.
const AREA_OF = { games: 'games', tools: 'tools', apps: 'tools', other: 'tools' }
const STATUS = {
  planned: ['○', '構想中'], 'in-development': ['◐', '開発中'], stable: ['●', '安定版'], maintenance: ['●', '保守中'], archived: ['○', '開発終了'],
}

// What the lobby says about a work: `lead`, a sentence or two to meet it by, and `note`, what a visitor has to
// know before opening it, written for the lobby (works-copy.json, by work id). The record's own description stays whole in the catalog and on the portal's page of the work; a
// work without an entry here is introduced by the first sentence of that description.
const worksCopy = JSON.parse(await readFile(path.join(here, '..', 'works-copy.json'), 'utf8'))
function copyOf(project) {
  const own = worksCopy[project.id]
  if (own) return { lead: own.lead, note: own.note ?? null }
  const cut = project.description.indexOf('。') + 1
  return { lead: cut > 0 ? project.description.slice(0, cut) : project.description, note: null }
}

function hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, max === 0 ? 0 : d / max, max]
}

// The dominant vivid hue of the key visual. The 3D terminal that shows the work borrows it.
async function accentOf(bytes) {
  const { data } = await sharp(bytes).resize(48, 48, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i < data.length; i += 3) {
    const [h, s, v] = hsv(data[i], data[i + 1], data[i + 2])
    if (v < 0.55 || s < 0.3) continue
    const w = s * v * v
    const bin = bins[Math.floor(h / 20) % 18]
    bin.w += w; bin.r += data[i] * w; bin.g += data[i + 1] * w; bin.b += data[i + 2] * w
  }
  const best = bins.reduce((a, b) => (b.w > a.w ? b : a))
  if (best.w === 0) return '#7fb4ff'
  const hex = (n) => Math.round(n / best.w).toString(16).padStart(2, '0')
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`
}

const { catalog, media } = await validateCatalog(repoRoot)
await rm(path.join(assets, 'media'), { recursive: true, force: true })
await mkdir(assets, { recursive: true })
if (published) {
  await rm(path.join(assets, 'stills'), { recursive: true, force: true })
  await cp(published, assets, { recursive: true })
}
// The resident of the room. Her model is the copy kept in the repository (character/, made by
// prototypes/playground-character/tools/build-web.mjs) wherever the lobby is built: the source model is on one
// machine only. Without the copy the lobby is the room without her.
await rm(path.join(assets, 'character'), { recursive: true, force: true })
await cp(path.resolve(here, '..', 'character'), path.join(assets, 'character'), { recursive: true }).catch((error) => {
  if (error.code !== 'ENOENT') throw error
  console.warn('missing character/: the room has no resident')
})

const listed = catalog.projects
  .filter((project) => project.visibility === 'public')
  .sort((a, b) => Number(b.featured) - Number(a.featured) || a.title.localeCompare(b.title, 'ja') || a.id.localeCompare(b.id, 'en'))
const categoryLabel = Object.fromEntries(catalog.categories.map(({ id, label }) => [id, label]))

const works = []
for (const project of listed) {
  let image = null
  let color = '#7fb4ff'
  if (project.thumbnail) {
    // the full-width WebP copy: the terminal of the room draws it large, and it is a fraction of the original's size
    const relative = project.thumbnail.sources.at(-1).src.replace('/generated/', '')
    const bytes = media.get(relative)
    const target = path.join(assets, relative)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, bytes)
    image = { src: `assets/${relative}`, alt: project.thumbnail.alt, width: project.thumbnail.width, height: project.thumbnail.height }
    // (from the original: the copy's compression is enough to tip the balance between two hues)
    color = await accentOf(media.get(project.thumbnail.src.replace('/generated/', '')))
  }
  const launchable = project.launch.type === 'external' && project.launchEnabled && Boolean(project.launch.url)
  const [mark, status] = STATUS[project.status] ?? ['', '']
  works.push({
    id: project.id,
    area: AREA_OF[project.category] ?? 'tools',
    title: project.title,
    description: project.description,
    copy: copyOf(project),
    category: categoryLabel[project.category] ?? project.category,
    status,
    statusMark: mark,
    // the usual state goes without saying; the lobby names a state only when it is another one
    statusShown: project.status !== 'stable',
    tags: project.tags,
    featured: project.featured,
    launchUrl: launchable ? project.launch.url : null,
    launchLabel: project.category === 'games' ? 'あそぶ' : 'つかう',
    repository: project.links?.repository ?? null,
    image,
    color,
  })
}

for (const id of Object.keys(worksCopy)) if (!works.some((w) => w.id === id)) console.warn(`works-copy.json: no listed work is called "${id}"`)

const areaOf = Object.fromEntries(works.map(({ id, area }) => [id, area]))
const updateOf = (entry) => ({
  date: entry.date,
  text: changelogText(entry, catalog.projects),
  kind: entry.kind === 'project' ? 'project' : 'site',
  ...(entry.kind === 'project' && areaOf[entry.projectId] ? { workId: entry.projectId, area: areaOf[entry.projectId] } : {}),
})
const updates = changelog.map(updateOf)
const latest = latestUpdates(1, catalog.projects).map(updateOf)[0] ?? null

const counts = catalog.categories
  .map(({ id, label }) => ({ label, count: listed.filter((project) => project.category === id).length }))
  .filter(({ count }) => count > 0)

// Topics: checked here so that a broken record stops the build instead of showing a broken banner. A topic that
// has already ended, or is switched off, is left out; one that starts later is kept, and the lobby shows it
// from its "from" instant by the visitor's clock.
const { topics: topicRecords, problems } = await loadTopics(new Set(works.map(({ id }) => id)))
if (problems.length) {
  for (const problem of problems) console.error('topic problem:', problem)
  throw new Error('Fix the topics above (node scripts/topics.mjs check).')
}
await rm(path.join(assets, 'topics'), { recursive: true, force: true })
await mkdir(path.join(assets, 'topics'), { recursive: true })
const topics = []
for (const topic of topicRecords) {
  if (stateAt(topic) === 'off' || stateAt(topic) === 'ended') continue
  const source = path.join(topicsDir, topic.banner.path)
  await sharp(source).resize(1260, 540, { fit: 'cover' }).webp({ quality: 82 }).toFile(path.join(assets, 'topics', `${topic.id}.webp`))
  await sharp(source).resize(630, 270, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(assets, 'topics', `${topic.id}-630.webp`))
  const { link } = topic
  topics.push({
    id: topic.id,
    kind: KIND_LABEL[topic.kind],
    title: topic.title,
    alt: topic.banner.alt,
    image: `assets/topics/${topic.id}.webp`,
    imageSmall: `assets/topics/${topic.id}-630.webp`,
    href: link.work ? `#/${areaOf[link.work]}/${link.work}` : link.route ? `#/${link.route}` : link.url,
    external: Boolean(link.url),
    ...(topic.from ? { from: topic.from } : {}),
    ...(topic.until ? { until: topic.until } : {}),
  })
}

// Stills of the room (scripts/render-stills.mjs). The lobby is told which exist, so it never asks for a missing one.
const stills = (await readdir(path.join(assets, 'stills')).catch(() => [])).filter((name) => /^[a-z]+-[a-z]+\.webp$/.test(name)).map((name) => name.replace('.webp', ''))

await writeFile(path.join(assets, 'lobby.json'), `${JSON.stringify({ works, topics, updates, latest, counts, stills }, null, 2)}\n`)
await copyFile(path.join(repoRoot, 'public', 'favicon.svg'), path.join(assets, 'favicon.svg'))
await copyFile(path.join(here, '..', 'og-image.jpg'), path.join(assets, 'og-image.jpg'))   // for share previews (index.html); scripts/render-room.mjs
console.log(`lobby.json: ${works.length} works, ${topics.length} topics, ${updates.length} updates, ${stills.length} stills`)

// The 3D space is built in prototypes/playground-3d (see its 制作手順.md). Without it the lobby shows a still or the sky only.
if (!published) {
  const modelSource = path.join(space, 'playground.glb'), modelTarget = path.join(assets, 'space.glb')
  const age = async (file) => (await stat(file).catch(() => null))?.mtimeMs ?? 0
  if (!(await age(modelSource))) console.warn('missing playground.glb: build the 3D space in prototypes/playground-3d first')
  else if ((await age(modelTarget)) < (await age(modelSource))) {
    // loaded only here: the tools that rewrite the model are not installed where the portal is built
    const { optimizeSpace } = await import('./optimize-space.mjs')
    await optimizeSpace(modelSource, modelTarget)
  }
  await rm(path.join(assets, 'playground.glb'), { force: true })   // the uncompressed copy of earlier versions
  for (const name of ['ao_room.webp', 'ao_terms.webp', 'ao_floor.webp']) {
    await copyFile(path.join(space, name), path.join(assets, name)).catch(() => console.warn(`missing ${name}: build the 3D space in prototypes/playground-3d first`))
  }
}
