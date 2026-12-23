// ============================================================
// Wefton Copper — Brand Configuration
// ============================================================

export const BRAND = {
  name: 'Wefton Copper',
  tagline: 'Premium Essential Wear',
  description:
    'Redefining the standard for essential wear, starting from the fabric.',
  email: 'sales@weftoncopper.com',
  /** WhatsApp only: no calls (WC-Issue-18). Show it as WhatsApp, never as a tel: link. */
  phone: '+91 80561 89511',
  /** Customer support on WhatsApp (digits only, with country code, for wa.me links). */
  whatsapp: '918056189511',
  address: 'Chennai, Tamil Nadu, India',
  social: {
    instagram: 'https://instagram.com/weftoncopper',
    facebook: 'https://www.facebook.com/profile.php?id=61596562648320',
    twitter: 'https://twitter.com/weftoncopper',
  },
  currency: {
    code: 'INR',
    symbol: '₹',
    locale: 'en-IN',
  },
} as const;

// `thumbnail` is intentionally empty: the old PNG fallbacks were 2–7 MB
// each. Category images come from Firestore; empty means "show a
// placeholder" (V2 spec, Req 7.9).
export const MEN_CATEGORIES = [
  { id: 'premium-tee', name: 'Premium Tee', slug: 'premium-tee', thumbnail: '' },
  { id: 'premium-polo', name: 'Premium Polo', slug: 'premium-polo', thumbnail: '' },
  { id: 'oversized-tee', name: 'Oversized Tee', slug: 'oversized-tee', thumbnail: '' },
  { id: 'full-sleeved-tee', name: 'Full Sleeved Tee', slug: 'full-sleeved-tee', thumbnail: '' },
  { id: 'active-wear', name: 'Active Wear', slug: 'active-wear', thumbnail: '' },
  { id: 'shorts', name: 'Shorts', slug: 'shorts', thumbnail: '' },
  { id: 'joggers', name: 'Joggers', slug: 'joggers', thumbnail: '' },
  { id: 'cargos', name: 'Cargos', slug: 'cargos', thumbnail: '' },
  { id: 'casual-shirts', name: 'Casual Shirts', slug: 'casual-shirts', thumbnail: '' },
  { id: 'co-ords', name: 'Co-Ords', slug: 'co-ords', thumbnail: '' },
  { id: 'hoodies', name: 'Hoodies', slug: 'hoodies', thumbnail: '' },
  { id: 'sweatshirts', name: 'Sweatshirts', slug: 'sweatshirts', thumbnail: '' },
  { id: 'sun-jackets', name: 'Sun-Jackets', slug: 'sun-jackets', thumbnail: '' },
  { id: 'shaper-vest', name: 'Shaper Vest', slug: 'shaper-vest', thumbnail: '' },
] as const;

export const WOMEN_CATEGORIES = [
  { id: 'premium-tee', name: 'Premium Tee', slug: 'premium-tee', thumbnail: '' },
  { id: 'active-wear', name: 'Active Wear Tshirt', slug: 'active-wear', thumbnail: '' },
] as const;

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] as const;

// Delivery is free on every order for now (we bear the cost). To charge
// again, set SHIPPING_COST and the FREE_SHIPPING_THRESHOLD above which it is free.
export const SHIPPING_COST = 0;
export const FREE_SHIPPING_THRESHOLD = 0;

// Announcement bar above the menu (WC-Issue-36). One calm line; with two or
// more, they fade in turn. An empty list hides the bar.
export const ANNOUNCEMENTS: readonly string[] = ['Complimentary delivery across India'];
export const TAX_RATE = 0.05; // 5% GST
/** Product prices already include GST, so it is never added on top at checkout. */
export const PRICES_INCLUDE_GST = true;

// ── GST invoices (lib/invoice) ──
/** The seller block on every invoice, as on the shop's own invoices. */
export const INVOICE_SELLER = {
  name: 'WEFTON COPPER',
  addressLines: ['Innov8 Featherlite, SURVEY NO. 202/3, 8TH FLOOR,', '200FT. MMRD ROAD,', 'CHENNAI, Tamil Nadu, India - 600044'],
  state: 'Tamil Nadu',
  stateCode: '33',
  gstin: '33HKQPS2405J1ZS',
  businessType: 'Clothing Brand',
  constitution: 'Proprietorship',
  website: 'https://www.weftoncopper.com/',
} as const;
/** Invoice numbers are WC1102/YYMM/NNNN: this prefix, the paid month, a running number per month. */
export const INVOICE_PREFIX = 'WC1102';
/** HSN for knitted garments (T-shirts, polos, jerseys); used when a product has none. */
export const DEFAULT_HSN = '6109';
