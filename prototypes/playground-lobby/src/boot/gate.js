// TRIAL (Phase 7.3.1): sketches of another way into the lobby, to be compared before one is chosen. None of them
// plays unless it is asked for: ?boot=a..g plays one in place of the intro (intro.js), and the lobby itself is
// untouched. Without ?boot this file is all that is loaded, and it does nothing.
//
//   ?boot=g          the sketch, whole              &intro=short    its brief version
//   &at=1200         stopped at that moment (ms)    &slow=3000      the room pretends to arrive that much later
//   &panel           a strip of links for switching between the sketches, times of day and lengths
//
//   a  an operating system starting up          b  flat shapes assembling into the lobby's sign
//   c  the screen of one of the room's own terminals, and going into it
//   d  the room drawn as lines where it will stand, then filled in bay by bay
//   e  an eyecatch: one bold card, held for a beat, cut away
//   f  windows opening on a desktop, one of them onto the room
//   g  a system starts, shows the world through a porthole, and its parts become the lobby's own
const root = document.documentElement
const query = new URLSearchParams(location.search)
const which = query.get('boot')
// the colour each sketch opens on, so that the very first paint is already its first frame
const COVER = { a: '#0b1524', b: '#f1e8d5', c: '#ece2cc', d: '#e8f1f6', e: '#344b67', f: '#18243c', g: '#0b1524' }
const CONCEPTS = import.meta.glob('./concept-*.js')

function create() {
  if (!Object.hasOwn(COVER, which ?? '') || location.hash.replace(/^#\/?/, '') !== '') return null
  root.dataset.boot = which
  const el = document.createElement('div')
  el.id = 'boot'
  el.dataset.concept = which
  el.setAttribute('aria-hidden', 'true')
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '60', background: COVER[which] })
  document.body.appendChild(el)
  const parts = Promise.all([import('./run.js'), CONCEPTS[`./concept-${which}.js`]()])
  return {
    /** Plays the sketch. Takes what intro.run takes, and a little about the lobby for the sketches to show. */
    async run(ctx) {
      try {
        const [{ play }, concept] = await parts
        await play(el, concept, { ...ctx, which, query })
      } catch (err) {
        // a sketch that breaks must not keep anybody out of the lobby
        console.error(err)
        el.remove()
        delete root.dataset.boot
        ctx.showUi()
      }
    },
  }
}

// built at once, like the intro, so that the cover is what the first paint shows
export const boot = create()
if (query.has('panel')) import('./panel.js')
