// ============================================================
// Wefton Copper — Courier services and their tracking pages (WC-Issue-40)
// Pure helpers shared by the admin "Mark as shipped" form, the API and the
// shipped email. Where a courier's site takes the number in the link, the
// customer lands straight on their parcel; otherwise they land on the
// courier's tracking page and paste the number from the email.
// ============================================================

export interface Courier {
  id: string;
  name: string;
  /** Tracking page; {n} is replaced with the URL-encoded tracking number. */
  trackUrl: string;
}

// Raja's standard couriers, in this order (2026-12-02).
export const COURIERS: Courier[] = [
  { id: 'professional', name: 'The Professional Couriers', trackUrl: 'https://www.tpcindia.com/' },
  { id: 'st-courier', name: 'ST Courier', trackUrl: 'https://stcourier.com/track/shipment' },
  { id: 'shadowfax', name: 'Shadowfax', trackUrl: 'https://tracker.shadowfax.in/' },
  { id: 'delhivery', name: 'Delhivery', trackUrl: 'https://www.delhivery.com/track/package/{n}' },
  { id: 'dtdc', name: 'DTDC', trackUrl: 'https://www.dtdc.in/tracking.asp' },
  { id: 'shiprocket', name: 'Shiprocket', trackUrl: 'https://shiprocket.co/tracking/{n}' },
  { id: 'india-post', name: 'India Post (Speed Post)', trackUrl: 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx' },
];

/** "Other": the admin types the courier's name and, ideally, its tracking link. */
export const OTHER_COURIER = 'other';

export function findCourier(id: string | undefined): Courier | undefined {
  return COURIERS.find((c) => c.id === id);
}

/** Only plain http(s) links are allowed into the email. */
export function cleanTrackingUrl(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The tracking link for this courier and number; null when there is none to give. */
export function trackingUrlFor(courierId: string | undefined, trackingNumber: string, customUrl?: string | null): string | null {
  const custom = cleanTrackingUrl(customUrl);
  if (custom) return custom;
  const courier = findCourier(courierId);
  if (!courier) return null;
  return courier.trackUrl.replace('{n}', encodeURIComponent(trackingNumber.trim()));
}

/** True when the link already opens this parcel (no need to paste the number). */
export function linkHasNumber(courierId: string | undefined, customUrl?: string | null): boolean {
  if (cleanTrackingUrl(customUrl)) return false;
  return !!findCourier(courierId)?.trackUrl.includes('{n}');
}

/** Tracking numbers are letters, digits and a few separators, up to 40 characters. */
export function cleanTrackingNumber(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, '') : '';
  return /^[A-Za-z0-9\-_/.]{4,40}$/.test(s) ? s : null;
}
