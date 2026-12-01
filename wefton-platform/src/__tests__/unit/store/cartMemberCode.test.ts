// ============================================================
// Wefton Copper — Cart: a member code sits beside the coupon (MRD-01)
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

const validateCoupon = vi.hoisted(() => vi.fn());
vi.mock('@/services/couponService', () => ({ validateCoupon }));
vi.mock('@/lib/analytics', () => ({ trackAddToCart: vi.fn() }));

import { useCartStore } from '@/store/cartStore';
import type { CartItem } from '@/types';

const tee = (price: number, quantity = 1) =>
  ({ productId: `p${price}`, variantId: `v${price}`, title: 'Tee', price, quantity, size: 'M', color: 'Olive' }) as unknown as CartItem;

beforeEach(() => {
  validateCoupon.mockReset();
  useCartStore.getState().clearCart();
});

describe('member code in the cart', () => {
  it('keeps the regular coupon and adds the member code on top at ₹1,500+', async () => {
    useCartStore.setState({ items: [tee(1600)] });
    validateCoupon.mockResolvedValueOnce({ valid: true, discount: 0, discountFlat: 99 });
    await useCartStore.getState().applyCoupon('new99');
    validateCoupon.mockResolvedValueOnce({ valid: true, discount: 0, discountFlat: 100, member: true });
    await useCartStore.getState().applyCoupon('membercode');
    const s = useCartStore.getState();
    expect(s.couponCode).toBe('NEW99');
    expect(s.memberCode).toBe('MEMBERCODE');
    expect(s.getMemberDiscount()).toBe(100);
    expect(s.getDiscountAmount()).toBe(199);
    expect(s.getTotal()).toBe(1401);
  });

  it('holds the member code but takes nothing off below ₹1,500', async () => {
    useCartStore.setState({ items: [tee(700, 2)] });
    validateCoupon.mockResolvedValueOnce({ valid: true, discount: 0, discountFlat: 100, member: true });
    await useCartStore.getState().applyCoupon('membercode');
    expect(useCartStore.getState().memberCode).toBe('MEMBERCODE');
    expect(useCartStore.getState().getMemberDiscount()).toBe(0);
    expect(useCartStore.getState().getTotal()).toBe(1400);
  });

  it('shows an error for a used member code without touching the coupon', async () => {
    useCartStore.setState({ items: [tee(1600)], couponCode: 'NEW99', discountFlat: 99 });
    validateCoupon.mockResolvedValueOnce({ valid: false, member: true, error: 'This coupon has already been used' });
    await useCartStore.getState().applyCoupon('membercode');
    const s = useCartStore.getState();
    expect(s.memberError).toBe('This coupon has already been used');
    expect(s.couponCode).toBe('NEW99');
  });

  it('removes only the member code', async () => {
    useCartStore.setState({ items: [tee(1600)], couponCode: 'NEW99', discountFlat: 99, memberCode: 'MEMBERCODE', memberFlat: 100 });
    useCartStore.getState().removeMemberCode();
    expect(useCartStore.getState()).toMatchObject({ couponCode: 'NEW99', memberCode: '', memberFlat: 0 });
  });
});
