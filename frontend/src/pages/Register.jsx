import { useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import Home from './Home.jsx'

// /register exists only as a fallback route (e.g. a bookmark or a direct
// URL). The default experience is the auth modal on top of the current
// page, so this route opens the modal on the SIGN UP tab and shows the
// Discover page behind it. Closing the modal navigates back to /.
export default function Register() {
  const { openAuthModal, authModal, isAuthenticated } = useAuth()
  const openedRef = useRef(false)
  useEffect(() => {
    if (!openedRef.current && !isAuthenticated && !authModal.open) {
      openedRef.current = true
      openAuthModal('signup')
    }
  }, [openAuthModal, authModal.open, isAuthenticated])
  return <Home />
}
