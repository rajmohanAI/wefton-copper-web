// ============================================================
// Wefton Copper — Cart Store (Zustand)
// ============================================================
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CartItem } from '@/types';
import { computeOrderTotals } from '@/lib/orderPricing';
import { validateCoupon } from '@/services/couponService';
import { trackAddToCart } from '@/lib/analytics';

interface CartStore {
  items: CartItem[];
  isOpen: boolean;
  couponCode: string;
  discount: number;
  /** Fixed rupees off from the coupon; 0 when it is a percentage. */
  discountFlat: number;
  couponError: string;
  /** Member code (MRD-01): an extra ₹ off on top of the coupon, at ₹1,500 and above. */
  memberCode: string;
  memberFlat: number;
  memberError: string;

  // Actions
  addItem: (item: CartItem) => void;
  removeItem: (productId: string, variantId?: string) => void;
  updateQuantity: (productId: string, quantity: number, variantId?: string) => void;
  clearCart: () => void;
  toggleCart: () => void;
  openCart: () => void;
  closeCart: () => void;
  applyCoupon: (code: string) => Promise<void>;
  removeCoupon: () => void;
  removeMemberCode: () => void;
  /** The member code's part of the discount right now (0 below ₹1,500). */
  getMemberDiscount: () => number;
  /** Re-checks the applied coupon; drops it if it is no longer valid. */
  revalidateCoupon: () => Promise<void>;
  getDiscountAmount: () => number;

  // Computed
  getItemCount: () => number;
  getSubtotal: () => number;
  getShipping: () => number;
  getTax: () => number;
  getTotal: () => number;
}

type PricingState = Pick<CartStore, 'items' | 'discount' | 'discountFlat' | 'memberFlat'>;

function totals(s: PricingState) {
  return computeOrderTotals(s.items, s.discount, s.discountFlat, s.memberFlat);
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,
      couponCode: '',
      discount: 0,
      discountFlat: 0,
      couponError: '',
      memberCode: '',
      memberFlat: 0,
      memberError: '',

      addItem: (newItem) => {
        set((state) => {
          const key = newItem.variantId || newItem.productId;
          const existing = state.items.find(
            (i) => (i.variantId || i.productId) === key
          );
          if (existing) {
            return {
              items: state.items.map((i) =>
                (i.variantId || i.productId) === key
                  ? { ...i, quantity: Math.min(i.quantity + newItem.quantity, i.inventory) }
                  : i
              ),
            };
          }
          return { items: [...state.items, { ...newItem, quantity: Math.min(newItem.quantity, newItem.inventory) }] };
        });

        // GA4: Track add_to_cart event
        trackAddToCart({
          item_id: newItem.productId,
          item_name: newItem.title,
          price: newItem.price,
          quantity: newItem.quantity,
        });
      },

      removeItem: (productId, variantId) => {
        set((state) => ({
          items: state.items.filter((i) =>
            variantId ? i.variantId !== variantId : i.productId !== productId
          ),
        }));
      },

      updateQuantity: (productId, quantity, variantId) => {
        if (quantity <= 0) {
          get().removeItem(productId, variantId);
          return;
        }
        set((state) => ({
          items: state.items.map((i) => {
            const match = variantId ? i.variantId === variantId : i.productId === productId;
            return match ? { ...i, quantity: Math.min(quantity, i.inventory) } : i;
          }),
        }));
      },

      clearCart: () =>
        set({ items: [], couponCode: '', discount: 0, discountFlat: 0, couponError: '', memberCode: '', memberFlat: 0, memberError: '' }),

      toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),

      applyCoupon: async (code: string) => {
        set({ couponError: '', memberError: '' });
        const result = await validateCoupon(code);
        // A member code fills its own slot and keeps the regular coupon.
        if (result.member) {
          if (result.valid) set({ memberCode: code.trim().toUpperCase(), memberFlat: result.discountFlat ?? 0, memberError: '' });
          else set({ memberCode: '', memberFlat: 0, memberError: result.error || 'Invalid or expired code' });
          return;
        }
        if (result.valid) {
          set({
            couponCode: code.trim().toUpperCase(),
            discount: result.discount ?? 0,
            discountFlat: result.discountFlat ?? 0,
            couponError: '',
          });
        } else {
          set({ couponCode: '', discount: 0, discountFlat: 0, couponError: result.error || 'Invalid or expired coupon code' });
        }
      },

      removeCoupon: () => set({ couponCode: '', discount: 0, discountFlat: 0, couponError: '' }),
      removeMemberCode: () => set({ memberCode: '', memberFlat: 0, memberError: '' }),

      revalidateCoupon: async () => {
        const { couponCode, memberCode } = get();
        if (couponCode) await get().applyCoupon(couponCode);
        if (memberCode) {
          const result = await validateCoupon(memberCode);
          if (!result.valid || !result.member) set({ memberCode: '', memberFlat: 0, memberError: result.error || 'Invalid or expired code' });
        }
      },

      getDiscountAmount: () => totals(get()).discountAmount,
      getMemberDiscount: () => totals(get()).memberDiscount,

      getItemCount: () => get().items.reduce((sum, i) => sum + i.quantity, 0),

      getSubtotal: () =>
        get().items.reduce((sum, i) => sum + i.price * i.quantity, 0),

      getShipping: () => totals(get()).shipping,

      getTax: () => totals(get()).taxes,

      getTotal: () => totals(get()).total,
    }),
    {
      name: 'wefton-cart',
      partialize: (state) => ({
        items: state.items,
        couponCode: state.couponCode,
        discount: state.discount,
        discountFlat: state.discountFlat,
        memberCode: state.memberCode,
        memberFlat: state.memberFlat,
      }),
    }
  )
);
