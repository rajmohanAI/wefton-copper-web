// ============================================================
// Wefton Copper — Order pricing
// ============================================================
import { describe, expect, it } from 'vitest';
import { computeOrderTotals } from '@/lib/orderPricing';

describe('computeOrderTotals', () => {
  it('charges no delivery on any order', () => {
    expect(computeOrderTotals([{ price: 100, quantity: 1 }]).shipping).toBe(0);
    expect(computeOrderTotals([{ price: 689, quantity: 3 }]).shipping).toBe(0);
  });

  it('adds no GST on top, since prices include it', () => {
    const t = computeOrderTotals([{ price: 689, quantity: 2 }]);
    expect(t.taxes).toBe(0);
    expect(t.total).toBe(1378);
  });

  it('applies a fixed rupee discount, never below zero', () => {
    const t = computeOrderTotals([{ price: 689, quantity: 1 }], 0, 100);
    expect(t.discountAmount).toBe(100);
    expect(t.total).toBe(589);
    const free = computeOrderTotals([{ price: 689, quantity: 1 }], 0, 5000);
    expect(free.discountAmount).toBe(689);
    expect(free.total).toBe(0);
  });

  it('applies the percentage discount', () => {
    const t = computeOrderTotals([{ price: 689, quantity: 2 }], 10);
    expect(t.discountAmount).toBeCloseTo(137.8);
    expect(t.total).toBeCloseTo(1240.2);
  });

  it('adds a member code on top of the coupon at ₹1,500 and above (MRD-01)', () => {
    const big = [{ price: 1500, quantity: 1 }];
    expect(computeOrderTotals(big, 0, 99, 100)).toMatchObject({ discountAmount: 199, memberDiscount: 100, total: 1301 });
    expect(computeOrderTotals(big, 10, 0, 100)).toMatchObject({ discountAmount: 250, memberDiscount: 100, total: 1250 });
    expect(computeOrderTotals(big, 0, 0, 100)).toMatchObject({ discountAmount: 100, memberDiscount: 100, total: 1400 });
  });

  it('gives the member code nothing below ₹1,500, and never goes below zero', () => {
    expect(computeOrderTotals([{ price: 1499, quantity: 1 }], 0, 99, 100)).toMatchObject({ discountAmount: 99, memberDiscount: 0 });
    expect(computeOrderTotals([{ price: 1500, quantity: 1 }], 100, 0, 100)).toMatchObject({ memberDiscount: 0, total: 0 });
  });
});
