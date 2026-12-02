// ============================================================
// Wefton Copper — Shipping label data (WC-Issue-39)
// What goes on an order's shipping label: our address (From) and the
// customer's (To), with the order number, payment mode and item count.
// Pure, so it can be unit-tested; lib/shippingLabelPdf draws it.
// ============================================================
import { BRAND, INVOICE_SELLER } from '@/config/brand';
import type { Order } from '@/types';

export interface LabelParty {
  name: string;
  lines: string[];
  pincode: string;
  phone: string;
}

export interface ShippingLabelData {
  orderId: string;
  /** "PREPAID" or "CASH ON DELIVERY". */
  payment: string;
  itemCount: number;
  from: LabelParty & { extra: string[] };
  to: LabelParty;
}

const clean = (s: string | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Indian mobile numbers as "+91 98765 43210"; anything else as typed. */
export function formatLabelPhone(raw: string | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  if (ten.length === 10) return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  return clean(raw);
}

export function buildShippingLabel(order: Order): ShippingLabelData {
  const a = order.shippingAddress || ({} as Order['shippingAddress']);
  const cityState = [clean(a.city), clean(a.state)].filter(Boolean).join(', ');
  const itemCount = order.itemCount ?? (order.products || []).reduce((n, i) => n + (Number(i.quantity) || 0), 0);
  return {
    orderId: order.orderId,
    payment: order.paymentMethod === 'cod' ? 'CASH ON DELIVERY' : 'PREPAID',
    itemCount,
    from: {
      name: INVOICE_SELLER.name,
      // The invoice's lines, minus the pincode, which is printed on its own.
      lines: ['Innov8 Featherlite, Survey No. 202/3,', '8th Floor, 200 Ft. MMRD Road,', 'Chennai, Tamil Nadu, India'],
      pincode: '600044',
      phone: BRAND.phone,
      extra: [BRAND.email, 'www.weftoncopper.com'],
    },
    to: {
      name: clean(order.customerName) || clean(a.name) || 'Customer',
      lines: [clean(a.line1), clean(a.line2), [cityState, clean(a.country) || 'India'].filter(Boolean).join(', ')].filter(Boolean),
      pincode: clean(a.pincode),
      phone: formatLabelPhone(a.phone || order.customerPhone),
    },
  };
}

export const shippingLabelFileName = (orderId: string) => `Shipping-Label-${orderId.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
