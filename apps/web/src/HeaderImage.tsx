import { useState } from 'react';

// Steam header images are 460x215. Applying the same aspect ratio to both the
// image and the placeholder means a missing banner occupies identical space to
// a present one, in the grid (w-full) and the detail header (h-24 w-auto).
const ASPECT = 'aspect-[460/215]';

export function HeaderImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        role="img"
        className={`${className ?? ''} ${ASPECT} flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900 text-sm text-zinc-500`}
        aria-label={alt}
      >
        No image
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className={`${className ?? ''} ${ASPECT} object-cover`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
