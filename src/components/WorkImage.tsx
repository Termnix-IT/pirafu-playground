import type { ProjectMedia } from '../features/catalog/types'

type Props = { media: ProjectMedia; alt: string; sizes: string; priority?: boolean; eager?: boolean; onError?: () => void }

// A picture of a work. The browser picks the lightest of its WebP copies that is sharp enough for the width named
// in `sizes`; the original stays as the fallback. `priority` is for the one picture a visitor sees first.
export function WorkImage({ media, alt, sizes, priority = false, eager = priority, onError }: Props) {
  return <img src={media.src} srcSet={media.sources?.map(({ src, width }) => `${src} ${width}w`).join(', ')} sizes={sizes}
    alt={alt} width={media.width} height={media.height} loading={eager ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} onError={onError} />
}
