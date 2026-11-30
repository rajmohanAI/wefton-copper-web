// ============================================================
// Wefton Copper — Scratch card coupons (server only)
// 1. issueRewardCoupon: a placed order earns one coupon, once. The coupon
//    doc id is its code, and the order keeps a copy so the customer can
//    see it again and cancelling the order can find it.
// 2. redeemScratchCoupon: an order placed with a scratch (or welcome) coupon uses it up.
// 3. invalidateRewardCoupon: cancelling the order that earned a coupon
//    switches the coupon off.
// 4. sendCouponExpiryReminders: once a day, a coupon with 5 days or less
//    left gets one reminder email to the customer whose order earned it.
// The coupon itself is not tied to a customer: anyone with the code can
// use it, once.
// ============================================================
import { randomInt } from 'crypto';
import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
  couponDaysLeft,
  formatCouponDiscount,
  generateScratchCode,
  isOneUseCoupon,
  SCRATCH_DISCOUNT_FLAT,
  SCRATCH_REMINDER_DAYS_BEFORE,
  scratchCouponDates,
} from '@/lib/coupons';
import { customerCouponExpiryEmail } from '@/lib/email/orderEmails';
import { sendEmail, type OutgoingEmail } from '@/lib/email/sender';
import type { Coupon, Order, RewardCoupon } from '@/types';

/**
 * Gives a placed order its scratch card coupon, or returns the one it
 * already has. Null when the order can't earn one: not placed yet, or
 * cancelled.
 */
export async function issueRewardCoupon(
  db: Firestore,
  orderRef: DocumentReference,
  now = new Date(),
  random: (n: number) => number = randomInt
): Promise<RewardCoupon | null> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;
    const order = snap.data() as Order;
    if (order.rewardCoupon?.code) return order.rewardCoupon;
    if (!order.placedAt || order.orderStatus === 'cancelled') return null;

    // 31^16 codes: a clash is practically impossible, but never overwrite one.
    let code = '';
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = generateScratchCode(random);
      if (!(await tx.get(db.collection('coupons').doc(candidate))).exists) code = candidate;
    }
    if (!code) throw new Error('Could not generate a unique coupon code');

    const issuedAt = now.toISOString();
    const { startsAt, expiresAt } = scratchCouponDates(now);
    const reward: RewardCoupon = {
      code,
      label: formatCouponDiscount({ discountFlat: SCRATCH_DISCOUNT_FLAT }),
      startsAt,
      expiresAt,
      issuedAt,
    };
    tx.create(db.collection('coupons').doc(code), {
      code,
      discount: 0,
      discountFlat: SCRATCH_DISCOUNT_FLAT,
      flag: 'A',
      active: true,
      startsAt,
      expiresAt,
      source: 'scratch',
      sourceOrderId: order.orderId,
      createdAt: issuedAt,
      updatedAt: issuedAt,
    });
    tx.update(orderRef, { rewardCoupon: reward, updatedAt: FieldValue.serverTimestamp() });
    return reward;
  });
}

/** Marks the scratch coupon an order paid with as used. Safe to repeat. */
export async function redeemScratchCoupon(db: Firestore, order: Pick<Order, 'orderId' | 'couponCode'>, now = new Date()): Promise<void> {
  const code = order.couponCode?.trim().toUpperCase();
  if (!code) return;
  const ref = db.collection('coupons').doc(code);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const coupon = snap.data() as Coupon;
    if (!isOneUseCoupon(coupon) || coupon.usedAt) return;
    const at = now.toISOString();
    tx.update(ref, { usedAt: at, usedByOrderId: order.orderId, updatedAt: at });
  });
}

/** Switches off the coupon a cancelled order earned. Safe to repeat. */
export async function invalidateRewardCoupon(db: Firestore, order: Pick<Order, 'rewardCoupon'>, now = new Date()): Promise<void> {
  const code = order.rewardCoupon?.code;
  if (!code) return;
  const ref = db.collection('coupons').doc(code);
  const snap = await ref.get();
  if (!snap.exists || snap.get('invalidatedAt')) return;
  const at = now.toISOString();
  await ref.update({ active: false, invalidatedAt: at, updatedAt: at });
}

type Send = (email: OutgoingEmail) => Promise<{ sent: boolean }>;

export interface CouponReminderResult {
  /** Unused scratch coupons ending within the reminder window. */
  due: number;
  sent: number;
}

/**
 * Emails the customer behind every unused scratch coupon that ends within
 * SCRATCH_REMINDER_DAYS_BEFORE days, once per coupon. Safe to run more than
 * once a day: a sent reminder is recorded on the coupon.
 */
export async function sendCouponExpiryReminders(db: Firestore, now = new Date(), send: Send = sendEmail): Promise<CouponReminderResult> {
  const result: CouponReminderResult = { due: 0, sent: 0 };
  const snap = await db.collection('coupons').where('source', '==', 'scratch').get();
  for (const docSnap of snap.docs) {
    const coupon = docSnap.data() as Coupon;
    if (!coupon.active || coupon.usedAt || coupon.invalidatedAt || coupon.expiryReminderSentAt) continue;
    if (!coupon.expiresAt || !coupon.sourceOrderId) continue;
    const daysLeft = couponDaysLeft(coupon.expiresAt, now);
    if (daysLeft === 0 || daysLeft > SCRATCH_REMINDER_DAYS_BEFORE) continue;

    const orders = await db.collection('orders').where('orderId', '==', coupon.sourceOrderId).limit(1).get();
    const order = orders.docs[0]?.data() as Order | undefined;
    if (!order?.customerEmail || order.orderStatus === 'cancelled') continue;
    result.due++;

    const { sent } = await send({
      to: order.customerEmail,
      ...customerCouponExpiryEmail({
        code: coupon.code,
        label: formatCouponDiscount(coupon),
        expiresAt: coupon.expiresAt,
        daysLeft,
        customerName: order.customerName || order.shippingAddress?.name,
      }),
    });
    if (sent) {
      const at = now.toISOString();
      await docSnap.ref.update({ expiryReminderSentAt: at, updatedAt: at });
      result.sent++;
    }
  }
  return result;
}
