// ============================================================
// Wefton Copper — Core Type Definitions
// ============================================================
import type { WashCareGuide } from '@/config/washCare';
import type { StockMove } from '@/lib/orderStock';
import type { Attribution } from '@/lib/attribution';

export interface Product {
  productId: string;
  /** Business Product ID, e.g. WCPM001 (see lib/productCodes). Assigned on first save. */
  productCode?: string;
  title: string;
  slug: string;
  description: string;
  shortDescription: string;
  category: string;
  subcategory?: string;
  gender: 'men' | 'women' | 'unisex';
  tags: string[];
  price: number;
  comparePrice?: number;
  inventory: number;
  sku: string;
  /** HSN code printed on GST invoices; DEFAULT_HSN when unset. */
  hsnCode?: string;
  /**
   * Fabric composition exactly as the fabric supplier specifies it, e.g.
   * "100% cotton, 210 GSM single jersey" or "60% cotton, 40% polyester".
   * Shown on the product page; unset falls back to the product's uploaded
   * wash care guide, never to a brand-wide default.
   */
  fabric?: string;
  images: ProductImage[];
  variants: ProductVariant[];
  ratings: number;
  reviewsCount: number;
  featured: boolean;
  bestseller: boolean;
  newArrival: boolean;
  /** Size chart uploaded for this product; the standard chart for its gender is used when unset. */
  sizeChart?: SizeChart | null;
  /** Wash care guide uploaded for this product; the standard guide is used when unset. */
  careGuide?: WashCareGuide | null;
  /** Optional clean cutout image URL used by the Try-On feature; falls back to primary image. */
  tryOnImage?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SizeChart {
  unit: 'in' | 'cm';
  /** Column names after Size, e.g. ['Chest', 'Shoulder', 'Length']. */
  measurements: string[];
  /** One row per size; values line up with `measurements` (null = not measured). */
  rows: { size: string; values: (number | null)[] }[];
}

export interface ProductImage {
  url: string;
  alt: string;
  /** The main image: the product's thumbnail on cards, search, wishlist and cart. */
  isPrimary?: boolean;
  /** Colour this image shows (a variant colour name); unset = every colour. */
  color?: string;
}

export interface ProductVariant {
  variantId: string;
  size?: string;
  color?: string;
  colorHex?: string;
  price?: number;
  inventory: number;
  sku?: string;
}

export interface Review {
  reviewId: string;
  productId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  rating: number;
  comment: string;
  images?: string[];
  verified: boolean;
  helpful: number;
  createdAt: string;
}

export interface CartItem {
  productId: string;
  title: string;
  slug: string;
  image: string;
  price: number;
  quantity: number;
  size?: string;
  color?: string;
  colorHex?: string;
  variantId?: string;
  inventory: number;
}

export interface Cart {
  userId?: string;
  items: CartItem[];
  couponCode?: string;
  discount?: number;
}

export interface Address {
  addressId: string;
  name: string;
  phone: string;
  /** Where order emails go. Older saved addresses have none. */
  email?: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  isDefault?: boolean;
}

export interface Order {
  orderId: string;
  userId: string;
  products: OrderItem[];
  subtotal: number;
  /** Rupees taken off by the coupon. */
  discountAmount?: number;
  shipping: number;
  taxes: number;
  total: number;
  paymentStatus: 'pending' | 'uploaded' | 'verified' | 'failed' | 'refund_due' | 'refunded';
  orderStatus: 'placed' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'closed' | 'cancelled';
  shippingAddress: Address;
  paymentMethod: 'qr' | 'razorpay' | 'stripe' | 'cod' | 'mock';
  /** Paid with the dev-only mock "Submit Payment"; no money was taken. */
  mockPayment?: boolean;
  paymentReference?: string;
  paymentScreenshot?: string;
  couponCode?: string;
  /** Member code used on top of the coupon (MRD-01), and its rupees. */
  memberCouponCode?: string;
  memberDiscount?: number;
  /** Set server-side when a Razorpay order is created for this order. */
  razorpayOrderId?: string;
  /** Set server-side once the Razorpay payment signature is verified. */
  razorpayPaymentId?: string;
  trackingNumber?: string;
  createdAt: string;
  updatedAt?: string;

  // ── Order lifecycle (orders created from v2 of checkout on) ──
  /** 1 on orders that take part in the placed / reminder / wait-or-cancel emails. */
  lifecycleVersion?: number;
  customerEmail?: string;
  customerName?: string;
  customerPhone?: string;
  /** Total quantity across all lines. */
  itemCount?: number;
  /** When payment succeeded or the UPI screenshot was uploaded; starts the 5/10-day clock. */
  placedAt?: string;
  /** Last time the order status changed. */
  statusUpdatedAt?: string;
  closedAt?: string;
  /** Set on orders the old 10-day auto-cancel cancelled (before WC-Issue-20). */
  autoCancelledAt?: string;
  /** The customer's answer to the 10-day "wait or cancel?" email (WC-Issue-20). */
  customerChoice?: 'wait' | 'cancel';
  customerChoiceAt?: string;
  statusHistory?: OrderStatusEvent[];
  notifications?: OrderNotifications;
  /** The scratch card coupon this order earned (coupon doc id is the code). */
  rewardCoupon?: RewardCoupon;
  /** GST invoice number (WC1102/YYMM/NNNN), given the first time the invoice is generated. */
  invoiceNumber?: string;
  invoiceIssuedAt?: string;
  /** When the order took its items out of stock (set once, when it is placed). */
  stockDeductedAt?: string;
  /** Exactly what was taken, so a cancellation puts back the same variants. */
  stockMoves?: StockMove[];
  /** When a cancellation put the stock back. */
  stockRestoredAt?: string;
  /** Campaign link / referring site of the visit, when the buyer allowed analytics cookies (MRD-01). */
  attribution?: Attribution;
}

export interface RewardCoupon {
  code: string;
  /** "10%" or "₹100". */
  label: string;
  startsAt: string;
  expiresAt: string;
  issuedAt: string;
}

export interface OrderStatusEvent {
  status: Order['orderStatus'];
  at: string; // ISO
  by: 'customer' | 'admin' | 'system';
  note?: string;
}

export interface OrderNotifications {
  placedSentAt?: string; // shop alert
  confirmationSentAt?: string; // customer confirmation
  delaySentAt?: string;
  cancelSentAt?: string;
  /** Last time the customer was asked to wait or cancel (day 10, then 10 days after each "wait"). */
  choiceSentAt?: string;
  /** Shop told that the customer cancelled. */
  customerCancelSentAt?: string;
  /** "How is it fitting?" review request, a few days after delivery (MRD-01). */
  reviewRequestSentAt?: string;
}

export interface OrderItem {
  productId: string;
  title: string;
  image: string;
  price: number;
  quantity: number;
  size?: string;
  color?: string;
  variantId?: string;
  /** Product ID (WCPM001) and variant SKU, filled in when the order is placed. */
  productCode?: string;
  sku?: string;
  /** HSN code, copied from the product when the order is placed. */
  hsnCode?: string;
}

export interface User {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  addresses: Address[];
  wishlist: string[];
  orders: string[];
  role: 'user' | 'admin';
  createdAt: string;
}

export interface Category {
  categoryId: string;
  name: string;
  slug: string;
  image?: string;
  gender: 'men' | 'women' | 'unisex';
  description?: string;
  order?: number;
}

export interface FilterState {
  category: string[];
  gender: string[];
  priceRange: [number, number];
  rating: number;
  availability: boolean;
  newArrivals: boolean;
  bestsellers: boolean;
  sortBy: 'newest' | 'price-asc' | 'price-desc' | 'rating' | 'bestseller';
}

export interface WishlistItem {
  productId: string;
  addedAt: string;
}

export interface Coupon {
  couponId: string;
  code: string;
  /** Percentage off; 0 when the coupon is a fixed rupee discount. */
  discount: number;
  /** Fixed rupees off; unset or 0 when the coupon is a percentage. */
  discountFlat?: number;
  /** 'S' = shown to all customers; 'A' = private, shared with specific customers. Unset = private. */
  flag?: 'A' | 'S';
  active: boolean;
  /** First moment the coupon works; unset on older coupons, meaning already started. */
  startsAt?: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;

  // ── Scratch card coupons (issued after an order is placed) ──
  /**
   * 'scratch' for coupons earned on a scratch card, 'welcome' for the
   * first-order gift a new "Join our family" member gets (MRD-01); unset
   * for coupons made in Offers. Both kinds work once.
   */
  source?: 'scratch' | 'welcome';
  /** Welcome coupons: the member email it was sent to. */
  issuedTo?: string;
  /** Order that earned it; cancelling that order switches the coupon off. */
  sourceOrderId?: string;
  /** Set when an order paid with it is placed; a scratch coupon works once. */
  usedAt?: string;
  usedByOrderId?: string;
  /** Set when the order that earned it was cancelled. */
  invalidatedAt?: string;
  /** Set when the "ends in 5 days" email went to the customer. */
  expiryReminderSentAt?: string;
}

export interface NewsletterSubscriber {
  email: string;
  subscribedAt: string;
}

export interface AdminStats {
  totalOrders: number;
  totalRevenue: number;
  totalProducts: number;
  totalUsers: number;
  pendingOrders: number;
  pendingPayments: number;
}

// ============================================================
// Return/Refund Types
// ============================================================

export type ReturnReason =
  | 'defective'
  | 'wrong_item'
  | 'size_issue'
  | 'changed_mind'
  | 'other';

export type ReturnStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'refunded';

export interface ReturnItem {
  productId: string;
  variantId: string;
  title: string;
  size?: string;
  color?: string;
  quantity: number;
  image: string;
}

export interface ReturnRequest {
  returnId: string;
  orderId: string;
  customerId: string;
  items: ReturnItem[];
  reason: ReturnReason;
  comments?: string;
  status: ReturnStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}
