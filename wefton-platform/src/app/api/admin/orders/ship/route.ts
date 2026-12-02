import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebaseAdmin';
import { getRequestAdminUid } from '@/lib/serverAuth';
import { OTHER_COURIER, cleanTrackingNumber, cleanTrackingUrl, findCourier } from '@/lib/couriers';
import { customerShippedEmail } from '@/lib/email/orderEmails';
import { sendEmail } from '@/lib/email/sender';
import type { Order, OrderStatusEvent } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The shop's copy of every shipped email (WC-Issue-40). */
const SHIPPED_BCC = process.env.SHIPPED_EMAIL_BCC || 'weftoncopper@gmail.com';

/**
 * POST /api/admin/orders/ship (WC-Issue-40). Admin only.
 * Body: { orderId (document id), courierId, courierName? (for "other"),
 *         trackingNumber, trackingUrl? }
 * Marks the order shipped with its courier and tracking number, then emails
 * the customer a tracking link (BCC the shop). Sending again with the same
 * order updates the details and re-sends the email.
 * → { ok, emailSent, reason? }
 */
export async function POST(request: NextRequest) {
  if (!(await getRequestAdminUid(request))) {
    return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const docId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!docId || docId.includes('/')) return NextResponse.json({ error: 'orderId is required.' }, { status: 400 });

  const trackingNumber = cleanTrackingNumber(body.trackingNumber);
  if (!trackingNumber) {
    return NextResponse.json({ error: 'Enter a valid tracking number (letters and digits, 4 to 40 characters).' }, { status: 400 });
  }
  const courierId = typeof body.courierId === 'string' ? body.courierId : '';
  const courier = findCourier(courierId);
  const otherName = typeof body.courierName === 'string' ? body.courierName.trim().slice(0, 60) : '';
  if (!courier && !(courierId === OTHER_COURIER && otherName)) {
    return NextResponse.json({ error: 'Choose the courier service (or type its name under Other).' }, { status: 400 });
  }
  const rawUrl = typeof body.trackingUrl === 'string' ? body.trackingUrl.trim() : '';
  const trackingUrl = cleanTrackingUrl(rawUrl);
  if (rawUrl && !trackingUrl) return NextResponse.json({ error: 'The tracking link must start with https://' }, { status: 400 });

  const db = getAdminDb();
  const ref = db.collection('orders').doc(docId);
  const at = new Date().toISOString();
  const courierName = courier ? courier.name : otherName;

  let order: Order;
  try {
    order = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, 'Order not found.');
      const current = snap.data() as Order;
      if (current.orderStatus === 'cancelled') throw new HttpError(409, 'This order is cancelled. Re-open it before shipping.');
      const event: OrderStatusEvent = { status: 'shipped', at, by: 'admin', note: `Shipped with ${courierName}, tracking ${trackingNumber}` };
      const updates: Record<string, unknown> = {
        orderStatus: 'shipped',
        courierId: courier ? courier.id : OTHER_COURIER,
        courierName,
        trackingNumber,
        trackingUrl: trackingUrl ?? FieldValue.delete(),
        shippedAt: current.shippedAt || at,
        statusUpdatedAt: at,
        statusHistory: FieldValue.arrayUnion(event),
        updatedAt: FieldValue.serverTimestamp(),
      };
      tx.update(ref, updates);
      return {
        ...current,
        orderStatus: 'shipped',
        courierId: updates.courierId as string,
        courierName,
        trackingNumber,
        trackingUrl: trackingUrl ?? undefined,
      };
    });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[ship] Update failed:', e);
    return NextResponse.json({ error: 'Could not save the shipping details.' }, { status: 500 });
  }

  // Older orders didn't store the customer's email; fall back to their account.
  let to = order.customerEmail || '';
  if (!to && order.userId && order.userId !== 'guest') {
    to = (await getAdminAuth().getUser(order.userId).catch(() => null))?.email || '';
  }
  if (!to) return NextResponse.json({ ok: true, emailSent: false, reason: 'no-email' });

  const result = await sendEmail({ to, bcc: SHIPPED_BCC, ...customerShippedEmail(order) });
  if (result.sent) {
    await ref.update({ 'notifications.shippedSentAt': new Date().toISOString() }).catch((e) => console.warn('[ship] Could not record the email:', e));
    return NextResponse.json({ ok: true, emailSent: true });
  }
  return NextResponse.json({ ok: true, emailSent: false, reason: result.reason });
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
