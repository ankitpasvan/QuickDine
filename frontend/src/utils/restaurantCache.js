import fallbackRestaurants from '../data/fallbackRestaurants'

// Stale-while-revalidate cache for the restaurant list: pages render the
// cached (or bundled fallback) list instantly, then swap in the fresh API
// response when it arrives. This hides the free-tier backend's 30-60s
// wake-up time behind an already-populated page.
const KEY = 'quickdine_restaurants_cache'

export function getCachedRestaurants() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {
    // Corrupt cache or storage unavailable: fall through to bundled data.
  }
  return fallbackRestaurants
}

export function cacheRestaurants(list) {
  try {
    if (Array.isArray(list) && list.length > 0) {
      localStorage.setItem(KEY, JSON.stringify(list))
    }
  } catch {
    // Storage full/unavailable: instant paint still works via fallback.
  }
}
