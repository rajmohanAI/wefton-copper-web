'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, CheckCircle } from 'lucide-react';
import { emailSchema, type EmailFormData } from '@/lib/schemas';
import { subscribeNewsletter } from '@/services/newsletterService';
import { writePromptMemory } from '@/lib/signupPrompt';

/** `id` keeps element ids unique when the form appears twice on a page (MRD-01). */
export default function NewsletterForm({ id = 'newsletter', onPage = false }: { id?: string; onPage?: boolean } = {}) {
  const [submitStatus, setSubmitStatus] = useState<
    'idle' | 'loading' | 'success' | 'duplicate'
  >('idle');
  const [statusMessage, setStatusMessage] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EmailFormData>({
    resolver: zodResolver(emailSchema),
  });

  const onSubmit = async (data: EmailFormData) => {
    setSubmitStatus('loading');
    setStatusMessage('');

    try {
      const result = await subscribeNewsletter(data.email);

      // Joined (or already a member): the sign-up prompt never needs to show again.
      writePromptMemory({ joined: true });
      if (result.success) {
        setSubmitStatus('success');
        setStatusMessage(result.message);
        reset();
      } else {
        // Duplicate email case
        setSubmitStatus('duplicate');
        setStatusMessage(result.message);
      }
    } catch {
      setSubmitStatus('idle');
      setStatusMessage('Something went wrong. Please try again.');
    }
  };

  // Success state
  if (submitStatus === 'success') {
    return (
      <div className="flex items-center gap-2 py-2">
        <CheckCircle size={16} className="text-emerald-400 shrink-0" />
        <p className="text-xs text-emerald-400">{statusMessage}</p>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 w-full md:w-auto"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
    >
      <div className="flex gap-2 w-full">
        <div className="relative flex-1 md:w-64">
          <input
            type="email"
            {...register('email')}
            placeholder="Your email address"
            disabled={submitStatus === 'loading'}
            className={`w-full h-10 ${onPage ? 'bg-[var(--bg-card)] border border-[var(--border-subtle)]' : 'bg-white/5 border border-white/10'} rounded pl-4 pr-4 text-sm text-[var(--text-light)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--copper-main)] transition-colors disabled:opacity-50`}
            aria-label="Email address"
            aria-describedby={`${id}-error`}
          />
        </div>
        <button
          type="submit"
          disabled={submitStatus === 'loading'}
          className="h-10 px-5 bg-[var(--copper-main)] text-white text-xs tracking-widest uppercase rounded hover:bg-[var(--copper-light)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {submitStatus === 'loading' ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              <span>Joining</span>
            </>
          ) : (
            'Join'
          )}
        </button>
      </div>

      {/* Validation error */}
      {errors.email && (
        <p id={`${id}-error`} className="text-xs text-red-400" role="alert">
          {errors.email.message}
        </p>
      )}

      {/* Duplicate email message */}
      {submitStatus === 'duplicate' && statusMessage && (
        <p className="text-xs text-amber-400" role="alert">
          {statusMessage}
        </p>
      )}

      {/* Generic error message */}
      {submitStatus === 'idle' && statusMessage && (
        <p className="text-xs text-red-400" role="alert">
          {statusMessage}
        </p>
      )}
    </form>
  );
}
