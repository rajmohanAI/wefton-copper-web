// ============================================================
// Wefton Copper — Coupon lookup (server only)
// Private ("A") coupons can't be read from the browser, so a typed code
// is checked here with the Admin SDK.
// ============================================================
import type { Firestore } from 'firebase-admin/firestore';
import { couponUseError, isMemberCoupon } from '@/lib/coupons';
import type { Coupon } from '@/types';

export interface CouponCheck {
  valid: boolean;
  discount?: number;
  discountFlat?: number;
  /** A member code (MRD-01): goes in its own slot, on top of a regular coupon. */
  member?: boolean;
  error?: string;
}

/** Checks a typed code: it must exist, be enabled and be within its dates. */
export async function checkCouponCode(db: Firestore, code: string): Promise<CouponCheck> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return { valid: false, error: 'Invalid coupon code' };

  const snap = await db
    .collection('coupons')
    .where('code', '==', normalized)
    .where('active', '==', true)
    .limit(1)
    .get();
  if (snap.empty) return { valid: false, error: 'Invalid coupon code' };

  const coupon = snap.docs[0].data() as Coupon;
  const member = isMemberCoupon(coupon) ? { member: true } : {};
  const windowError = couponUseError(coupon);
  // Flag member codes even when they can't be used, so the cart keeps the regular coupon.
  if (windowError) return { valid: false, error: windowError, ...member };
  return {
    valid: true,
    discount: coupon.discount || 0,
    discountFlat: coupon.discountFlat || 0,
    ...member,
  };
}
