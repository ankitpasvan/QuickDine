import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { apiErrorMessage } from '../services/api'
import { EnvelopeIcon, LockIcon, EyeIcon } from './icons.jsx'
import './AuthModal.css'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M5 5l14 14M19 5 5 19" />
    </svg>
  )
}

export default function AuthModal() {
  const { authModal, closeAuthModal, login, register, logoutReason } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [tab, setTab] = useState('signin')
  // Sign-in form state.
  const [siEmail, setSiEmail] = useState('')
  const [siPassword, setSiPassword] = useState('')
  const [showSiPassword, setShowSiPassword] = useState(false)
  // Sign-up form state.
  const [suName, setSuName] = useState('')
  const [suEmail, setSuEmail] = useState('')
  const [suPassword, setSuPassword] = useState('')
  const [suConfirm, setSuConfirm] = useState('')
  const [showSuPassword, setShowSuPassword] = useState(false)
  const [showSuConfirm, setShowSuConfirm] = useState(false)
  // Sign-up role: 'customer' (default) or 'owner'. There is no admin
  // option here — admin accounts are provisioned from the Admin Console.
  const [suRole, setSuRole] = useState('customer')
  const [error, setError] = useState('')
  const [isAdminAccount, setIsAdminAccount] = useState(false)
  const [busy, setBusy] = useState(false)
  const emailRef = useRef(null)
  const wasOpenRef = useRef(false)

  const isOpen = authModal.open

  // Reset the form whenever the modal opens (or the tab changes via context).
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setTab(authModal.tab)
      setError('')
      setIsAdminAccount(false)
      setBusy(false)
      setShowSiPassword(false)
      setShowSuPassword(false)
      setShowSuConfirm(false)
      setSuRole('customer')
      if (emailRef.current) emailRef.current.focus()
    }
    wasOpenRef.current = isOpen
  }, [isOpen, authModal.tab])

  // If the modal is already open and something asks for the other tab
  // (e.g. a protected route), follow the requested tab.
  useEffect(() => {
    if (isOpen) setTab(authModal.tab)
  }, [isOpen, authModal.tab])

  // Close on Escape and lock body scroll while open.
  useEffect(() => {
    if (!isOpen) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') handleClose()
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  if (!isOpen) return null

  function handleClose() {
    closeAuthModal()
    // The /login and /register routes only exist as modal fallbacks: closing
    // the modal there must not leave a bare page behind.
    if (location.pathname === '/login' || location.pathname === '/register') {
      navigate('/', { replace: true })
    }
  }

  function goToAdminConsole() {
    closeAuthModal()
    navigate('/admin/login')
  }

  function switchTab(nextTab) {
    setTab(nextTab)
    setError('')
    setIsAdminAccount(false)
  }

  // After a successful sign-in/sign-up: close the modal, then go to the
  // stored destination (e.g. /my-bookings) if there is one, else an owner
  // goes to /owner, otherwise stay on the current page — the URL never
  // changes just for opening the modal.
  function finishAuth(loggedInUser) {
    const dest = authModal.redirectTo
    closeAuthModal()
    if (dest) navigate(dest)
    else if (loggedInUser?.role === 'owner') navigate('/owner')
  }

  async function onSignIn(e) {
    e.preventDefault()
    setError('')
    setIsAdminAccount(false)
    if (!EMAIL_RE.test(siEmail.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    if (!siPassword) {
      setError('Please enter your password.')
      return
    }
    setBusy(true)
    try {
      const user = await login(siEmail.trim(), siPassword)
      finishAuth(user)
    } catch (err) {
      if (err?.code === 'ADMIN_ACCOUNT') {
        setError(err.message)
        setIsAdminAccount(true)
      } else {
        setError(apiErrorMessage(err))
      }
    } finally {
      setBusy(false)
    }
  }

  async function onSignUp(e) {
    e.preventDefault()
    setError('')
    setIsAdminAccount(false)
    if (!suName.trim()) {
      setError('Please enter your full name.')
      return
    }
    if (!EMAIL_RE.test(suEmail.trim())) {
      setError('Please enter a valid email address.')
      return
    }
    if (suPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (suPassword !== suConfirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      // Register with the chosen role — 'customer' or 'owner' only. Admin
      // accounts are never created from this form.
      const user = await register(suName.trim(), suEmail.trim(), suPassword, suRole)
      finishAuth(user)
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-modal-overlay" onClick={handleClose} role="presentation">
      <div
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-label={tab === 'signin' ? 'Sign in' : 'Sign up'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-tabs">
          <button
            type="button"
            className={`auth-modal-tab${tab === 'signin' ? ' active' : ''}`}
            onClick={() => switchTab('signin')}
          >
            SIGN IN
          </button>
          <button
            type="button"
            className={`auth-modal-tab${tab === 'signup' ? ' active' : ''}`}
            onClick={() => switchTab('signup')}
          >
            SIGN UP
          </button>
          <button type="button" className="auth-modal-close" aria-label="Close" onClick={handleClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="auth-modal-body">
          {tab === 'signin' ? (
            <>
              <h2 className="auth-modal-title">Welcome to QuickDine</h2>
              <p className="auth-modal-subhead">Access your exclusive reservations and curated dining profile.</p>
              {logoutReason && <div className="alert alert-error">{logoutReason}</div>}
              <form onSubmit={onSignIn} noValidate>
                <label className="auth-modal-label" htmlFor="auth-si-email">EMAIL ADDRESS</label>
                <div className="auth-modal-field">
                  <span className="auth-modal-field-icon"><EnvelopeIcon /></span>
                  <input
                    id="auth-si-email"
                    ref={emailRef}
                    type="email"
                    value={siEmail}
                    onChange={(e) => setSiEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </div>
                <label className="auth-modal-label" htmlFor="auth-si-password">PASSWORD</label>
                <div className="auth-modal-field">
                  <span className="auth-modal-field-icon"><LockIcon /></span>
                  <input
                    id="auth-si-password"
                    type={showSiPassword ? 'text' : 'password'}
                    value={siPassword}
                    onChange={(e) => setSiPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-modal-eye"
                    aria-label={showSiPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowSiPassword((v) => !v)}
                  >
                    <EyeIcon off={showSiPassword} />
                  </button>
                </div>
                {error && <div className="alert alert-error">{error}</div>}
                {isAdminAccount && (
                  <button type="button" className="btn btn-primary btn-block auth-modal-submit" onClick={goToAdminConsole}>
                    Go to Admin Console
                  </button>
                )}
                <button className="btn btn-primary btn-block auth-modal-submit" type="submit" disabled={busy}>
                  {busy ? 'Signing in…' : 'LOGIN'}
                </button>
              </form>
              <p className="auth-modal-terms">
                By signing in, you agree to our{' '}
                <button type="button" className="auth-modal-terms-link" onClick={(e) => e.preventDefault()}>
                  Terms of Service
                </button>
                .
              </p>
            </>
          ) : (
            <>
              <h2 className="auth-modal-title">Create Your Account</h2>
              <p className="auth-modal-subhead">Join QuickDine to unlock exclusive dining experiences.</p>
              <form onSubmit={onSignUp} noValidate>
                <p className="auth-modal-label" id="auth-su-role-label">I AM JOINING AS</p>
                <div className="auth-modal-role" role="group" aria-labelledby="auth-su-role-label">
                  <button
                    type="button"
                    className={`auth-modal-role-option${suRole === 'customer' ? ' selected' : ''}`}
                    aria-pressed={suRole === 'customer'}
                    onClick={() => setSuRole('customer')}
                  >
                    Customer
                    <span>Book tables</span>
                  </button>
                  <button
                    type="button"
                    className={`auth-modal-role-option${suRole === 'owner' ? ' selected' : ''}`}
                    aria-pressed={suRole === 'owner'}
                    onClick={() => setSuRole('owner')}
                  >
                    Restaurant Owner
                    <span>List &amp; manage restaurants</span>
                  </button>
                </div>
                <label className="auth-modal-label" htmlFor="auth-su-name">FULL NAME</label>
                <div className="auth-modal-field">
                  <input
                    id="auth-su-name"
                    type="text"
                    value={suName}
                    onChange={(e) => setSuName(e.target.value)}
                    placeholder="John Doe"
                    autoComplete="name"
                    required
                  />
                </div>
                <label className="auth-modal-label" htmlFor="auth-su-email">EMAIL ADDRESS</label>
                <div className="auth-modal-field">
                  <span className="auth-modal-field-icon"><EnvelopeIcon /></span>
                  <input
                    id="auth-su-email"
                    ref={emailRef}
                    type="email"
                    value={suEmail}
                    onChange={(e) => setSuEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </div>
                <label className="auth-modal-label" htmlFor="auth-su-password">PASSWORD</label>
                <div className="auth-modal-field">
                  <span className="auth-modal-field-icon"><LockIcon /></span>
                  <input
                    id="auth-su-password"
                    type={showSuPassword ? 'text' : 'password'}
                    value={suPassword}
                    onChange={(e) => setSuPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    className="auth-modal-eye"
                    aria-label={showSuPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowSuPassword((v) => !v)}
                  >
                    <EyeIcon off={showSuPassword} />
                  </button>
                </div>
                <label className="auth-modal-label" htmlFor="auth-su-confirm">CONFIRM PASSWORD</label>
                <div className="auth-modal-field">
                  <span className="auth-modal-field-icon"><LockIcon /></span>
                  <input
                    id="auth-su-confirm"
                    type={showSuConfirm ? 'text' : 'password'}
                    value={suConfirm}
                    onChange={(e) => setSuConfirm(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-modal-eye"
                    aria-label={showSuConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    onClick={() => setShowSuConfirm((v) => !v)}
                  >
                    <EyeIcon off={showSuConfirm} />
                  </button>
                </div>
                {error && <div className="alert alert-error">{error}</div>}
                <button className="btn btn-primary btn-block auth-modal-submit" type="submit" disabled={busy}>
                  {busy ? 'Creating account…' : 'CREATE ACCOUNT'}
                </button>
              </form>
              <p className="auth-modal-terms">
                By creating an account, you agree to our{' '}
                <button type="button" className="auth-modal-terms-link" onClick={(e) => e.preventDefault()}>
                  Terms of Service
                </button>
                .
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
