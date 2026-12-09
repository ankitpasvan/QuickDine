import { useEffect, useState } from 'react'
import { adminApi, restaurantApi, reviewApi, paymentApi, apiErrorMessage } from '../services/api'
import { toList } from './Home.jsx'
import { bookingName } from './MyBookings.jsx'

export default function AdminDashboard() {
  const [pending, setPending] = useState([])
  const [users, setUsers] = useState([])
  const [bookings, setBookings] = useState([])
  const [stats, setStats] = useState(null)
  const [payments, setPayments] = useState([])
  const [reviews, setReviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [acting, setActing] = useState(null)
  // Create-administrator form (admin-only page, no extra gating needed).
  const [caName, setCaName] = useState('')
  const [caEmail, setCaEmail] = useState('')
  const [caPassword, setCaPassword] = useState('')
  const [caConfirm, setCaConfirm] = useState('')
  const [caError, setCaError] = useState('')
  const [caNotice, setCaNotice] = useState('')
  const [caBusy, setCaBusy] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [pRes, uRes, bRes, sRes] = await Promise.all([
        adminApi.pendingRestaurants(),
        adminApi.users(),
        adminApi.bookings(),
        adminApi.stats(),
      ])
      setPending(toList(pRes.data, 'restaurants'))
      setUsers(toList(uRes.data, 'users'))
      setBookings(toList(bRes.data, 'bookings'))
      setStats(sRes.data.stats || sRes.data || null)
      // Payments + reviews are read-only here. Every fetch is guarded: an
      // endpoint error leaves an empty list instead of crashing the page.
      // Payments: try GET /api/payments/my (admin may see all); if it comes
      // back empty, fall back to per-booking fetches from the admin bookings.
      const allBookings = toList(bRes.data, 'bookings')
      let paymentList = []
      try {
        const { data } = await paymentApi.my()
        paymentList = toList(data, 'payments')
      } catch {
        paymentList = []
      }
      if (paymentList.length === 0) {
        for (const b of allBookings) {
          try {
            const { data } = await paymentApi.forBooking(b._id || b.id)
            const list = toList(data, 'payments')
            if (list.length > 0) paymentList.push(...list)
            else if (data.payment) paymentList.push(data.payment)
          } catch {
            // No payment for this booking.
          }
        }
      }
      setPayments(paymentList)
      // Reviews: fetch per restaurant from the public restaurant list.
      const reviewList = []
      try {
        const { data } = await restaurantApi.list()
        const allRestaurants = toList(data, 'restaurants')
        for (const r of allRestaurants) {
          try {
            const { data: revData } = await reviewApi.listForRestaurant(r._id || r.id)
            for (const rev of toList(revData, 'reviews')) {
              reviewList.push({ ...rev, restaurantName: r.name })
            }
          } catch {
            // No reviews (or endpoint unavailable) for this restaurant.
          }
        }
      } catch {
        // Restaurant list unavailable — reviews stay empty.
      }
      setReviews(reviewList)
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const createAdmin = async (e) => {
    e.preventDefault()
    setCaError('')
    setCaNotice('')
    if (!caName.trim()) {
      setCaError('Please enter the administrator\u2019s full name.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(caEmail.trim())) {
      setCaError('Please enter a valid email address.')
      return
    }
    if (caPassword.length < 6) {
      setCaError('Password must be at least 6 characters.')
      return
    }
    if (caPassword !== caConfirm) {
      setCaError('Passwords do not match.')
      return
    }
    setCaBusy(true)
    try {
      await adminApi.createAdmin({ name: caName.trim(), email: caEmail.trim(), password: caPassword })
      setCaNotice(`Admin account created for ${caEmail.trim()}`)
      setCaName('')
      setCaEmail('')
      setCaPassword('')
      setCaConfirm('')
      await load()
    } catch (err) {
      setCaError(apiErrorMessage(err))
    } finally {
      setCaBusy(false)
    }
  }

  const decide = async (id, action) => {
    setActing(id)
    setError('')
    setNotice('')
    try {
      if (action === 'approve') await adminApi.approveRestaurant(id)
      else await adminApi.rejectRestaurant(id)
      setNotice(`Restaurant ${action === 'approve' ? 'approved' : 'rejected'}.`)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setActing(null)
    }
  }

  const statCards = stats
    ? [
        { label: 'Restaurants', value: stats.totalRestaurants ?? stats.restaurants ?? '—' },
        { label: 'Users', value: stats.totalUsers ?? stats.users ?? '—' },
        { label: 'Bookings', value: stats.totalBookings ?? stats.bookings ?? '—' },
        { label: 'Pending approvals', value: stats.pendingRestaurants ?? pending.length },
      ]
    : [
        { label: 'Restaurants', value: '—' },
        { label: 'Users', value: users.length },
        { label: 'Bookings', value: bookings.length },
        { label: 'Pending approvals', value: pending.length },
      ]

  return (
    <main className="container page">
      <div className="page-head">
        <p className="eyebrow">QuickDine Administration</p>
        <h1>Admin dashboard</h1>
        <p className="muted">Approve restaurants, review users, and monitor bookings.</p>
      </div>
      {loading && <p className="muted">Loading admin data…</p>}
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="stat-grid">
        {statCards.map((s) => (
          <div key={s.label} className="card stat">
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      <section className="dashboard-section">
        <h2>Create administrator</h2>
        <p className="muted">Admin accounts are provisioned here by an existing administrator.</p>
        <div className="card">
          <form onSubmit={createAdmin} noValidate>
            <div className="form-row">
              <div>
                <label htmlFor="ca-name">Full name</label>
                <input
                  id="ca-name"
                  type="text"
                  value={caName}
                  onChange={(e) => setCaName(e.target.value)}
                  placeholder="Admin Name"
                  autoComplete="name"
                  required
                />
              </div>
              <div>
                <label htmlFor="ca-email">Email address</label>
                <input
                  id="ca-email"
                  type="email"
                  value={caEmail}
                  onChange={(e) => setCaEmail(e.target.value)}
                  placeholder="admin@example.com"
                  autoComplete="email"
                  required
                />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label htmlFor="ca-password">Password</label>
                <input
                  id="ca-password"
                  type="password"
                  value={caPassword}
                  onChange={(e) => setCaPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  required
                  minLength={6}
                />
              </div>
              <div>
                <label htmlFor="ca-confirm">Confirm password</label>
                <input
                  id="ca-confirm"
                  type="password"
                  value={caConfirm}
                  onChange={(e) => setCaConfirm(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  required
                />
              </div>
            </div>
            {caError && <div className="alert alert-error">{caError}</div>}
            {caNotice && <div className="alert alert-success">{caNotice}</div>}
            <button type="submit" className="btn btn-primary" disabled={caBusy} style={{ marginTop: 16 }}>
              {caBusy ? 'Creating…' : 'Create administrator'}
            </button>
          </form>
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Pending restaurant approvals ({pending.length})</h2>
        {pending.length === 0 && !loading && (
          <div className="card empty"><p>No restaurants waiting for approval.</p></div>
        )}
        <div className="list">
          {pending.map((r) => {
            const id = r._id || r.id
            return (
              <article key={id} className="card list-item">
                <div>
                  <h3>{r.name}</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    {r.cuisine} · {r.location} · {r.priceRange || '₹₹'}
                    {r.owner?.name ? ` · Owner: ${r.owner.name}` : ''}
                    {r.owner?.email ? ` (${r.owner.email})` : ''}
                    {r.chef ? ` · Chef: ${r.chef}` : ''}
                    {r.totalSeats ? ` · ${r.totalSeats} seats` : ''}
                  </p>
                  {r.description && <p style={{ margin: '4px 0 0' }}>{r.description}</p>}
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-primary btn-sm" disabled={acting === id} onClick={() => decide(id, 'approve')}>
                    Approve
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={acting === id} onClick={() => decide(id, 'reject')}>
                    Reject
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Users ({users.length})</h2>
        {users.length === 0 && !loading && (
          <div className="card empty"><p>No users found.</p></div>
        )}
        <div className="list">
          {users.map((u) => (
            <article key={u._id || u.id || u.email} className="card list-item">
              <div>
                <h3>{u.name || u.email}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {u.email}
                  {u.createdAt ? ` · Joined ${new Date(u.createdAt).toLocaleDateString('en-IN')}` : ''}
                </p>
              </div>
              <span className="badge">{u.role || 'customer'}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>All bookings ({bookings.length})</h2>
        {bookings.length === 0 && !loading && (
          <div className="card empty"><p>No bookings yet.</p></div>
        )}
        <div className="list">
          {bookings.map((b) => (
            <article key={b._id || b.id} className="card list-item">
              <div>
                <h3>{bookingName(b)}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {b.date ? new Date(b.date).toLocaleDateString('en-IN') : ''} · {b.timeSlot} · {b.guests} guests
                  {b.user?.name ? ` · ${b.user.name}` : ''}
                </p>
              </div>
              <span className={`badge badge-${b.status || 'pending'}`}>{b.status || 'pending'}</span>
            </article>
          ))}
        </div>
      </section>
      <section className="dashboard-section">
        <h2>Payments ({payments.length})</h2>
        <p className="muted">Read-only. Payments via Razorpay — Test Mode until live keys are added.</p>
        {payments.length === 0 && !loading && (
          <div className="card empty"><p>No payments yet.</p></div>
        )}
        <div className="list">
          {payments.map((p) => {
            const bookingId = p.bookingId?._id || p.bookingId?.id || p.bookingId || p.booking?._id || p.booking?.id
            const booking = bookings.find((b) => String(b._id || b.id) === String(bookingId))
            return (
              <article key={p._id || p.id} className="card list-item">
                <div>
                  <h3>{booking ? bookingName(booking) : 'Payment'}</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    ₹{Number(p.amount || 0).toFixed(0)}
                    {p.method ? ` · ${p.method}` : ''}
                    {booking?.date ? ` · ${new Date(booking.date).toLocaleDateString('en-IN')}` : ''}
                    {booking?.user?.name ? ` · ${booking.user.name}` : ''}
                  </p>
                </div>
                <span className="badge">{p.status || 'pending'}</span>
              </article>
            )
          })}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Reviews ({reviews.length})</h2>
        <p className="muted">Read-only.</p>
        {reviews.length === 0 && !loading && (
          <div className="card empty"><p>No reviews yet.</p></div>
        )}
        <div className="list">
          {reviews.map((r) => (
            <article key={r._id || r.id} className="card list-item">
              <div>
                <h3>{r.restaurantName || 'Restaurant'}</h3>
                <p style={{ margin: 0 }}>
                  <strong>{'★'.repeat(Number(r.rating) || 0)}{'☆'.repeat(5 - (Number(r.rating) || 0))}</strong>{' '}
                  {r.comment}
                </p>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  {r.user?.name || r.userName || 'Guest'}
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleDateString('en-IN')}` : ''}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}
