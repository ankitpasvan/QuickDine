import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { authApi, bookingApi, apiErrorMessage, setUnauthorizedHandler } from '../services/api'

const AuthContext = createContext(null)

export const SESSION_EXPIRED_MESSAGE = 'Session expired, please login again'
export const SLOT_ENDED_MESSAGE = 'Your booking time slot has ended, you have been logged out'

// Decode the `exp` (seconds since epoch) claim from a JWT without verifying
// it — verification happens on the backend; this is only for scheduling the
// client-side auto-logout timer. Returns null when the token has no exp.
function decodeTokenExp(token) {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof json.exp === 'number' ? json.exp * 1000 : null
  } catch {
    return null
  }
}

// Parse the end of a time slot into minutes since local midnight.
// Accepts "19:00-21:00" (end = 21:00), "19:00" and "07:00 PM" (single start
// time — treated as a 2-hour slot, so end = start + 2h). Returns null when
// the slot cannot be parsed.
export function slotEndMinutes(timeSlot) {
  if (!timeSlot || typeof timeSlot !== 'string') return null
  const parseTime = (s) => {
    const m = s.trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/)
    if (!m) return null
    let hours = Number(m[1])
    const minutes = Number(m[2])
    const meridiem = (m[3] || '').toLowerCase()
    if (meridiem === 'pm' && hours < 12) hours += 12
    if (meridiem === 'am' && hours === 12) hours = 0
    if (hours > 23 || minutes > 59) return null
    return hours * 60 + minutes
  }
  const parts = timeSlot.split('-').map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) return parseTime(parts[parts.length - 1])
  const start = parseTime(parts[0])
  return start == null ? null : start + 120
}

function isToday(value) {
  if (!value) return false
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return false
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('quickdine_user') || 'null')
    } catch {
      return null
    }
  })
  const [token, setToken] = useState(() => localStorage.getItem('quickdine_token'))
  const [loading, setLoading] = useState(true)
  const [logoutReason, setLogoutReason] = useState('')
  const expiryTimer = useRef(null)
  const loggingOut = useRef(false)

  // AUTH MODAL — global sign-in/sign-up dialog. { open, tab: 'signin' |
  // 'signup', redirectTo: string | null }. Opening it never changes the
  // URL; after a successful login/register the modal closes and the user
  // goes to redirectTo (if set) or stays on the current page.
  const [authModal, setAuthModal] = useState({ open: false, tab: 'signin', redirectTo: null })
  const openAuthModal = useCallback((tab = 'signin', redirectTo = null) => {
    setAuthModal({ open: true, tab: tab === 'signup' ? 'signup' : 'signin', redirectTo: redirectTo || null })
  }, [])
  const closeAuthModal = useCallback(() => {
    setAuthModal((prev) => ({ ...prev, open: false }))
    setLogoutReason('')
  }, [])

  const clearSession = useCallback(() => {
    setUser(null)
    setToken(null)
    localStorage.removeItem('quickdine_user')
    localStorage.removeItem('quickdine_token')
    if (expiryTimer.current) {
      clearTimeout(expiryTimer.current)
      expiryTimer.current = null
    }
  }, [])

  // logout(reason?) — with a reason this is an AUTO-logout: the reason is
  // stored and the sign-in modal opens on top of the current page showing
  // it (no navigation to /login). Without a reason this is a manual logout
  // and the caller decides where to go. Either way the server session is
  // ended best-effort first (POST /api/auth/logout): failures are ignored,
  // e.g. when already logged out or offline.
  const logout = useCallback(
    (reason) => {
      if (loggingOut.current && reason) return
      if (reason) loggingOut.current = true
      try {
        const p = authApi.logout()
        if (p && typeof p.catch === 'function') p.catch(() => {})
      } catch {
        // Never let the server call block local logout.
      }
      clearSession()
      if (reason) {
        setLogoutReason(reason)
        openAuthModal('signin')
        // Allow a future auto-logout after the user logs in again.
        setTimeout(() => {
          loggingOut.current = false
        }, 0)
      }
    },
    [clearSession, openAuthModal],
  )

  // Global 401 handling (see services/api.js): any data/action call that
  // comes back 401 while a session token is stored means the session died
  // server-side — clear it and open the sign-in modal with the expired
  // message, exactly like the JWT-expiry auto-logout. If no token is
  // stored there is nothing to expire, so do nothing.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (localStorage.getItem('quickdine_token')) logout(SESSION_EXPIRED_MESSAGE)
    })
    return () => setUnauthorizedHandler(null)
  }, [logout])

  // Schedule auto-logout at the JWT's real expiry. The backend default is
  // now 2h (JWT_EXPIRES_IN) but the timer always uses the actual token exp,
  // never a hardcoded duration. If the token carries no exp, fall back to
  // GET /api/auth/session, which returns expiresAt as an ISO string.
  const scheduleExpiryLogout = useCallback(
    (sessionToken) => {
      if (expiryTimer.current) clearTimeout(expiryTimer.current)
      const schedule = (expiresAtMs) => {
        if (!expiresAtMs) return
        const delay = expiresAtMs - Date.now()
        if (delay <= 0) {
          logout(SESSION_EXPIRED_MESSAGE)
          return
        }
        expiryTimer.current = setTimeout(() => logout(SESSION_EXPIRED_MESSAGE), delay)
      }
      const expMs = decodeTokenExp(sessionToken)
      if (expMs) {
        schedule(expMs)
        return
      }
      authApi
        .session()
        .then(({ data }) => {
          const expiresAt = data?.expiresAt || data?.user?.expiresAt
          if (expiresAt) schedule(new Date(expiresAt).getTime())
        })
        .catch(() => {})
    },
    [logout],
  )

  const saveSession = (sessionUser, sessionToken) => {
    setUser(sessionUser)
    setToken(sessionToken)
    localStorage.setItem('quickdine_user', JSON.stringify(sessionUser))
    localStorage.setItem('quickdine_token', sessionToken)
    setLogoutReason('')
    scheduleExpiryLogout(sessionToken)
  }

  useEffect(() => {
    let cancelled = false
    async function loadMe() {
      if (!token) {
        setLoading(false)
        return
      }
      try {
        const { data } = await authApi.me()
        if (!cancelled) {
          setUser(data.user || data)
          scheduleExpiryLogout(token)
        }
      } catch {
        if (!cancelled) clearSession()
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadMe()
    return () => {
      cancelled = true
    }
  }, [token, clearSession, scheduleExpiryLogout])

  // AUTO-LOGOUT — BOOKING-SLOT RULE:
  // While logged in, check every 60 seconds whether the user has a CONFIRMED
  // booking for TODAY whose timeSlot end time has already passed (e.g. slot
  // "19:00-21:00" ends at 21:00 local time). If so, log them out with the
  // slot-ended message. Only today's confirmed bookings count — future
  // bookings never trigger this, and cancelled/completed bookings don't
  // either. There are no exceptions to this rule (not even while the user is
  // on a payment step for that booking).
  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    const checkSlot = async () => {
      try {
        const { data } = await bookingApi.my()
        if (cancelled) return
        const bookings = Array.isArray(data?.bookings) ? data.bookings : Array.isArray(data) ? data : []
        const now = new Date()
        const nowMinutes = now.getHours() * 60 + now.getMinutes()
        const ended = bookings.some(
          (b) =>
            b.status === 'confirmed' &&
            isToday(b.date) &&
            slotEndMinutes(b.timeSlot) != null &&
            nowMinutes >= slotEndMinutes(b.timeSlot),
        )
        if (ended && !cancelled) logout(SLOT_ENDED_MESSAGE)
      } catch {
        // A failed bookings fetch must never log the user out; the next
        // 60-second poll retries.
      }
    }
    checkSlot()
    const interval = setInterval(checkSlot, 60 * 1000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [token, logout])

  const login = async (email, password, options = {}) => {
    const allowAdmin = options.allowAdmin === true
    const { data } = await authApi.login({ email, password })
    const loggedInUser = data.user
    // Inspect the role BEFORE saving the session: an admin account must
    // never be signed in through the customer modal, and a non-admin
    // account must never be signed in through the Admin Console.
    if (loggedInUser?.role === 'admin' && !allowAdmin) {
      const err = new Error('This is an administrator account. Please sign in at the Admin Console.')
      err.code = 'ADMIN_ACCOUNT'
      throw err
    }
    if (allowAdmin && loggedInUser?.role !== 'admin') {
      const err = new Error('This login is for administrators.')
      err.code = 'NOT_ADMIN'
      throw err
    }
    saveSession(loggedInUser, data.token)
    return loggedInUser
  }

  const register = async (name, email, password, role) => {
    const { data } = await authApi.register({ name, email, password, role })
    saveSession(data.user, data.token)
    return data.user
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        register,
        logout,
        logoutReason,
        authModal,
        openAuthModal,
        closeAuthModal,
        isAuthenticated: !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export { apiErrorMessage }
