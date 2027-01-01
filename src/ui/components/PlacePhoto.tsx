import { useState } from 'preact/hooks';
import type { Photo } from '../about';

/** A photograph from Wikimedia Commons, with who took it. It quietly goes away if it cannot be loaded (no signal). */
export function PlacePhoto({ photo, name, lead }: { photo: Photo; name: string; lead?: boolean }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <figure class={`photo ${lead ? 'photo-lead' : ''}`}>
      <a href={photo.page} target="_blank" rel="noopener noreferrer" title="About this photograph">
        <img src={photo.src} width={photo.w} height={photo.h} alt={name} loading="lazy" onError={() => setGone(true)} />
      </a>
      <figcaption class="muted">
        {lead ? `${name} · ` : ''}Photo: {photo.credit ?? 'Wikimedia Commons'}
      </figcaption>
    </figure>
  );
}
