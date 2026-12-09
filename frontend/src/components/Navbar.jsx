import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { notificationApi, apiErrorMessage } from '../services/api'
import { toList } from '../pages/Home.jsx'

export default function Navbar() {
  const { user, logout, isAuthenticated, openAuthModal } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [bellOpen, setBellOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const bellRef = useRef(null)

  // Transparent over the homepage hero; white once scrolled past it, and
  // always white on every other page (screenshot-verified spec).
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const transparent = location.pathname === '/' && !scrolled

  const loadNotifications = useCallback(async () => {
    try {
      const { data } = await notificationApi.my()
      setNotifications(toList(data, 'notifications'))
    } catch {
      // Notifications are non-critical: keep the last known list (or an
      // empty list) instead of breaking the navbar.
      setNotifications((prev) => prev)
    }
  }, [])

  // Poll notifications every 60 seconds while logged in.
  useEffect(() => {
    if (!isAuthenticated) {
      setNotifications([])
      return undefined
    }
    loadNotifications()
    const interval = setInterval(loadNotifications, 60 * 1000)
    return () => clearInterval(interval)
  }, [isAuthenticated, loadNotifications])

  // Close the dropdown when clicking outside it.
  useEffect(() => {
    if (!bellOpen) return undefined
    const onClick = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [bellOpen])

  const unread = notifications.filter((n) => !n.isRead && !n.read).length

  const markAllRead = async () => {
    try {
      await notificationApi.markAllRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, read: true })))
    } catch (err) {
      alert(apiErrorMessage(err))
    }
  }

  const markOneRead = async (n) => {
    const id = n._id || n.id
    if (!id || n.isRead || n.read) return
    try {
      await notificationApi.markRead(id)
      setNotifications((prev) =>
        prev.map((item) => ((item._id || item.id) === id ? { ...item, isRead: true, read: true } : item)),
      )
    } catch {
      // Non-critical; leave the item unread.
    }
  }

  const handleLogout = () => {
    logout()
    setOpen(false)
    setBellOpen(false)
    navigate('/')
  }

  const close = () => setOpen(false)

  return (
    <header className={`navbar${transparent ? ' navbar-transparent' : ' navbar-solid'}`}>
      <div className="container nav-inner">
        <Link to="/" className="brand" onClick={close}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 18h18" />
            <path d="M5 18a7 7 0 0 1 14 0" />
            <path d="M12 11V9" />
            <circle cx="12" cy="8" r="1" />
          </svg>
          QuickDine
        </Link>
        <button
          className="nav-toggle"
          type="button"
          aria-label="Toggle navigation"
          onClick={() => setOpen((v) => !v)}
        >
          ☰
        </button>
        <nav className={`nav-links ${open ? 'open' : ''}`}>
          <NavLink to="/" end onClick={close}>
            Discover
          </NavLink>
          <NavLink to="/search" onClick={close}>
            Restaurants
          </NavLink>
          <NavLink
            to="/my-bookings"
            onClick={(e) => {
              close()
              if (!isAuthenticated) {
                // Stay on the current page; the auth modal opens on top
                // (SIGN UP tab) and returns here after login.
                e.preventDefault()
                openAuthModal('signup', '/my-bookings')
              }
            }}
          >
            My Bookings
          </NavLink>
          {isAuthenticated && user?.role === 'owner' && (
            <NavLink to="/owner" onClick={close}>
              Owner Dashboard
            </NavLink>
          )}
          {isAuthenticated && user?.role === 'admin' && (
            <NavLink to="/admin" onClick={close}>
              Admin Dashboard
            </NavLink>
          )}
          {isAuthenticated && (
            <div className="notif-wrap" ref={bellRef}>
              <button
                type="button"
                className="notif-bell"
                aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
                aria-expanded={bellOpen}
                onClick={() => setBellOpen((v) => !v)}
              >
                🔔
                {unread > 0 && <span className="notif-count">{unread > 99 ? '99+' : unread}</span>}
              </button>
              {bellOpen && (
                <div className="notif-dropdown card">
                  <div className="notif-head">
                    <strong>Notifications</strong>
                    <button type="button" className="btn btn-outline btn-sm" onClick={markAllRead} disabled={unread === 0}>
                      Mark all read
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="muted" style={{ margin: '8px 0 0' }}>No notifications yet.</p>
                  ) : (
                    <ul className="notif-list">
                      {notifications.slice(0, 10).map((n) => {
                        const isUnread = !n.isRead && !n.read
                        return (
                          <li
                            key={n._id || n.id || n.createdAt}
                            className={isUnread ? 'notif-unread' : ''}
                            onClick={() => markOneRead(n)}
                          >
                            <strong>{n.title || 'Notification'}</strong>
                            {(n.message || n.body) && <p>{n.message || n.body}</p>}
                            {n.createdAt && (
                              <span className="muted">{new Date(n.createdAt).toLocaleString('en-IN')}</span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
          {isAuthenticated ? (
            <>
              <span className="nav-user">{user?.name || user?.email}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <>
              <NavLink
                to="/login"
                className="nav-signin"
                onClick={(e) => {
                  // Modal opens on top of the current page; the URL does
                  // not change. /login only exists as a fallback route.
                  e.preventDefault()
                  close()
                  openAuthModal('signin')
                }}
              >
                Sign In
              </NavLink>
              <Link
                to="/register"
                className={`btn btn-sm${transparent ? ' btn-signup-hero' : ' btn-primary'}`}
                onClick={(e) => {
                  e.preventDefault()
                  close()
                  openAuthModal('signup')
                }}
              >
                Sign Up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}
