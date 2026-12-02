// ============================================================
// Wefton Copper — Order email templates (pure, no I/O)
// ============================================================
import type { Order } from '@/types';
import { toDate } from '@/lib/utils';
import { itemsSummary } from '@/lib/orderSummary';
import { linkHasNumber, trackingUrlFor } from '@/lib/couriers';

export { itemsSummary };

export interface EmailContent {
  subject: string;
  html: string;
}

export const COPPER = '#8c4a22';
export const SITE = 'https://www.weftoncopper.com';
const SUPPORT = 'sales@weftoncopper.com';
/** Refund window promised when an order is cancelled. */
export const REFUND_WINDOW = '5–10 business days';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const inr = (n: number | undefined) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

export function formatOrderDate(value: unknown): string {
  const d = toDate(value);
  return d
    ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : '—';
}

/** The branded email frame shared by every customer email. */
export function layout(body: string, footerExtra = ''): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#f7f5f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif;color:#1a1a1a;line-height:1.6;">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;">
    <div style="background:${COPPER};padding:22px;text-align:center;">
      <h1 style="color:#ffffff;margin:0;font-size:22px;font-weight:600;letter-spacing:1px;">Wefton Copper</h1>
    </div>
    <div style="padding:28px 24px;">${body}</div>
    <div style="background:#f2efeb;padding:20px;text-align:center;font-size:12px;color:#6b6661;">
      <p style="margin:0;">Questions? Write to <a href="mailto:${SUPPORT}" style="color:${COPPER};">${SUPPORT}</a></p>
      <p style="margin:6px 0 0;">© ${new Date().getFullYear()} Wefton Copper ·
        <a href="${SITE}/refund-policy" style="color:${COPPER};text-decoration:none;">Refund Policy</a></p>
      ${footerExtra}
    </div>
  </div>
</body></html>`;
}

function itemsTable(order: Order): string {
  const rows = (order.products || [])
    .map(
      (i) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #eee;">
          <strong>${escapeHtml(i.title)}</strong>
          <div style="color:#6b6661;font-size:12px;">
            ${[i.productCode, i.sku, i.color, i.size ? `Size ${i.size}` : ''].filter(Boolean).map(escapeHtml).join(' · ')}
          </div>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #eee;text-align:center;">${i.quantity}</td>
        <td style="padding:10px 0;border-bottom:1px solid #eee;text-align:right;">${inr(i.price * i.quantity)}</td>
      </tr>`
    )
    .join('');
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;">
    <thead><tr style="border-bottom:2px solid #1a1a1a;">
      <th style="text-align:left;padding:6px 0;">Item</th>
      <th style="text-align:center;padding:6px 0;">Qty</th>
      <th style="text-align:right;padding:6px 0;">Amount</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <table style="width:100%;font-size:14px;margin-top:12px;">
    <tr><td>Subtotal</td><td style="text-align:right;">${inr(order.subtotal)}</td></tr>
    ${order.discountAmount ? `<tr><td>Discount${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</td><td style="text-align:right;">-${inr(order.discountAmount)}</td></tr>` : ''}
    <tr><td>Shipping</td><td style="text-align:right;">${inr(order.shipping)}</td></tr>
    <tr><td>GST (5%)</td><td style="text-align:right;">${order.taxes ? inr(order.taxes) : 'Included'}</td></tr>
    <tr style="font-weight:700;"><td style="padding-top:6px;border-top:1px solid #ddd;">Total</td>
      <td style="padding-top:6px;border-top:1px solid #ddd;text-align:right;">${inr(order.total)}</td></tr>
  </table>`;
}

function addressBlock(order: Order): string {
  const a = order.shippingAddress || ({} as Order['shippingAddress']);
  return `<p style="margin:0;font-size:14px;">
    ${escapeHtml(a.name)}<br/>
    ${escapeHtml(a.line1)}${a.line2 ? `, ${escapeHtml(a.line2)}` : ''}<br/>
    ${escapeHtml(a.city)}, ${escapeHtml(a.state)} ${escapeHtml(a.pincode)}<br/>
    Phone: ${escapeHtml(a.phone)}
  </p>`;
}

function customerName(order: Order): string {
  return order.customerName || order.shippingAddress?.name || 'there';
}

const PAYMENT_LABEL: Record<string, string> = {
  verified: 'Paid online (verified)',
  uploaded: 'UPI screenshot uploaded, needs checking',
};

// ── To the shop ───────────────────────────────────────────────

export function adminNewOrderEmail(order: Order): EmailContent {
  return {
    subject: `New order #${order.orderId} · ${inr(order.total)} · ${itemsSummary(order)}`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">New order received</h2>
      <p style="margin:0 0 20px;color:#444;">Order <strong>#${escapeHtml(order.orderId)}</strong> placed on ${formatOrderDate(order.placedAt || order.createdAt)}.</p>
      <table style="width:100%;font-size:14px;margin-bottom:20px;">
        <tr><td style="color:#6b6661;width:130px;">Customer</td><td>${escapeHtml(customerName(order))}</td></tr>
        <tr><td style="color:#6b6661;">Email</td><td>${escapeHtml(order.customerEmail || '—')}</td></tr>
        <tr><td style="color:#6b6661;">Phone</td><td>${escapeHtml(order.customerPhone || order.shippingAddress?.phone || '—')}</td></tr>
        <tr><td style="color:#6b6661;">Payment</td><td>${escapeHtml(PAYMENT_LABEL[order.paymentStatus] || order.paymentStatus)}${order.paymentReference ? ` · Ref ${escapeHtml(order.paymentReference)}` : ''}</td></tr>
      </table>
      ${itemsTable(order)}
      <h3 style="font-size:15px;margin:22px 0 8px;">Ship to</h3>
      ${addressBlock(order)}
      <p style="margin:24px 0 0;font-size:13px;color:#6b6661;">Update the order to Closed in the admin panel once it is delivered.
        Open orders get a daily reminder from day 5. After 10 days the customer is asked whether they'd like to wait or cancel for a refund.</p>
      <p style="margin:16px 0 0;"><a href="${SITE}/admin" style="display:inline-block;padding:10px 24px;background:${COPPER};color:#fff;text-decoration:none;border-radius:6px;">Open admin panel</a></p>
    `),
  };
}

export interface OverdueOrder {
  order: Order;
  ageDays: number;
}

/** What the customer said about a delayed order, for the shop's digest. */
export function customerChoiceNote(order: Order): string {
  if (order.customerChoice === 'wait' && order.customerChoiceAt) {
    return `Customer is happy to wait (said so on ${formatOrderDate(order.customerChoiceAt)})`;
  }
  if (order.notifications?.choiceSentAt) {
    return `Asked on ${formatOrderDate(order.notifications.choiceSentAt)} to wait or cancel, no reply yet`;
  }
  return '';
}

/** Daily high-priority digest of orders still open after 5 days. */
export function adminReminderEmail(overdue: OverdueOrder[]): EmailContent {
  const row = ({ order, ageDays }: OverdueOrder) => {
    const note = customerChoiceNote(order);
    return `<tr>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;"><strong>#${escapeHtml(order.orderId)}</strong><br/>
        <span style="color:#6b6661;font-size:12px;">${formatOrderDate(order.placedAt || order.createdAt)}</span></td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;">${escapeHtml(customerName(order))}<br/>
        <span style="color:#6b6661;font-size:12px;">${escapeHtml(order.customerEmail || '')}</span></td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;">${escapeHtml(itemsSummary(order))}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;">${escapeHtml(order.orderStatus)}${note ? `<br/><span style="color:#6b6661;font-size:12px;">${escapeHtml(note)}</span>` : ''}</td>
      <td style="padding:8px 6px;border-bottom:1px solid #eee;text-align:right;color:${ageDays >= 8 ? '#b42318' : '#b54708'};font-weight:600;">${ageDays} days</td>
    </tr>`;
  };
  return {
    subject: `[Action needed] ${overdue.length} order(s) not closed after 5 days`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;color:#b42318;">Orders waiting to be closed</h2>
      <p style="margin:0 0 16px;color:#444;">These orders were placed more than 5 days ago and are still open. After 10 days the customer gets an apology and can choose to wait or cancel for a full refund. If they cancel, you get a separate email straight away.</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="text-align:left;color:#6b6661;"><th style="padding:6px;">Order</th><th style="padding:6px;">Customer</th><th style="padding:6px;">Items</th><th style="padding:6px;">Status</th><th style="padding:6px;text-align:right;">Open for</th></tr></thead>
        <tbody>${overdue.map(row).join('')}</tbody></table>
      <p style="margin:20px 0 0;"><a href="${SITE}/admin" style="display:inline-block;padding:10px 24px;background:${COPPER};color:#fff;text-decoration:none;border-radius:6px;">Open admin panel</a></p>
    `),
  };
}

/** Sent to the shop the moment a customer cancels a delayed order from the email link. */
export function adminCustomerCancelledEmail(order: Order): EmailContent {
  const refund = order.paymentStatus === 'refund_due';
  return {
    subject: `[Refund due] Customer cancelled delayed order #${order.orderId} · ${inr(order.total)}`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;color:#b42318;">A customer cancelled a delayed order</h2>
      <p style="margin:0 0 16px;color:#444;">${escapeHtml(customerName(order))} (${escapeHtml(order.customerEmail || '—')}) cancelled order <strong>#${escapeHtml(order.orderId)}</strong>, placed on ${formatOrderDate(order.placedAt || order.createdAt)}, from the link in our delay email. The items have been put back into stock.</p>
      ${refund ? `<p style="color:#b42318;font-weight:600;">Please refund ${inr(order.total)}. The customer was told to expect it within ${REFUND_WINDOW}, then mark the payment as refunded in the admin panel.</p>` : ''}
      ${itemsTable(order)}
      <p style="margin:20px 0 0;"><a href="${SITE}/admin" style="display:inline-block;padding:10px 24px;background:${COPPER};color:#fff;text-decoration:none;border-radius:6px;">Open admin panel</a></p>
    `),
  };
}

// ── To the customer ───────────────────────────────────────────

export function customerConfirmationEmail(order: Order): EmailContent {
  return {
    subject: `Order confirmed · #${order.orderId}`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">Thank you for your order, ${escapeHtml(customerName(order))}!</h2>
      <p style="margin:0 0 20px;color:#444;">We've received order <strong>#${escapeHtml(order.orderId)}</strong>${order.paymentStatus === 'uploaded' ? ' and will confirm your payment shortly' : ''}. Here's what you ordered:</p>
      ${itemsTable(order)}
      <h3 style="font-size:15px;margin:22px 0 8px;">Delivering to</h3>
      ${addressBlock(order)}
    `),
  };
}

export function customerDelayEmail(order: Order): EmailContent {
  return {
    subject: `Your order #${order.orderId} is taking longer than expected`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">We're sorry for the delay</h2>
      <p style="color:#444;">Hi ${escapeHtml(customerName(order))},</p>
      <p style="color:#444;">Your order <strong>#${escapeHtml(order.orderId)}</strong>, placed on ${formatOrderDate(order.placedAt || order.createdAt)}, is taking longer than we expected. We apologise for the wait. Our team is on it and will update you as soon as it's on its way.</p>
      ${itemsTable(order)}
      <p style="color:#444;margin-top:20px;">If you have any questions, just reply to this email.</p>
    `),
  };
}

/**
 * WC-Issue-40: the order is on its way. Shows the courier, the tracking
 * number in a box that selects in one tap (email clients don't run copy
 * buttons, so tap or long-press copies it), and a button to the courier's
 * tracking page.
 */
export function customerShippedEmail(order: Order): EmailContent {
  const number = order.trackingNumber || '';
  const courier = order.courierName || 'our courier partner';
  const url = trackingUrlFor(order.courierId, number, order.trackingUrl);
  const direct = linkHasNumber(order.courierId, order.trackingUrl);
  const trackButton = url
    ? `<p style="margin:18px 0 6px;text-align:center;">
        <a href="${escapeHtml(url)}" style="display:inline-block;background:${COPPER};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 26px;border-radius:4px;">Track your parcel</a>
      </p>
      <p style="margin:0;text-align:center;font-size:12px;color:#6b6661;">${
        direct ? 'Opens your parcel on the courier\'s site.' : `On the ${escapeHtml(courier)} page, paste the tracking number above.`
      }</p>`
    : '';
  return {
    subject: `Your order #${order.orderId} has been shipped`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">Your order is on its way!</h2>
      <p style="color:#444;">Hi ${escapeHtml(customerName(order))},</p>
      <p style="color:#444;">Good news: your order <strong>#${escapeHtml(order.orderId)}</strong> has been shipped with <strong>${escapeHtml(courier)}</strong>.</p>
      <div style="margin:22px 0 4px;padding:16px;border:1px dashed ${COPPER};border-radius:6px;background:#fbf8f5;text-align:center;">
        <div style="font-size:12px;letter-spacing:1px;color:#6b6661;text-transform:uppercase;">Tracking number</div>
        <div style="font-family:'SFMono-Regular',Consolas,'Courier New',monospace;font-size:24px;font-weight:700;letter-spacing:1px;margin-top:6px;-webkit-user-select:all;user-select:all;">${escapeHtml(number)}</div>
        <div style="font-size:12px;color:#6b6661;margin-top:6px;">Tap or long-press the number to copy it.</div>
      </div>
      ${trackButton}
      <h3 style="font-size:15px;margin:26px 0 8px;">What's in the parcel</h3>
      ${itemsTable(order)}
      <h3 style="font-size:15px;margin:22px 0 8px;">Delivering to</h3>
      ${addressBlock(order)}
      <p style="color:#444;margin-top:20px;">Delivery times depend on the courier. If you have any questions, just reply to this email.</p>
    `),
  };
}

/** `byCustomer`: the customer cancelled it themselves from the delay email. */
export function customerCancelledEmail(order: Order, { byCustomer = false } = {}): EmailContent {
  const paid = order.paymentStatus === 'verified' || order.paymentStatus === 'uploaded' || order.paymentStatus === 'refund_due';
  const placed = formatOrderDate(order.placedAt || order.createdAt);
  const why = byCustomer
    ? `As you asked, we've cancelled your order <strong>#${escapeHtml(order.orderId)}</strong>, placed on ${placed}. We're truly sorry we couldn't get it to you in time.`
    : `We're very sorry. Due to technical issues we were unable to fulfil your order <strong>#${escapeHtml(order.orderId)}</strong>, placed on ${placed}, and it has been cancelled.`;
  return {
    subject: `Your order #${order.orderId} has been cancelled`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">Your order has been cancelled</h2>
      <p style="color:#444;">Hi ${escapeHtml(customerName(order))},</p>
      <p style="color:#444;">${why}</p>
      ${paid ? `<p style="color:#444;"><strong>Your payment of ${inr(order.total)} will be refunded to your original payment method within ${REFUND_WINDOW}.</strong></p>` : ''}
      ${itemsTable(order)}
      <p style="color:#444;margin-top:20px;">We apologise for the inconvenience. If you have any questions, just reply to this email.</p>
    `),
  };
}

export interface OrderChoiceLinks {
  wait: string;
  cancel: string;
}

/**
 * Sent once an order is still not on its way 10 days after it was placed
 * (WC-Issue-20): an apology, and a choice to wait or cancel for a refund.
 */
export function customerOrderChoiceEmail(order: Order, links: OrderChoiceLinks): EmailContent {
  const paid = order.paymentStatus === 'verified' || order.paymentStatus === 'uploaded';
  const button = (href: string, label: string, primary: boolean) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;margin:6px;padding:12px 22px;border-radius:6px;text-decoration:none;font-weight:600;${
      primary ? `background:${COPPER};color:#ffffff;` : `background:#ffffff;color:${COPPER};border:2px solid ${COPPER};`
    }">${label}</a>`;
  return {
    subject: `An update on your order #${order.orderId}`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">We're truly sorry for the wait</h2>
      <p style="color:#444;">Hi ${escapeHtml(customerName(order))},</p>
      <p style="color:#444;">Your order <strong>#${escapeHtml(order.orderId)}</strong>, placed on ${formatOrderDate(order.placedAt || order.createdAt)}, hasn't reached you yet because of a technical or logistical issue on our side.</p>
      <p style="color:#444;">You're welcome to give us a little more time to sort it out. Or, if you'd rather not wait, you can cancel the order${paid ? ` for a full refund of <strong>${inr(order.total)}</strong>` : ''}. Just choose below.</p>
      <p style="text-align:center;margin:22px 0;">
        ${button(links.wait, 'I&#39;ll wait a little longer', true)}
        ${button(links.cancel, paid ? 'Cancel and refund my order' : 'Cancel my order', false)}
      </p>
      ${itemsTable(order)}
      <p style="color:#444;margin-top:20px;">We value your interest in our products and will do our best to stay connected with you. Thank you.</p>
      <p style="color:#6b6661;font-size:13px;">${paid ? `If you cancel, the refund goes back to your original payment method within ${REFUND_WINDOW}. ` : ''}You can also just reply to this email.</p>
    `),
  };
}

export interface CouponReminder {
  code: string;
  /** "₹100". */
  label: string;
  expiresAt: string;
  daysLeft: number;
  customerName?: string;
}

/** Sent a few days before a scratch card coupon ends, to bring the customer back. */
export function customerCouponExpiryEmail(reminder: CouponReminder): EmailContent {
  const name = reminder.customerName || 'there';
  const days = reminder.daysLeft <= 1 ? 'today' : `in ${reminder.daysLeft} days`;
  return {
    subject: `A gentle reminder: your ${reminder.label} off ends ${days}`,
    html: layout(`
      <h2 style="margin:0 0 6px;font-size:20px;">A small reminder, ${escapeHtml(name)}</h2>
      <p style="color:#444;">The <strong>${escapeHtml(reminder.label)} off</strong> coupon you earned with your last order ends <strong>${days}</strong>, on ${formatOrderDate(reminder.expiresAt)}. If there's something you've been considering, we thought you'd like to know it's still there for you. No pressure at all.</p>
      <div style="margin:22px 0;padding:18px;border:2px dashed ${COPPER};border-radius:8px;text-align:center;">
        <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#6b6661;">Your coupon code</div>
        <div style="font-family:Menlo,Consolas,monospace;font-size:22px;font-weight:700;letter-spacing:3px;color:${COPPER};margin-top:6px;">${escapeHtml(reminder.code)}</div>
      </div>
      <p style="text-align:center;margin:0 0 22px;">
        <a href="${SITE}/new-arrivals" style="display:inline-block;background:${COPPER};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:4px;font-weight:600;">Browse new arrivals</a>
      </p>
      <p style="color:#6b6661;font-size:13px;">Enter the code at checkout. It works once, on one order.</p>
    `),
  };
}
