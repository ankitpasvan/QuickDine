import { useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import Home from './Home.jsx'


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
