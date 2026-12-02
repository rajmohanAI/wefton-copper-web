'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Eye,
  CheckCircle,
  XCircle,
  Truck,
  X,
  ExternalLink,
  Copy,
  FileText,
  Repeat,
  Tag,
} from 'lucide-react';
import { getFirebaseAuth, getFirebaseDb } from '@/lib/firebase';
import { OPEN_FOR_CHANGES, changeOrderItemVariant, getProductVariants, needsStockTaken, takeOrderStock, updateOrderStatus } from '@/services/orderService';
import { formatPrice, toDate } from '@/lib/utils';
import { itemsSummary } from '@/lib/orderSummary';
import { canInvoice, invoiceFileName } from '@/lib/invoice';
import { COURIERS, OTHER_COURIER, trackingUrlFor } from '@/lib/couriers';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import type { Order, ProductVariant } from '@/types';

type OrderSubTab = 'pending' | 'all';

// WC-Issue-39: shipping labels, three to an A4 sheet. Any status except cancelled.
const LABELS_PER_SHEET = 3;
function sheetsFor(n: number): string {
  const sheets = Math.ceil(n / LABELS_PER_SHEET);
  return `${sheets} A4 sheet${sheets === 1 ? '' : 's'}`;
}

// Colour-coded badge mapping for payment status
function getPaymentBadgeVariant(status: Order['paymentStatus']): 'success' | 'warning' | 'error' | 'neutral' | 'copper' {
  switch (status) {
    case 'verified': return 'success';
    case 'uploaded': return 'warning';
    case 'failed': return 'error';
    case 'refunded': return 'copper';
    case 'refund_due': return 'error';
    default: return 'neutral';
  }
}

// Colour-coded badge mapping for order status
function getOrderBadgeVariant(status: Order['orderStatus']): 'success' | 'warning' | 'error' | 'neutral' | 'copper' {
  switch (status) {
    case 'placed': return 'neutral';
    case 'confirmed': return 'copper';
    case 'processing': return 'warning';
    case 'shipped': return 'copper';
    case 'delivered': return 'success';
    case 'closed': return 'success';
    case 'cancelled': return 'error';
    default: return 'neutral';
  }
}

const ORDER_STATUSES: Order['orderStatus'][] = [
  'placed', 'confirmed', 'processing', 'shipped', 'delivered', 'closed', 'cancelled',
];

const OPEN_STATUSES: Order['orderStatus'][] = ['placed', 'confirmed', 'processing', 'shipped'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days the order has been open (from payment), or null once it's finished. */
function openDays(order: Order): number | null {
  if (!OPEN_STATUSES.includes(order.orderStatus)) return null;
  const from = toDate(order.placedAt) || toDate(order.createdAt);
  return from ? Math.floor((Date.now() - from.getTime()) / DAY_MS) : null;
}

function ageClass(days: number): string {
  if (days >= 8) return 'text-red-600 dark:text-red-400 font-semibold';
  if (days >= 5) return 'text-amber-600 dark:text-amber-400 font-semibold';
  return 'text-[var(--text-muted)]';
}

// Checkout creates the order before payment, so unpaid ones are abandoned checkouts.
const isUnpaid = (o: Order) => o.paymentStatus === 'pending' && !o.placedAt;

const ORDER_GRID = 'grid-cols-[minmax(0,1.2fr)_88px_minmax(0,1.4fr)_minmax(0,1.3fr)_72px_96px_88px_44px_150px]';

interface ShipForm {
  docId: string;
  courierId: string;
  /** Typed name when the courier is "other". */
  courierName: string;
  trackingNumber: string;
  /** Tracking link, typed for "other" couriers. */
  trackingUrl: string;
}

const ADMIN_SELECT =
  'bg-[var(--wc-surface)] border border-[var(--wc-line)] rounded text-[var(--text-light)] focus:outline-none focus:border-[var(--copper-main)]';

export default function AdminOrders() {
  const [subTab, setSubTab] = useState<OrderSubTab>('pending');
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickedOrder, setSelectedOrder] = useState<Order | null>(null);
  // WC-Issue-40: "Mark as shipped" form (courier + tracking number), which emails the customer.
  const [shipForm, setShipForm] = useState<ShipForm | null>(null);
  const [shipSaving, setShipSaving] = useState(false);
  const [shipNotes, setShipNotes] = useState<Record<string, string>>({});
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showUnpaid, setShowUnpaid] = useState(false);
  const [accountEmails, setAccountEmails] = useState<Record<string, string>>({});

  // Real-time Firestore onSnapshot listener
  useEffect(() => {
    const db = getFirebaseDb();
    if (!db) {
      setLoading(false);
      return;
    }

    const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const ordersData = snapshot.docs.map((doc) => ({
          ...(doc.data() as Order),
          _docId: doc.id,
        }));
        setOrders(ordersData as (Order & { _docId: string })[]);
        setLoading(false);
      },
      (error) => {
        console.error('[AdminOrders] onSnapshot error:', error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // The open order, kept in step with the live list (e.g. after a size change).
  const selectedOrder = pickedOrder ? orders.find((o) => o.orderId === pickedOrder.orderId) ?? pickedOrder : null;

  // WC-Issue-38: change an order line to another size (customer asked for L instead of M).
  const [sizeEdit, setSizeEdit] = useState<{ orderId: string; idx: number; variants: ProductVariant[]; variantId: string } | null>(null);
  const [sizeSaving, setSizeSaving] = useState(false);
  const openSizeEdit = useCallback(async (order: Order, idx: number) => {
    const line = order.products?.[idx];
    if (!line) return;
    try {
      const variants = await getProductVariants(line.productId);
      const sameColour = variants.filter((v) => (v.color || '').toLowerCase() === (line.color || '').toLowerCase());
      const isCurrent = (v: ProductVariant) =>
        line.variantId ? v.variantId === line.variantId : (v.size || '') === (line.size || '') && (v.color || '').toLowerCase() === (line.color || '').toLowerCase();
      const options = (sameColour.length ? sameColour : variants).filter((v) => !isCurrent(v));
      if (!options.length) {
        alert('This product has no other sizes to change to.');
        return;
      }
      setSizeEdit({ orderId: order.orderId, idx, variants: options, variantId: options[0].variantId });
    } catch (err) {
      console.error('Failed to load sizes:', err);
      alert('Could not load the sizes for this product.');
    }
  }, []);
  const saveSizeEdit = useCallback(async (order: Order & { _docId?: string }) => {
    if (!sizeEdit) return;
    const variant = sizeEdit.variants.find((v) => v.variantId === sizeEdit.variantId);
    const line = order.products?.[sizeEdit.idx];
    if (!variant || !line) return;
    const label = [variant.color, variant.size].filter(Boolean).join(' ');
    const stockNote = order.stockDeductedAt && !order.stockRestoredAt
      ? `\n\nStock: ${line.size || 'old size'} +${line.quantity}, ${variant.size} -${line.quantity}.`
      : '';
    const invoiceNote = order.invoiceNumber ? `\nInvoice ${order.invoiceNumber} keeps its number; download it again for the new size.` : '';
    if (!confirm(`Change "${line.title}" from ${line.size || '-'} to ${label}? The price stays the same.${stockNote}${invoiceNote}`)) return;
    setSizeSaving(true);
    try {
      await changeOrderItemVariant(order._docId || order.orderId, sizeEdit.idx, variant.variantId);
      setSizeEdit(null);
    } catch (err) {
      console.error('Failed to change size:', err);
      alert(err instanceof Error ? err.message : 'Failed to change the size.');
    } finally {
      setSizeSaving(false);
    }
  }, [sizeEdit]);

  // Older orders didn't store the customer's email; look it up from their account.
  useEffect(() => {
    const uids = [...new Set(orders.filter((o) => !o.customerEmail && o.userId && o.userId !== 'guest').map((o) => o.userId))]
      .filter((uid) => !(uid in accountEmails));
    if (uids.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getFirebaseAuth()?.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch('/api/admin/orders/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ uids: uids.slice(0, 100) }),
        });
        const data = (await res.json().catch(() => ({}))) as { emails?: Record<string, string> };
        if (!cancelled && res.ok) {
          setAccountEmails((prev) => ({ ...prev, ...Object.fromEntries(uids.map((u) => [u, data.emails?.[u] ?? ''])) }));
        }
      } catch (err) {
        console.warn('[AdminOrders] Customer email lookup failed:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orders, accountEmails]);

  const emailFor = (o: Order) => o.customerEmail || accountEmails[o.userId] || '';

  // Pending payments: paymentStatus == "uploaded", sorted by createdAt asc (oldest first)
  const pendingOrders = orders
    .filter((o) => o.paymentStatus === 'uploaded')
    .sort((a, b) => (toDate(a.createdAt)?.getTime() ?? 0) - (toDate(b.createdAt)?.getTime() ?? 0));

  const unpaidCount = orders.filter(isUnpaid).length;
  const visibleOrders = showUnpaid ? orders : orders.filter((o) => !isUnpaid(o));

  const handleApprovePayment = useCallback(async (order: Order & { _docId?: string }) => {
    const docId = order._docId || order.orderId;
    setActionLoading(docId);
    try {
      await updateOrderStatus(docId, 'confirmed', 'verified');
      setSelectedOrder(null);
    } catch (err) {
      console.error('Failed to approve payment:', err);
      alert('Failed to approve payment. Please try again.');
    } finally {
      setActionLoading(null);
    }
  }, []);

  // GST invoice: the first download gives the order its invoice number.
  const [invoiceLoading, setInvoiceLoading] = useState<string | null>(null);
  const handleDownloadInvoice = useCallback(async (order: Order & { _docId?: string }) => {
    const docId = order._docId || order.orderId;
    setInvoiceLoading(docId);
    try {
      const token = await getFirebaseAuth()?.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const res = await fetch('/api/admin/orders/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: docId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Invoice generation failed.');
      }
      const number = decodeURIComponent(res.headers.get('X-Invoice-Number') || '');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = res.headers.get('X-Invoice-Filename') || invoiceFileName(number || order.orderId);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      console.error('Failed to generate invoice:', err);
      alert(err instanceof Error ? err.message : 'Failed to generate invoice.');
    } finally {
      setInvoiceLoading(null);
    }
  }, []);

  // WC-Issue-39: shipping labels, three to an A4 sheet (From left, To right).
  const [labelLoading, setLabelLoading] = useState<string | null>(null);
  const [labelPick, setLabelPick] = useState<string[]>([]);
  const toggleLabelPick = useCallback((docId: string) => {
    setLabelPick((cur) => (cur.includes(docId) ? cur.filter((d) => d !== docId) : [...cur, docId]));
  }, []);
  const downloadLabels = useCallback(async (docIds: string[], key: string) => {
    if (!docIds.length) return;
    setLabelLoading(key);
    try {
      const token = await getFirebaseAuth()?.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const res = await fetch('/api/admin/orders/shipping-label', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderIds: docIds }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Shipping labels failed.');
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = res.headers.get('X-Label-Filename') || 'Shipping-Labels.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return true;
    } catch (err) {
      console.error('Failed to generate shipping labels:', err);
      alert(err instanceof Error ? err.message : 'Failed to generate the shipping labels.');
      return false;
    } finally {
      setLabelLoading(null);
    }
  }, []);
  const handleDownloadLabel = useCallback(
    (order: Order & { _docId?: string }) => downloadLabels([order._docId || order.orderId], order._docId || order.orderId),
    [downloadLabels]
  );
  // Ticked orders, minus any cancelled since they were ticked.
  const printableIds = useMemo(() => {
    const cancelled = new Set(
      (orders as (Order & { _docId?: string })[])
        .filter((o) => o.orderStatus === 'cancelled')
        .map((o) => o._docId || o.orderId)
    );
    return labelPick.filter((id) => !cancelled.has(id));
  }, [orders, labelPick]);
  const handlePrintPicked = useCallback(async () => {
    if (await downloadLabels(printableIds, 'picked')) setLabelPick([]);
  }, [downloadLabels, printableIds]);

  // Orders placed before stock tracking: take their items out of stock once.
  const [stockLoading, setStockLoading] = useState<string | null>(null);
  const handleTakeStock = useCallback(async (order: Order & { _docId?: string }) => {
    const docId = order._docId || order.orderId;
    setStockLoading(docId);
    try {
      await takeOrderStock(docId);
      const at = new Date().toISOString();
      setSelectedOrder((current) => (current && current.orderId === order.orderId ? { ...current, stockDeductedAt: at } : current));
    } catch (err) {
      console.error('Failed to update stock:', err);
      alert('Failed to update stock. Please try again.');
    } finally {
      setStockLoading(null);
    }
  }, []);

  const handleRejectPayment = useCallback(async (order: Order & { _docId?: string }) => {
    const docId = order._docId || order.orderId;
    setActionLoading(docId);
    try {
      await updateOrderStatus(docId, 'cancelled', 'failed');
      setSelectedOrder(null);
    } catch (err) {
      console.error('Failed to reject payment:', err);
      alert('Failed to reject payment. Please try again.');
    } finally {
      setActionLoading(null);
    }
  }, []);

  const openShipForm = useCallback((order: Order & { _docId?: string }) => {
    setShipForm({
      docId: order._docId || order.orderId,
      courierId: order.courierId || '',
      courierName: order.courierId === OTHER_COURIER ? order.courierName || '' : '',
      trackingNumber: order.trackingNumber || '',
      trackingUrl: order.courierId === OTHER_COURIER ? order.trackingUrl || '' : '',
    });
  }, []);

  const handleStatusChange = useCallback(async (order: Order & { _docId?: string }, newStatus: Order['orderStatus']) => {
    const docId = order._docId || order.orderId;
    // Shipping needs the courier and tracking number, then emails the customer (WC-Issue-40).
    if (newStatus === 'shipped' && order.orderStatus !== 'cancelled') {
      openShipForm(order);
      return;
    }
    setActionLoading(docId);
    try {
      await updateOrderStatus(docId, newStatus);
    } catch (err) {
      console.error('Failed to update order status:', err);
      alert('Failed to update order status. Please try again.');
    } finally {
      setActionLoading(null);
    }
  }, [openShipForm]);

  const handleShipSubmit = useCallback(async () => {
    if (!shipForm) return;
    setShipSaving(true);
    try {
      const token = await getFirebaseAuth()?.currentUser?.getIdToken();
      if (!token) throw new Error('Please sign in again.');
      const res = await fetch('/api/admin/orders/ship', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          orderId: shipForm.docId,
          courierId: shipForm.courierId,
          courierName: shipForm.courierName,
          trackingNumber: shipForm.trackingNumber,
          trackingUrl: shipForm.courierId === OTHER_COURIER ? shipForm.trackingUrl : '',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; emailSent?: boolean; reason?: string };
      if (!res.ok) throw new Error(data.error || 'Could not mark the order as shipped.');
      const note = data.emailSent
        ? 'Shipped. Tracking email sent to the customer (copy to weftoncopper@gmail.com).'
        : data.reason === 'no-email'
          ? 'Shipped, but this order has no customer email, so no email was sent.'
          : data.reason === 'not-configured'
            ? 'Shipped, but email sending is not set up, so no email was sent.'
            : 'Shipped, but the email failed. Use "Resend email" to try again.';
      setShipNotes((prev) => ({ ...prev, [shipForm.docId]: note }));
      setShipForm(null);
    } catch (err) {
      console.error('Failed to mark as shipped:', err);
      alert(err instanceof Error ? err.message : 'Could not mark the order as shipped.');
    } finally {
      setShipSaving(false);
    }
  }, [shipForm]);

  // createdAt is a Firestore Timestamp, not a string ("Invalid Date" before).
  const formatDate = (value: unknown) => {
    const d = toDate(value);
    return d
      ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      : 'N/A';
  };

  return (
    <div className="space-y-6">
      {/* Sub-tab navigation */}
      <div className="flex items-center gap-4 border-b border-[var(--border-subtle)]">
        <button
          onClick={() => setSubTab('pending')}
          className={`pb-3 px-1 text-sm font-medium transition-colors border-b-2 ${
            subTab === 'pending'
              ? 'border-[var(--copper-light)] text-[var(--copper-light)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-light)]'
          }`}
        >
          Pending Payments
          {pendingOrders.length > 0 && (
            <span className="ml-2 inline-flex items-center justify-center h-5 w-5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
              {pendingOrders.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setSubTab('all')}
          className={`pb-3 px-1 text-sm font-medium transition-colors border-b-2 ${
            subTab === 'all'
              ? 'border-[var(--copper-light)] text-[var(--copper-light)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-light)]'
          }`}
        >
          All Orders
          <span className="ml-2 text-xs text-[var(--text-muted)]">({visibleOrders.length})</span>
        </button>
        {subTab === 'all' && unpaidCount > 0 && (
          <label className="ml-auto pb-3 flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={showUnpaid}
              onChange={(e) => setShowUnpaid(e.target.checked)}
              className="w-3.5 h-3.5 accent-[var(--copper-main)]"
            />
            Show unpaid checkouts ({unpaidCount})
          </label>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-6 w-6 rounded-full border-2 border-[var(--copper-main)] border-t-transparent animate-spin" />
        </div>
      ) : (
        <>
          {/* Pending Payments Sub-tab */}
          {subTab === 'pending' && (
            <div className="space-y-4">
              {pendingOrders.length === 0 ? (
                <div className="glass-card p-8 text-center">
                  <CheckCircle size={40} className="text-emerald-400 mx-auto mb-3" />
                  <p className="text-[var(--text-muted)]">No pending payments to verify</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingOrders.map((order) => (
                    <div key={order.orderId} className="glass-card p-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[var(--text-light)]">{order.orderId}</p>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            {order.shippingAddress?.name} · {formatPrice(order.total)}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            {formatDate(order.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedOrder(order)}
                          >
                            <Eye size={14} /> View Details
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            loading={actionLoading === ((order as Order & { _docId?: string })._docId || order.orderId)}
                            onClick={() => handleApprovePayment(order as Order & { _docId?: string })}
                          >
                            <CheckCircle size={14} /> Approve
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={actionLoading === ((order as Order & { _docId?: string })._docId || order.orderId)}
                            onClick={() => handleRejectPayment(order as Order & { _docId?: string })}
                          >
                            <XCircle size={14} /> Reject
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* All Orders Sub-tab */}
          {subTab === 'all' && (
            <div className="space-y-3">
              {visibleOrders.length === 0 ? (
                <div className="glass-card p-8 text-center">
                  <p className="text-[var(--text-muted)]">No orders yet</p>
                </div>
              ) : (
                <>
                  {/* Shipping labels for the ticked orders (WC-Issue-39) */}
                  <div className="flex flex-wrap items-center gap-3 px-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!printableIds.length}
                      loading={labelLoading === 'picked'}
                      onClick={handlePrintPicked}
                    >
                      <Tag size={14} /> Print shipping labels{printableIds.length ? ` (${printableIds.length})` : ''}
                    </Button>
                    <span className="text-xs text-[var(--text-muted)]">
                      {printableIds.length
                        ? `${sheetsFor(printableIds.length)}, ${LABELS_PER_SHEET} labels per sheet`
                        : `Tick orders to print their labels, ${LABELS_PER_SHEET} per A4 sheet (not for cancelled orders)`}
                    </span>
                    {labelPick.length > 0 && (
                      <button type="button" onClick={() => setLabelPick([])} className="text-xs text-[var(--text-muted)] underline hover:text-[var(--text-light)]">
                        Clear
                      </button>
                    )}
                  </div>

                  {/* Table header */}
                  <div className={`hidden lg:grid ${ORDER_GRID} gap-3 px-5 py-2 text-[10px] font-medium text-[var(--text-muted)] uppercase tracking-wider`}>
                    <div>Order ID</div>
                    <div>Date</div>
                    <div>Customer</div>
                    <div>Items</div>
                    <div>Total</div>
                    <div>Payment</div>
                    <div>Status</div>
                    <div title="Days since the order was placed">Open</div>
                    <div>Actions</div>
                  </div>

                  {visibleOrders.map((order) => {
                    const docId = (order as Order & { _docId?: string })._docId || order.orderId;
                    const days = openDays(order);
                    const items = itemsSummary(order);
                    const email = emailFor(order);
                    return (
                      <div key={order.orderId} className="glass-card p-5">
                        {/* Desktop layout */}
                        <div className={`hidden lg:grid ${ORDER_GRID} gap-3 items-center`}>
                          <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={order.orderStatus !== 'cancelled' && labelPick.includes(docId)}
                              disabled={order.orderStatus === 'cancelled'}
                              title={order.orderStatus === 'cancelled' ? 'No shipping label for cancelled orders' : undefined}
                              onChange={() => toggleLabelPick(docId)}
                              aria-label={`Select ${order.orderId} for shipping labels`}
                              className="w-3.5 h-3.5 shrink-0 accent-[var(--copper-main)] disabled:opacity-30"
                            />
                            <span className="text-xs font-medium text-[var(--text-light)] truncate" title={order.orderId}>{order.orderId}</span>
                          </label>
                          <div>
                            <p className="text-xs text-[var(--text-muted)]">{formatDate(order.placedAt || order.createdAt)}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs text-[var(--text-light)] truncate">{order.customerName || order.shippingAddress?.name || 'N/A'}</p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate" title={email}>{email || '—'}</p>
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs text-[var(--text-light)] truncate" title={items}>{items || '—'}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {order.itemCount ?? (order.products || []).reduce((n, i) => n + i.quantity, 0)} item(s)
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[var(--copper-light)]">{formatPrice(order.total)}</p>
                          </div>
                          <div>
                            <Badge variant={getPaymentBadgeVariant(order.paymentStatus)}>
                              {order.paymentStatus.replace('_', ' ')}
                            </Badge>
                          </div>
                          <div>
                            <Badge variant={getOrderBadgeVariant(order.orderStatus)}>
                              {order.orderStatus}
                            </Badge>
                          </div>
                          <div>
                            {days === null ? (
                              <span className="text-xs text-[var(--text-faint)]">—</span>
                            ) : (
                              <span className={`text-xs ${ageClass(days)}`}>{days}d</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              value={order.orderStatus}
                              onChange={(e) => handleStatusChange(order as Order & { _docId?: string }, e.target.value as Order['orderStatus'])}
                              disabled={actionLoading === docId}
                              aria-label="Order status"
                              className={`h-8 px-2 text-xs ${ADMIN_SELECT}`}
                            >
                              {ORDER_STATUSES.map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                            {canInvoice(order) && (
                              <button
                                onClick={() => handleDownloadInvoice(order as Order & { _docId?: string })}
                                disabled={invoiceLoading === docId}
                                className="p-1.5 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)] hover:text-[var(--text-light)] transition-colors disabled:opacity-50"
                                title={order.invoiceNumber ? `Download invoice ${order.invoiceNumber}` : 'Generate invoice'}
                                aria-label="Download invoice"
                              >
                                <FileText size={14} />
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedOrder(order)}
                              className="p-1.5 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)] hover:text-[var(--text-light)] transition-colors"
                              title="View details"
                            >
                              <Eye size={14} />
                            </button>
                          </div>
                        </div>

                        {/* Mobile layout */}
                        <div className="lg:hidden space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={order.orderStatus !== 'cancelled' && labelPick.includes(docId)}
                                disabled={order.orderStatus === 'cancelled'}
                                title={order.orderStatus === 'cancelled' ? 'No shipping label for cancelled orders' : undefined}
                                onChange={() => toggleLabelPick(docId)}
                                aria-label={`Select ${order.orderId} for shipping labels`}
                                className="w-4 h-4 accent-[var(--copper-main)] disabled:opacity-30"
                              />
                              <span className="text-sm font-medium text-[var(--text-light)]">{order.orderId}</span>
                            </label>
                            <button
                              onClick={() => setSelectedOrder(order)}
                              className="p-1.5 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)] hover:text-[var(--text-light)]"
                            >
                              <Eye size={14} />
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                            <span>{order.customerName || order.shippingAddress?.name || 'N/A'}</span>
                            <span>
                              {formatDate(order.placedAt || order.createdAt)}
                              {days !== null && <span className={`ml-2 ${ageClass(days)}`}>{days}d open</span>}
                            </span>
                          </div>
                          {email && <p className="text-[11px] text-[var(--text-muted)] truncate">{email}</p>}
                          {items && <p className="text-xs text-[var(--text-light)]">{items}</p>}
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-[var(--copper-light)]">{formatPrice(order.total)}</span>
                            <div className="flex items-center gap-2">
                              <Badge variant={getPaymentBadgeVariant(order.paymentStatus)}>
                                {order.paymentStatus.replace('_', ' ')}
                              </Badge>
                              <Badge variant={getOrderBadgeVariant(order.orderStatus)}>
                                {order.orderStatus}
                              </Badge>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              value={order.orderStatus}
                              onChange={(e) => handleStatusChange(order as Order & { _docId?: string }, e.target.value as Order['orderStatus'])}
                              disabled={actionLoading === docId}
                              aria-label="Order status"
                              className={`flex-1 h-8 px-2 text-xs ${ADMIN_SELECT}`}
                            >
                              {ORDER_STATUSES.map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* WC-Issue-40: courier + tracking number; saving marks it shipped and emails the customer */}
                        {shipForm?.docId === docId ? (
                          <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-2">
                            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                              <Truck size={14} className="shrink-0" />
                              Mark as shipped. The customer gets an email with the tracking number and link.
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={shipForm.courierId}
                                onChange={(e) => setShipForm({ ...shipForm, courierId: e.target.value })}
                                aria-label="Courier service"
                                className={`h-8 px-2 text-xs ${ADMIN_SELECT}`}
                              >
                                <option value="">Courier service…</option>
                                {COURIERS.map((c) => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                                <option value={OTHER_COURIER}>Other…</option>
                              </select>
                              {shipForm.courierId === OTHER_COURIER && (
                                <input
                                  type="text"
                                  placeholder="Courier name"
                                  value={shipForm.courierName}
                                  onChange={(e) => setShipForm({ ...shipForm, courierName: e.target.value })}
                                  className={`h-8 px-3 text-xs placeholder:text-[var(--text-faint)] ${ADMIN_SELECT}`}
                                />
                              )}
                              <input
                                type="text"
                                placeholder="Tracking number"
                                value={shipForm.trackingNumber}
                                onChange={(e) => setShipForm({ ...shipForm, trackingNumber: e.target.value })}
                                className={`flex-1 min-w-[10rem] h-8 px-3 text-xs font-mono placeholder:text-[var(--text-faint)] ${ADMIN_SELECT}`}
                              />
                            </div>
                            {shipForm.courierId === OTHER_COURIER && (
                              <input
                                type="url"
                                placeholder="Tracking link (https://…), optional"
                                value={shipForm.trackingUrl}
                                onChange={(e) => setShipForm({ ...shipForm, trackingUrl: e.target.value })}
                                className={`w-full h-8 px-3 text-xs placeholder:text-[var(--text-faint)] ${ADMIN_SELECT}`}
                              />
                            )}
                            <div className="flex items-center gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={handleShipSubmit}
                                loading={shipSaving}
                                disabled={
                                  !shipForm.trackingNumber.trim() ||
                                  !shipForm.courierId ||
                                  (shipForm.courierId === OTHER_COURIER && !shipForm.courierName.trim())
                                }
                              >
                                {order.trackingNumber ? 'Save & resend email' : 'Mark shipped & email customer'}
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setShipForm(null)} disabled={shipSaving}>
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : order.orderStatus === 'shipped' && !order.trackingNumber ? (
                          <div className="mt-3 flex items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
                            <Truck size={14} className="text-[var(--text-muted)] shrink-0" />
                            <span className="text-xs text-[var(--text-muted)]">No tracking number yet.</span>
                            <Button variant="primary" size="sm" onClick={() => openShipForm(order as Order & { _docId?: string })}>
                              Add tracking & email customer
                            </Button>
                          </div>
                        ) : order.trackingNumber ? (
                          <div className="mt-3 flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
                            <Truck size={14} className="text-emerald-400 shrink-0" />
                            <span className="text-xs text-[var(--text-muted)]">{order.courierName ? `${order.courierName}:` : 'Tracking:'}</span>
                            <span className="text-xs text-[var(--text-light)] font-mono">{order.trackingNumber}</span>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(order.trackingNumber || '');
                              }}
                              className="p-1 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)]"
                              title="Copy tracking number"
                            >
                              <Copy size={12} />
                            </button>
                            {(() => {
                              const url = trackingUrlFor(order.courierId, order.trackingNumber || '', order.trackingUrl);
                              return url ? (
                                <a href={url} target="_blank" rel="noopener noreferrer" className="p-1 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)]" title="Open tracking page">
                                  <ExternalLink size={12} />
                                </a>
                              ) : null;
                            })()}
                            <span className="text-xs text-[var(--text-faint)]">
                              {order.notifications?.shippedSentAt ? 'Email sent' : 'Email not sent'}
                            </span>
                            {order.orderStatus !== 'cancelled' && (
                              <button
                                onClick={() => openShipForm(order as Order & { _docId?: string })}
                                className="text-xs text-[var(--copper-light)] hover:underline"
                              >
                                Edit / resend email
                              </button>
                            )}
                          </div>
                        ) : null}
                        {shipNotes[docId] && shipForm?.docId !== docId && (
                          <p className="mt-2 text-xs text-[var(--text-muted)]">{shipNotes[docId]}</p>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* Order Detail Modal */}
      <AnimatePresence>
        {selectedOrder && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setSelectedOrder(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.2 }}
              className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-[var(--wc-surface)] text-[var(--text-light)] border border-[var(--wc-line)] rounded-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="sticky top-0 z-10 flex items-center justify-between p-5 border-b border-[var(--wc-line)] bg-[var(--wc-surface)]">
                <div>
                  <h3 className="text-sm font-medium text-[var(--text-light)]">Order Details</h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{selectedOrder.orderId}</p>
                </div>
                <button
                  onClick={() => setSelectedOrder(null)}
                  className="p-2 rounded hover:bg-[var(--wc-canvas)] text-[var(--text-muted)] hover:text-[var(--text-light)] transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-5">
                {/* Customer & Order Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Customer</p>
                    <p className="text-sm text-[var(--text-light)]">{selectedOrder.customerName || selectedOrder.shippingAddress?.name || 'N/A'}</p>
                    {emailFor(selectedOrder) && (
                      <a href={`mailto:${emailFor(selectedOrder)}`} className="block text-xs text-[var(--copper-light)] break-all">{emailFor(selectedOrder)}</a>
                    )}
                    <p className="text-xs text-[var(--text-muted)]">{selectedOrder.customerPhone || selectedOrder.shippingAddress?.phone}</p>
                    <p className="text-xs text-[var(--text-muted)]">Placed {formatDate(selectedOrder.placedAt || selectedOrder.createdAt)}</p>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Total</p>
                    <p className="text-lg font-light text-[var(--copper-light)]">{formatPrice(selectedOrder.total)}</p>
                    <div className="flex items-center gap-2">
                      <Badge variant={getPaymentBadgeVariant(selectedOrder.paymentStatus)}>
                        {selectedOrder.paymentStatus.replace('_', ' ')}
                      </Badge>
                      <Badge variant={getOrderBadgeVariant(selectedOrder.orderStatus)}>
                        {selectedOrder.orderStatus}
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* Shipping Address */}
                <div className="space-y-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Shipping Address</p>
                  <div className="text-xs text-[var(--text-light)] leading-relaxed">
                    <p>{selectedOrder.shippingAddress?.line1}</p>
                    {selectedOrder.shippingAddress?.line2 && <p>{selectedOrder.shippingAddress.line2}</p>}
                    <p>{selectedOrder.shippingAddress?.city}, {selectedOrder.shippingAddress?.state} {selectedOrder.shippingAddress?.pincode}</p>
                    <p>{selectedOrder.shippingAddress?.country || 'India'}</p>
                  </div>
                </div>

                {/* Order Items */}
                <div className="space-y-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Items ({selectedOrder.products?.length})</p>
                  <div className="space-y-2">
                    {selectedOrder.products?.map((item, idx) => (
                      <div key={idx} className="rounded bg-[var(--wc-canvas)]">
                      <div className="flex items-center gap-3 p-3">
                        {item.image && (
                          <img
                            src={item.image}
                            alt={item.title}
                            className="w-10 h-10 rounded object-cover"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-[var(--text-light)] truncate">
                            {item.productCode && <span className="font-mono text-[var(--copper-light)] mr-1.5">{item.productCode}</span>}
                            {item.title}
                          </p>
                          {item.sku && <p className="text-[10px] font-mono text-[var(--text-faint)]">SKU {item.sku}</p>}
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {item.size && `Size: ${item.size}`}
                            {item.size && item.color && ' · '}
                            {item.color && `Color: ${item.color}`}
                            {' · '}Qty: {item.quantity}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <p className="text-xs text-[var(--copper-light)]">{formatPrice(item.price * item.quantity)}</p>
                          {OPEN_FOR_CHANGES.includes(selectedOrder.orderStatus) && !(sizeEdit?.orderId === selectedOrder.orderId && sizeEdit.idx === idx) && (
                            <button
                              type="button"
                              onClick={() => openSizeEdit(selectedOrder, idx)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--copper-main)] px-2 py-0.5 text-[11px] text-[var(--copper-light)] hover:bg-[var(--copper-main)] hover:text-white"
                            >
                              <Repeat size={12} /> Change size
                            </button>
                          )}
                        </div>
                      </div>
                      {sizeEdit?.orderId === selectedOrder.orderId && sizeEdit.idx === idx && (
                        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 -mt-1">
                          <label className="text-[10px] text-[var(--text-muted)]" htmlFor={`size-edit-${idx}`}>New size</label>
                          <select
                            id={`size-edit-${idx}`}
                            value={sizeEdit.variantId}
                            onChange={(e) => setSizeEdit({ ...sizeEdit, variantId: e.target.value })}
                            className={`${ADMIN_SELECT} text-xs px-2 py-1`}
                          >
                            {sizeEdit.variants.map((v) => (
                              <option key={v.variantId} value={v.variantId}>
                                {[v.color !== item.color ? v.color : '', v.size].filter(Boolean).join(' ')} ({v.inventory} in stock)
                              </option>
                            ))}
                          </select>
                          <Button size="sm" onClick={() => saveSizeEdit(selectedOrder)} disabled={sizeSaving}>
                            {sizeSaving ? 'Saving…' : 'Save'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setSizeEdit(null)} disabled={sizeSaving}>
                            Cancel
                          </Button>
                        </div>
                      )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Payment Screenshot */}
                {selectedOrder.paymentScreenshot && (
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Payment Screenshot</p>
                    <a
                      href={selectedOrder.paymentScreenshot}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block relative group"
                    >
                      <img
                        src={selectedOrder.paymentScreenshot}
                        alt="Payment screenshot"
                        className="w-full max-w-xs rounded border border-[var(--border-subtle)] cursor-pointer hover:opacity-90 transition-opacity"
                      />
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 rounded">
                        <ExternalLink size={20} className="text-white" />
                      </div>
                    </a>
                  </div>
                )}

                {/* UPI Reference */}
                {selectedOrder.paymentReference && (
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">UPI Reference</p>
                    <p className="text-sm text-[var(--text-light)] font-mono bg-[var(--wc-canvas)] px-3 py-2 rounded inline-block">
                      {selectedOrder.paymentReference}
                    </p>
                  </div>
                )}

                {/* Status history */}
                {selectedOrder.statusHistory && selectedOrder.statusHistory.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">History</p>
                    <ul className="space-y-1 text-xs text-[var(--text-muted)]">
                      {selectedOrder.statusHistory.map((ev, i) => (
                        <li key={i}>
                          <span className="text-[var(--text-light)]">{ev.status}</span> · {formatDate(ev.at)} · {ev.by}
                          {ev.note ? ` · ${ev.note}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Stock */}
                {(selectedOrder.stockDeductedAt || needsStockTaken(selectedOrder)) && (
                  <div className="space-y-2 pt-4 border-t border-[var(--border-subtle)]">
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Stock</p>
                    {selectedOrder.stockDeductedAt ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        {selectedOrder.stockRestoredAt
                          ? `Items put back into stock ${formatDate(selectedOrder.stockRestoredAt)}`
                          : `Items taken out of stock ${formatDate(selectedOrder.stockDeductedAt)}`}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={stockLoading === ((selectedOrder as Order & { _docId?: string })._docId || selectedOrder.orderId)}
                          onClick={() => handleTakeStock(selectedOrder as Order & { _docId?: string })}
                        >
                          Take items out of stock
                        </Button>
                        <span className="text-xs text-[var(--text-muted)]">This order was placed before stock tracking.</span>
                      </div>
                    )}
                  </div>
                )}

                {/* GST invoice */}
                <div className="space-y-2 pt-4 border-t border-[var(--border-subtle)]">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Invoice</p>
                  {canInvoice(selectedOrder) ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={invoiceLoading === ((selectedOrder as Order & { _docId?: string })._docId || selectedOrder.orderId)}
                        onClick={() => handleDownloadInvoice(selectedOrder as Order & { _docId?: string })}
                      >
                        <FileText size={14} /> {selectedOrder.invoiceNumber ? 'Download invoice' : 'Generate invoice'}
                      </Button>
                      <span className="text-xs text-[var(--text-muted)]">
                        {selectedOrder.invoiceNumber
                          ? <>No. <span className="font-mono text-[var(--text-light)]">{selectedOrder.invoiceNumber}</span></>
                          : `Dated ${formatDate(selectedOrder.placedAt || selectedOrder.createdAt)} (paid date)`}
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">Available once the payment is verified.</p>
                  )}
                </div>

                {/* Shipping label (WC-Issue-39) */}
                <div className="space-y-2 pt-4 border-t border-[var(--border-subtle)]">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Shipping label</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={selectedOrder.orderStatus === 'cancelled'}
                      title={selectedOrder.orderStatus === 'cancelled' ? 'No shipping label for cancelled orders' : undefined}
                      loading={labelLoading === ((selectedOrder as Order & { _docId?: string })._docId || selectedOrder.orderId)}
                      onClick={() => handleDownloadLabel(selectedOrder as Order & { _docId?: string })}
                    >
                      <Tag size={14} /> Download shipping label
                    </Button>
                    <span className="text-xs text-[var(--text-muted)]">Prints in the first of 4 slots on an A4 sheet. To fill a sheet, tick up to 4 orders in the list.</span>
                  </div>
                </div>

                {/* Action Buttons for pending payments */}
                {selectedOrder.paymentStatus === 'uploaded' && (
                  <div className="flex items-center gap-3 pt-4 border-t border-[var(--border-subtle)]">
                    <Button
                      variant="primary"
                      size="md"
                      loading={actionLoading === ((selectedOrder as Order & { _docId?: string })._docId || selectedOrder.orderId)}
                      onClick={() => handleApprovePayment(selectedOrder as Order & { _docId?: string })}
                    >
                      <CheckCircle size={14} /> Approve Payment
                    </Button>
                    <Button
                      variant="danger"
                      size="md"
                      loading={actionLoading === ((selectedOrder as Order & { _docId?: string })._docId || selectedOrder.orderId)}
                      onClick={() => handleRejectPayment(selectedOrder as Order & { _docId?: string })}
                    >
                      <XCircle size={14} /> Reject Payment
                    </Button>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
