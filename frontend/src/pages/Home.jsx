import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { restaurantApi, apiErrorMessage } from '../services/api'
import { getCachedRestaurants, cacheRestaurants } from '../utils/restaurantCache'

export const TIME_SLOTS = [
  '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM', '03:00 PM',
  '05:00 PM', '06:00 PM', '07:00 PM', '08:00 PM', '09:00 PM', '10:00 PM',
]

export function toList(data, key) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.[key])) return data[key]
  if (Array.isArray(data?.data)) return data.data
  return []
}

// Display a slot as "5:00 PM". Backend slots arrive as "17:00" (24-hour);
// values already in 12-hour form (or unparseable) pass through unchanged.
export function formatSlot(slot) {
  if (typeof slot !== 'string') return slot
  const m = slot.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return slot
  let hours = Number(m[1])
  const minutes = m[2]
  const meridiem = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12 || 12
  return `${hours}:${minutes} ${meridiem}`
}

// Fixed cuisine tiles from the screenshot-verified spec (UI_SPEC_SCREENSHOTS.md).
// Do NOT derive these from API data and do NOT add counts. Only VEGETARIAN
// matches a seeded restaurant today; the others show an honest empty state
// on /search. Thin line icons only, no emoji.
const CUISINE_TILES = [
  {
    name: 'ITALIAN',
    target: 'Italian',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3v7a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3" /><path d="M9 3v18" /><path d="M17 3c-2 0-3 2-3 5v3h3v10" /></svg>
    ),
  },
  {
    name: 'SUSHI',
    target: 'Japanese',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12c3-4 7-6 10-6 3 0 6 3 8 6-2 3-5 6-8 6-3 0-7-2-10-6Z" /><circle cx="16.5" cy="11" r="0.5" fill="currentColor" /></svg>
    ),
  },
  {
    name: 'FRENCH',
    target: 'French',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 15c-1-4 2-8 6-9 1-2 4-2 5 0 4 1 7 5 6 9-1 2-3 3-5 3h-7c-2 0-4-1-5-3Z" /><path d="M9 9c1-1 2-1 3 0M14 9c1-1 2-1 3 0" /></svg>
    ),
  },
  {
    name: 'ROOFTOP',
    target: null,
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 21V8l6-4v17" /><path d="M10 21V4l8 3v14" /><path d="M18 21v-8" /><path d="M2 21h20" /><path d="M6.5 10h1M6.5 13h1M6.5 16h1M13 8h1M13 11h1M13 14h1" /></svg>
    ),
  },
  {
    name: 'STEAKHOUSE',
    target: 'Steakhouse',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12c0-4 4-7 9-7s8 2 8 5-2 4-4 5c-2 3-5 5-8 5s-5-3-5-8Z" /><path d="M8 12c1-2 3-3 5-3M9 17c1-1 2-2 4-2" /></svg>
    ),
  },
  {
    name: 'VEGETARIAN',
    target: 'Vegetarian',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14Z" /><path d="M5 19c3-5 7-9 11-11" /></svg>
    ),
  },
]

export function RestaurantCard({ r }) {
  const navigate = useNavigate()
  const id = r._id || r.id
  // Detail route uses the restaurant slug when the backend provides one.
  const goDetail = () => navigate(`/restaurant/${r.slug || id}`)
  const slots = Array.isArray(r.availableSlots) ? r.availableSlots : []
  return (
    <article className="card rest-card" onClick={goDetail} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') goDetail() }} style={{ cursor: 'pointer' }}>
      <div className="rest-img-wrap">
        {r.image ? (
          <img src={r.image} alt={r.name} loading="lazy" />
        ) : (
          <div style={{ height: 220, background: '#f1f1ee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6f6f6f' }}>
            No photo
          </div>
        )}
        <div className="card-badges">
          {r.exclusive && <span className="badge-exclusive">EXCLUSIVE</span>}
          <span className="badge-recommended">RECOMMENDED</span>
        </div>
      </div>
      <div className="rest-body">
        <div className="card-top-row">
          <span className="card-cuisine">{r.cuisine || 'Dining'}</span>
          <span className="card-price-rating">
            {r.priceRange || '$$'} <span className="dot">•</span> <span className="star">★</span>{' '}
            {r.rating != null ? Number(r.rating).toFixed(1) : 'New'}
          </span>
        </div>
        <h3>{r.name}</h3>
        <div className="rest-addr">
          <span className="pin">⌖</span>
          <span>{r.location || r.address}</span>
        </div>
        <div className="card-sep" />
        <p className="qr-label">QUICK RESERVATION</p>
        {slots.length > 0 && (
          <div className="slot-pills">
            {slots.slice(0, 3).map((s) => (
              <button
                key={s}
                type="button"
                className="slot-pill slot-pill-sm"
                onClick={(e) => { e.stopPropagation(); goDetail() }}
              >
                {formatSlot(s)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="all-slots-btn"
          onClick={(e) => { e.stopPropagation(); goDetail() }}
        >
          ALL SLOTS
        </button>
      </div>
    </article>
  )
}

function Newsletter() {
  const [email, setEmail] = useState('')
  const [subscribed, setSubscribed] = useState(false)
  const [error, setError] = useState('')

  const onSubmit = (e) => {
    e.preventDefault()
    if (!email.trim() || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    setError('')
    setSubscribed(true)
  }

  return (
    <section className="newsletter">
      <div className="container">
        <h2>Join the Culinary Inner Circle</h2>
        <p>
          Subscribe to receive first access to new openings and seasonal tasting menus.
        </p>
        {subscribed ? (
          <div className="alert alert-success newsletter-success">
            Thank you for subscribing! You are now on the list for first access to new
            openings and seasonal tasting menus.
          </div>
        ) : (
          <form className="newsletter-form" onSubmit={onSubmit}>
            <input
              type="email"
              placeholder="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="Email address"
              required
            />
            <button className="btn btn-newsletter" type="submit">
              SUBSCRIBE
            </button>
          </form>
        )}
        {error && <div className="alert alert-error newsletter-success">{error}</div>}
      </div>
    </section>
  )
}

export default function Home() {
  const navigate = useNavigate()
  // Instant paint from cache/fallback; fresh API data swaps in behind it.
  const [restaurants, setRestaurants] = useState(() => getCachedRestaurants())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cuisine, setCuisine] = useState('')
  const [location, setLocation] = useState('')
  const [date, setDate] = useState('')
  const [guests, setGuests] = useState('2')

  useEffect(() => {
    let cancelled = false
    restaurantApi
      .list()
      .then(({ data }) => {
        if (!cancelled) {
          const list = toList(data, 'restaurants')
          setRestaurants(list)
          cacheRestaurants(list)
        }
      })
      .catch((err) => {
        // Keep showing the cached/fallback list; only surface an error
        // when there is nothing on screen at all.
        if (!cancelled && restaurants.length === 0) setError(apiErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const onSearch = (e) => {
    e.preventDefault()
    const params = new URLSearchParams()
    if (cuisine) params.set('search', cuisine)
    if (location) params.set('location', location)
    if (date) params.set('date', date)
    if (guests) params.set('guests', guests)
    navigate(`/search?${params.toString()}`)
  }

  // Trending = first 3 restaurants in seed (reference) order: newest
  // createdAt first (seed staggers createdAt so newest = L'Artiste).
  const trending = [...restaurants]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 3)

  return (
    <main>
      <section className="hero">
        <div className="container">
          <p className="eyebrow">EXQUISITE DINING EXPERIENCES</p>
          <h1>Curation for the Discerning Palette</h1>
          <form className="search-card" onSubmit={onSearch}>
            <label className="search-field">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                type="text"
                placeholder="Search cuisines, restaurants..."
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                aria-label="Search cuisines or restaurants"
              />
            </label>
            <label className="search-field">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>
              <input
                type="text"
                placeholder="Location (e.g. Manhattan)"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                aria-label="Location"
              />
            </label>
            <label className="search-field">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
            </label>
            <label className="search-field">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 15.5a5.5 5.5 0 0 1 5.5 5.5" /></svg>
              <select value={guests} onChange={(e) => setGuests(e.target.value)} aria-label="Guests">
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Guest' : 'Guests'}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-primary" type="submit">
              FIND A TABLE
            </button>
          </form>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head-row">
            <div>
              <p className="eyebrow">CURATED SELECTION</p>
              <h2 className="section-title">Browse by Cuisine</h2>
            </div>
            <Link className="view-all" to="/search">EXPLORE ALL →</Link>
          </div>
          <div className="cuisine-grid">
            {CUISINE_TILES.map((c) => (
              <button
                key={c.name}
                type="button"
                className="cuisine-card"
                onClick={() => navigate(c.target ? `/search?cuisine=${encodeURIComponent(c.target)}` : '/search')}
              >
                {c.icon}
                <h3>{c.name}</h3>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-grey">
        <div className="container">
          <div className="section-head-row">
            <div>
              <p className="eyebrow">CURRENTLY TRENDING</p>
              <h2 className="section-title">Trending Fine Dining</h2>
            </div>
            <Link className="view-all" to="/search">VIEW ALL →</Link>
          </div>
          {loading && <p className="muted">Loading restaurants…</p>}
          {error && <div className="alert alert-error">{error}</div>}
          {!loading && !error && trending.length === 0 && (
            <div className="card empty">
              <p>No restaurants listed yet. Check back soon — new places are added regularly.</p>
            </div>
          )}
          <div className="grid grid-3">
            {trending.map((r) => (
              <RestaurantCard key={r._id || r.id} r={r} />
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="club-split">
            <img
              className="club-img"
              src="/images/membership_section_img.png"
              alt="Elegant dining room set for dinner"
              loading="lazy"
            />
            <div>
              <p className="eyebrow">PREMIUM CLUB MEMBERSHIP</p>
              <h2>Access the Exquisite Chef&rsquo;s Table</h2>
              <p className="club-copy">
                Join GourmetReserve and receive priority access to seasonal chef
                collaborations, private dining club events, and table guarantees at
                high-demand tables.
              </p>
              <div className="club-benefits">
                <div className="club-benefit">
                  <span className="club-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></svg>
                  </span>
                  <div>
                    <h3>Last-Minute Reservations</h3>
                    <p>Unlock tables held exclusively for club members during peak weekends.</p>
                  </div>
                </div>
                <div className="club-benefit">
                  <span className="club-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M9 15l2 2 4-4" /></svg>
                  </span>
                  <div>
                    <h3>Curated Tasting Invites</h3>
                    <p>Receive personalized invitations to private kitchen tasting sessions.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Newsletter />
    </main>
  )
}
