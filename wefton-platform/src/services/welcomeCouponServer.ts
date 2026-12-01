// ============================================================
// Wefton Copper — Member code welcome gift (MRD-01, server only)
// Every new "Join our family" member gets one private ₹100 "member code"
// by email, usable once within 30 days on an order of ₹1,500 or more, on
// top of any regular coupon (rules in lib/coupons). The coupon doc
// id is its code (like scratch card coupons), and the member keeps a copy
// so joining twice never issues a second one.
// ============================================================
import { randomInt } from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { formatCouponDiscount, generateScratchCode, WELCOME_DISCOUNT_FLAT, welcomeCouponDates } from '@/lib/coupons';

export interface WelcomeCoupon {
  code: string;
  /** "₹100" */
  label: string;
  expiresAt: string;
}

const MEMBERS = 'newsletter_subscribers';

/**
 * Gives a member their welcome coupon, or returns the one they already
 * have. Null when the member doesn't exist.
 */
export async function issueWelcomeCoupon(
  db: Firestore,
  email: string,
  now = new Date(),
  random: (n: number) => number = randomInt,
): Promise<WelcomeCoupon | null> {
  const memberRef = db.collection(MEMBERS).doc(email);
  return db.runTransaction(async (tx) => {
    const member = await tx.get(memberRef);
    if (!member.exists) return null;
    const existing = member.get('welcomeCoupon') as WelcomeCoupon | undefined;
    if (existing?.code) return existing;

    let code = '';
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = generateScratchCode(random);
      if (!(await tx.get(db.collection('coupons').doc(candidate))).exists) code = candidate;
    }
    if (!code) throw new Error('Could not generate a unique coupon code');

    const issuedAt = now.toISOString();
    const { startsAt, expiresAt } = welcomeCouponDates(now);
    tx.create(db.collection('coupons').doc(code), {
      code,
      discount: 0,
      discountFlat: WELCOME_DISCOUNT_FLAT,
      flag: 'A',
      active: true,
      startsAt,
      expiresAt,
      source: 'welcome',
      issuedTo: email,
      createdAt: issuedAt,
      updatedAt: issuedAt,
    });
    const coupon: WelcomeCoupon = { code, label: formatCouponDiscount({ discountFlat: WELCOME_DISCOUNT_FLAT }), expiresAt };
    tx.update(memberRef, { welcomeCoupon: { ...coupon, issuedAt } });
    return coupon;
  });
}

/** The member code for a brand-new member (customers who ordered before get one too). */
export async function welcomeGiftFor(db: Firestore, email: string, now = new Date()): Promise<WelcomeCoupon | null> {
  return issueWelcomeCoupon(db, email, now);
}
