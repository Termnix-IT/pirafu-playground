import { useLayoutEffect, useRef, useState, ViewTransition } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import type { ProjectMedia } from '../features/catalog/types'
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon, ExpandIcon } from './Icons'
import { WorkImage } from './WorkImage'

// The images of a row share one height: this many CSS px at the most (more where there is only one, which has the
// row to itself), and no more than the lowest of them has.
const rowHeight = (images: ProjectMedia[]) => Math.max(240, Math.min(images.length > 1 ? 432 : 576, ...images.map(({ height }) => height)))

// Shows one image as large as the window allows, with the others an arrow key away. A native modal dialog: the
// browser keeps the focus inside, closes it on Escape, and gives the focus back to the image that opened it.
function MediaViewer({ images, start, onClose }: { images: ProjectMedia[]; start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(start)
  // Where the window is too small for the image (a phone), it can be shown at its own size and moved around.
  const [zoomed, setZoomed] = useState(false)
  const [fits, setFits] = useState(true)
  const media = images[index]
  const many = images.length > 1
  const atOwnSize = zoomed && !fits

  // Before the measuring below: a closed dialog has no size.
  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  useLayoutEffect(() => {
    const measure = () => { if (stage.current) setFits(stage.current.clientWidth >= media.width && stage.current.clientHeight >= media.height) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [media])

  const go = (step: number) => { setIndex((index + step + images.length) % images.length); setZoomed(false) }
  const onKeyDown = (event: KeyboardEvent) => {
    if (!many || zoomed || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft') go(-1)
    else if (event.key === 'ArrowRight') go(1)
  }

  return <dialog ref={dialog} className="viewer" aria-label="画像の拡大表示" onClose={onClose} onKeyDown={onKeyDown}>
    <div className="viewer__bar">
      {many && <p className="viewer__count" role="status"><span className="visually-hidden">{images.length}枚中</span>{index + 1}<span aria-hidden="true"> / {images.length}</span><span className="visually-hidden">枚目</span></p>}
      {!fits && <button type="button" className="button" onClick={() => setZoomed(!zoomed)}>{zoomed ? '全体を見る' : '元の大きさで見る'}</button>}
      <button type="button" className="button viewer__close" onClick={() => dialog.current?.close()}><CloseIcon size={18} />閉じる</button>
    </div>
    <div ref={stage} className="viewer__stage" data-zoomed={atOwnSize ? '' : undefined} tabIndex={atOwnSize ? 0 : undefined}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="viewer__image" style={{ '--width': `${media.width}px`, '--ratio': media.width / media.height } as CSSProperties}>
        <WorkImage key={media.src} media={media} alt={media.alt} sizes={atOwnSize ? `${media.width}px` : `min(100vw, ${Math.round(media.width * 1.6)}px)`} eager />
      </div>
    </div>
    {(many || !atOwnSize) && <div className="viewer__foot">
      {many && <button type="button" className="button" onClick={() => go(-1)}><ArrowLeftIcon size={18} />前の画像</button>}
      {!atOwnSize && <p aria-hidden="true">{media.alt}</p>}
      {many && <button type="button" className="button" onClick={() => go(1)}>次の画像<ArrowRightIcon size={18} /></button>}
    </div>}
  </dialog>
}

function MediaImage({ media, row, eager = false, onOpen }: { media: ProjectMedia; row: number; eager?: boolean; onOpen: () => void }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <p role="status" className="media-error">画像を表示できません：{media.alt}</p>
  return <button type="button" className="media-open" onClick={onOpen}>
    <WorkImage media={media} alt={media.alt} sizes={`(max-width: 40rem) 100vw, min(100vw, ${Math.round(row * media.width / media.height)}px)`} eager={eager} onError={() => setFailed(true)} />
    <span className="media-open__mark"><ExpandIcon size={16} /></span><span className="visually-hidden">（拡大する）</span>
  </button>
}

// Every image of a work with its description. The first image carries `transitionName`, so the screenshot of the
// row on the home page morphs into it. Each opens large in the viewer.
export function MediaGallery({ thumbnail, screenshots, transitionName }: { thumbnail?: ProjectMedia; screenshots: ProjectMedia[]; transitionName: string }) {
  const [opened, setOpened] = useState<number | null>(null)
  const images = thumbnail ? [thumbnail, ...screenshots] : screenshots
  if (!images.length) return null
  const row = rowHeight(images)
  return <section aria-labelledby="media-title" className="media-section">
    <h2 id="media-title" className="section-title">紹介画像</h2>
    <div className="media-gallery" style={{ '--row': `${row}px` } as CSSProperties}>
      {images.map((media, index) => <figure key={media.src} className="media-figure" style={{ '--ratio': media.width / media.height } as CSSProperties}>
        {index === 0 ? <ViewTransition name={transitionName}><div><MediaImage media={media} row={row} eager onOpen={() => setOpened(index)} /></div></ViewTransition> : <MediaImage media={media} row={row} onOpen={() => setOpened(index)} />}
        <figcaption>{media.alt}</figcaption>
      </figure>)}
    </div>
    {opened !== null && <MediaViewer images={images} start={opened} onClose={() => setOpened(null)} />}
  </section>
}
