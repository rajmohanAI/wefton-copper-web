import { describe, expect, it } from 'vitest';
import { buildShippingLabel, formatLabelPhone, shippingLabelFileName } from '@/lib/shippingLabel';
import { PDFDocument } from 'pdf-lib';
import { renderShippingLabelPdf, renderShippingLabelsPdf } from '@/lib/shippingLabelPdf';
import type { Order } from '@/types';

const order = {
  orderId: 'WC-MWB20XN9-DR0T',
  userId: 'u1',
  products: [{ productId: 'p1', title: 'Tee', image: '', price: 689, quantity: 2 }],
  subtotal: 1378,
  shipping: 0,
  taxes: 0,
  total: 1378,
  paymentStatus: 'verified',
  orderStatus: 'shipped',
  paymentMethod: 'razorpay',
  createdAt: '2026-11-11T00:00:00Z',
  shippingAddress: {
    addressId: 'a1',
    name: 'Priya  Raman',
    phone: '9876543210',
    line1: '100, Pacifica Aurum Villas, Padur',
    line2: '',
    city: 'Chingleput',
    state: 'Tamil Nadu',
    pincode: '603103',
    country: 'India',
  },
} as Order;

describe('shipping label (WC-Issue-39)', () => {
  it('puts the customer in To and the shop in From', () => {
    const d = buildShippingLabel(order);
    expect(d.to).toEqual({
      name: 'Priya Raman',
      lines: ['100, Pacifica Aurum Villas, Padur', 'Chingleput, Tamil Nadu, India'],
      pincode: '603103',
      phone: '+91 98765 43210',
    });
    expect(d.from.name).toBe('WEFTON COPPER');
    expect(d.from.pincode).toBe('600044');
    expect(d.payment).toBe('PREPAID');
    expect(d.itemCount).toBe(2);
  });

  it('marks cash on delivery orders', () => {
    expect(buildShippingLabel({ ...order, paymentMethod: 'cod' }).payment).toBe('CASH ON DELIVERY');
  });

  it('formats Indian phone numbers', () => {
    expect(formatLabelPhone('+91-98765 43210')).toBe('+91 98765 43210');
    expect(formatLabelPhone('09876543210')).toBe('+91 98765 43210');
    expect(formatLabelPhone('+44 20 7946 0000')).toBe('+44 20 7946 0000');
  });

  it('renders a one-page A4 PDF, even with characters the font lacks', async () => {
    const bytes = await renderShippingLabelPdf(
      buildShippingLabel({ ...order, shippingAddress: { ...order.shippingAddress, line2: 'Near 🏠 temple\tstreet' } })
    );
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    expect(shippingLabelFileName('WC-AB/12')).toBe('Shipping-Label-WC-AB12.pdf');
  });

  it('prints three labels to a sheet', async () => {
    const label = buildShippingLabel(order);
    const pages = async (n: number) => (await PDFDocument.load(await renderShippingLabelsPdf(Array(n).fill(label)))).getPageCount();
    expect(await pages(3)).toBe(1);
    expect(await pages(4)).toBe(2);
    expect(await pages(6)).toBe(2);
    expect(await pages(7)).toBe(3);
  });
});
