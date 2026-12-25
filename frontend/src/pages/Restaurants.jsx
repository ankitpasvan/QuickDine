import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { restaurantApi, apiErrorMessage } from '../services/api'
import { getCachedRestaurants, cacheRestaurants } from '../utils/restaurantCache'
import { RestaurantCard, toList } from './Home.jsx'

// Screenshot-verified /search page (UI_SPEC_SCREENSHOTS.md section 7):
// white search toolbar under the navbar, left Filters sidebar, 2-column
// card grid. Filters are applied client-side against the full approved
// list so multi-select cuisine (OR) works; URL params stay in sync.
const CUISINE_FILTERS = ['Italian', 'French', 'Japanese', 'Steakhouse', 'Vegetarian']
const PRICE_FILTERS = ['$', '$$', '$$$', '$$$$']
const SORT_OPTIONS = [
  { value: 'newest', label: 'Default (Newest)' },
  { value: 'rating', label: 'Highest Rated' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
]

function parseCuisines(value) {
  if (!value) return []
  return value.split(',').map((c) => c.trim()).filter(Boolean)
}

export default function Restaurants() {
  const [params, setParams] = useSearchParams()
  // Instant paint from cache/fallback; fresh API data swaps in behind it.
  const [all, setAll] = useState(() => getCachedRestaurants())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Draft text inputs — applied only when UPDATE is clicked.
  const [draftSearch, setDraftSearch] = useState(params.get('search') || '')
  const [draftLocation, setDraftLocation] = useState(params.get('location') || '')
  // Applied filters (kept in sync with the URL).
  const [search, setSearch] = useState(params.get('search') || '')
  const [location, setLocation] = useState(params.get('location') || '')
  const [cuisines, setCuisines] = useState(parseCuisines(params.get('cuisine')))
  const [price, setPrice] = useState(params.get('priceRange') || '')
  const [sort, setSort] = useState(params.get('sort') || 'newest')
  // Date/guests from the hero search: forwarded to the restaurant list API
  // (the backend uses them for availability) and kept in the URL.
  const [date, setDate] = useState(params.get('date') || '')
  const [guests, setGuests] = useState(params.get('guests') || '')

  useEffect(() => {
    let cancelled = false
    setError('')
    const listParams = {}
    if (date) listParams.date = date
    if (guests) listParams.guests = guests
    restaurantApi
      .list(listParams)
      .then(({ data }) => {
        if (!cancelled) {
          const list = toList(data, 'restaurants')
          setAll(list)
          // Only the unfiltered list is cached for instant paint;
          // date/guests responses are availability-filtered.
          if (!date && !guests) cacheRestaurants(list)
        }
      })
      .catch((err) => {
        // Keep showing the cached/fallback list; only surface an error
        // when there is nothing on screen at all.
        if (!cancelled && all.length === 0) setError(apiErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [date, guests])

  // Keep filter state in sync with the URL (back/forward, cuisine tiles,
  // hero search all land here with params).
  useEffect(() => {
    setDraftSearch(params.get('search') || '')
    setDraftLocation(params.get('location') || '')
    setSearch(params.get('search') || '')
    setLocation(params.get('location') || '')
    setCuisines(parseCuisines(params.get('cuisine')))
    setPrice(params.get('priceRange') || '')
    setSort(params.get('sort') || 'newest')
    setDate(params.get('date') || '')
    setGuests(params.get('guests') || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  const syncParams = (next) => {
    const p = new URLSearchParams()
    if (next.search) p.set('search', next.search)
    if (next.location) p.set('location', next.location)
    if (next.cuisines.length > 0) p.set('cuisine', next.cuisines.join(','))
    if (next.price) p.set('priceRange', next.price)
    if (next.sort && next.sort !== 'newest') p.set('sort', next.sort)
    if (date) p.set('date', date)
    if (guests) p.set('guests', guests)
    setParams(p, { replace: true })
  }

  const toggleCuisine = (c) => {
    const next = cuisines.includes(c) ? cuisines.filter((x) => x !== c) : [...cuisines, c]
    setCuisines(next)
    syncParams({ search, location, cuisines: next, price, sort })
  }

  const togglePrice = (p) => {
    const next = price === p ? '' : p
    setPrice(next)
    syncParams({ search, location, cuisines, price: next, sort })
  }

  const changeSort = (value) => {
    setSort(value)
    syncParams({ search, location, cuisines, price, sort: value })
  }

  const applySearch = () => {
    setSearch(draftSearch)
    setLocation(draftLocation)
    syncParams({ search: draftSearch, location: draftLocation, cuisines, price, sort })
  }

  const clearAll = () => {
    setDraftSearch('')
    setDraftLocation('')
    setSearch('')
    setLocation('')
    setCuisines([])
    setPrice('')
    setSort('newest')
    setDate('')
    setGuests('')
    setParams({}, { replace: true })
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const loc = location.trim().toLowerCase()
    let list = all.filter((r) => {
      if (cuisines.length > 0 && !cuisines.includes(r.cuisine)) return false
      if (price && r.priceRange !== price) return false
      if (q) {
        const hay = `${r.name || ''} ${r.cuisine || ''} ${r.location || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      if (loc) {
        const hay = `${r.location || ''} ${r.address || ''}`.toLowerCase()
        if (!hay.includes(loc)) return false
      }
      return true
    })
    const byPrice = (r) => (r.priceRange || '').length
    if (sort === 'rating') list = [...list].sort((a, b) => (b.rating || 0) - (a.rating || 0))
    else if (sort === 'price-asc') list = [...list].sort((a, b) => byPrice(a) - byPrice(b))
    else if (sort === 'price-desc') list = [...list].sort((a, b) => byPrice(b) - byPrice(a))
    else list = [...list].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    return list
  }, [all, search, location, cuisines, price, sort])

  return (
    <main className="search-page">
      <div className="search-toolbar">
        <div className="container search-toolbar-inner">
          <label className="search-toolbar-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              type="text"
              placeholder="Search cuisine or name..."
              value={draftSearch}
              onChange={(e) => setDraftSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applySearch() }}
              aria-label="Search cuisine or name"
            />
          </label>
          <label className="search-toolbar-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>
            <input
              type="text"
              placeholder="Location..."
              value={draftLocation}
              onChange={(e) => setDraftLocation(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applySearch() }}
              aria-label="Location"
            />
          </label>
          <button type="button" className="btn btn-primary" onClick={applySearch}>
            UPDATE
          </button>
        </div>
      </div>

      <div className="container search-layout">
        <aside className="search-sidebar">
          <div className="filters-head">
            <h2>Filters</h2>
            <button type="button" className="clear-all" onClick={clearAll}>
              CLEAR ALL
            </button>
          </div>

          <p className="filter-label">CUISINE</p>
          <ul className="filter-list">
            {CUISINE_FILTERS.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  className="filter-row"
                  onClick={() => toggleCuisine(c)}
                  aria-pressed={cuisines.includes(c)}
                >
                  <span>{c}</span>
                  <span className={`filter-check${cuisines.includes(c) ? ' checked' : ''}`} aria-hidden="true">
                    {cuisines.includes(c) ? '✓' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <p className="filter-label">PRICE RANGE</p>
          <div className="price-row">
            {PRICE_FILTERS.map((p) => (
              <button
                key={p}
                type="button"
                className={`price-btn${price === p ? ' selected' : ''}`}
                onClick={() => togglePrice(p)}
                aria-pressed={price === p}
              >
                {p}
              </button>
            ))}
          </div>
        </aside>

        <section className="search-results">
          <div className="search-head">
            <p className="results-count">
              {loading ? 'Loading restaurants…' : `${visible.length} Restaurants Available`}
            </p>
            <label className="sort-wrap">
              <span>SORT BY:</span>
              <select value={sort} onChange={(e) => changeSort(e.target.value)} aria-label="Sort by">
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {!loading && !error && visible.length === 0 && (
            <div className="card empty">
              <p>No restaurants match these filters. Try clearing the cuisine or price filter.</p>
            </div>
          )}
          <div className="search-grid">
            {visible.map((r) => (
              <RestaurantCard key={r._id || r.id} r={r} />
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
