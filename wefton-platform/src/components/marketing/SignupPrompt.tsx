'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import NewsletterForm from '@/components/layout/NewsletterForm';
import { useConsent } from '@/hooks/useConsent';
import { WELCOME_DISCOUNT_FLAT, WELCOME_VALID_DAYS } from '@/lib/coupons';
import { PROMPT_DELAY_SECONDS, readPromptMemory, shouldShowPrompt, writePromptMemory } from '@/lib/signupPrompt';

/**
 * A gentle, once-a-month invitation to "Join our family" with a first-order
 * gift (MRD-01). It waits for the cookie answer, appears after a short
 * while, never covers checkout, and closes with one tap or Escape.
 */
export default function SignupPrompt() {
  const consent = useConsent();
  const pathname = usePathname() || '';
  const [open, setOpen] = useState(false);
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const consentAnswered = consent !== undefined && consent !== null;

  useEffect(() => {
    if (!consentAnswered) return;
    const timer = window.setTimeout(() => {
      if (shouldShowPrompt({ pathname: pathRef.current, consentAnswered: true, memory: readPromptMemory() })) {
        writePromptMemory({ seenAt: new Date().toISOString() });
        setOpen(true);
      }
    }, PROMPT_DELAY_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [consentAnswered]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || !shouldShowPrompt({ pathname, consentAnswered, memory: {} })) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="signup-prompt-title"
      className="fixed z-40 bottom-20 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-auto sm:max-w-sm rounded-xl border border-[var(--glass-border)] bg-[var(--bg-darker)] p-4 shadow-2xl"
    >
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Close"
        className="absolute top-2 right-2 h-8 w-8 inline-flex items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-light)]"
      >
        <X size={16} />
      </button>
      <h2 id="signup-prompt-title" className="pr-8 text-base font-medium text-[var(--text-light)]">
        Join our family
      </h2>
      <p className="mt-1 text-sm text-[var(--text-muted)] leading-relaxed">
        Get ₹{WELCOME_DISCOUNT_FLAT} off your first order, and one email a month with new arrivals and stories. You can
        leave anytime.
      </p>
      <div className="mt-3">
        <NewsletterForm id="prompt-newsletter" onPage />
      </div>
      <p className="mt-2 text-[11px] text-[var(--text-faint)]">
        Your code comes by email. For new members who haven&apos;t ordered yet; works once, within {WELCOME_VALID_DAYS} days.
      </p>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="mt-2 text-xs text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-light)]"
      >
        No thanks
      </button>
    </div>
  );
}
