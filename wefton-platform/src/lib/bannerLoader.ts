import type { ImageLoaderProps } from 'next/image';

/** Widths built by scripts/make-banner-variants.mjs. */
export const BANNER_WIDTHS = [480, 960, 1600] as const;

/**
 * next/image loader for /banners/*: maps the requested width to the
 * smallest pre-built WebP variant that covers it (largest if none does),
 * e.g. /banners/hero-men-collection.jpg @ 750w -> /banners/hero-men-collection-960.webp.
 * Other paths are returned unchanged.
 */
export default function bannerLoader({ src, width }: ImageLoaderProps): string {
  if (!src.startsWith('/banners/')) return src;
  const variant = BANNER_WIDTHS.find((w) => w >= width) ?? BANNER_WIDTHS[BANNER_WIDTHS.length - 1];
  return `${src.replace(/\.[^./]+$/, '')}-${variant}.webp`;
}

/** Widths of the 4:3 phone crops built by scripts/make-banner-variants.mjs. */
export const BANNER_MOBILE_WIDTHS = [480, 960, 1440] as const;

/**
 * srcset for the 4:3 phone crop of a /banners/* image (WC-Issue-48),
 * e.g. /banners/hero-men-collection.jpg ->
 * "/banners/hero-men-collection-m-480.webp 480w, ... 1440w".
 * Returns null for other paths, which have no phone crop.
 */
export function bannerMobileSrcSet(src: string): string | null {
  if (!src.startsWith('/banners/')) return null;
  const base = src.replace(/\.[^./]+$/, '');
  return BANNER_MOBILE_WIDTHS.map((w) => `${base}-m-${w}.webp ${w}w`).join(', ');
}
