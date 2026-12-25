import { useEffect, useRef } from 'react'
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import Navbar from './components/Navbar.jsx'
import AuthModal from './components/AuthModal.jsx'
import { useAuth } from './context/AuthContext.jsx'
import { wakeBackend } from './services/api.js'
import Home from './pages/Home.jsx'
import Restaurants from './pages/Restaurants.jsx'
import RestaurantDetail from './pages/RestaurantDetail.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import MyBookings from './pages/MyBookings.jsx'
import OwnerDashboard from './pages/OwnerDashboard.jsx'
import AdminDashboard from './pages/AdminDashboard.jsx'
import AdminLogin from './pages/AdminLogin.jsx'

function ProtectedRoute({ children, roles }) {
  const { user, loading, isAuthenticated, openAuthModal, authModal } = useAuth()
  const location = useLocation()
  const openedRef = useRef(false)
  // Unauthenticated: open the auth modal (SIGN UP tab) with the attempted
  // path stored as the redirect destination, and render the Discover page
  // behind the modal. The URL stays on the attempted path; after a
  // successful login the modal sends the user there. The modal is opened
  // once per mount so closing it does not immediately reopen it.
  useEffect(() => {
    if (!loading && !isAuthenticated && !openedRef.current && !authModal.open) {
      openedRef.current = true
      openAuthModal('signup', location.pathname)
    }
  }, [loading, isAuthenticated, openAuthModal, authModal.open, location.pathname])
  if (loading) return <main className="container page"><p className="muted">Loading…</p></main>
  if (!isAuthenticated) return <Home />
  if (roles && !roles.includes(user?.role)) return <Navigate to="/" replace />
  return children
}

export default function App() {
  // Start waking the sleeping free-tier backend as soon as the app loads.
  useEffect(() => {
    wakeBackend()
  }, [])

  return (
    <div className="app">
      <Navbar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<Restaurants />} />
        <Route path="/restaurants" element={<Navigate to="/search" replace />} />
        <Route path="/restaurant/:id" element={<RestaurantDetail />} />
        <Route path="/restaurants/:id" element={<RestaurantDetail />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route
          path="/my-bookings"
          element={
            <ProtectedRoute roles={['customer']}>
              <MyBookings />
            </ProtectedRoute>
          }
        />
        <Route
          path="/owner"
          element={
            <ProtectedRoute roles={['owner']}>
              <OwnerDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute roles={['admin']}>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AuthModal />
      <footer className="footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div className="footer-brand">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 18h18" />
                  <path d="M5 18a7 7 0 0 1 14 0" />
                  <path d="M12 11V9" />
                  <circle cx="12" cy="8" r="1" />
                </svg>
                QuickDine
              </div>
              <p>
                Connecting discerning palates with the world&rsquo;s most exceptional
                culinary experiences.
              </p>
              <div className="footer-social">
                <Link to="/" aria-label="Website">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z" /></svg>
                </Link>
                <a href="mailto:support@example.com" aria-label="Email">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                </a>
              </div>
            </div>
            <div>
              <h4>Company</h4>
              <ul>
                <li>About Us</li>
                <li><Link to="/register">Partner with Us</Link></li>
                <li>Careers</li>
              </ul>
            </div>
            <div>
              <h4>Legal</h4>
              <ul>
                <li>Terms of Service</li>
                <li>Privacy Policy</li>
                <li>Cookies</li>
              </ul>
            </div>
            <div>
              <h4>Contact</h4>
              <ul>
                <li><a href="mailto:support@example.com">support@example.com</a></li>
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 QuickDine. All rights reserved.</span>
            <span className="footer-bottom-links">
              <span>Terms</span>
              <span>Privacy</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  )
}
