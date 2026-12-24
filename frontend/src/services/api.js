import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('quickdine_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Global 401 handling: a handler registered by AuthContext (via
// setUnauthorizedHandler) clears the session and opens the sign-in modal.
// Auth endpoints are excluded — a failed sign-in must not pop a
// "session expired" modal, and /auth/me + /auth/session are session
// validation calls whose 401 is already handled by AuthContext itself.
let unauthorizedHandler = null
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : null
}
const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/me', '/auth/session']
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error?.config?.url || ''
    const isAuthEndpoint = AUTH_ENDPOINTS.some((path) => url.includes(path))
    if (error?.response?.status === 401 && !isAuthEndpoint && unauthorizedHandler) {
      unauthorizedHandler()
    }
    return Promise.reject(error)
  },
)

export const authApi = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  session: () => api.get('/auth/session'),
  logout: () => api.post('/auth/logout'),
}

export const reviewApi = {
  listForRestaurant: (restaurantId) => api.get(`/restaurants/${restaurantId}/reviews`),
  create: (restaurantId, data) => api.post(`/restaurants/${restaurantId}/reviews`, data),
  my: () => api.get('/reviews/my'),
  remove: (id) => api.delete(`/reviews/${id}`),
}

export const menuApi = {
  listForRestaurant: (restaurantId) => api.get(`/restaurants/${restaurantId}/menu`),
  create: (restaurantId, data) => api.post(`/restaurants/${restaurantId}/menu`, data),
  update: (id, data) => api.put(`/menu/${id}`, data),
  remove: (id) => api.delete(`/menu/${id}`),
}

export const paymentApi = {
  // Razorpay order for a booking. Backend returns
  // { orderId, amount (paise), currency, keyId, bookingId }.
  // Returns 503 while Razorpay keys are not configured.
  createOrder: (bookingId) => api.post('/payments/create-order', { bookingId }),
  // Verify a completed Razorpay payment. Body:
  // { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId }.
  verify: (payload) => api.post('/payments/verify', payload),
  my: () => api.get('/payments/my'),
  forBooking: (bookingId) => api.get(`/payments/booking/${bookingId}`),
  // PhonePe redirect gateway. POST returns
  // { success, gateway:'phonepe', redirectUrl, bookingId, paymentId, amount, merchantTransactionId }.
  // Returns 503 while PhonePe is not configured on the backend.
  createPhonePeOrder: (bookingId) => api.post('/payments/phonepe/create', { bookingId }),
  // After returning from PhonePe, confirm the real status here — the
  // ?payment= query param alone never proves payment.
  // Returns { success, status:'confirmed'|'pending'|'failed', booking, payment }.
  phonePeStatus: (bookingId) => api.get(`/payments/phonepe/status/${bookingId}`),
  // Paytm redirect gateway. POST returns
  // { success, gateway:'paytm', txnUrl, formParams:{mid, orderId, txnToken}, bookingId, paymentId, amount, orderId }.
  // Returns 503 while Paytm is not configured on the backend.
  createPaytmOrder: (bookingId) => api.post('/payments/paytm/create', { bookingId }),
  // After returning from Paytm, confirm the real status here — the
  // ?payment= query param alone never proves payment.
  // Returns { success, status:'confirmed'|'pending'|'failed', booking, payment }.
  paytmStatus: (bookingId) => api.get(`/payments/paytm/status/${bookingId}`),
}

export const waitlistApi = {
  join: (data) => api.post('/waitlist', data),
  my: () => api.get('/waitlist/my'),
  forRestaurant: (restaurantId) => api.get(`/waitlist/restaurant/${restaurantId}`),
  cancel: (id) => api.put(`/waitlist/${id}/cancel`),
}

export const notificationApi = {
  my: () => api.get('/notifications/my'),
  markRead: (id) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
}

export const restaurantApi = {
  list: (params) => api.get('/restaurants', { params }),
  get: (id) => api.get(`/restaurants/${id}`),
  create: (data) => api.post('/restaurants', data),
  update: (id, data) => api.put(`/restaurants/${id}`, data),
  remove: (id) => api.delete(`/restaurants/${id}`),
  mine: () => api.get('/restaurants/owner/mine'),
  tables: (id) => api.get(`/restaurants/${id}/tables`),
  addTable: (id, data) => api.post(`/restaurants/${id}/tables`, data),
  // Image upload uses fetch (not the axios instance) so the browser sets
  // the multipart boundary itself — the axios default JSON Content-Type
  // would break FormData uploads.
  uploadImage: async (id, file) => {
    const form = new FormData()
    form.append('image', file)
    const token = localStorage.getItem('quickdine_token')
    const res = await fetch(`${api.defaults.baseURL}/restaurants/${id}/image`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.message || 'Image upload failed')
    return { data }
  },
}

export const bookingApi = {
  create: (data) => api.post('/bookings', data),
  my: () => api.get('/bookings/my'),
  owner: () => api.get('/bookings/owner'),
  cancel: (id) => api.put(`/bookings/${id}/cancel`),
  updateStatus: (id, status) => api.put(`/bookings/${id}/status`, { status }),
}

export const adminApi = {
  pendingRestaurants: () => api.get('/admin/restaurants/pending'),
  approveRestaurant: (id) => api.put(`/admin/restaurants/${id}/approve`),
  rejectRestaurant: (id) => api.put(`/admin/restaurants/${id}/reject`),
  users: () => api.get('/admin/users'),
  createAdmin: (data) => api.post('/admin/users', data),
  bookings: () => api.get('/admin/bookings'),
  stats: () => api.get('/admin/stats'),
}

export function apiErrorMessage(err) {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    'Something went wrong. Please try again.'
  )
}

export default api
