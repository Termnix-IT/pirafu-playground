// Draws the outline of a slab as SVG behind its content. Two families of shape:
//   soft   what is operated (the dock, the sheets, the sign over a terminal): rounded shoulders, one fine line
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
const E = 0.5
const SOFT = {
  // rises from the bottom edge: slanted ends, rounded shoulders, flat top
  dock: (w, h, c, r) => `M${-OUT},${h + OUT} L${c - r * 0.45},${r * 1.1} Q${c},${E} ${c + r},${E} L${w - c - r},${E} Q${w - c},${E} ${w - c + r * 0.45},${r * 1.1} L${w + OUT},${h + OUT}Z`,
  // a wing on the right edge, the dock turned on its side: the top and the bottom slant in towards a shorter, rounded face
  wing: (w, h, c, r) => `M${w + OUT},${E} L${r * 1.1},${c * (1 - r * 1.1 / w)} Q${E},${c} ${E},${c + r} L${E},${h - c - r} Q${E},${h - c} ${r * 1.1},${h - c * (1 - r * 1.1 / w)} L${w + OUT},${h - E}Z`,
  // stands free of every edge: rounded all round
  soft: (w, h, c, r) => `M${r},${E} L${w - r},${E} Q${w - E},${E} ${w - E},${r} L${w - E},${h - r} Q${w - E},${h - E} ${w - r},${h - E} L${r},${h - E} Q${E},${h - E} ${E},${h - r} L${E},${r} Q${E},${E} ${r},${E}Z`,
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
    const svg = polygon.parentNode
    const path = svg.querySelector('path') ?? svg.appendChild(document.createElementNS(NS, 'path'))
    path.setAttribute('d', SOFT[shape](w, h, cut, parseFloat(style.getPropertyValue('--round')) || 0))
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
    observer.observe(el)
  }
  draw(el)
  return el
}

/** Redraws every outline, for when a media query changed a shape without changing a size. */
export function redrawFrames() { for (const svg of document.querySelectorAll('svg.frame')) draw(svg.parentElement) }
