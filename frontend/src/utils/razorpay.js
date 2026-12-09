// Razorpay Checkout integration (frontend only).
//
// This file contains NO secret: the key used here is the public Razorpay
// key_id returned by POST /api/payments/create-order. The key secret lives
// only on the backend, which creates orders and verifies signatures.
//
// Flow (see startBookingPayment):
//   create-order -> open Checkout -> user pays -> verify on the backend.
// A booking is only treated as confirmed after /api/payments/verify
// succeeds; a failed verify never marks anything confirmed.

import { paymentApi } from '../services/api'

const CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'

let scriptPromise = null

// Dynamically inject the Razorpay Checkout script. Resolves once
// window.Razorpay is available; rejects with a clear error if the script
// fails to load (e.g. offline or blocked by the network).
export function loadRazorpayScript() {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve()
  }
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SCRIPT_URL
    script.async = true
    script.onload = () => {
      if (window.Razorpay) resolve()
      else {
        scriptPromise = null
        reject(new Error('Razorpay Checkout failed to load. Please check your connection and try again.'))
      }
    }
    script.onerror = () => {
      scriptPromise = null
      reject(new Error('Razorpay Checkout failed to load. Please check your connection and try again.'))
    }
    document.body.appendChild(script)
  })
  return scriptPromise
}

// Open the Razorpay Checkout modal for an order created by the backend.
//   keyId  — public Razorpay key_id from create-order (never a secret)
//   order  — { orderId, amount (paise), currency } from create-order
//   user   — { name, email } for prefill
//   onSuccess(response) — Checkout returned { razorpay_order_id,
//                          razorpay_payment_id, razorpay_signature }
//   onDismiss()         — user closed Checkout without paying
//   onFailure(error)    — Razorpay reported payment.failed
export async function openRazorpayCheckout({ keyId, order, user, onSuccess, onDismiss, onFailure }) {
  await loadRazorpayScript()
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout failed to load. Please check your connection and try again.')
  }
  const rzp = new window.Razorpay({
    key: keyId,
    amount: order.amount,
    currency: order.currency || 'INR',
    name: 'QuickDine',
    description: 'Restaurant table reservation',
    order_id: order.orderId,
    prefill: {
      name: user?.name || '',
      email: user?.email || '',
    },
    theme: { color: '#111111' },
    modal: { ondismiss: onDismiss },
    handler: (response) => {
      if (typeof onSuccess === 'function') onSuccess(response)
    },
  })
  rzp.on('payment.failed', (response) => {
    if (typeof onFailure === 'function') onFailure(response?.error || response)
  })
  rzp.open()
  return rzp
}

function isPaymentsNotConfigured(err) {
  return err?.response?.status === 503
}

// Full payment flow for one booking: create-order -> Checkout -> verify.
// Callbacks (all optional):
//   onOrderCreated()  — order created, Checkout about to open
//   onVerified(data)  — backend verify succeeded; booking is confirmed
//   onCancelled()     — user closed Checkout without paying
//   onFailed(error)   — payment failed in Checkout, or verify failed
//   onError(error)    — create-order / script load failed (e.g. 503 when
//                       Razorpay keys are not configured on the backend)
// The returned promise resolves once Checkout is open (or once the flow
// ends early via onError); verification completes asynchronously through
// the callbacks above — it never resolves as "confirmed" unless verify
// succeeded.
export async function startBookingPayment({ bookingId, user, onOrderCreated, onVerified, onCancelled, onFailed, onError }) {
  let order
  try {
    const { data } = await paymentApi.createOrder(bookingId)
    order = data?.order || data
    if (!order?.orderId || !order?.keyId) {
      throw new Error('Payment could not be started — the server did not return a payment order. Please try again.')
    }
  } catch (err) {
    if (typeof onError === 'function') {
      onError(
        isPaymentsNotConfigured(err)
          ? new Error('Online payments are not set up yet. Please try again later or contact the restaurant.')
          : err,
      )
    }
    return
  }

  if (typeof onOrderCreated === 'function') onOrderCreated(order)

  const verifyPayment = async (response) => {
    try {
      const { data } = await paymentApi.verify({
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
        bookingId,
      })
      if (typeof onVerified === 'function') onVerified(data)
    } catch (err) {
      // A failed verify must NEVER show the booking as confirmed: the
      // payment is reported as failed and the booking stays payable.
      if (typeof onFailed === 'function') onFailed(err)
    }
  }

  try {
    await openRazorpayCheckout({
      keyId: order.keyId,
      order,
      user,
      onSuccess: (response) => {
        verifyPayment(response)
      },
      onDismiss: () => {
        if (typeof onCancelled === 'function') onCancelled()
      },
      onFailure: (error) => {
        if (typeof onFailed === 'function') onFailed(error)
      },
    })
  } catch (err) {
    if (typeof onError === 'function') onError(err)
  }
}
