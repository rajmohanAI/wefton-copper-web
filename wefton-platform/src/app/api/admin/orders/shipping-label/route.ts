import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { getRequestAdminUid } from '@/lib/serverAuth';
import { buildShippingLabel, shippingLabelFileName } from '@/lib/shippingLabel';
import { renderShippingLabelsPdf } from '@/lib/shippingLabelPdf';
import type { Order } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_LABELS = 150;

/**
 * POST /api/admin/orders/shipping-label with { orderIds } (order document
 * ids, in print order; { orderId } also works) returns their shipping
 * labels as a PDF, four to an A4 sheet (WC-Issue-39). Admin only.
 */
export async function POST(request: NextRequest) {
  if (!(await getRequestAdminUid(request))) {
    return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as { orderId?: unknown; orderIds?: unknown };
  const raw = Array.isArray(body.orderIds) ? body.orderIds : [body.orderId];
  const ids = [...new Set(raw.filter((id): id is string => typeof id === 'string').map((id) => id.trim()))].filter(
    (id) => id && !id.includes('/')
  );
  if (!ids.length) return NextResponse.json({ error: 'orderIds is required.' }, { status: 400 });
  if (ids.length > MAX_LABELS) {
    return NextResponse.json({ error: `Up to ${MAX_LABELS} labels at a time.` }, { status: 400 });
  }
  try {
    const db = getAdminDb();
    const snaps = await db.getAll(...ids.map((id) => db.collection('orders').doc(id)));
    const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length) return NextResponse.json({ error: `Order not found: ${missing.join(', ')}` }, { status: 404 });
    const orders = snaps.map((s) => s.data() as Order);
    const cancelled = orders.filter((o) => o.orderStatus === 'cancelled').map((o) => o.orderId);
    if (cancelled.length) {
      return NextResponse.json({ error: `No shipping label for cancelled orders: ${cancelled.join(', ')}` }, { status: 409 });
    }
    const noAddress = orders.filter((o) => !o.shippingAddress?.line1).map((o) => o.orderId);
    if (noAddress.length) {
      return NextResponse.json({ error: `No shipping address on: ${noAddress.join(', ')}` }, { status: 409 });
    }
    const bytes = await renderShippingLabelsPdf(orders.map(buildShippingLabel));
    const fileName = orders.length === 1 ? shippingLabelFileName(orders[0].orderId || ids[0]) : `Shipping-Labels-${orders.length}-orders.pdf`;
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'no-store',
        'X-Label-Filename': fileName,
      },
    });
  } catch (e) {
    console.error('[shipping-label] Generation failed:', e);
    const reason = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Shipping label failed: ${reason}` }, { status: 500 });
  }
}
