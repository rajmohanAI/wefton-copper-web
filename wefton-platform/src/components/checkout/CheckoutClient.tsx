'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { lookupPincode } from '@/lib/pincode';
import {
  MapPin,
  CreditCard,
  CheckCircle,
  Check,
  Upload,
  AlertCircle,
  ShieldCheck,
  Smartphone,
  Landmark,
} from 'lucide-react';
import { useCartStore } from '@/store/cartStore';
import { useAuth } from '@/hooks/useAuth';
import { getFirebaseDb } from '@/lib/firebase';
import { checkoutAddressSchema, fileUploadSchema, type CheckoutAddressFormData } from '@/lib/schemas';
import AvailableCoupons from '@/components/checkout/AvailableCoupons';
import ScratchCard from '@/components/checkout/ScratchCard';
import { createOrder, uploadPaymentScreenshot, notifyOrderPlaced } from '@/services/orderService';
import { formatPrice } from '@/lib/utils';
import { trackPurchase } from '@/lib/analytics';
import {
  displayConfigFor,
  loadRazorpayCheckout,
  openRazorpayCheckout,
  type PaymentMethodChoice,
} from '@/lib/razorpay/checkout';
import {
  isOnlinePaymentEnabled,
  isMockPaymentEnabled,
  submitMockPayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
} from '@/services/onlinePaymentService';
import { BRAND } from '@/config/brand';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import type { Address } from '@/types';
import { PRICES_INCLUDE_GST } from '@/config/brand';

type Step = 'address' | 'payment' | 'confirmation';

const PAYMENT_METHODS: {
  id: PaymentMethodChoice;
  label: string;
  hint: string;
  icon: typeof CreditCard;
}[] = [
  { id: 'upi', label: 'UPI', hint: 'Google Pay, PhonePe, Paytm or any UPI app', icon: Smartphone },
  { id: 'card', label: 'Credit / Debit card', hint: 'Visa, Mastercard, RuPay', icon: CreditCard },
  { id: 'netbanking', label: 'Netbanking', hint: 'All major Indian banks', icon: Landmark },
];

const STEPS = [
  { id: 'address' as const, label: 'Address', icon: MapPin },
  { id: 'payment' as const, label: 'Payment', icon: CreditCard },
  { id: 'confirmation' as const, label: 'Confirmed', icon: CheckCircle },
];

export default function CheckoutClient() {
  const router = useRouter();
  const {
    items,
    getSubtotal,
    getShipping,
    getTax,
    getTotal,
    getDiscountAmount,
    discount,
    discountFlat,
    couponCode,
    couponError,
    revalidateCoupon,
    clearCart,
    memberCode,
    memberFlat,
    memberError,
    getMemberDiscount,
  } = useCartStore();
  const { user } = useAuth();
  const [step, setStep] = useState<Step>('address');
  const [confirmedAddress, setConfirmedAddress] = useState<Address | null>(null);
  const [orderId, setOrderId] = useState('');
  const [error, setError] = useState('');
  const [saveAddress, setSaveAddress] = useState(false);

  // The coupon may have been applied a while ago: check it still works.
  useEffect(() => {
    revalidateCoupon().catch(() => {
      /* offline: the payment server re-checks it anyway */
    });
  }, [revalidateCoupon]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);
  const [tosAccepted, setTosAccepted] = useState(false);

  // Step 2: QR Payment state
  const [orderCreating, setOrderCreating] = useState(false);
  const [orderCreated, setOrderCreated] = useState(false);
  const [orderTotal, setOrderTotal] = useState(0);
  const [confirmedItems, setConfirmedItems] = useState<typeof items>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const orderCreationRef = useRef(false);

  // Online payment through the IDFC FIRST Bank gateway (Razorpay Standard
  // Checkout). When the server has keys it replaces the static UPI QR; the
  // QR flow is only shown where no keys are configured.
  const [onlineStatus, setOnlineStatus] = useState<'checking' | 'enabled' | 'disabled'>('checking');
  const onlineEnabled = onlineStatus === 'enabled';
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodChoice>('upi');
  const [payingOnline, setPayingOnline] = useState(false);
  const [paidOnline, setPaidOnline] = useState(false);
  const [onlineError, setOnlineError] = useState('');
  // Dev testing only: the server turns this on, and only for admins.
  const [mockEnabled, setMockEnabled] = useState(false);
  const [mockPaying, setMockPaying] = useState(false);
  const [mockError, setMockError] = useState('');
  const showMockPayment = mockEnabled && user?.role === 'admin';

  useEffect(() => {
    let cancelled = false;
    isMockPaymentEnabled().then((enabled) => {
      if (!cancelled) setMockEnabled(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    isOnlinePaymentEnabled().then((enabled) => {
      if (cancelled) return;
      setOnlineStatus(enabled ? 'enabled' : 'disabled');
      if (enabled) void loadRazorpayCheckout();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Saved addresses from user profile
  const savedAddresses: Address[] = user?.addresses ?? [];

  const form = useForm<CheckoutAddressFormData>({
    resolver: zodResolver(checkoutAddressSchema),
    defaultValues: {
      name: '',
      phone: '',
      email: user?.email || '',
      line1: '',
      line2: '',
      city: '',
      state: '',
      pincode: '',
      country: 'India',
    },
  });

  // Sign-in can finish after the form is set up: fill in the account's email
  // then, unless the shopper has already typed one.
  useEffect(() => {
    if (user?.email && !form.getValues('email')) form.setValue('email', user.email);
  }, [user?.email, form]);

  // Redirect if cart is empty (except on confirmation step)
  useEffect(() => {
    if (items.length === 0 && step !== 'confirmation') {
      router.push('/');
    }
  }, [items.length, step, router]);

  // Ensure cart is cleared when reaching confirmation step (safety net)
  useEffect(() => {
    if (step === 'confirmation' && items.length > 0) {
      clearCart();
    }
  }, [step, items.length, clearCart]);

  // Create order when reaching Step 2 (QR Payment)
  const handleCreateOrder = async () => {
    if (orderCreationRef.current || orderCreated || !confirmedAddress) return;
    orderCreationRef.current = true;
    setOrderCreating(true);
    setError('');
    try {
      const order = await createOrder(
        user?.uid || 'guest',
        items,
        confirmedAddress,
        discount,
        couponCode,
        confirmedAddress.email || user?.email || '',
        discountFlat,
        memberCode ? { code: memberCode, flat: memberFlat } : null
      );
      setOrderId(order.orderId);
      setOrderTotal(order.total);
      setOrderCreated(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to create order');
      orderCreationRef.current = false;
    } finally {
      setOrderCreating(false);
    }
  };

  useEffect(() => {
    if (step === 'payment' && !orderCreated && confirmedAddress) {
      handleCreateOrder();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, orderCreated, confirmedAddress]);

  if (items.length === 0 && step !== 'confirmation') {
    return null;
  }

  // Validate file upload (client-side)
  const validateFile = (file: File): string | null => {
    const result = fileUploadSchema.safeParse({ type: file.type, size: file.size });
    if (!result.success) {
      return 'Please upload a JPEG, PNG, or WebP image under 10 MB';
    }
    return null;
  };

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFileError('');
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validationError = validateFile(file);
    if (validationError) {
      setFileError(validationError);
      setSelectedFile(null);
      // Reset the input
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setSelectedFile(file);
  };

  // Record the purchase and advance to Step 3
  const completeCheckout = () => {
    setConfirmedItems([...items]);

    // GA4: Track purchase event after successful checkout
    trackPurchase({
      transaction_id: orderId,
      value: orderTotal,
      shipping: getShipping(),
      items: items.map((item) => ({
        item_id: item.productId,
        item_name: item.title,
        price: item.price,
        quantity: item.quantity,
      })),
    });

    clearCart();
    setStep('confirmation');
  };

  // Pay online: the server creates the Razorpay order, Checkout collects the
  // payment, and the server verifies the signature before we confirm.
  const handlePayOnline = async () => {
    if (!orderId || payingOnline) return;
    setPayingOnline(true);
    setOnlineError('');
    try {
      const loaded = await loadRazorpayCheckout();
      if (!loaded) throw new Error('Could not load the payment window. Check your connection and try again.');
      const rzpOrder = await createRazorpayOrder(orderId);

      openRazorpayCheckout(
        {
          key: rzpOrder.keyId,
          amount: rzpOrder.amount,
          currency: rzpOrder.currency,
          name: BRAND.name,
          description: `Order ${orderId}`,
          image: '/favicon.png',
          order_id: rzpOrder.razorpayOrderId,
          prefill: {
            name: confirmedAddress?.name || user?.name || '',
            email: confirmedAddress?.email || user?.email || '',
            contact: confirmedAddress?.phone || user?.phone || '',
          },
          notes: { orderId },
          theme: { color: '#b85e26' },
          config: displayConfigFor(paymentMethod),
          handler: async (response) => {
            setPayingOnline(true);
            try {
              await verifyRazorpayPayment(orderId, response);
              setPaidOnline(true);
              completeCheckout();
            } catch (e: unknown) {
              setOnlineError(
                `${e instanceof Error ? e.message : 'We could not confirm your payment.'} ` +
                  `If money was debited, contact us with payment ID ${response.razorpay_payment_id}.`
              );
            } finally {
              setPayingOnline(false);
            }
          },
          modal: { ondismiss: () => setPayingOnline(false) },
        },
        (failure) => {
          setOnlineError(failure.error?.description || 'Payment failed. Please try again.');
          setPayingOnline(false);
        }
      );
    } catch (e: unknown) {
      setOnlineError(e instanceof Error ? e.message : 'Could not start online payment');
      setPayingOnline(false);
    }
  };

  // Dev testing: mark the order paid without a real payment.
  const handleMockPayment = async () => {
    if (!orderId || mockPaying) return;
    setMockPaying(true);
    setMockError('');
    try {
      await submitMockPayment(orderId);
      setPaidOnline(true);
      completeCheckout();
    } catch (e: unknown) {
      setMockError(e instanceof Error ? e.message : 'Mock payment failed');
    } finally {
      setMockPaying(false);
    }
  };

  // Handle screenshot upload and advance to Step 3
  const handleUploadScreenshot = async () => {
    if (!selectedFile || !paymentReference.trim() || !orderId || !user?.uid) return;
    setUploading(true);
    setError('');
    try {
      await uploadPaymentScreenshot(orderId, user.uid, selectedFile, paymentReference.trim());
      void notifyOrderPlaced(orderId);
      completeCheckout();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  // Handle selecting a saved address — pre-fill the form
  const handleSelectSavedAddress = (address: Address) => {
    setSelectedAddressId(address.addressId);
    form.reset({
      name: address.name,
      phone: address.phone,
      // Addresses saved before the email field have none: use the account's.
      email: address.email || user?.email || '',
      line1: address.line1,
      line2: address.line2 || '',
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      country: address.country || 'India',
    });
  };

  // Handle address form submission with Zod validation
  const handleAddressSubmit = form.handleSubmit(async (data) => {
    // Prevent submission if Terms of Service not accepted
    if (!tosAccepted) {
      setError('Please accept the Terms of Service and Refund Policy to continue.');
      return;
    }

    const newAddress: Address = {
      addressId: selectedAddressId || crypto.randomUUID(),
      name: data.name,
      phone: data.phone,
      email: data.email.trim(),
      line1: data.line1,
      line2: data.line2,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      country: data.country ?? 'India',
    };

    // Save address to Firestore if checkbox is checked and it's a new address
    if (saveAddress && !selectedAddressId && user?.uid) {
      setSavingAddress(true);
      try {
        const db = getFirebaseDb();
        if (db) {
          const userRef = doc(db, 'users', user.uid);
          await updateDoc(userRef, {
            addresses: arrayUnion(newAddress),
          });
        }
      } catch (err) {
        console.error('[Wefton Checkout] Failed to save address:', err);
        // Non-blocking — continue to payment even if save fails
      } finally {
        setSavingAddress(false);
      }
    }

    setConfirmedAddress(newAddress);
    setStep('payment');
  });

  // Navigate back from payment to address — preserves form data
  const handleBackToAddress = () => {
    setStep('address');
  };

  const currentStepIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="min-h-screen pt-[var(--nav-height)] bg-[var(--bg-dark)]">
      <div className="w-full px-6 md:px-10 lg:px-16 py-12">
        <div className="w-full">
        {/* Step Indicator */}
        <div className="flex items-center justify-center gap-4 mb-12">
          {STEPS.map((s, i) => (
            <div key={s.id} className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium transition-colors ${
                    step === s.id
                      ? 'bg-[var(--copper-main)] text-white'
                      : currentStepIndex > i
                      ? 'bg-emerald-500 text-white'
                      : 'bg-white/10 text-[var(--text-muted)]'
                  }`}
                >
                  {currentStepIndex > i ? <CheckCircle size={14} /> : i + 1}
                </div>
                <span
                  className={`text-xs tracking-wider uppercase hidden sm:block ${
                    step === s.id
                      ? 'text-[var(--copper-light)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div
                  className={`w-12 h-px ${
                    currentStepIndex > i ? 'bg-emerald-500' : 'bg-white/10'
                  }`}
                />
              )}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2">
            {/* Step 1: Delivery Address */}
            {step === 'address' && (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                {/* Saved Addresses */}
                {savedAddresses.length > 0 && (
                  <div className="glass-card p-6">
                    <h3 className="text-sm font-medium tracking-wider uppercase text-[var(--text-light)] mb-4">
                      Saved Addresses
                    </h3>
                    <div role="radiogroup" aria-label="Saved addresses" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {savedAddresses.map((addr) => (
                        <button
                          key={addr.addressId}
                          type="button"
                          role="radio"
                          aria-checked={selectedAddressId === addr.addressId}
                          onClick={() => handleSelectSavedAddress(addr)}
                          className={`text-left p-4 rounded-lg border transition-all duration-200 ${
                            selectedAddressId === addr.addressId
                              ? 'border-[var(--copper-main)] ring-1 ring-[var(--copper-main)] bg-[var(--copper-main)]/10'
                              : 'border-[var(--text-muted)]/30 bg-[var(--bg-card)] hover:border-[var(--copper-main)]/60'
                          }`}
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-[var(--text-light)] truncate">
                                {addr.name}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] mt-1">
                                {addr.phone}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">
                                {addr.line1}
                                {addr.line2 ? `, ${addr.line2}` : ''}, {addr.city},{' '}
                                {addr.state} — {addr.pincode}
                              </p>
                              {selectedAddressId === addr.addressId && (
                                <p className="text-xs font-medium text-[var(--copper-light)] mt-2">
                                  Delivering to this address
                                </p>
                              )}
                            </div>
                            {selectedAddressId === addr.addressId ? (
                              <div className="w-5 h-5 rounded-full bg-[var(--copper-main)] flex items-center justify-center flex-shrink-0 ml-2">
                                <Check size={12} className="text-white" />
                              </div>
                            ) : (
                              <div className="w-5 h-5 rounded-full border-2 border-[var(--text-muted)] flex-shrink-0 ml-2" />
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Address Form */}
                <div className="glass-card p-8">
                  <h2 className="text-lg font-light text-[var(--text-light)] mb-6 flex items-center gap-2">
                    <MapPin size={18} className="text-[var(--copper-light)]" />
                    {savedAddresses.length > 0
                      ? 'Edit or Enter New Address'
                      : 'Delivery Address'}
                  </h2>

                  <form onSubmit={handleAddressSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Input
                        label="Full Name"
                        placeholder="Enter your full name"
                        {...form.register('name')}
                        error={form.formState.errors.name?.message}
                      />
                      <Input
                        label="Phone Number"
                        type="tel"
                        placeholder="10-digit mobile number"
                        {...form.register('phone')}
                        error={form.formState.errors.phone?.message}
                      />
                    </div>
                    <Input
                      label="Email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      placeholder="For your order confirmation and updates"
                      {...form.register('email')}
                      error={form.formState.errors.email?.message}
                    />
                    <Input
                      label="Address Line 1"
                      placeholder="House no., Street, Area"
                      {...form.register('line1')}
                      error={form.formState.errors.line1?.message}
                    />
                    <Input
                      label="Address Line 2 (Optional)"
                      placeholder="Landmark, Apartment name"
                      {...form.register('line2')}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <Input
                        label="PIN Code"
                        placeholder="6-digit PIN"
                        {...form.register('pincode', {
                          onChange: async (e) => {
                            const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                            form.setValue('pincode', val);
                            if (val.length === 6) {
                              const result = await lookupPincode(val);
                              if (result) {
                                form.setValue('city', result.city);
                                form.setValue('state', result.state);
                                form.clearErrors('city');
                                form.clearErrors('state');
                                form.clearErrors('pincode');
                              } else {
                                form.setError('pincode', {
                                  message: 'Invalid PIN code. We currently deliver only within India. Please enter a valid Indian PIN code.',
                                });
                                form.setValue('city', '');
                                form.setValue('state', '');
                              }
                            }
                          },
                        })}
                        error={form.formState.errors.pincode?.message}
                        maxLength={6}
                      />
                      <Input
                        label="City"
                        placeholder="Auto-filled from PIN"
                        {...form.register('city')}
                        error={form.formState.errors.city?.message}
                        readOnly
                        className="bg-[var(--bg-card)] cursor-not-allowed"
                      />
                      <Input
                        label="State"
                        placeholder="Auto-filled from PIN"
                        {...form.register('state')}
                        error={form.formState.errors.state?.message}
                        readOnly
                        className="bg-[var(--bg-card)] cursor-not-allowed"
                      />
                    </div>
                    <Input
                      label="Country"
                      {...form.register('country')}
                      disabled
                    />

                    {/* Save Address Checkbox — only show for new addresses */}
                    {!selectedAddressId && (
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <div className="relative">
                          <input
                            type="checkbox"
                            checked={saveAddress}
                            onChange={(e) => setSaveAddress(e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-5 h-5 rounded border-2 border-[var(--text-muted)] bg-[var(--bg-card)] peer-checked:bg-[var(--copper-main)] peer-checked:border-[var(--copper-main)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--copper-main)]/50 transition-all flex items-center justify-center">
                            {saveAddress && (
                              <Check size={12} className="text-white" />
                            )}
                          </div>
                        </div>
                        <span className="text-sm text-[var(--text-muted)] group-hover:text-[var(--text-light)] transition-colors">
                          Save this address for future orders
                        </span>
                      </label>
                    )}

                    {/* Terms of Service Acknowledgment */}
                    <label className="flex items-start gap-3 cursor-pointer group">
                      <div className="relative mt-0.5">
                        <input
                          type="checkbox"
                          checked={tosAccepted}
                          onChange={(e) => setTosAccepted(e.target.checked)}
                          className="sr-only peer"
                          aria-required="true"
                        />
                        <div className="w-5 h-5 rounded border-2 border-[var(--text-muted)] bg-[var(--bg-card)] peer-checked:bg-[var(--copper-main)] peer-checked:border-[var(--copper-main)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--copper-main)]/50 transition-all flex items-center justify-center">
                          {tosAccepted && (
                            <Check size={12} className="text-white" />
                          )}
                        </div>
                      </div>
                      <span className="text-sm text-[var(--text-muted)] group-hover:text-[var(--text-light)] transition-colors">
                        I agree to the{' '}
                        <Link href="/terms" target="_blank" className="text-[var(--copper-light)] hover:underline">
                          Terms of Service
                        </Link>{' '}
                        and{' '}
                        <Link href="/refund-policy" target="_blank" className="text-[var(--copper-light)] hover:underline">
                          Refund Policy
                        </Link>
                      </span>
                    </label>

                    <Button
                      type="submit"
                      variant="copper"
                      size="lg"
                      fullWidth
                      className="mt-4"
                      loading={savingAddress}
                      disabled={!tosAccepted}
                    >
                      Continue to Payment
                    </Button>
                  </form>
                </div>
              </motion.div>
            )}

            {/* Step 2: Payment */}
            {step === 'payment' && (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                {/* Address Summary */}
                <div className="glass-card p-6">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-medium text-[var(--text-light)] flex items-center gap-2">
                      <MapPin size={14} className="text-[var(--copper-light)]" />
                      Delivering to
                    </h3>
                    <button
                      onClick={handleBackToAddress}
                      className="text-xs text-[var(--copper-light)] hover:underline"
                    >
                      Change
                    </button>
                  </div>
                  {confirmedAddress && (
                    <p className="text-sm text-[var(--text-muted)]">
                      {confirmedAddress.name} · {confirmedAddress.phone}
                      <br />
                      {confirmedAddress.line1}
                      {confirmedAddress.line2
                        ? `, ${confirmedAddress.line2}`
                        : ''}
                      , {confirmedAddress.city}, {confirmedAddress.state} —{' '}
                      {confirmedAddress.pincode}
                    </p>
                  )}
                </div>

                {/* Payment */}
                <div className="glass-card p-8">
                  <h2 className="text-lg font-light text-[var(--text-light)] mb-2 flex items-center gap-2">
                    <CreditCard size={18} className="text-[var(--copper-light)]" />
                    {onlineStatus === 'disabled' ? 'UPI Payment' : 'Payment'}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mb-6">
                    {onlineStatus === 'disabled'
                      ? 'Scan the QR code below to complete your payment via UPI'
                      : 'Choose how you would like to pay'}
                  </p>

                  {orderCreated && showMockPayment && (
                    <div className="mb-6 p-4 rounded-lg border border-dashed border-amber-500/60 bg-amber-500/10">
                      <p className="text-xs font-medium text-amber-500 uppercase tracking-wider mb-1">Dev testing only</p>
                      <p className="text-xs text-[var(--text-muted)] mb-3">
                        Marks this order paid without taking any money. Shown only to admins on the dev site.
                      </p>
                      <Button variant="copper" size="sm" onClick={handleMockPayment} loading={mockPaying} disabled={mockPaying}>
                        Submit Payment
                      </Button>
                      {mockError && <p className="text-xs text-red-500 mt-2">{mockError}</p>}
                    </div>
                  )}

                  {orderCreating || (orderCreated && onlineStatus === 'checking') ? (
                    <div className="flex flex-col items-center gap-4 py-8">
                      <span className="h-8 w-8 rounded-full border-2 border-[var(--copper-light)] border-t-transparent animate-spin" />
                      <p className="text-sm text-[var(--text-muted)]">
                        {orderCreating ? 'Creating your order…' : 'Loading payment options…'}
                      </p>
                    </div>
                  ) : orderCreated && onlineEnabled ? (
                    <div className="space-y-5">
                      <div role="radiogroup" aria-label="Payment method" className="space-y-3">
                        {PAYMENT_METHODS.map(({ id, label, hint, icon: Icon }) => {
                          const selected = paymentMethod === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setPaymentMethod(id)}
                              disabled={payingOnline}
                              className={`w-full flex items-center gap-4 p-4 rounded-lg border text-left transition-colors ${
                                selected
                                  ? 'border-[var(--copper-main)] ring-1 ring-[var(--copper-main)] bg-[var(--copper-main)]/10'
                                  : 'border-[var(--text-muted)]/30 bg-[var(--bg-card)] hover:border-[var(--copper-main)]/60'
                              }`}
                            >
                              <span
                                className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${
                                  selected ? 'border-[var(--copper-light)]' : 'border-[var(--text-muted)]'
                                }`}
                              >
                                {selected && <span className="h-2 w-2 rounded-full bg-[var(--copper-light)]" />}
                              </span>
                              <Icon size={20} className="shrink-0 text-[var(--copper-light)]" />
                              <span className="min-w-0">
                                <span className="block text-sm font-medium text-[var(--text-light)]">{label}</span>
                                <span className="block text-xs text-[var(--text-muted)]">{hint}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <Button
                        variant="copper"
                        size="lg"
                        fullWidth
                        onClick={handlePayOnline}
                        loading={payingOnline}
                        disabled={payingOnline}
                      >
                        Pay {formatPrice(orderTotal)}
                      </Button>

                      {onlineError && (
                        <div className="p-3 rounded bg-red-500/10 border border-red-500/20 text-xs text-red-400 flex items-center gap-2 text-left">
                          <AlertCircle size={14} className="shrink-0" />
                          {onlineError}
                        </div>
                      )}

                      <p className="text-[11px] text-[var(--text-muted)] flex items-center justify-center gap-1.5 text-center">
                        <ShieldCheck size={13} className="shrink-0 text-[var(--copper-light)]" />
                        Secured by IDFC FIRST Bank payment gateway · Order {orderId}
                      </p>
                    </div>
                  ) : orderCreated ? (
                    <div className="flex flex-col items-center gap-6">
                      {/* QR Code Image */}
                      <div className="w-52 h-52 bg-white rounded-xl flex items-center justify-center overflow-hidden p-2">
                        <Image
                          src={process.env.NEXT_PUBLIC_UPI_QR_IMAGE_URL || '/payment-qr.png'}
                          alt="UPI QR Code for payment"
                          width={192}
                          height={192}
                          className="object-contain"
                          unoptimized
                        />
                      </div>

                      {/* UPI ID */}
                      {process.env.NEXT_PUBLIC_UPI_ID && (
                        <div className="text-center">
                          <p className="text-xs text-[var(--text-muted)] mb-1">UPI ID</p>
                          <p className="text-sm font-medium text-[var(--text-light)] bg-white/5 px-4 py-2 rounded border border-white/10">
                            {process.env.NEXT_PUBLIC_UPI_ID}
                          </p>
                        </div>
                      )}

                      {/* Amount and Order ID */}
                      <div className="text-center space-y-2">
                        <p className="text-2xl font-medium text-[var(--copper-light)]">
                          {formatPrice(orderTotal)}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          Pay this exact amount
                        </p>
                        <div className="bg-white/5 border border-white/10 rounded px-4 py-2 mt-2">
                          <p className="text-xs text-[var(--text-muted)]">Order ID (use as payment reference)</p>
                          <p className="text-sm font-mono font-medium text-[var(--copper-light)] mt-1">
                            {orderId}
                          </p>
                        </div>
                      </div>

                      {/* Payment Instructions */}
                      <div className="w-full bg-white/5 border border-white/10 rounded-lg p-4">
                        <h4 className="text-xs font-medium text-[var(--text-light)] mb-2 uppercase tracking-wider">
                          Payment Instructions
                        </h4>
                        <ol className="text-xs text-[var(--text-muted)] space-y-1.5 list-decimal list-inside">
                          <li>Scan the QR code above or use the UPI ID to pay</li>
                          <li>Enter the exact amount: <span className="text-[var(--copper-light)] font-medium">{formatPrice(orderTotal)}</span></li>
                          <li>Add your Order ID <span className="font-mono text-[var(--copper-light)]">{orderId}</span> in the payment note/remark</li>
                          <li>Take a screenshot of the payment confirmation</li>
                          <li>Upload the screenshot below and enter the UPI transaction reference</li>
                        </ol>
                      </div>

                      {/* File Upload Section */}
                      <div className="w-full space-y-4">
                        <div className="space-y-2">
                          <label className="text-xs font-medium text-[var(--text-light)] uppercase tracking-wider">
                            Payment Screenshot
                          </label>
                          <div
                            className={`relative border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                              selectedFile
                                ? 'border-emerald-500/50 bg-emerald-500/5'
                                : fileError
                                ? 'border-red-500/50 bg-red-500/5'
                                : 'border-white/20 hover:border-[var(--copper-main)]/50 bg-white/5'
                            }`}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={handleFileChange}
                              className="sr-only"
                            />
                            {selectedFile ? (
                              <div className="flex items-center justify-center gap-2">
                                <CheckCircle size={16} className="text-emerald-400" />
                                <span className="text-sm text-emerald-400">{selectedFile.name}</span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center gap-2">
                                <Upload size={24} className="text-[var(--text-muted)]" />
                                <p className="text-sm text-[var(--text-muted)]">
                                  Click to upload screenshot
                                </p>
                                <p className="text-[10px] text-[var(--text-muted)]">
                                  JPEG, PNG, or WebP · Max 10 MB
                                </p>
                              </div>
                            )}
                          </div>
                          {fileError && (
                            <div className="flex items-center gap-2 text-xs text-red-400">
                              <AlertCircle size={12} />
                              <span>{fileError}</span>
                            </div>
                          )}
                        </div>

                        {/* UPI Reference Input */}
                        <div className="space-y-2">
                          <label className="text-xs font-medium text-[var(--text-light)] uppercase tracking-wider">
                            UPI Transaction Reference
                          </label>
                          <input
                            type="text"
                            value={paymentReference}
                            onChange={(e) => setPaymentReference(e.target.value)}
                            placeholder="Enter UPI transaction ID / UTR number"
                            className="w-full h-10 px-4 rounded bg-white/5 border border-white/10 text-sm text-[var(--text-light)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--copper-main)] transition-colors"
                          />
                        </div>

                        {error && (
                          <div className="p-3 rounded bg-red-500/10 border border-red-500/20 text-xs text-red-400 flex items-center gap-2">
                            <AlertCircle size={14} />
                            {error}
                          </div>
                        )}

                        <Button
                          variant="copper"
                          size="lg"
                          fullWidth
                          onClick={handleUploadScreenshot}
                          loading={uploading}
                          disabled={!selectedFile || !paymentReference.trim() || uploading}
                        >
                          Submit Payment Proof
                        </Button>
                      </div>
                    </div>
                  ) : (
                    /* Error state — order creation failed */
                    <div className="flex flex-col items-center gap-4 py-8">
                      {error && (
                        <div className="p-3 rounded bg-red-500/10 border border-red-500/20 text-xs text-red-400 w-full text-center">
                          {error}
                        </div>
                      )}
                      <Button
                        variant="copper"
                        size="md"
                        onClick={() => {
                          orderCreationRef.current = false;
                          handleCreateOrder();
                        }}
                      >
                        Retry
                      </Button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* Step 3: Confirmation */}
            {step === 'confirmation' && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
                className="glass-card p-8 sm:p-12"
              >
                {/* Success Animation */}
                <div className="text-center mb-8">
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.2, type: 'spring', stiffness: 200, damping: 15 }}
                    className="relative w-20 h-20 mx-auto mb-6"
                  >
                    {/* Outer ring pulse */}
                    <motion.div
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1.4, opacity: 0 }}
                      transition={{ delay: 0.5, duration: 1, repeat: 2, repeatType: 'loop' }}
                      className="absolute inset-0 rounded-full bg-emerald-500/20"
                    />
                    {/* Main circle */}
                    <div className="absolute inset-0 rounded-full bg-emerald-500/20 border-2 border-emerald-500/40 flex items-center justify-center">
                      <motion.div
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ delay: 0.4, duration: 0.5 }}
                      >
                        <CheckCircle size={36} className="text-emerald-400" />
                      </motion.div>
                    </div>
                  </motion.div>

                  <motion.h2
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.4 }}
                    className="text-2xl font-light text-[var(--text-light)] mb-2"
                  >
                    Order Placed Successfully!
                  </motion.h2>
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.5 }}
                    className="text-sm text-[var(--text-muted)]"
                  >
                    {paidOnline
                      ? 'Thank you for your order. Your payment is confirmed.'
                      : <>Thank you for your order. We&apos;ll verify your payment and confirm shortly.</>}
                  </motion.p>
                </div>

                {/* Order Details */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.6 }}
                  className="bg-white/5 border border-white/10 rounded-lg p-5 mb-6"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Order ID
                      </p>
                      <p className="text-sm font-mono font-medium text-[var(--copper-light)]">
                        {orderId}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Total Paid
                      </p>
                      <p className="text-sm font-medium text-[var(--text-light)]">
                        {formatPrice(orderTotal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Estimated Delivery
                      </p>
                      <p className="text-sm font-medium text-[var(--text-light)]">
                        5–7 business days
                      </p>
                    </div>
                  </div>
                </motion.div>

                {/* Scratch card coupon for the next order */}
                {orderId && <ScratchCard orderId={orderId} />}

                {/* Itemised Summary */}
                {confirmedItems.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.7 }}
                    className="bg-white/5 border border-white/10 rounded-lg p-5 mb-8"
                  >
                    <h4 className="text-xs font-medium text-[var(--text-light)] uppercase tracking-wider mb-4">
                      Items Ordered
                    </h4>
                    <div className="space-y-3">
                      {confirmedItems.map((item, index) => (
                        <motion.div
                          key={item.variantId || item.productId}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.8 + index * 0.1 }}
                          className="flex items-center gap-3"
                        >
                          <div className="relative w-12 h-14 rounded-md overflow-hidden bg-[var(--bg-darker)] flex-shrink-0 border border-white/5">
                            <Image
                              src={item.image}
                              alt={item.title}
                              fill
                              className="object-cover"
                              sizes="48px"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-[var(--text-light)] truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5">
                              {item.size && `Size: ${item.size}`}
                              {item.size && item.color && ' · '}
                              {item.color && `Colour: ${item.color}`}
                              {(item.size || item.color) && ' · '}
                              Qty: {item.quantity}
                            </p>
                          </div>
                          <p className="text-sm font-medium text-[var(--copper-light)] flex-shrink-0">
                            {formatPrice(item.price * item.quantity)}
                          </p>
                        </motion.div>
                      ))}
                    </div>

                    {/* Total row */}
                    <div className="mt-4 pt-3 border-t border-white/10 flex justify-between items-center">
                      <span className="text-xs text-[var(--text-muted)] uppercase tracking-wider">
                        Total Paid
                      </span>
                      <span className="text-sm font-medium text-[var(--copper-light)]">
                        {formatPrice(orderTotal)}
                      </span>
                    </div>
                  </motion.div>
                )}

                {/* Action Buttons */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 1 }}
                  className="flex flex-col sm:flex-row gap-3 justify-center"
                >
                  <Button
                    variant="copper"
                    onClick={() => router.push('/account')}
                  >
                    Track Order
                  </Button>
                  <Button variant="secondary" onClick={() => router.push('/')}>
                    Continue Shopping
                  </Button>
                </motion.div>
              </motion.div>
            )}
          </div>

          {/* Order Summary Sidebar */}
          {step !== 'confirmation' && (
            <div className="glass-card p-6 h-fit sticky top-24">
              <h3 className="text-sm font-medium tracking-widest uppercase text-[var(--text-light)] mb-6">
                Order Summary
              </h3>

              <div className="space-y-4 mb-6">
                {items.map((item) => (
                  <div
                    key={item.variantId || item.productId}
                    className="flex gap-3"
                  >
                    <div className="relative w-14 h-16 rounded overflow-hidden bg-[var(--bg-darker)] flex-shrink-0">
                      <Image
                        src={item.image}
                        alt={item.title}
                        fill
                        className="object-cover"
                        sizes="56px"
                      />
                      <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--copper-main)] text-white text-[9px] flex items-center justify-center">
                        {item.quantity}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-[var(--text-light)] truncate">
                        {item.title}
                      </p>
                      {item.size && (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Size: {item.size}
                        </p>
                      )}
                      {item.color && (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Color: {item.color}
                        </p>
                      )}
                      <p className="text-xs text-[var(--copper-light)] mt-1">
                        {formatPrice(item.price * item.quantity)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Coupons can change only before the order is created on the payment step */}
              {step === 'address' && (
                <AvailableCoupons className="border-t border-[var(--border-subtle)] pt-4 mb-4" />
              )}

              <div className="space-y-2 text-xs border-t border-[var(--border-subtle)] pt-4">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Subtotal</span>
                  <span>{formatPrice(getSubtotal())}</span>
                </div>
                {getDiscountAmount() - getMemberDiscount() > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>Discount{couponCode ? ` (${couponCode})` : ''}</span>
                    <span>-{formatPrice(getDiscountAmount() - getMemberDiscount())}</span>
                  </div>
                )}
                {getMemberDiscount() > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>Member code</span>
                    <span>-{formatPrice(getMemberDiscount())}</span>
                  </div>
                )}
                {memberCode && getMemberDiscount() === 0 && (
                  <p className="text-[var(--text-muted)]">Your member code works on orders of ₹1,500 and above.</p>
                )}
                {couponError && <p className="text-red-400">{couponError}. The discount was removed.</p>}
                {memberError && <p className="text-red-400">{memberError}. The member code was removed.</p>}
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Shipping</span>
                  <span>
                    {getShipping() === 0 ? 'Free' : formatPrice(getShipping())}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>GST (5%)</span>
                  <span>{PRICES_INCLUDE_GST ? 'Included' : formatPrice(getTax())}</span>
                </div>
                <div className="flex justify-between text-sm font-medium text-[var(--text-light)] pt-2 border-t border-[var(--border-subtle)]">
                  <span>Total</span>
                  <span className="text-[var(--copper-light)]">
                    {formatPrice(getTotal())}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
