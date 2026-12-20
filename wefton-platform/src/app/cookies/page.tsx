import type { Metadata } from 'next';
import { withCanonical } from '@/lib/seo';
import CookieChoiceButton from '@/components/analytics/CookieChoiceButton';

export const metadata: Metadata = withCanonical('/cookies', {
  title: 'Cookie Policy',
  description: 'Wefton Copper cookie policy — how we use cookies to improve your shopping experience.',
});

export default function CookiePolicyPage() {
  return (
    <div className="min-h-screen pt-[var(--page-offset)] bg-[var(--bg-dark)]">
      <div className="max-w-4xl mx-auto px-4 md:px-8 py-16">
        <h1 className="text-4xl font-light text-[var(--copper-light)] mb-4">Cookie Policy</h1>
        <p className="text-xs text-[var(--text-faint)] mb-12">Last updated: 26 November 2026</p>

        <div className="space-y-8 text-sm text-[var(--text-muted)] leading-relaxed">
          <section>
            <h2 className="text-lg font-medium text-[var(--text-light)] mb-3">What Are Cookies</h2>
            <p>Cookies are small text files stored on your device when you visit our website. They help us provide a better shopping experience by remembering your preferences and understanding how you use our site.</p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-light)] mb-3">Cookies We Use</h2>
            <ul className="list-disc list-inside space-y-2">
              <li><strong>Essential Cookies:</strong> Required for the site to function — authentication, cart, and checkout.</li>
              <li><strong>Preference Cookies:</strong> Remember your theme choice (dark/light) and language settings.</li>
              <li><strong>Analytics Cookies:</strong> Google Analytics 4 — helps us understand how the site is used and where it can be better. Only loaded if you allow &ldquo;Analytics&rdquo;. With your OK we also note which link brought you to us (for example an Instagram post) on your sign-up or order.</li>
              <li><strong>Session Recording Cookies:</strong> Microsoft Clarity — anonymous heatmaps and page recordings. Only loaded if you allow &ldquo;Session recordings&rdquo;.</li>
              <li><strong>Marketing Cookies:</strong> Currently not used. We do not serve targeted ads.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-light)] mb-3">Managing Cookies</h2>
            <p>When you first visit, we ask which optional cookies we may use: you can allow all, reject all, or choose each purpose under Preferences. Rejecting is as easy as allowing, and you can change your answer here at any time. You can also control cookies through your browser settings. Disabling essential cookies may affect site functionality (e.g., cart won&apos;t persist).</p>
            <CookieChoiceButton />
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-light)] mb-3">Third-Party Cookies</h2>
            <ul className="list-disc list-inside space-y-2">
              <li><strong>Firebase Authentication:</strong> Session management cookies for secure login.</li>
              <li><strong>Google Analytics:</strong> Traffic analysis (only with consent).</li>
              <li><strong>Microsoft Clarity:</strong> Anonymous heatmaps and page recordings that show where the site is confusing (only with consent).</li>
              <li><strong>Razorpay:</strong> Secure payment and fraud prevention during checkout.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-light)] mb-3">Contact</h2>
            <p>For questions about our cookie practices, email us at <a href="mailto:sales@weftoncopper.com" className="text-[var(--copper-light)] hover:underline">sales@weftoncopper.com</a>.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
