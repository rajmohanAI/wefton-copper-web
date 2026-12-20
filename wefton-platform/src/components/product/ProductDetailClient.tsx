'use client';

import { useState, useEffect, useRef, useCallback, useMemo, type MouseEvent, type TouchEvent } from 'react';
import dynamic from 'next/dynamic';
import Image, { getImageProps } from 'next/image';
import Link from 'next/link';
import {
  Heart,
  ShoppingBag,
  Share2,
  ChevronLeft,
  ChevronRight,
  Truck,
  RotateCcw,
  Shield,
  Check,
  ZoomIn,
  Sparkles,
} from 'lucide-react';

// Lazy-load the Try-On modal so MediaPipe/pose code stays out of the
// initial product-page bundle for users who never open it.
const TryOnModal = dynamic(() => import('@/components/product/tryon/TryOnModal'), {
  ssr: false,
});
import { TRYON_ENABLED } from '@/config/tryon';
import { useCartStore } from '@/store/cartStore';
import { useWishlistStore } from '@/store/wishlistStore';
import { formatPrice, getDiscountPercent } from '@/lib/utils';
import { trackViewItem } from '@/lib/analytics';
import StarRating from '@/components/ui/StarRating';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import SimilarProducts from '@/components/product/SimilarProducts';
import ReviewSection from '@/components/product/ReviewSection';
import type { Product } from '@/types';
import { productFabric } from '@/lib/productFabric';
import { SIZES } from '@/config/brand';
import { cn } from '@/lib/utils';
import { findVariant, imagesForColor, initialColor, primaryImage, variantColors } from '@/lib/productImages';

/** Main gallery photo: shared with the background preload so both fetch the same file. */
const MAIN_IMAGE_SIZES = '(max-width: 1024px) 100vw, 50vw';
const MAIN_IMAGE_QUALITY = 75;

interface ProductDetailClientProps {
  product: Product;
  similar: Product[];
}

/** Generate JSON-LD Product structured data */
function getProductJsonLd(product: Product) {
  const availability =
    product.inventory > 0
      ? 'https://schema.org/InStock'
      : 'https://schema.org/OutOfStock';

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    image: [primaryImage(product), ...(product.images ?? []).filter((i) => i !== primaryImage(product))]
      .filter(Boolean)
      .map((img) => img!.url),
    description: product.description,
    ...(productFabric(product) ? { material: productFabric(product) } : {}),
    offers: {
      '@type': 'Offer',
      price: product.price,
      priceCurrency: 'INR',
      availability,
    },
  };

  if (product.reviewsCount > 0) {
    jsonLd.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: product.ratings,
      reviewCount: product.reviewsCount,
      bestRating: 5,
      worstRating: 1,
    };
  }

  return jsonLd;
}

export default function ProductDetailClient({ product, similar }: ProductDetailClientProps) {
  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState(() => initialColor(product));
  // A variant is one colour in one size; before a size is picked, the colour's first.
  const selectedVariant = findVariant(product.variants ?? [], selectedColor, selectedSize || undefined) ?? null;
  // The gallery shows the selected colour's images (plus untagged ones), main image first.
  const gallery = useMemo(() => imagesForColor(product.images ?? [], selectedColor), [product.images, selectedColor]);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [tryOnOpen, setTryOnOpen] = useState(false);

  // Hover zoom state
  const [isZooming, setIsZooming] = useState(false);
  const [zoomPosition, setZoomPosition] = useState({ x: 50, y: 50 });
  const imageContainerRef = useRef<HTMLDivElement>(null);

  // Touch swipe state
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchDeltaRef = useRef(0);
  // Phone sticky buy bar (WC-Issue-48): shown once the main Add to Cart
  // button has scrolled out of view, so the buy action is always one tap away.
  const ctaRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef<HTMLDivElement>(null);
  const [ctaInView, setCtaInView] = useState(true);

  const { addItem, openCart } = useCartStore();
  const { toggle, has } = useWishlistStore();
  const isWishlisted = has(product.productId);
  const discount = getDiscountPercent(product.price, product.comparePrice || 0);

  // Fetch every colour's main photo in the background once the page is up, so a
  // colour switch shows its photo at once instead of waiting for it to load.
  useEffect(() => {
    const allImages = product.images ?? [];
    const colorNames = variantColors(product.variants ?? []).map((c) => c.color);
    // Only each colour's main photo (what a switch shows first), to keep the
    // extra download small on mobile data.
    const urls = [...new Set(colorNames.map((c) => imagesForColor(allImages, c)[0]?.url))]
      .filter((u): u is string => !!u);
    if (urls.length < 2) return;

    const loaders: HTMLImageElement[] = [];
    const start = () => {
      for (const url of urls) {
        // Same sizes and quality as the main photo, so the browser picks the
        // same file it will later show.
        const { props } = getImageProps({ src: url, alt: '', fill: true, sizes: MAIN_IMAGE_SIZES, quality: MAIN_IMAGE_QUALITY });
        const img = new window.Image();
        img.decoding = 'async';
        if (props.sizes) img.sizes = props.sizes;
        if (props.srcSet) img.srcset = props.srcSet;
        img.src = props.src;
        loaders.push(img);
      }
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    const idleId = w.requestIdleCallback ? w.requestIdleCallback(start) : undefined;
    const timeoutId = idleId === undefined ? window.setTimeout(start, 1200) : undefined;
    return () => {
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      loaders.forEach((img) => { img.src = ''; img.srcset = ''; });
    };
  }, [product.images, product.variants]);

  const selectColor = (color: string) => {
    setSelectedColor(color);
    setSelectedImage(0);
    // Keep the size when the new colour has it in stock, else clear it.
    const v = findVariant(product.variants ?? [], color, selectedSize || undefined);
    if (selectedSize && (!v || v.size !== selectedSize || v.inventory === 0)) setSelectedSize('');
  };

  // Sizes offered in the selected colour (all sizes when the product has no colours)
  const colorVariants = (product.variants ?? []).filter((v) => !selectedColor || !v.color || v.color === selectedColor);
  const availableSizes = product.variants?.length
    ? [...new Set(colorVariants.map((v) => v.size).filter(Boolean))]
    : SIZES;

  // One swatch per colour
  const colors = variantColors(product.variants ?? []);

  // Add to Cart stays disabled until every option the product offers is chosen:
  // a colour (when it comes in colours), a size, and a quantity of at least 1.
  const missingOption =
    colors.length > 0 && !selectedColor ? 'colour'
    : availableSizes.length > 0 && !selectedSize ? 'size'
    : quantity < 1 ? 'quantity'
    : null;
  const optionsChosen = missingOption === null;

  const currentPrice = selectedVariant?.price || product.price;
  const currentInventory = selectedVariant?.inventory ?? product.inventory;

  useEffect(() => {
    const el = ctaRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setCtaInView(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /** Sticky bar tap: add to cart, or take the shopper to the option still missing. */
  const handleStickyBuy = () => {
    if (optionsChosen) {
      handleAddToCart();
      return;
    }
    sizeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // GA4: Track view_item event on product detail page mount
  useEffect(() => {
    trackViewItem({
      item_id: product.productId,
      item_name: product.title,
      price: product.price,
    });
  }, [product.productId, product.title, product.price]);

  // ── Hover Zoom Handlers (Desktop) ──────────────────────────
  const handleMouseMove = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomPosition({ x, y });
  }, []);

  const handleMouseEnter = useCallback(() => {
    setIsZooming(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsZooming(false);
    setZoomPosition({ x: 50, y: 50 });
  }, []);

  // ── Touch Swipe Handlers (Mobile) ─────────────────────────
  const handleTouchStart = useCallback((e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    touchDeltaRef.current = 0;
  }, []);

  const handleTouchMove = useCallback((e: TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current) return;
    const touch = e.touches[0];
    touchDeltaRef.current = touch.clientX - touchStartRef.current.x;
  }, []);

  const handleTouchEnd = useCallback(() => {
    const delta = touchDeltaRef.current;
    const threshold = 50; // minimum swipe distance in px
    if (Math.abs(delta) > threshold) {
      if (delta < 0) {
        // Swipe left → next image
        setSelectedImage((i) => (i + 1) % gallery.length);
      } else {
        // Swipe right → previous image
        setSelectedImage((i) => (i - 1 + gallery.length) % gallery.length);
      }
    }
    touchStartRef.current = null;
    touchDeltaRef.current = 0;
  }, [gallery.length]);

  const handleAddToCart = () => {
    if (!optionsChosen) return;
    setAdding(true);
    addItem({
      productId: product.productId,
      title: product.title,
      slug: product.slug,
      image: gallery[selectedImage]?.url || primaryImage(product)?.url || '',
      price: currentPrice,
      quantity,
      size: selectedSize,
      color: selectedVariant?.color,
      colorHex: selectedVariant?.colorHex,
      variantId: selectedVariant?.variantId,
      inventory: currentInventory,
    });
    setTimeout(() => {
      setAdding(false);
      setAdded(true);
      openCart();
      setTimeout(() => setAdded(false), 2000);
    }, 600);
  };

  const handleShare = async () => {
    if (navigator.share) {
      await navigator.share({ title: product.title, url: window.location.href });
    } else {
      navigator.clipboard.writeText(window.location.href);
    }
  };

  const handleTryOn = () => {
    if (!optionsChosen) return;
    setTryOnOpen(true);
  };

  const prevImage = () =>
    setSelectedImage((i) => (i - 1 + gallery.length) % gallery.length);
  const nextImage = () =>
    setSelectedImage((i) => (i + 1) % gallery.length);

  // JSON-LD structured data
  const jsonLd = getProductJsonLd(product);

  return (
    <div className="min-h-screen pt-[var(--page-offset)]">
      {/* JSON-LD Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Breadcrumb */}
      <div className="max-w-[1280px] mx-auto px-4 md:px-8 py-4">
        <nav className="flex items-center gap-2 text-xs text-[var(--text-muted)]" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-[var(--copper-light)] transition-colors">Home</Link>
          <span>/</span>
          <Link href={`/${product.gender}`} className="hover:text-[var(--copper-light)] transition-colors capitalize">
            {product.gender}
          </Link>
          <span>/</span>
          <span className="text-[var(--text-light)] truncate max-w-[200px]">{product.title}</span>
        </nav>
      </div>

      {/* Main Content */}
      <div className="max-w-[1280px] mx-auto px-4 md:px-8 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 xl:gap-20">
          {/* Image Gallery */}
          <div className="space-y-4">
            {/* Main Image with Hover Zoom and Touch Swipe */}
            <div
              ref={imageContainerRef}
              className="relative aspect-[3/4] rounded-xl overflow-hidden bg-[var(--bg-darker)] group"
              onMouseMove={handleMouseMove}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              role="img"
              aria-label={`Product image gallery showing ${gallery[selectedImage]?.alt || product.title}`}
            >
              <div
                key={selectedImage}
                className="absolute inset-0 animate-fade-in"
              >
                {gallery[selectedImage] && (
                  <Image
                    src={gallery[selectedImage].url}
                    alt={gallery[selectedImage].alt || product.title}
                    fill
                    className={cn(
                      'object-cover transition-transform duration-300 ease-out',
                      isZooming
                        ? 'scale-[2] cursor-zoom-out'
                        : 'scale-100 cursor-zoom-in'
                    )}
                    style={
                      isZooming
                        ? { transformOrigin: `${zoomPosition.x}% ${zoomPosition.y}%` }
                        : undefined
                    }
                    sizes={MAIN_IMAGE_SIZES}
                    priority
                    quality={MAIN_IMAGE_QUALITY}
                  />
                )}
              </div>

              {/* Nav arrows */}
              {gallery.length > 1 && (
                <>
                  <button
                    onClick={prevImage}
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full glass flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    aria-label="Previous image"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={nextImage}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full glass flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    aria-label="Next image"
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}

              {/* Zoom hint (hidden on touch devices) */}
              <div className="absolute bottom-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity hidden md:block">
                <div className="glass rounded px-2 py-1 flex items-center gap-1 text-[0.625rem] text-white/70">
                  <ZoomIn size={10} /> Hover to zoom
                </div>
              </div>

              {/* Swipe indicator dots (visible on touch devices only) */}
              {gallery.length > 1 && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 md:hidden">
                  <div className="flex gap-1.5">
                    {gallery.map((_, i) => (
                      <span
                        key={i}
                        className={cn(
                          'w-1.5 h-1.5 rounded-full transition-colors',
                          i === selectedImage ? 'bg-white' : 'bg-white/30'
                        )}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Badges */}
              <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10">
                {product.newArrival && <Badge variant="copper">New</Badge>}
                {product.bestseller && <Badge variant="success">Bestseller</Badge>}
                {discount > 0 && <Badge variant="warning">{discount}% Off</Badge>}
              </div>
            </div>

            {/* Thumbnails */}
            {gallery.length > 1 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Product image thumbnails">
                {gallery.map((img, i) => (
                  <button
                    key={i}
                    onClick={() => setSelectedImage(i)}
                    role="tab"
                    aria-selected={i === selectedImage}
                    className={cn(
                      'relative flex-shrink-0 w-16 h-20 rounded overflow-hidden border-2 transition-colors',
                      i === selectedImage
                        ? 'border-[var(--copper-main)]'
                        : 'border-transparent hover:border-white/20'
                    )}
                    aria-label={img.alt || `View image ${i + 1}`}
                  >
                    <Image
                      src={img.url}
                      alt={img.alt || `${product.title} thumbnail ${i + 1}`}
                      fill
                      className="object-cover"
                      sizes="64px"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Info */}
          <div className="lg:sticky lg:top-24 lg:self-start space-y-6">
            {/* Title & Price */}
            <div>
              <p className="text-xs tracking-widest uppercase text-[var(--text-muted)] mb-2 capitalize">
                {product.category}
              </p>
              <h1 className="text-2xl md:text-3xl font-light text-[var(--text-light)] leading-tight">
                {product.title}
              </h1>

              {/* Rating */}
              {product.reviewsCount > 0 && (
                <div className="flex items-center gap-2 mt-3">
                  <StarRating rating={product.ratings} size={14} />
                  <span className="text-xs text-[var(--text-muted)]">
                    {product.ratings.toFixed(1)} ({product.reviewsCount} reviews)
                  </span>
                </div>
              )}

              {/* Price */}
              <div className="flex items-center gap-3 mt-4">
                <span className="text-2xl font-medium text-[var(--copper-light)]">
                  {formatPrice(currentPrice)}
                </span>
                {product.comparePrice && product.comparePrice > currentPrice && (
                  <>
                    <span className="text-base text-[var(--text-faint)] line-through">
                      {formatPrice(product.comparePrice)}
                    </span>
                    <Badge variant="warning">{discount}% Off</Badge>
                  </>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-1">Inclusive of all taxes (5% GST)</p>
            </div>

            {/* Color Variants */}
            {colors.length > 0 && (
              <div>
                <p className="text-xs tracking-widest uppercase text-[var(--text-muted)] mb-3">
                  Color: <span className="text-[var(--text-light)]">{selectedColor}</span>
                </p>
                <div className="flex gap-2 flex-wrap">
                  {colors.map((c) => (
                    <button
                      key={c.color}
                      onClick={() => selectColor(c.color)}
                      className={cn(
                        'w-8 h-8 rounded-full border-2 transition-all',
                        selectedColor === c.color
                          ? 'border-[var(--copper-light)] scale-110'
                          : 'border-transparent hover:border-white/30'
                      )}
                      style={{ backgroundColor: c.colorHex || '#888' }}
                      title={c.color}
                      aria-label={`Select color ${c.color}`}
                      aria-pressed={selectedColor === c.color}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Size Selection */}
            <div ref={sizeRef} className="scroll-mt-24">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs tracking-widest uppercase text-[var(--text-muted)]">
                  Size: <span className="text-[var(--text-light)]">{selectedSize || 'Select'}</span>
                </p>
                <Link href={`/size-guide?product=${encodeURIComponent(product.slug)}`} className="text-xs text-[var(--copper-light)] hover:underline">
                  Size Guide
                </Link>
              </div>
              <div className="flex gap-2 flex-wrap">
                {availableSizes.map((size) => {
                  const variant = colorVariants.find((v) => v.size === size);
                  const outOfStock = variant ? variant.inventory === 0 : false;
                  return (
                    <button
                      key={size}
                      onClick={() => !outOfStock && setSelectedSize(size as string)}
                      disabled={outOfStock}
                      className={cn(
                        // 44px tall on phones for an easy tap (WC-Issue-48)
                        'min-w-12 h-11 lg:h-10 px-3 rounded border text-sm lg:text-xs font-medium transition-all',
                        selectedSize === size
                          ? 'bg-[var(--copper-main)] border-[var(--copper-main)] text-white'
                          : outOfStock
                          ? 'border-[var(--border-subtle)] text-[var(--text-faint)] cursor-not-allowed line-through opacity-60'
                          : 'border-[var(--border-copper)] text-[var(--text-light)] hover:border-[var(--copper-main)] hover:text-[var(--copper-light)]'
                      )}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quantity */}
            <div>
              <p className="text-xs tracking-widest uppercase text-[var(--text-muted)] mb-3">
                Quantity
              </p>
              <div className="flex items-center gap-3">
                <div className="flex items-center border border-[var(--border-copper)] rounded">
                  <button
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-light)] transition-colors"
                    aria-label="Decrease quantity"
                  >
                    −
                  </button>
                  <span className="w-10 text-center text-sm text-[var(--text-light)]">{quantity}</span>
                  <button
                    onClick={() => setQuantity((q) => Math.min(currentInventory, q + 1))}
                    disabled={quantity >= currentInventory}
                    className="w-10 h-10 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-light)] transition-colors disabled:opacity-30"
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>
                {currentInventory <= 5 && currentInventory > 0 && (
                  <p className="text-xs text-amber-400">Only {currentInventory} left</p>
                )}
              </div>
            </div>

            {/* CTA Buttons */}
            <div ref={ctaRef} className="flex gap-3">
              <Button
                variant="copper"
                size="lg"
                fullWidth
                onClick={handleAddToCart}
                loading={adding}
                disabled={currentInventory === 0 || !optionsChosen}
                aria-describedby={missingOption ? 'add-to-cart-hint' : undefined}
              >
                {added ? (
                  <>
                    <Check size={16} /> Added to Cart
                  </>
                ) : currentInventory === 0 ? (
                  'Sold Out'
                ) : missingOption ? (
                  `Select ${missingOption}`
                ) : (
                  <>
                    <ShoppingBag size={16} /> Add to Cart
                  </>
                )}
              </Button>

              <button
                onClick={() => toggle(product.productId)}
                className={cn(
                  'w-12 h-12 rounded border flex items-center justify-center transition-all flex-shrink-0',
                  isWishlisted
                    ? 'bg-red-500/10 border-red-500/30 text-red-400'
                    : 'border-[var(--border-copper)] text-[var(--text-muted)] hover:border-[var(--copper-main)] hover:text-[var(--copper-light)]'
                )}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              >
                <Heart size={18} fill={isWishlisted ? 'currentColor' : 'none'} />
              </button>

              <button
                onClick={handleShare}
                className="w-12 h-12 rounded border border-[var(--border-copper)] flex items-center justify-center text-[var(--text-muted)] hover:border-[var(--copper-main)] hover:text-[var(--copper-light)] transition-all flex-shrink-0"
                aria-label="Share product"
              >
                <Share2 size={18} />
              </button>
            </div>

            {missingOption && currentInventory > 0 && (
              <p id="add-to-cart-hint" className="-mt-3 text-xs text-[var(--text-muted)]">
                Please select a {missingOption} to add this item to your cart.
              </p>
            )}

            {/* Try On */}
            {TRYON_ENABLED && (
              <Button
                variant="outline"
                size="lg"
                fullWidth
                onClick={handleTryOn}
                disabled={currentInventory === 0 || !optionsChosen}
              >
                <Sparkles size={16} /> Try On
              </Button>
            )}

            {/* Delivery Info */}
            <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
              {[
                { icon: Truck, text: 'Free delivery on every order' },
                { icon: RotateCcw, text: '7-day easy returns & exchanges' },
                { icon: Shield, text: 'Authentic product with serial verification' },
              ].map(({ icon: Icon, text }) => (
                <div key={text} className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                  <Icon size={14} className="text-[var(--copper-light)] flex-shrink-0" />
                  {text}
                </div>
              ))}
            </div>

            {/* Description */}
            <div className="pt-2 border-t border-[var(--border-subtle)]">
              <h3 className="text-xs font-semibold tracking-widest uppercase text-[var(--text-muted)] mb-3">
                Description
              </h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                {product.description}
              </p>
            </div>

            {/* Fabric — as the supplier specifies it, per product */}
            {productFabric(product) && (
              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <h3 className="text-xs font-semibold tracking-widest uppercase text-[var(--text-muted)] mb-3">
                  Fabric
                </h3>
                <p className="text-sm text-[var(--text-light)]" data-testid="product-fabric">
                  {productFabric(product)}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Composition as specified by our fabric supplier.
                </p>
              </div>
            )}

            {/* Tags */}
            {product.tags?.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {product.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 bg-white/5 border border-white/10 rounded-full text-xs text-[var(--text-muted)]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Customer Reviews */}
        <ReviewSection productId={product.productId} />

        {/* Similar Products — hidden if fewer than 2 */}
        <SimilarProducts products={similar} />
      </div>

      {/* Phone sticky buy bar (WC-Issue-48). Leaves room on the right for the
          Wheez chat button, which sits above it. */}
      {!ctaInView && currentInventory > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 lg:hidden border-t border-[var(--glass-border)] glass pb-[env(safe-area-inset-bottom)]">
          <div className="flex items-center gap-3 py-2.5 pl-4 pr-20">
            <div className="min-w-0 flex-shrink-0">
              <p className="text-base font-semibold text-[var(--copper-light)] leading-tight">{formatPrice(currentPrice)}</p>
              <p className="text-[0.6875rem] text-[var(--text-muted)] leading-tight">
                {selectedSize ? `Size ${selectedSize}` : 'Free delivery'}
              </p>
            </div>
            <Button variant="copper" size="md" fullWidth onClick={handleStickyBuy} loading={adding}>
              {added ? (
                <>
                  <Check size={16} /> Added
                </>
              ) : missingOption ? (
                `Select ${missingOption}`
              ) : (
                <>
                  <ShoppingBag size={16} /> Add to Cart
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Virtual Try-On (lazy) */}
      {TRYON_ENABLED && tryOnOpen && (
        <TryOnModal
          open={tryOnOpen}
          onOpenChange={setTryOnOpen}
          product={product}
          selectedSize={selectedSize}
          selectedVariant={selectedVariant}
          onAddToCart={handleAddToCart}
        />
      )}
    </div>
  );
}
