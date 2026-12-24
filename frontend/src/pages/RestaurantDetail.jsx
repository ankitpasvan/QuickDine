import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { restaurantApi, bookingApi, menuApi, reviewApi, waitlistApi, apiErrorMessage } from '../services/api'
import { startGatewayPayment } from '../utils/gatewayPayment'
import GatewaySelector from '../components/GatewaySelector.jsx'
import { TIME_SLOTS, toList, formatSlot } from './Home.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const PRICE_PER_GUEST = 199
const PARTY_SIZES = [1, 2, 4, 6, 8]

export default function RestaurantDetail() {
  const { id } = useParams()
  const location = useLocation()
  const { isAuthenticated, user, openAuthModal } = useAuth()
  const [restaurant, setRestaurant] = useState(null)
  const [tables, setTables] = useState([])
  const [tablesError, setTablesError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tableId, setTableId] = useState('')
  const [date, setDate] = useState('')
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[6])
  const [guests, setGuests] = useState(2)
  const [specialRequests, setSpecialRequests] = useState('')
  const [booking, setBooking] = useState(false)
  const [bookError, setBookError] = useState('')
  const [bookSuccess, setBookSuccess] = useState('')
  // Booking created but awaiting payment (status 'pending_payment').
  // "Confirmed" is only ever shown after /api/payments/verify succeeds.
  const [pendingBooking, setPendingBooking] = useState(null)
  const [paying, setPaying] = useState(false)
  const [payStep, setPayStep] = useState('')
  const [payResult, setPayResult] = useState(null)
  const [gateway, setGateway] = useState('razorpay')

  const [menu, setMenu] = useState([])
  const [reviews, setReviews] = useState([])
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewMsg, setReviewMsg] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [waitDate, setWaitDate] = useState('')
  const [waitSlot, setWaitSlot] = useState(TIME_SLOTS[6])
  const [waitGuests, setWaitGuests] = useState(2)
  const [waitBusy, setWaitBusy] = useState(false)
  const [waitMsg, setWaitMsg] = useState('')
  const [waitError, setWaitError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setTablesError('')
    // Tables load fail-soft: if the tables request fails, the page must
    // still render (restaurant, menu, reviews, booking form with a clear
    // message) instead of dying with one big error — the old Promise.all
    // killed the whole page when /tables 500'd on slug URLs (2026-12-10).
    const tablesRequest = restaurantApi
      .tables(id)
      .catch((err) => {
        if (!cancelled) setTablesError(apiErrorMessage(err))
        return { data: { tables: [] } }
      })
    Promise.all([restaurantApi.get(id), tablesRequest])
      .then(([rRes, tRes]) => {
        if (cancelled) return
        setRestaurant(rRes.data.restaurant || rRes.data)
        const list = toList(tRes.data, 'tables')
        setTables(list)
        if (list.length > 0) setTableId(list[0]._id || list[0].id)
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  // Menu + reviews are public; a failed fetch shows an empty state, never a crash.
  useEffect(() => {
    let cancelled = false
    menuApi
      .listForRestaurant(id)
      .then(({ data }) => {
        if (!cancelled) setMenu(toList(data, 'menu'))
      })
      .catch(() => {
        if (!cancelled) setMenu([])
      })
    reviewApi
      .listForRestaurant(id)
      .then(({ data }) => {
        if (!cancelled) setReviews(toList(data, 'reviews'))
      })
      .catch(() => {
        if (!cancelled) setReviews([])
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const loadReviews = async () => {
    try {
      const { data } = await reviewApi.listForRestaurant(id)
      setReviews(toList(data, 'reviews'))
    } catch {
      // Keep the last known list.
    }
  }

  const onBook = async (e) => {
    e.preventDefault()
    setBookError('')
    setBookSuccess('')
    setPayResult(null)
    setPendingBooking(null)
    if (!tableId) {
      setBookError('Please choose a table first.')
      return
    }
    if (!date) {
      setBookError('Please choose a date.')
      return
    }
    setBooking(true)
    try {
      const { data } = await bookingApi.create({
        restaurantId: restaurant?._id || id,
        tableId,
        date,
        timeSlot,
        guests: Number(guests),
        specialRequests,
      })
      const created = data?.booking || data
      setSpecialRequests('')
      if (created?.status === 'pending_payment') {
        // Reserved, NOT confirmed — payment is still required.
        setPendingBooking(created)
      } else if (created?.status === 'confirmed') {
        setBookSuccess('Table booked successfully! You can view it under My Bookings.')
      } else {
        setPendingBooking(created)
      }
    } catch (err) {
      setBookError(apiErrorMessage(err))
    } finally {
      setBooking(false)
    }
  }

  // Pay for the just-created booking with the selected gateway.
  // Razorpay: create-order -> Checkout -> verify; only a successful
  // verify shows the booking as confirmed. PhonePe/Paytm redirect away
  // and confirm via the backend after returning to My Bookings.
  const onPayPending = async () => {
    const bookingId = pendingBooking?._id || pendingBooking?.id
    if (!bookingId) return
    setPaying(true)
    setPayStep('Creating your payment order…')
    setPayResult(null)
    setBookError('')
    await startGatewayPayment({
      gateway,
      bookingId,
      user,
      onOrderCreated: () => setPayStep('Opening secure checkout…'),
      onRedirecting: () =>
        setPayStep(`Redirecting to ${gateway === 'phonepe' ? 'PhonePe' : 'Paytm'}…`),
      onVerified: () => {
        setPayStep('')
        setPaying(false)
        setPendingBooking(null)
        setPayResult({ kind: 'success', message: 'Payment verified — your table is confirmed.' })
        setBookSuccess('Table booked successfully! You can view it under My Bookings.')
      },
      onCancelled: () => {
        setPayStep('')
        setPaying(false)
        setPayResult({
          kind: 'cancelled',
          message: 'Payment cancelled — your booking is still reserved until expiry; you can pay from My Bookings.',
        })
      },
      onFailed: (err) => {
        setPayStep('')
        setPaying(false)
        setPayResult({
          kind: 'failed',
          message: `Payment failed — your booking is still reserved until expiry; you can try again from My Bookings.${err ? ` (${apiErrorMessage(err)})` : ''}`,
        })
      },
      onError: (err) => {
        setPayStep('')
        setPaying(false)
        setBookError(apiErrorMessage(err))
      },
    })
  }

  const onReview = async (e) => {
    e.preventDefault()
    setReviewError('')
    setReviewMsg('')
    if (!comment.trim()) {
      setReviewError('Please write a comment.')
      return
    }
    setReviewBusy(true)
    try {
      await reviewApi.create(restaurant?._id || id, { rating: Number(rating), comment: comment.trim() })
      setComment('')
      setRating(5)
      setReviewMsg('Thanks! Your review was posted.')
      await loadReviews()
    } catch (err) {
      setReviewError(apiErrorMessage(err))
    } finally {
      setReviewBusy(false)
    }
  }

  const onDeleteReview = async (reviewId) => {
    if (!window.confirm('Delete your review?')) return
    try {
      await reviewApi.remove(reviewId)
      await loadReviews()
    } catch (err) {
      setReviewError(apiErrorMessage(err))
    }
  }

  const onWaitlist = async (e) => {
    e.preventDefault()
    setWaitError('')
    setWaitMsg('')
    if (!waitDate) {
      setWaitError('Please choose a date.')
      return
    }
    setWaitBusy(true)
    try {
      await waitlistApi.join({
        restaurantId: restaurant?._id || id,
        date: waitDate,
        timeSlot: waitSlot,
        guests: Number(waitGuests),
      })
      setWaitMsg('You are on the waitlist. We will notify you if a table frees up.')
    } catch (err) {
      setWaitError(apiErrorMessage(err))
    } finally {
      setWaitBusy(false)
    }
  }

  // Time slots come from the restaurant itself (availableSlots) when the
  // backend provides them; the hardcoded list is only a fallback.
  const availableSlots =
    Array.isArray(restaurant?.availableSlots) && restaurant.availableSlots.length > 0
      ? restaurant.availableSlots
      : TIME_SLOTS

  // If the restaurant's own slots do not include the currently selected
  // slot (e.g. the hardcoded default), switch to its first slot.
  useEffect(() => {
    if (!restaurant) return
    if (Array.isArray(restaurant.availableSlots) && restaurant.availableSlots.length > 0) {
      const slots = restaurant.availableSlots
      if (!slots.includes(timeSlot)) setTimeSlot(slots[0])
      if (!slots.includes(waitSlot)) setWaitSlot(slots[0])
    }
    // Runs when the restaurant loads (or changes); timeSlot/waitSlot are
    // intentionally not dependencies — this only corrects the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant])
  if (error) return <main className="container page"><div className="alert alert-error">{error}</div><Link to="/search">← Back to restaurants</Link></main>
  if (!restaurant) return <main className="container page"><div className="card empty"><p>Restaurant not found.</p></div></main>

  const menuByCategory = menu.reduce((acc, item) => {
    const cat = item.category || 'Other'
    if (!acc[cat]) acc[cat] = []
    acc[cat].push(item)
    return acc
  }, {})
  // The header shows the STORED rating + reviewCount from the restaurant
  // document. No average is computed from the review list anywhere, so the
  // header can never disagree with a recomputed figure.
  const today = new Date().toISOString().slice(0, 10)
  const chefName = restaurant.chef || restaurant.owner?.name || restaurant.ownerName || 'Executive Chef'
  const reviewTotal = restaurant.reviewCount != null ? restaurant.reviewCount : reviews.length

  return (
    <main>
      <div className="detail-hero">
        {restaurant.image && <img src={restaurant.image} alt={restaurant.name} />}
        <div className="detail-hero-content">
          <div className="container">
            <span className="pill-cuisine">{restaurant.cuisine || 'Dining'}</span>
            <h1>{restaurant.name}</h1>
            <div className="detail-meta">
              <span><span className="star">★</span> {restaurant.rating != null ? Number(restaurant.rating).toFixed(1) : 'New'}</span>
              <span>·</span>
              <span>{reviewTotal} {reviewTotal === 1 ? 'review' : 'reviews'}</span>
              <span>·</span>
              <span>Price: {restaurant.priceRange || '₹₹'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="container">
        <div className="detail-grid">
          <div>
            <div className="info-strip">
              <div>
                <p className="info-label">Chef</p>
                <p className="info-value">{chefName}</p>
              </div>
              <div>
                <p className="info-label">Cuisine</p>
                <p className="info-value">{restaurant.cuisine}</p>
              </div>
              <div>
                <p className="info-label">Opening</p>
                <p className="info-value">5:00 PM - 11:00 PM</p>
              </div>
            </div>

            <section className="detail-section">
              <h3>About the Dining Room</h3>
              {restaurant.description && <p>{restaurant.description}</p>}
              <p className="muted">
                <span style={{ color: '#b08d2e' }}>⌖</span>{' '}
                {restaurant.address || restaurant.location}
                {restaurant.location && restaurant.address ? ` · ${restaurant.location}` : ''}
              </p>
              {restaurant.status && <span className="badge">{restaurant.status}</span>}
            </section>

            <section className="detail-section">
              <h3>Tables</h3>
              {tables.length === 0 ? (
                <div className="card empty"><p>{tablesError || 'No tables listed for this restaurant yet.'}</p></div>
              ) : (
                <ul className="table-list">
                  {tables.map((t) => (
                    <li key={t._id || t.id}>
                      <span>
                        <strong>Table {t.tableNumber}</strong> · {t.type || 'Indoor'} · seats {t.capacity}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setTableId(t._id || t.id)}
                        disabled={tableId === (t._id || t.id)}
                      >
                        {tableId === (t._id || t.id) ? 'Selected' : 'Select'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="detail-section">
              <h3>Menu</h3>
              {menu.length === 0 ? (
                <div className="card empty"><p>No menu items listed yet.</p></div>
              ) : (
                Object.entries(menuByCategory).map(([category, items]) => (
                  <div key={category}>
                    <h3 style={{ margin: '16px 0 8px' }}>{category}</h3>
                    <ul className="table-list">
                      {items
                        .filter((item) => item.available !== false)
                        .map((item) => (
                          <li key={item._id || item.id}>
                            <span>
                              <strong>{item.name}</strong>{' '}
                              <span className={`badge ${item.isVeg ? 'badge-veg' : 'badge-nonveg'}`}>
                                {item.isVeg ? 'Veg' : 'Non-veg'}
                              </span>
                              {item.description && <span className="muted"> — {item.description}</span>}
                            </span>
                            <strong>₹{Number(item.price).toFixed(0)}</strong>
                          </li>
                        ))}
                    </ul>
                  </div>
                ))
              )}
              {menu.some((item) => item.available === false) && (
                <p className="muted" style={{ marginTop: 8 }}>
                  Some items are currently unavailable and hidden from the menu above.
                </p>
              )}
            </section>

            <section className="detail-section">
              <h3>
                Guest Experiences ({reviews.length})
              </h3>
              {reviews.length === 0 ? (
                <div className="card empty"><p>No reviews yet — be the first to review.</p></div>
              ) : (
                reviews.map((r) => {
                  const rid = r._id || r.id
                  const canDelete =
                    isAuthenticated && (user?.role === 'admin' || (user?._id || user?.id) === (r.user?._id || r.user?.id || r.userId))
                  return (
                    <div key={rid} className="review-card">
                      <div className="review-head">
                        <strong>{r.user?.name || r.userName || 'Guest'}</strong>
                        <span className="review-date">
                          Visited {r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'recently'}
                        </span>
                      </div>
                      <div className="review-stars" aria-label={`${r.rating} out of 5 stars`}>
                        {'★'.repeat(Number(r.rating) || 0)}{'☆'.repeat(5 - (Number(r.rating) || 0))}
                      </div>
                      <p style={{ margin: '6px 0 0' }}>{r.comment}</p>
                      {canDelete && (
                        <div style={{ marginTop: 10 }}>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => onDeleteReview(rid)}>
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
              {isAuthenticated && user?.role === 'customer' && (
                <form className="card" onSubmit={onReview} style={{ marginTop: 16 }}>
                  <h3 style={{ marginTop: 0 }}>Write a review</h3>
                  <label htmlFor="rating">Rating</label>
                  <select id="rating" value={rating} onChange={(e) => setRating(e.target.value)}>
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} star{n === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="comment">Comment</label>
                  <textarea
                    id="comment"
                    value={comment}
                    maxLength={500}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="How was the food and service?"
                    required
                  />
                  {reviewError && <div className="alert alert-error">{reviewError}</div>}
                  {reviewMsg && <div className="alert alert-success">{reviewMsg}</div>}
                  <div style={{ marginTop: 12 }}>
                    <button className="btn btn-primary" type="submit" disabled={reviewBusy}>
                      {reviewBusy ? 'Posting…' : 'Post review'}
                    </button>
                  </div>
                </form>
              )}
              {isAuthenticated && user?.role !== 'customer' && (
                <p className="muted" style={{ marginTop: 12 }}>Reviews are written from a customer account.</p>
              )}
            </section>
          </div>

          <aside className="card booking-card">
            <h2>Book a Table</h2>
            {!isAuthenticated ? (
              <>
                <p className="muted">Please log in to reserve a table at {restaurant.name}.</p>
                <button
                  className="btn btn-primary btn-block"
                  type="button"
                  onClick={() => openAuthModal('signin', location.pathname)}
                >
                  LOGIN TO RESERVE
                </button>
                <p className="booking-note">No reservation fee. Cancel for free up to 24 hours prior.</p>
              </>
            ) : user?.role !== 'customer' ? (
              <p className="muted">
                Bookings are made from a customer account. You are signed in as a {user?.role}.
              </p>
            ) : (
              <form onSubmit={onBook}>
                <label htmlFor="guests">Party Size</label>
                <select id="guests" value={guests} onChange={(e) => setGuests(Number(e.target.value))} required>
                  {PARTY_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'Guest' : 'Guests'}
                    </option>
                  ))}
                </select>
                <label htmlFor="date">Date</label>
                <input
                  id="date"
                  type="date"
                  value={date}
                  min={today}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
                <label>Available Times</label>
                <div className="slot-row">
                  {availableSlots.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`slot-pill${timeSlot === s ? ' selected' : ''}`}
                      onClick={() => setTimeSlot(s)}
                    >
                      {formatSlot(s)}
                    </button>
                  ))}
                </div>
                <label htmlFor="table">Table</label>
                <select id="table" value={tableId} onChange={(e) => setTableId(e.target.value)} required>
                  {tables.length === 0 && <option value="">No tables available</option>}
                  {tables.map((t) => (
                    <option key={t._id || t.id} value={t._id || t.id}>
                      Table {t.tableNumber} — {t.type || 'Indoor'} (seats {t.capacity})
                    </option>
                  ))}
                </select>
                <label htmlFor="requests">Special requests (optional)</label>
                <textarea
                  id="requests"
                  value={specialRequests}
                  maxLength={500}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder="Birthday, window seat, wheelchair access…"
                />
                {bookError && <div className="alert alert-error">{bookError}</div>}
                {bookSuccess && (
                  <div className="alert alert-success">
                    {bookSuccess} <Link to="/my-bookings">View my bookings →</Link>
                  </div>
                )}
                {payResult && (
                  <div className={`alert ${payResult.kind === 'success' ? 'alert-success' : 'alert-error'}`} role="status">
                    {payResult.message}
                  </div>
                )}
                {pendingBooking && (
                  <div className="card" style={{ margin: '12px 0' }}>
                    <p style={{ margin: '0 0 4px' }}>
                      <strong>Table reserved — payment pending.</strong>
                    </p>
                    <p className="muted" style={{ margin: '0 0 12px' }}>
                      {pendingBooking.totalAmount != null
                        ? `Total ₹${Number(pendingBooking.totalAmount)} (${pendingBooking.currency || 'INR'}) · `
                        : ''}
                      Complete payment to confirm your table
                      {pendingBooking.paymentExpiresAt
                        ? ` (reserved until ${new Date(pendingBooking.paymentExpiresAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })})`
                        : ''}
                      .
                    </p>
                    <GatewaySelector value={gateway} onChange={setGateway} disabled={paying} />
                    <button
                      className="btn btn-primary btn-block"
                      type="button"
                      disabled={paying}
                      onClick={onPayPending}
                    >
                      {paying
                        ? payStep || 'Paying…'
                        : `Pay Now${pendingBooking.totalAmount != null ? ` ₹${Number(pendingBooking.totalAmount)}` : ''}`}
                    </button>
                    <p style={{ margin: '8px 0 0' }}>
                      <Link to="/my-bookings">Pay later from My Bookings →</Link>
                    </p>
                  </div>
                )}
                <button className="btn btn-primary btn-block" type="submit" disabled={booking || tables.length === 0}>
                  {booking ? 'Reserving…' : 'Reserve'}
                </button>
                <p className="booking-note">No reservation fee. Cancel for free up to 24 hours prior.</p>
              </form>
            )}

            <h3 style={{ marginTop: 24 }}>No table free? Join the waitlist</h3>
            {!isAuthenticated ? (
              <p className="muted">
                <a
                  href="/login"
                  onClick={(e) => {
                    e.preventDefault()
                    openAuthModal('signin', location.pathname)
                  }}
                >
                  Log in
                </a>{' '}
                to join the waitlist for this restaurant.
              </p>
            ) : user?.role !== 'customer' ? (
              <p className="muted">The waitlist is for customer accounts.</p>
            ) : (
              <form onSubmit={onWaitlist}>
                <label htmlFor="wait-date">Date</label>
                <input
                  id="wait-date"
                  type="date"
                  value={waitDate}
                  min={today}
                  onChange={(e) => setWaitDate(e.target.value)}
                  required
                />
                <label htmlFor="wait-slot">Time slot</label>
                <select id="wait-slot" value={waitSlot} onChange={(e) => setWaitSlot(e.target.value)}>
                  {availableSlots.map((s) => (
                    <option key={s} value={s}>{formatSlot(s)}</option>
                  ))}
                </select>
                <label htmlFor="wait-guests">Guests</label>
                <input
                  id="wait-guests"
                  type="number"
                  min="1"
                  max="20"
                  value={waitGuests}
                  onChange={(e) => setWaitGuests(e.target.value)}
                  required
                />
                {waitError && <div className="alert alert-error">{waitError}</div>}
                {waitMsg && <div className="alert alert-success">{waitMsg}</div>}
                <button className="btn btn-outline btn-block" type="submit" disabled={waitBusy}>
                  {waitBusy ? 'Joining…' : 'Join waitlist'}
                </button>
              </form>
            )}
            <p className="muted" style={{ margin: '12px 0 0', fontSize: '0.9rem' }}>
              Table booking is ₹{PRICE_PER_GUEST} per guest — pay securely online to confirm your table.
            </p>
          </aside>
        </div>
        <p style={{ marginTop: 28 }}>
          <Link className="back-link" to="/search" style={{ marginBottom: 0 }}>← Back to restaurants</Link>
        </p>
      </div>
    </main>
  )
}
