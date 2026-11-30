// ============================================================
// Wefton Copper — First-order ₹100 welcome gift (MRD-01)
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'SERVER_TS' } }));

import { hasPlacedOrder, issueWelcomeCoupon, welcomeGiftFor } from '@/services/welcomeCouponServer';
import { redeemScratchCoupon } from '@/services/scratchCouponServer';
import { checkCouponCode } from '@/services/couponServer';
import { couponUseError, isOneUseCoupon, WELCOME_DISCOUNT_FLAT, WELCOME_VALID_DAYS } from '@/lib/coupons';
import { welcomeEmail } from '@/lib/email/newsletterEmails';
import type { Coupon } from '@/types';

type Data = Record<string, unknown>;
const store = new Map<string, Data>();

function docRef(path: string) {
  return {
    path,
    get: async () => {
      const data = store.get(path);
      return { exists: !!data, data: () => data, get: (k: string) => data?.[k] };
    },
    update: async (u: Data) => void store.set(path, { ...store.get(path), ...u }),
  };
}

const db = {
  collection: (name: string) => {
    const filters: [string, unknown][] = [];
    const q = {
      doc: (id: string) => docRef(`${name}/${id}`),
      where: (field: string, _op: string, value: unknown) => {
        filters.push([field, value]);
        return q;
      },
      limit: () => q,
      get: async () => {
        const docs = [...store.entries()]
          .filter(([p]) => p.startsWith(`${name}/`))
          .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
          .map(([p, d]) => ({ data: () => d, get: (k: string) => d[k], ref: docRef(p) }));
        return { empty: docs.length === 0, docs };
      },
    };
    return q;
  },
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: (ref: { get: () => unknown }) => ref.get(),
      update: (ref: { path: string }, u: Data) => store.set(ref.path, { ...store.get(ref.path), ...u }),
      create: (ref: { path: string }, d: Data) => {
        if (store.has(ref.path)) throw new Error('exists');
        store.set(ref.path, d);
      },
    }),
} as never;

const NOW = new Date('2026-12-01T05:00:00Z');
const DAY = 24 * 3600_000;
let seq = 0;
const random = (n: number) => (seq++ * 7) % n;
const member = 'new@example.com';

beforeEach(() => {
  store.clear();
  seq = 0;
  store.set(`newsletter_subscribers/${member}`, { email: member });
});

describe('issueWelcomeCoupon', () => {
  it('creates one private ₹100 coupon, valid for 30 days, and keeps a copy on the member', async () => {
    const gift = (await issueWelcomeCoupon(db, member, NOW, random))!;
    expect(gift.label).toBe('₹100');
    expect(gift.code).toMatch(/^[A-Z2-9]{16}$/);
    expect(store.get(`coupons/${gift.code}`)).toMatchObject({
      discount: 0,
      discountFlat: WELCOME_DISCOUNT_FLAT,
      flag: 'A',
      active: true,
      source: 'welcome',
      issuedTo: member,
      startsAt: NOW.toISOString(),
      expiresAt: new Date(NOW.getTime() + WELCOME_VALID_DAYS * DAY).toISOString(),
    });
    expect(store.get(`newsletter_subscribers/${member}`)).toMatchObject({ welcomeCoupon: { code: gift.code, issuedAt: NOW.toISOString() } });
  });

  it('never issues a second coupon to the same member', async () => {
    const first = (await issueWelcomeCoupon(db, member, NOW, random))!;
    const again = (await issueWelcomeCoupon(db, member, NOW, random))!;
    expect(again.code).toBe(first.code);
    expect([...store.keys()].filter((k) => k.startsWith('coupons/'))).toHaveLength(1);
  });

  it('issues nothing for an email that is not a member', async () => {
    expect(await issueWelcomeCoupon(db, 'stranger@example.com', NOW, random)).toBeNull();
  });
});

describe('welcomeGiftFor (first order only)', () => {
  it('skips someone who has already placed an order', async () => {
    store.set('orders/o1', { customerEmail: member, placedAt: '2026-11-01T00:00:00Z' });
    expect(await hasPlacedOrder(db, member)).toBe(true);
    expect(await welcomeGiftFor(db, member, NOW)).toBeNull();
  });

  it('ignores an order that was started but never placed', async () => {
    store.set('orders/o1', { customerEmail: member });
    expect(await hasPlacedOrder(db, member)).toBe(false);
    expect(await welcomeGiftFor(db, member, NOW)).not.toBeNull();
  });
});

describe('using a welcome coupon', () => {
  it('works at checkout once, then is used up', async () => {
    const gift = (await issueWelcomeCoupon(db, member, NOW, random))!;
    expect(await checkCouponCode(db, gift.code)).toEqual({ valid: true, discount: 0, discountFlat: 100 });
    await redeemScratchCoupon(db, { orderId: 'WC-1', couponCode: gift.code }, NOW);
    expect(store.get(`coupons/${gift.code}`)).toMatchObject({ usedByOrderId: 'WC-1' });
    expect(await checkCouponCode(db, gift.code)).toEqual({ valid: false, error: 'This coupon has already been used' });
  });

  it('expires after 30 days, and Offers coupons stay reusable', () => {
    const c = { source: 'welcome', startsAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 30 * DAY).toISOString() } as Coupon;
    expect(couponUseError(c, new Date(NOW.getTime() + 29 * DAY))).toBeNull();
    expect(couponUseError(c, new Date(NOW.getTime() + 31 * DAY))).toBe('Coupon has expired');
    expect(isOneUseCoupon(c)).toBe(true);
    expect(isOneUseCoupon({ source: 'scratch' })).toBe(true);
    expect(isOneUseCoupon({})).toBe(false);
  });
});

describe('welcome email', () => {
  it('shows the code and its end date only when there is a gift', () => {
    const withGift = welcomeEmail('https://x/unsub', { code: 'ABCDEFGHJKMNPQRS', label: '₹100', expiresAt: '2026-12-31T05:00:00Z' });
    expect(withGift.subject).toContain('₹100 off your first order');
    expect(withGift.html).toContain('ABCDEFGHJKMNPQRS');
    expect(withGift.html).toContain('Valid till 31 Dec');
    const plain = welcomeEmail('https://x/unsub');
    expect(plain.subject).toBe('Welcome to the Wefton Copper family');
    expect(plain.html).not.toContain('welcome gift');
  });
});
