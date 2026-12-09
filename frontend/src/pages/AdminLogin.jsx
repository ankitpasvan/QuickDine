import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { apiErrorMessage } from '../services/api'
import { EnvelopeIcon, LockIcon, EyeIcon } from '../components/icons.jsx'
import '../components/AdminLogin.css'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function AdminLogin() {
  const { login, user, isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Already signed in as an admin: go straight to the dashboard.
  useEffect(() => {
    if (isAuthenticated && user?.role === 'admin') {
      navigate('/admin', { replace: true })
    }
  }, [isAuthenticated, user, navigate])

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    if (!EMAIL_RE.test(email.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    if (!password) {
      setError('Please enter your password.')
      return
    }
    setBusy(true)
    try {
      await login(email.trim(), password, { allowAdmin: true })
      navigate('/admin')
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-login-page">
      <div className="admin-login-panel">
        <div className="admin-login-card">
          <p className="admin-login-brand">Admin Console</p>
          <h1 className="admin-login-title">QuickDine Admin Console</h1>
          <p className="admin-login-subhead">Sign in with your administrator account.</p>
          <form onSubmit={onSubmit} noValidate>
            <label className="admin-login-label" htmlFor="admin-login-email">EMAIL ADDRESS</label>
            <div className="admin-login-field">
              <span className="admin-login-field-icon"><EnvelopeIcon /></span>
              <input
                id="admin-login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>
            <label className="admin-login-label" htmlFor="admin-login-password">PASSWORD</label>
            <div className="admin-login-field">
              <span className="admin-login-field-icon"><LockIcon /></span>
              <input
                id="admin-login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="admin-login-eye"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
              >
                <EyeIcon off={showPassword} />
              </button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <button className="btn btn-primary btn-block admin-login-submit" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'SIGN IN'}
            </button>
          </form>
          <p className="admin-login-note">Admin accounts are provisioned by an existing administrator.</p>
          <Link to="/" className="admin-login-back">← Back to QuickDine</Link>
        </div>
      </div>
    </main>
  )
}
