'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingBag,
  Search,
  Heart,
  User,
  Menu,
  X,
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCartStore } from '@/store/cartStore';
import { useWishlistStore } from '@/store/wishlistStore';
import { useAuthStore } from '@/store/authStore';
import { useSearchStore } from '@/store/searchStore';
import { useAuthModalStore } from '@/store/authModalStore';
import { getNavCategories, type NavCategory } from '@/services/categoryService';
import ThemeSwitcher from './ThemeSwitcher';
import AnnouncementBar from './AnnouncementBar';
import { AdminMenuDesktop, AdminMenuMobile } from './AdminMenu';

/** Header icon: a 40px tap area on phones, bare icon from lg up (WC-Issue-48). */
const NAV_ICON = 'inline-flex items-center justify-center w-10 h-10 lg:w-auto lg:h-auto';

/**
 * NavbarActionsSkeleton — rendered before hydration completes
 * to reserve space for the action icons (search, wishlist, user, cart, menu).
 * Matches the exact dimensions (18px icon size + 4px gap) to prevent CLS.
 */
function NavbarActionsSkeleton() {
  return (
    <div className="flex items-center gap-0.5 lg:gap-4" aria-hidden="true">
      {/* Search, wishlist, user, cart, menu (menu is phones only) */}
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className={cn(NAV_ICON, i === 4 && 'lg:hidden')}>
          <div className="w-[18px] h-[18px] rounded bg-muted/30 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

interface NavLink {
  label: string;
  href: string;
  dropdown?: readonly NavCategory[] | NavCategory[];
}

/**
 * Build the nav links from the given category lists.
 * Defaults to the static brand config so SSR and the first paint
 * render a populated menu; hydration then swaps in Firestore data.
 */
function buildNavLinks(
  men: readonly NavCategory[] | NavCategory[],
  women: readonly NavCategory[] | NavCategory[]
): NavLink[] {
  return [
    { label: 'Home', href: '/' },
    // A dropdown only when the gender has products in some category.
    { label: 'Men', href: '/men', dropdown: men.length ? men : undefined },
    { label: 'Women', href: '/women', dropdown: women.length ? women : undefined },
    { label: 'Vision', href: '/vision' },
    { label: 'About', href: '/about' },
    { label: 'Check Product', href: '/check-product' },
  ];
}

function isAdminUser(user: { role?: string } | null | undefined): boolean {
  return user?.role === 'admin';
}

export default function Navbar() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [navLinks, setNavLinks] = useState<NavLink[]>(() => buildNavLinks([], []));
  const dropdownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cartCount = useCartStore((s) => s.getItemCount());
  const wishlistCount = useWishlistStore((s) => s.items.length);
  const { user } = useAuthStore();
  const isAdmin = isAdminUser(user);
  const { openSearch } = useSearchStore();
  const { openModal } = useAuthModalStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Menu categories come from the products in Firestore, so a category
  // shows up once it has a product and never before.
  useEffect(() => {
    let cancelled = false;
    getNavCategories()
      .then(({ men, women }) => {
        if (!cancelled) setNavLinks(buildNavLinks(men, women));
      })
      .catch(() => {
        /* keep the menu without dropdowns */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const handleDropdownEnter = (label: string) => {
    if (dropdownTimer.current) clearTimeout(dropdownTimer.current);
    setActiveDropdown(label);
  };

  const handleDropdownLeave = () => {
    dropdownTimer.current = setTimeout(() => setActiveDropdown(null), 80);
  };

  return (
    <>
      <header
        className={cn(
          'top-0 left-0 right-0 z-50 transition-all duration-500',
          pathname === '/' ? 'fixed' : 'sticky -mb-[1px]',
          // Slimmer on phones so more of the page shows above the fold (WC-Issue-48).
          scrolled ? 'py-2 lg:py-5' : 'py-3 lg:py-7'
        )}
      >
        {/* Header backdrop lives on its own layer: a backdrop-filter on the
            header itself would stop the mega menu's glass from blurring the
            page underneath it. */}
        <div
          aria-hidden
          className={cn(
            'absolute inset-0 -z-10 transition-all duration-500',
            scrolled
              ? 'glass border-b border-[var(--glass-border)]'
              : 'bg-[var(--bg-dark)]/80 backdrop-blur-sm'
          )}
        />
        <AnnouncementBar hidden={scrolled} />
        <nav className="w-full min-h-[48px] px-[0.5cm] flex items-center justify-between gap-6">
          {/* Logo */}
          <Link
            href="/"
            aria-label="Wefton Copper home"
            className="group flex items-center gap-3 text-[var(--copper-light)] font-bold tracking-[4px] uppercase text-xl hover:text-[var(--copper-main)] transition-colors"
          >
            <Image
              src="/brand/wefton-mark.png"
              alt="Wefton Copper logo"
              width={720}
              height={464}
              loading="eager"
              sizes="64px"
              className={cn(
                'w-auto drop-shadow-[0_1px_2px_rgba(60,40,25,0.28)] transition-all duration-500 group-hover:brightness-110',
                scrolled ? 'h-[30px]' : 'h-[34px]'
              )}
            />
            <span aria-hidden className="hidden sm:block lg:hidden xl:block h-6 w-px bg-[var(--copper-main)]/40" />
            <span className="hidden sm:inline lg:hidden xl:inline">WEFTON COPPER</span>
          </Link>

          {/* Desktop Nav */}
          <ul className="hidden lg:flex items-center gap-5 xl:gap-8">
            {navLinks.map((link) => (
              <li
                key={link.label}
                onMouseEnter={() => link.dropdown && handleDropdownEnter(link.label)}
                onMouseLeave={() => link.dropdown && handleDropdownLeave()}
              >
                <Link
                  href={link.href}
                  className={cn(
                    'flex items-center gap-1 whitespace-nowrap text-sm tracking-widest uppercase transition-colors duration-200',
                    pathname === link.href || pathname.startsWith(link.href + '/')
                      ? 'text-[var(--copper-light)]'
                      : 'text-[var(--text-light)] hover:text-[var(--copper-light)]'
                  )}
                >
                  {link.label}
                  {link.dropdown && <ChevronDown size={12} />}
                </Link>

                {/* Dropdown — Liquid Glass Mega Menu with Tiles */}
                <AnimatePresence>
                  {link.dropdown && activeDropdown === link.label && (
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.97 }}
                      transition={{ duration: 0.12, ease: [0.2, 0, 0, 1] }}
                      className="absolute top-full left-1/2 -translate-x-1/2 mt-2 z-50 w-[min(95vw,1400px)] p-5 rounded-2xl glass-menu before:absolute before:inset-x-0 before:-top-8 before:h-8 before:content-['']"
                      onMouseEnter={() => handleDropdownEnter(link.label)}
                      onMouseLeave={handleDropdownLeave}
                    >
                      {/* Inner glow effect */}
                      <div className="absolute inset-0 rounded-2xl pointer-events-none" style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(214,143,100,0.12) 0%, transparent 60%)' }} />

                      <div className="relative flex flex-wrap justify-center gap-4">
                        {link.dropdown.map((item) => (
                          <Link
                            key={item.id}
                            href={`${link.href}?category=${item.slug}`}
                            className="group flex flex-col items-center gap-2.5 p-3 rounded-xl hover:bg-white/60 hover:shadow-[0_4px_16px_rgba(60,40,25,0.08)] transition-all duration-200 w-[120px]"
                          >
                            <div className="w-[96px] h-[96px] rounded-xl overflow-hidden border border-white/80 relative bg-gradient-to-br from-[#f7f5f2] to-[#ece8e3] shadow-[0_1px_3px_rgba(60,40,25,0.08)]">
                              {item.thumbnail && (
                                <Image
                                  src={item.thumbnail}
                                  alt={item.name}
                                  fill
                                  className="object-cover group-hover:scale-110 transition-transform duration-300"
                                  sizes="96px"
                                  onError={(e) => {
                                    const target = e.target as HTMLImageElement;
                                    target.style.display = 'none';
                                  }}
                                />
                              )}
                              {/* Fallback initial when image fails */}
                              <div className="absolute inset-0 flex items-center justify-center">
                                <span className="text-lg font-light text-[#8c4a22]/60">{item.name.charAt(0)}</span>
                              </div>
                            </div>
                            <span className="text-xs text-center leading-tight font-semibold text-[var(--glass-menu-ink)] group-hover:text-[var(--glass-menu-ink-hover)] transition-colors">
                              {item.name}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            ))}
            {mounted && isAdmin && <AdminMenuDesktop />}
          </ul>

          {/* Actions */}
          <div className="flex items-center gap-0.5 lg:gap-4">
            {!mounted ? (
              <NavbarActionsSkeleton />
            ) : (
              <>
            <button
              onClick={openSearch}
              className={cn(NAV_ICON, "text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
              aria-label="Search"
            >
              <Search size={18} />
            </button>

            <Link
              href="/wishlist"
              className={cn(NAV_ICON, "relative text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
              aria-label="Wishlist"
            >
              <Heart size={18} />
              {wishlistCount > 0 && (
                <span className="absolute top-0.5 right-0.5 lg:-top-1.5 lg:-right-1.5 h-4 w-4 rounded-full bg-[var(--copper-main)] text-white text-[0.5625rem] flex items-center justify-center font-bold">
                  {wishlistCount}
                </span>
              )}
            </Link>

            {user ? (
              <Link
                href="/account"
                className={cn(NAV_ICON, "text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
                aria-label="Account"
              >
                <User size={18} />
              </Link>
            ) : (
              <button
                onClick={openModal}
                className={cn(NAV_ICON, "text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
                aria-label="Sign in"
              >
                <User size={18} />
              </button>
            )}

            <button
              onClick={() => useCartStore.getState().openCart()}
              className={cn(NAV_ICON, "relative text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
              aria-label={cartCount > 0 ? `Cart, ${cartCount} items` : 'Cart'}
            >
              <ShoppingBag size={18} />
              {cartCount > 0 && (
                <motion.span
                  key={cartCount}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  aria-hidden="true"
                  className="absolute top-0.5 right-0.5 lg:-top-1.5 lg:-right-1.5 h-4 w-4 rounded-full bg-[var(--copper-main)] text-white text-[0.5625rem] flex items-center justify-center font-bold"
                >
                  {cartCount}
                </motion.span>
              )}
            </button>

            {/* Theme Switcher: in the header on desktop, in the menu on phones */}
            <div className="hidden lg:flex">
              <ThemeSwitcher />
            </div>

            {/* Mobile menu toggle */}
            <button
              className={cn(NAV_ICON, "lg:hidden text-[var(--text-muted)] hover:text-[var(--copper-light)] transition-colors")}
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Menu"
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
              </>
            )}
          </div>
        </nav>
      </header>

      {/* Mobile Menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, x: '100%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: '100%' }}
            transition={{ type: 'tween', duration: 0.3 }}
            className="fixed inset-0 z-40 glass lg:hidden pt-[var(--nav-height)]"
          >
            <nav className="flex flex-col p-8 gap-2">
              {navLinks.map((link) => (
                <div key={link.label}>
                  <Link
                    href={link.href}
                    className={cn(
                      'block py-3 text-sm tracking-widest uppercase border-b border-white/5',
                      pathname === link.href
                        ? 'text-[var(--copper-light)]'
                        : 'text-[var(--text-light)]'
                    )}
                  >
                    {link.label}
                  </Link>
                  {link.dropdown && (
                    <div className="pl-4 mt-1 mb-2 flex flex-col gap-1">
                      {link.dropdown.map((item) => (
                        <Link
                          key={item.id}
                          href={`${link.href}?category=${item.slug}`}
                          className="py-1.5 text-xs tracking-wider text-[var(--text-muted)] hover:text-[var(--copper-light)]"
                        >
                          {item.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {isAdmin && <AdminMenuMobile />}
              <div className="flex items-center justify-between py-3 text-sm tracking-widest uppercase text-[var(--text-light)]">
                Theme
                <ThemeSwitcher />
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
