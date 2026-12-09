import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { authApi, bookingApi, apiErrorMessage, setUnauthorizedHandler } from '../services/api'

const AuthContext = createContext(null)

export const SESSION_EXPIRED_MESSAGE = 'Session expired, please login again'
export const SLOT_ENDED_MESSAGE = 'Your booking time slot has ended, you have been logged out'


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


  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (localStorage.getItem('quickdine_token')) logout(SESSION_EXPIRED_MESSAGE)
    })
    return () => setUnauthorizedHandler(null)
  }, [logout])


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
