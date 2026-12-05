// Draws the outline of a slab as SVG behind its content. Two families of shape:
//   soft   what is operated (the dock, the sheets, the sign over a terminal): rounded shoulders, an outline in the
//          dark navy of the dock's pictures, and a lighter band along the top edge that reads as the slab's thickness
//   cut    what only informs (the update, notes, topics): straight edges, diagonal cuts, a hairline border
// CSS could round or cut the same corners, but not slant an end and round its shoulder at once, nor keep the
// outline on a clipped shape. Nothing blurs or casts a shadow: silhouette, line and tone do the work.
// The side that touches the screen edge is drawn past it, so no line and no gap shows there.
const NS = 'http://www.w3.org/2000/svg'
const OUT = 3

const SHAPES = {
  // rises from the bottom edge: slanted ends, flat top
  rise: (w, h, c) => [[-OUT, h + OUT], [c, 0.5], [w - c, 0.5], [w + OUT, h + OUT]],
  // comes out of the left edge: the far lower corner is cut
  left: (w, h, c) => [[-OUT, 0.5], [w - 0.5, 0.5], [w - 0.5, h - c], [w - c, h - 0.5], [-OUT, h - 0.5]],
  // comes out of the right edge: the far upper corner is cut
  right: (w, h, c) => [[c, 0.5], [w + OUT, 0.5], [w + OUT, h - 0.5], [0.5, h - 0.5], [0.5, c]],
  // a tab on the left edge with a slanted end, used for the labels that stand outside the cards
  tabLeft: (w, h, c) => [[-OUT, 0.5], [w - c, 0.5], [w - 0.5, h - 0.5], [-OUT, h - 0.5]],
  tabRight: (w, h, c) => [[c, 0.5], [w + OUT, 0.5], [w + OUT, h - 0.5], [0.5, h - 0.5]],
  // stands free of every edge: closed all round, the lower right corner cut
  card: (w, h, c) => [[0.5, 0.5], [w - 0.5, 0.5], [w - 0.5, h - c], [w - c, h - 0.5], [0.5, h - 0.5]],
  // free-standing plate with two opposite corners cut
  plate: (w, h, c) => [[c, 0.5], [w - 0.5, 0.5], [w - 0.5, h - c], [w - c, h - 0.5], [0.5, h - 0.5], [0.5, c]],
}

// Soft shapes are paths. w, h: size; c: how far an end slants in (--cut); r: radius of a shoulder (--round).
const SOFT = {
  // rises from the bottom edge: slanted ends, rounded shoulders, flat top
  dock: (w, h, c, r) => `M${-OUT},${h + OUT} L${c - r * 0.45},${r * 1.1} Q${c},1 ${c + r},1 L${w - c - r},1 Q${w - c},1 ${w - c + r * 0.45},${r * 1.1} L${w + OUT},${h + OUT}Z`,
  // comes out of the right edge: both far corners rounded
  sheet: (w, h, c, r) => `M${w + OUT},1 L${r},1 Q1,1 1,${r} L1,${h - r} Q1,${h - 1} ${r},${h - 1} L${w + OUT},${h - 1}Z`,
  // stands free of every edge: rounded all round
  soft: (w, h, c, r) => `M${r},1 L${w - r},1 Q${w - 1},1 ${w - 1},${r} L${w - 1},${h - r} Q${w - 1},${h - 1} ${w - r},${h - 1} L${r},${h - 1} Q1,${h - 1} 1,${h - r} L1,${r} Q1,1 ${r},1Z`,
}
let serial = 0
const make = (name, parent, attrs = {}) => { const el = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); parent.appendChild(el); return el }
// the parts of a soft slab: the band of its top edge (the whole shape minus the face), its face (the shape moved
// down by the band's height, kept inside the shape), and its outline on top
function softParts(svg) {
  const id = `frame${++serial}`
  const defs = make('defs', svg)
  const clip = make('path', make('clipPath', defs, { id: `${id}c` }))
  const mask = make('mask', defs, { id: `${id}m`, maskUnits: 'userSpaceOnUse' })
  const all = make('rect', mask, { fill: '#fff' }), hole = make('path', mask, { fill: '#000' })
  const lip = make('path', svg, { class: 'f-lip', mask: `url(#${id}m)` })
  const face = make('path', make('g', svg, { 'clip-path': `url(#${id}c)` }), { class: 'f-face' })
  const line = make('path', svg, { class: 'f-line' })
  return { clip, mask, all, hole, lip, face, line }
}

const observer = new ResizeObserver((entries) => { for (const { target } of entries) draw(target) })

function draw(el) {
  const polygon = el.__frame
  const w = el.offsetWidth, h = el.offsetHeight
  if (!polygon || !w || !h) return
  const style = getComputedStyle(el)
  const cut = parseFloat(style.getPropertyValue('--cut')) || 0
  const shape = style.getPropertyValue('--shape').trim() || el.dataset.shape
  if (SOFT[shape]) {
    const parts = el.__soft ??= softParts(polygon.parentNode)
    const d = SOFT[shape](w, h, cut, parseFloat(style.getPropertyValue('--round')) || 0)
    const lip = parseFloat(style.getPropertyValue('--lip-h')) || 0, down = `translate(0 ${lip})`
    for (const part of [parts.clip, parts.hole, parts.lip, parts.face, parts.line]) part.setAttribute('d', d)
    for (const [k, v] of Object.entries({ x: -8, y: -8, width: w + 16, height: h + 16 })) { parts.mask.setAttribute(k, v); parts.all.setAttribute(k, v) }
    parts.hole.setAttribute('transform', down)
    parts.face.setAttribute('transform', down)
    polygon.setAttribute('points', '')
    return
  }
  polygon.setAttribute('points', (SHAPES[shape] ?? SHAPES.plate)(w, h, cut).map((p) => p.join(',')).join(' '))
}

/** Gives `el` a drawn outline. The shape comes from data-shape, or from the CSS variable --shape so that a media query can change it; the size of the cut comes from --cut. */
export function frame(el, shape) {
  if (shape) el.dataset.shape = shape
  if (!el.__frame?.isConnected) {
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'frame')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    const polygon = document.createElementNS(NS, 'polygon')
    svg.appendChild(polygon)
    el.prepend(svg)
    el.__frame = polygon
    // the parts of a soft slab live in the svg: a new svg (the host's content was replaced) needs new ones
    el.__soft = null
    observer.observe(el)
  }
  draw(el)
  return el
}

/** Redraws every outline, for when a media query changed a shape without changing a size. */
export function redrawFrames() { for (const svg of document.querySelectorAll('svg.frame')) draw(svg.parentElement) }
