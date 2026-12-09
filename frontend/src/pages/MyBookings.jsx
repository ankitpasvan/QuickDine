import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { bookingApi, paymentApi, waitlistApi, reviewApi, apiErrorMessage } from '../services/api'
import { toList } from './Home.jsx'

const PRICE_PER_GUEST = 199
const PAYMENT_METHODS = ['UPI', 'Card', 'Cash']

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

function isPaidStatus(status) {
  return ['paid', 'completed', 'success', 'successful'].includes(String(status || '').toLowerCase())
}

export default function MyBookings() {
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
  const [payMethod, setPayMethod] = useState({})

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

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await bookingApi.my()
      const list = toList(data, 'bookings')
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
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onCancel = async (id) => {
    const wasPaid = isPaidStatus(payments[String(id)]?.status)
    setCancelling(id)
    setNotice('')
    setError('')
    try {
      await bookingApi.cancel(id)
      setNotice(
        wasPaid
          ? 'Booking cancelled. Refund initiated (mock).'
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

  const onPay = async (booking) => {
    const id = booking._id || booking.id
    const amount = Number(booking.guests || 1) * PRICE_PER_GUEST
    const method = payMethod[String(id)] || 'UPI'
    setPaying(id)
    setNotice('')
    setError('')
    try {
      await paymentApi.create({ bookingId: id, amount, method })
      setNotice(`Mock payment of ₹${amount} via ${method} successful. No real money was charged.`)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setPaying(null)
    }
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
          const paid = isPaidStatus(payment?.status)
          const payable = Number(b.guests || 1) * PRICE_PER_GUEST
          const canPay = b.status === 'confirmed' && !paid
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
                  <strong>Payable: ₹{payable}</strong>{' '}
                  <span className="muted">(₹{PRICE_PER_GUEST} × {b.guests || 1} guests — mock/demo payment, no real money)</span>
                </p>
                <p style={{ margin: '4px 0 0' }}>
                  Payment:{' '}
                  {payment ? (
                    <span className={`badge ${paid ? 'badge-confirmed' : 'badge-pending'}`}>
                      {payment.status || 'pending'}
                      {payment.method ? ` · ${payment.method}` : ''}
                    </span>
                  ) : (
                    <span className="badge">Not paid</span>
                  )}
                </p>
                {canPay && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
                    <select
                      aria-label="Payment method"
                      style={{ width: 'auto' }}
                      value={payMethod[String(id)] || 'UPI'}
                      onChange={(e) => setPayMethod((prev) => ({ ...prev, [String(id)]: e.target.value }))}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={paying === id}
                      onClick={() => onPay(b)}
                    >
                      {paying === id ? 'Paying…' : `Pay Now ₹${payable} (mock)`}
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
