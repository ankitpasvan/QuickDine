import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { bookingApi, paymentApi, waitlistApi, reviewApi, apiErrorMessage } from '../services/api'
import { startGatewayPayment } from '../utils/gatewayPayment'
import GatewaySelector from '../components/GatewaySelector.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { toList } from './Home.jsx'

// Per-guest rate used ONLY as a display fallback for bookings that carry
// no totalAmount yet (older bookings). The chargeable amount is always the
// booking's totalAmount from the backend.
const FALLBACK_PRICE_PER_GUEST = 199

function formatDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

export function bookingName(b) {
  return b.restaurant?.name || b.restaurantName || 'Restaurant'
}

function paymentBookingId(p) {
  return p.bookingId?._id || p.bookingId?.id || p.bookingId || p.booking?._id || p.booking?.id
}

function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// Payment status comes from the booking itself when the backend provides
// it; the /payments/my record is the fallback for older bookings.
function bookingPaymentStatus(b, payment) {
  const raw = b.paymentStatus || payment?.status || ''
  return String(raw).toLowerCase()
}

function paymentStatusLabel(status, bookingStatus) {
  switch (status) {
    case 'paid':
      return 'Paid'
    case 'failed':
      return 'Failed'
    case 'refunded':
      return 'Refunded'
    case 'unpaid':
      return bookingStatus === 'pending_payment' ? 'Payment pending' : 'Unpaid'
    default:
      return bookingStatus === 'pending_payment' ? 'Payment pending' : 'Unpaid'
  }
}

// Display name for a payment's gateway field ('razorpay'|'phonepe'|'paytm').
function gatewayLabel(gateway) {
  switch (String(gateway || '').toLowerCase()) {
    case 'razorpay':
      return 'Razorpay'
    case 'phonepe':
      return 'PhonePe'
    case 'paytm':
      return 'Paytm'
    default: {
      const raw = String(gateway || '')
      return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : ''
    }
  }
}

function paymentBadgeClass(status) {
  switch (status) {
    case 'paid':
      return 'badge-confirmed'
    case 'failed':
    case 'refunded':
      return 'badge-cancelled'
    default:
      return 'badge-pending'
  }
}

export default function MyBookings() {
  const { user } = useAuth()
  const [bookings, setBookings] = useState([])
  const [payments, setPayments] = useState({})
  const [waitlist, setWaitlist] = useState([])
  const [myReviews, setMyReviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cancelling, setCancelling] = useState(null)
  const [cancellingWait, setCancellingWait] = useState(null)
  const [paying, setPaying] = useState(null)
  const [payStep, setPayStep] = useState('')
  // Inline result card for the last payment attempt: { kind, message }.
  // kind 'success' is only ever set after Razorpay verify succeeds, or
  // after a PhonePe/Paytm return where the re-fetched booking is confirmed.
  const [payResult, setPayResult] = useState(null)
  // Selected payment gateway per booking, keyed by booking id.
  // Bookings with no entry default to 'razorpay'.
  const [gateways, setGateways] = useState({})

  const loadPayments = async (bookingList) => {
    // One call for all of the user's payments; match each payment to its
    // booking by booking id. A failure here leaves payments empty (unpaid
    // state) instead of breaking the bookings list.
    try {
      const { data } = await paymentApi.my()
      const list = toList(data, 'payments')
      const byBooking = {}
      for (const p of list) {
        const bid = paymentBookingId(p)
        if (bid) byBooking[String(bid)] = p
      }
      setPayments(byBooking)
      return byBooking
    } catch {
      // Fall back to a per-booking fetch for bookings with no match.
      const byBooking = {}
      for (const b of bookingList) {
        const id = b._id || b.id
        try {
          const { data } = await paymentApi.forBooking(id)
          // Backend returns { success, count, payments: [...] } for this endpoint.
          const list = Array.isArray(data?.payments) ? data.payments : []
          const p = data?.payment || list[0] || null
          if (p) byBooking[String(id)] = p
        } catch {
          // No payment (or endpoint unavailable) for this booking.
        }
      }
      setPayments(byBooking)
      return byBooking
    }
  }

  // Returns the freshly fetched booking list (null if the fetch failed)
  // so the gateway-return check can judge success from server state.
  const load = async () => {
    setLoading(true)
    setError('')
    let list = null
    try {
      const { data } = await bookingApi.my()
      list = toList(data, 'bookings')
      setBookings(list)
      await loadPayments(list)
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setLoading(false)
    }
    // Waitlist entries and the user's own reviews are independent of the
    // bookings list: a failure here leaves them empty, never an error.
    try {
      const { data } = await waitlistApi.my()
      setWaitlist(toList(data, 'waitlist'))
    } catch {
      setWaitlist([])
    }
    try {
      const { data } = await reviewApi.my()
      setMyReviews(toList(data, 'reviews'))
    } catch {
      setMyReviews([])
    }
    return list
  }

  // Return from a redirect gateway (PhonePe/Paytm):
  // /my-bookings?payment=success|failed|pending&gateway=phonepe|paytm&bookingId=<id>
  // The query params alone NEVER prove payment — ask the backend status
  // endpoint, re-fetch bookings + payments, and show success only if the
  // re-fetched booking is actually 'confirmed'.
  const loadWithGatewayReturn = async () => {
    const params = new URLSearchParams(window.location.search)
    const gateway = params.get('gateway')
    const bookingId = params.get('bookingId')
    if ((gateway !== 'phonepe' && gateway !== 'paytm') || !bookingId) {
      await load()
      return
    }
    // Clear the params up front so a refresh never re-triggers this check.
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
    let statusCheckFailed = false
    try {
      if (gateway === 'phonepe') await paymentApi.phonePeStatus(bookingId)
      else await paymentApi.paytmStatus(bookingId)
    } catch {
      statusCheckFailed = true
    }
    const list = await load()
    const booking = Array.isArray(list)
      ? list.find((b) => String(b._id || b.id) === String(bookingId))
      : null
    if (booking?.status === 'confirmed') {
      setPayResult({
        kind: 'success',
        message: 'Payment verified — your table is confirmed.',
      })
    } else if (statusCheckFailed || !booking) {
      setPayResult({
        kind: 'pending',
        message:
          'We could not verify your payment yet — please check your booking status below before paying again. If the payment went through, it will reflect here shortly; your booking stays reserved until expiry.',
      })
    } else {
      setPayResult({
        kind: 'failed',
        message: `Payment via ${gatewayLabel(gateway)} not completed — your booking is still reserved until expiry; you can retry payment below.`,
      })
    }
  }

  useEffect(() => {
    loadWithGatewayReturn()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onCancel = async (id) => {
    const wasPaid = bookingPaymentStatus(
      bookings.find((b) => String(b._id || b.id) === String(id)) || {},
      payments[String(id)],
    ) === 'paid'
    setCancelling(id)
    setNotice('')
    setError('')
    try {
      await bookingApi.cancel(id)
      setNotice(
        wasPaid
          ? 'Booking cancelled. Refund initiated.'
          : 'Booking cancelled.',
      )
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setCancelling(null)
    }
  }

  const onCancelWaitlist = async (id) => {
    setCancellingWait(id)
    setNotice('')
    setError('')
    try {
      await waitlistApi.cancel(id)
      setNotice('Removed from the waitlist.')
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setCancellingWait(null)
    }
  }

  // Pay with the gateway selected for this booking. Razorpay:
  // create-order -> Checkout -> verify -> refresh; the booking is shown
  // as confirmed only after verify succeeds and the refreshed list comes
  // back from the server. PhonePe/Paytm redirect away and confirm via
  // the backend status check when the browser returns here.
  const onPay = async (booking) => {
    const id = booking._id || booking.id
    const gateway = gateways[String(id)] || 'razorpay'
    setPaying(id)
    setPayStep('Creating your payment order…')
    setPayResult(null)
    setNotice('')
    setError('')
    await startGatewayPayment({
      gateway,
      bookingId: id,
      user,
      onOrderCreated: () => setPayStep('Opening secure checkout…'),
      onRedirecting: () =>
        setPayStep(`Redirecting to ${gateway === 'phonepe' ? 'PhonePe' : 'Paytm'}…`),
      onVerified: async () => {
        setPayStep('')
        setPaying(null)
        setPayResult({
          kind: 'success',
          message: 'Payment verified — your table is confirmed.',
        })
        await load()
      },
      onCancelled: () => {
        setPayStep('')
        setPaying(null)
        setPayResult({
          kind: 'cancelled',
          message: 'Payment cancelled — your booking is still reserved until expiry; you can pay from My Bookings.',
        })
      },
      onFailed: async (err) => {
        setPayStep('')
        setPaying(null)
        setPayResult({
          kind: 'failed',
          message: `Payment failed — your booking is still reserved until expiry; you can try again from My Bookings.${err ? ` (${apiErrorMessage(err)})` : ''}`,
        })
        await load()
      },
      onError: (err) => {
        setPayStep('')
        setPaying(null)
        setError(apiErrorMessage(err))
      },
    })
  }

  return (
    <main className="container page">
      <div className="page-head">
        <p className="eyebrow">Your Table Awaits</p>
        <h1>My bookings</h1>
        <p className="muted">Your upcoming and past table bookings.</p>
      </div>
      {loading && <p className="muted">Loading bookings…</p>}
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}
      {payResult && (
        <div className={`alert ${payResult.kind === 'success' ? 'alert-success' : 'alert-error'}`} role="status">
          {payResult.message}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            style={{ marginLeft: 12 }}
            onClick={() => setPayResult(null)}
          >
            Dismiss
          </button>
        </div>
      )}
      {!loading && !error && bookings.length === 0 && (
        <div className="card empty">
          <p>You have no bookings yet.</p>
          <Link className="btn btn-primary" to="/search">Find a restaurant</Link>
        </div>
      )}
      <div className="list">
        {bookings.map((b) => {
          const id = b._id || b.id
          const canCancel = b.status !== 'cancelled' && b.status !== 'completed'
          const payment = payments[String(id)]
          const payStatus = bookingPaymentStatus(b, payment)
          const paid = payStatus === 'paid'
          // The chargeable amount is the booking's totalAmount (rupees).
          // Older bookings without one fall back to the per-guest rate.
          const totalAmount = b.totalAmount != null
            ? Number(b.totalAmount)
            : Number(b.guests || 1) * FALLBACK_PRICE_PER_GUEST
          const perGuest = Math.round((totalAmount / Number(b.guests || 1)) * 100) / 100
          // Payable while the booking awaits payment. Bookings created
          // before the payment flow existed may be 'confirmed' yet unpaid;
          // those stay payable too, so they are never stuck.
          const canPay =
            !paid &&
            (b.status === 'pending_payment' ||
              (b.status === 'confirmed' && (payStatus === 'unpaid' || payStatus === 'failed' || !payStatus)))
          const isPayingThis = paying === id
          const selectedGateway = gateways[String(id)] || 'razorpay'
          const captured =
            paid ||
            ['captured', 'paid', 'success'].includes(String(payment?.status || '').toLowerCase())
          return (
            <article key={id} className="card list-item">
              <div>
                <h3>{bookingName(b)}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {formatDate(b.date)} · {b.timeSlot} · {b.guests} {b.guests === 1 ? 'guest' : 'guests'}
                  {b.table?.tableNumber ? ` · Table ${b.table.tableNumber}` : ''}
                </p>
                {b.specialRequests && <p style={{ margin: '4px 0 0' }}>Note: {b.specialRequests}</p>}
                <p style={{ margin: '8px 0 0' }}>
                  <strong>Total: ₹{totalAmount}</strong>{' '}
                  <span className="muted">({b.guests || 1} {b.guests === 1 ? 'guest' : 'guests'} × ₹{perGuest} · {b.currency || 'INR'})</span>
                </p>
                <p style={{ margin: '4px 0 0' }}>
                  Payment:{' '}
                  <span className={`badge ${paymentBadgeClass(payStatus)}`}>
                    {paymentStatusLabel(payStatus, b.status)}
                    {payment?.method ? ` · ${payment.method}` : ''}
                  </span>
                  {captured && payment?.gateway && (
                    <span className="gateway-paid-via"> · Paid via {gatewayLabel(payment.gateway)}</span>
                  )}
                  {b.status === 'pending_payment' && b.paymentExpiresAt && (
                    <span className="muted"> · Pay before {formatDateTime(b.paymentExpiresAt)}</span>
                  )}
                </p>
                {canPay && (
                  <div style={{ marginTop: 12, maxWidth: 420 }}>
                    <GatewaySelector
                      value={selectedGateway}
                      onChange={(gateway) =>
                        setGateways((prev) => ({ ...prev, [String(id)]: gateway }))
                      }
                      disabled={isPayingThis}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isPayingThis}
                      onClick={() => onPay(b)}
                    >
                      {isPayingThis ? (payStep || 'Paying…') : `Pay Now ₹${totalAmount}`}
                    </button>
                  </div>
                )}
              </div>
              <div className="actions">
                <span className={`badge badge-${b.status || 'pending'}`}>{b.status || 'pending'}</span>
                {canCancel && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={cancelling === id}
                    onClick={() => onCancel(id)}
                  >
                    {cancelling === id ? 'Cancelling…' : 'Cancel booking'}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <section className="dashboard-section">
        <h2>My waitlist ({waitlist.length})</h2>
        {!loading && waitlist.length === 0 && (
          <div className="card empty"><p>You are not on any waitlist.</p></div>
        )}
        <div className="list">
          {waitlist.map((w) => {
            const id = w._id || w.id
            const name = w.restaurant?.name || w.restaurantName || 'Restaurant'
            const active = w.status !== 'cancelled' && w.status !== 'promoted'
            return (
              <article key={id} className="card list-item">
                <div>
                  <h3>{name}</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    {formatDate(w.date)} · {w.timeSlot} · {w.guests} {w.guests === 1 ? 'guest' : 'guests'}
                  </p>
                </div>
                <div className="actions">
                  <span className="badge">{w.status || 'waiting'}</span>
                  {active && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={cancellingWait === id}
                      onClick={() => onCancelWaitlist(id)}
                    >
                      {cancellingWait === id ? 'Leaving…' : 'Leave waitlist'}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>My reviews ({myReviews.length})</h2>
        {!loading && myReviews.length === 0 && (
          <div className="card empty"><p>You have not written any reviews yet.</p></div>
        )}
        <div className="list">
          {myReviews.map((r) => {
            const id = r._id || r.id
            const name = r.restaurant?.name || r.restaurantName || 'Restaurant'
            const restaurantId = r.restaurant?._id || r.restaurant?.id || r.restaurantId || r.restaurant
            return (
              <article key={id} className="card list-item">
                <div>
                  <h3>{name}</h3>
                  <p style={{ margin: 0 }}>
                    <strong>{'★'.repeat(Number(r.rating) || 0)}{'☆'.repeat(5 - (Number(r.rating) || 0))}</strong>{' '}
                    {r.comment}
                  </p>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    {r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN') : ''}
                  </p>
                </div>
                {restaurantId && typeof restaurantId === 'string' && (
                  <div className="actions">
                    <Link className="btn btn-outline btn-sm" to={`/restaurant/${restaurantId}`}>View restaurant</Link>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </section>
    </main>
  )
}
