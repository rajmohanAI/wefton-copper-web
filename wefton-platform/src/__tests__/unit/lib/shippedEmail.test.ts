import { describe, expect, it } from 'vitest';
import { COURIERS, cleanTrackingNumber, cleanTrackingUrl, linkHasNumber, trackingUrlFor } from '@/lib/couriers';
import { customerShippedEmail } from '@/lib/email/orderEmails';
import type { Order } from '@/types';

const order = {
  orderId: 'WC-MWB20XN9-DR0T',
  userId: 'u1',
  products: [{ title: 'Crew Neck Tee', quantity: 1, price: 999, size: 'L', color: 'Olive' }],
  subtotal: 999,
  shipping: 0,
  taxes: 0,
  total: 999,
  paymentStatus: 'verified',
  orderStatus: 'shipped',
  paymentMethod: 'razorpay',
  createdAt: '2026-12-01T10:00:00.000Z',
  customerName: 'Priya',
  shippingAddress: { name: 'Priya Raman', phone: '9876543210', line1: '100 Main Rd', city: 'Chennai', state: 'Tamil Nadu', pincode: '600044', country: 'India' },
} as unknown as Order;

describe('couriers (WC-Issue-40)', () => {
  it('puts the tracking number into links that take it', () => {
    expect(trackingUrlFor('delhivery', 'AB 123')).toBe('https://www.delhivery.com/track/package/AB%20123');
    expect(linkHasNumber('delhivery')).toBe(true);
    expect(linkHasNumber('india-post')).toBe(false);
  });

  it('prefers a typed tracking link and refuses non-web links', () => {
    expect(trackingUrlFor('other', 'X1234', 'https://track.example.com/X1234')).toBe('https://track.example.com/X1234');
    expect(cleanTrackingUrl('javascript:alert(1)')).toBeNull();
    expect(trackingUrlFor('other', 'X1234', '')).toBeNull();
  });

  it('accepts real-looking tracking numbers only', () => {
    expect(cleanTrackingNumber(' EM 1234 5678 IN ')).toBe('EM12345678IN');
    expect(cleanTrackingNumber('ab')).toBeNull();
    expect(cleanTrackingNumber('<script>')).toBeNull();
  });

  it('lists Raja\'s seven standard couriers in order', () => {
    expect(COURIERS.map((c) => c.id)).toEqual(['professional', 'st-courier', 'shadowfax', 'delhivery', 'dtdc', 'shiprocket', 'india-post']);
  });
});

describe('customerShippedEmail', () => {
  it('shows the courier, a copyable number and a direct tracking link', () => {
    const { subject, html } = customerShippedEmail({ ...order, courierId: 'shiprocket', courierName: 'Shiprocket', trackingNumber: '12345678901' });
    expect(subject).toBe('Your order #WC-MWB20XN9-DR0T has been shipped');
    expect(html).toContain('Shiprocket');
    expect(html).toContain('user-select:all');
    expect(html).toContain('12345678901');
    expect(html).toContain('shiprocket.co/tracking/12345678901');
    expect(html).toContain('Opens your parcel');
  });

  it('asks to paste the number when the courier page cannot take it', () => {
    const { html } = customerShippedEmail({ ...order, courierId: 'india-post', courierName: 'India Post (Speed Post)', trackingNumber: 'EM123456789IN' });
    expect(html).toContain('paste the tracking number');
  });

  it('escapes what the admin typed', () => {
    const { html } = customerShippedEmail({ ...order, courierId: 'other', courierName: '<b>X</b>', trackingNumber: 'ABC123' });
    expect(html).not.toContain('<b>X</b>');
    expect(html).not.toContain('Track your parcel');
  });
});
