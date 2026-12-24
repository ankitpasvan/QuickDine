// Multi-gateway payment entry point (frontend only).
//
// Razorpay keeps its existing in-page Checkout flow (utils/razorpay.js):
// create-order -> Checkout -> backend verify. PhonePe and Paytm are
// redirect gateways: the backend creates the payment, then the browser
// leaves for the gateway's hosted page and returns to
// /my-bookings?payment=success|failed|pending&gateway=...&bookingId=...
//
// Nothing here ever marks a booking confirmed locally. Redirect gateways
// confirm only via the backend callback / status endpoint after the
// browser returns (see MyBookings), and Razorpay only via backend verify.

import { paymentApi } from '../services/api'
import { startBookingPayment } from './razorpay'

function isNotConfigured(err) {
  return err?.response?.status === 503
}

function notConfiguredError(gatewayLabel) {
  return new Error(
    `${gatewayLabel} payments are not set up yet. Please try another payment method.`,
  )
}

// Start payment for one booking with the chosen gateway.
//   gateway — 'razorpay' | 'phonepe' | 'paytm'
// Callbacks (all optional, same shape as startBookingPayment):
//   onOrderCreated()  — Razorpay order created, Checkout about to open
//   onVerified(data)  — Razorpay backend verify succeeded (never fired
//                       for redirect gateways)
//   onCancelled()     — Razorpay Checkout dismissed (never fired for
//                       redirect gateways; leaving the page is not a cancel)
//   onFailed(error)   — Razorpay payment/verify failed
//   onError(error)    — order creation failed (e.g. 503 not configured)
//   onRedirecting()   — redirect gateway order created, browser is about
//                       to leave for PhonePe/Paytm; keep the pay button in
//                       its busy state until navigation happens
export async function startGatewayPayment({
  gateway,
  bookingId,
  user,
  onOrderCreated,
  onVerified,
  onCancelled,
  onFailed,
  onError,
  onRedirecting,
}) {
  if (gateway === 'phonepe') {
    let data
    try {
      ;({ data } = await paymentApi.createPhonePeOrder(bookingId))
      if (!data?.redirectUrl) {
        throw new Error(
          'Payment could not be started — the server did not return a PhonePe redirect. Please try again.',
        )
      }
    } catch (err) {
      if (typeof onError === 'function') {
        onError(isNotConfigured(err) ? notConfiguredError('PhonePe') : err)
      }
      return
    }
    if (typeof onRedirecting === 'function') onRedirecting()
    window.location.href = data.redirectUrl
    return
  }

  if (gateway === 'paytm') {
    let data
    try {
      ;({ data } = await paymentApi.createPaytmOrder(bookingId))
      if (!data?.txnUrl || !data?.formParams) {
        throw new Error(
          'Payment could not be started — the server did not return a Paytm transaction. Please try again.',
        )
      }
    } catch (err) {
      if (typeof onError === 'function') {
        onError(isNotConfigured(err) ? notConfiguredError('Paytm') : err)
      }
      return
    }
    if (typeof onRedirecting === 'function') onRedirecting()
    // Paytm's hosted page expects a form POST (mid / orderId / txnToken),
    // so build a hidden form and submit it — this navigates the browser.
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = data.txnUrl
    form.style.display = 'none'
    for (const [name, value] of Object.entries(data.formParams)) {
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = name
      input.value = value == null ? '' : String(value)
      form.appendChild(input)
    }
    document.body.appendChild(form)
    form.submit()
    return
  }

  // Default / 'razorpay': existing Checkout flow, callbacks unchanged.
  return startBookingPayment({
    bookingId,
    user,
    onOrderCreated,
    onVerified,
    onCancelled,
    onFailed,
    onError,
  })
}
