import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { restaurantApi, bookingApi, menuApi, reviewApi, waitlistApi, paymentApi, apiErrorMessage } from '../services/api'
import { toList } from './Home.jsx'
import { bookingName } from './MyBookings.jsx'

const emptyRestaurant = { name: '', description: '', cuisine: '', location: '', priceRange: '₹₹', image: '' }

export default function OwnerDashboard() {
  const [restaurants, setRestaurants] = useState([])
  const [bookings, setBookings] = useState([])
  const [tablesByRestaurant, setTablesByRestaurant] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(emptyRestaurant)
  const [imageFile, setImageFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [uploadingId, setUploadingId] = useState(null)
  const [tableForm, setTableForm] = useState({})
  const [updating, setUpdating] = useState(null)
  const [menuByRestaurant, setMenuByRestaurant] = useState({})
  const [reviewsByRestaurant, setReviewsByRestaurant] = useState({})
  const [waitlistByRestaurant, setWaitlistByRestaurant] = useState({})
  const [paymentsByBooking, setPaymentsByBooking] = useState({})
  const [menuRestaurantId, setMenuRestaurantId] = useState('')
  const [menuForm, setMenuForm] = useState({ name: '', description: '', price: '', category: '', isVeg: true, available: true })
  const [editingMenuId, setEditingMenuId] = useState(null)
  const [menuBusy, setMenuBusy] = useState(false)
  // Restaurant edit form (restaurantApi.update). Only the fields the
  // server allows owners to change: name, description, cuisine, location,
  // address, priceRange, chef, totalSeats, image.
  const [editingRestaurantId, setEditingRestaurantId] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [editSaving, setEditSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [mineRes, bookRes] = await Promise.all([restaurantApi.mine(), bookingApi.owner()])
      const mine = toList(mineRes.data, 'restaurants')
      setRestaurants(mine)
      setBookings(toList(bookRes.data, 'bookings'))
      const tables = {}
      for (const r of mine) {
        try {
          const { data } = await restaurantApi.tables(r._id || r.id)
          tables[r._id || r.id] = toList(data, 'tables')
        } catch {
          tables[r._id || r.id] = []
        }
      }
      setTablesByRestaurant(tables)
      // Menu, reviews and waitlist per own restaurant; payments per booking.
      // Each fetch is guarded so one failing endpoint never breaks the dashboard.
      const menus = {}
      const reviews = {}
      const waitlists = {}
      for (const r of mine) {
        const rid = r._id || r.id
        try {
          const { data } = await menuApi.listForRestaurant(rid)
          menus[rid] = toList(data, 'menu')
        } catch {
          menus[rid] = []
        }
        try {
          const { data } = await reviewApi.listForRestaurant(rid)
          reviews[rid] = toList(data, 'reviews')
        } catch {
          reviews[rid] = []
        }
        try {
          const { data } = await waitlistApi.forRestaurant(rid)
          waitlists[rid] = toList(data, 'waitlist')
        } catch {
          waitlists[rid] = []
        }
      }
      setMenuByRestaurant(menus)
      setReviewsByRestaurant(reviews)
      setWaitlistByRestaurant(waitlists)
      if (!menuRestaurantId && mine.length > 0) setMenuRestaurantId(mine[0]._id || mine[0].id)
      const pays = {}
      const ownerBookings = toList(bookRes.data, 'bookings')
      for (const b of ownerBookings) {
        const bid = b._id || b.id
        try {
          const { data } = await paymentApi.forBooking(bid)
          const list = toList(data, 'payments')
          if (list.length > 0) pays[bid] = list
          else if (data.payment) pays[bid] = [data.payment]
        } catch {
          // No payment for this booking (or endpoint unavailable).
        }
      }
      setPaymentsByBooking(pays)
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const onCreateRestaurant = async (e) => {
    e.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const { data } = await restaurantApi.create(form)
      const created = data.restaurant || data
      const createdId = created._id || created.id
      if (imageFile && createdId) {
        try {
          await restaurantApi.uploadImage(createdId, imageFile)
        } catch (uploadErr) {
          setNotice('Restaurant submitted for approval, but the image upload failed: ' + apiErrorMessage(uploadErr))
          setForm(emptyRestaurant)
          setImageFile(null)
          await load()
          return
        }
      }
      setNotice('Restaurant submitted for approval. It will appear publicly once an admin approves it.')
      setForm(emptyRestaurant)
      setImageFile(null)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const onUploadImage = async (id, file) => {
    if (!file) return
    setError('')
    setNotice('')
    setUploadingId(id)
    try {
      await restaurantApi.uploadImage(id, file)
      setNotice('Restaurant image updated.')
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setUploadingId(null)
    }
  }

  const onStartEditRestaurant = (r) => {
    setEditingRestaurantId(r._id || r.id)
    setEditForm({
      name: r.name || '',
      description: r.description || '',
      cuisine: r.cuisine || '',
      location: r.location || '',
      address: r.address || '',
      priceRange: r.priceRange || '$$',
      chef: r.chef || '',
      totalSeats: r.totalSeats != null ? String(r.totalSeats) : '',
      image: r.image || '',
    })
  }

  const onSaveEditRestaurant = async (e) => {
    e.preventDefault()
    if (!editingRestaurantId || !editForm) return
    setError('')
    setNotice('')
    setEditSaving(true)
    try {
      const payload = {
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        cuisine: editForm.cuisine.trim(),
        location: editForm.location.trim(),
        address: editForm.address.trim(),
        priceRange: editForm.priceRange,
        chef: editForm.chef.trim(),
        totalSeats: editForm.totalSeats === '' ? undefined : Number(editForm.totalSeats),
        image: editForm.image.trim(),
      }
      await restaurantApi.update(editingRestaurantId, payload)
      setNotice('Restaurant updated.')
      setEditingRestaurantId(null)
      setEditForm(null)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setEditSaving(false)
    }
  }

  const onDeleteRestaurant = async (id, name) => {
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return
    try {
      await restaurantApi.remove(id)
      setNotice('Restaurant deleted.')
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    }
  }

  const onAddTable = async (e, restaurantId) => {
    e.preventDefault()
    const f = tableForm[restaurantId] || { tableNumber: '', capacity: 2, type: 'Indoor' }
    if (!f.tableNumber) return
    try {
      await restaurantApi.addTable(restaurantId, {
        tableNumber: Number(f.tableNumber),
        capacity: Number(f.capacity),
        type: f.type,
      })
      setNotice('Table added.')
      setTableForm((prev) => ({ ...prev, [restaurantId]: { tableNumber: '', capacity: 2, type: 'Indoor' } }))
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    }
  }

  const onStatus = async (id, status) => {
    setUpdating(id)
    try {
      await bookingApi.updateStatus(id, status)
      setNotice(`Booking marked ${status}.`)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setUpdating(null)
    }
  }

  const emptyMenuForm = { name: '', description: '', price: '', category: '', isVeg: true, available: true }

  const onSaveMenuItem = async (e) => {
    e.preventDefault()
    if (!menuRestaurantId) return
    setError('')
    setNotice('')
    setMenuBusy(true)
    try {
      const payload = {
        name: menuForm.name.trim(),
        description: menuForm.description.trim(),
        price: Number(menuForm.price),
        category: menuForm.category.trim() || 'Other',
        isVeg: !!menuForm.isVeg,
        available: !!menuForm.available,
      }
      if (editingMenuId) {
        await menuApi.update(editingMenuId, payload)
        setNotice('Menu item updated.')
      } else {
        await menuApi.create(menuRestaurantId, payload)
        setNotice('Menu item added.')
      }
      setMenuForm(emptyMenuForm)
      setEditingMenuId(null)
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setMenuBusy(false)
    }
  }

  const onEditMenuItem = (item) => {
    setEditingMenuId(item._id || item.id)
    setMenuForm({
      name: item.name || '',
      description: item.description || '',
      price: item.price != null ? String(item.price) : '',
      category: item.category || '',
      isVeg: !!item.isVeg,
      available: item.available !== false,
    })
  }

  const onDeleteMenuItem = async (itemId, name) => {
    if (!window.confirm(`Delete menu item "${name}"?`)) return
    try {
      await menuApi.remove(itemId)
      setNotice('Menu item deleted.')
      await load()
    } catch (err) {
      setError(apiErrorMessage(err))
    }
  }

  const ownerReviews = restaurants.flatMap((r) =>
    (reviewsByRestaurant[r._id || r.id] || []).map((rev) => ({ ...rev, restaurantName: r.name })),
  )
  const ownerWaitlist = restaurants.flatMap((r) =>
    (waitlistByRestaurant[r._id || r.id] || []).map((w) => ({ ...w, restaurantName: r.name })),
  )
  const ownerPayments = bookings.flatMap((b) =>
    (paymentsByBooking[b._id || b.id] || []).map((p) => ({
      ...p,
      booking: b,
      restaurantName: b.restaurant?.name || b.restaurantName || 'Restaurant',
    })),
  )
  const menuItems = menuByRestaurant[menuRestaurantId] || []

  return (
    <main className="container page">
      <div className="page-head">
        <p className="eyebrow">Restaurant Owner</p>
        <h1>Owner dashboard</h1>
        <p className="muted">Add restaurants, manage tables, and confirm or decline bookings.</p>
      </div>
      {loading && <p className="muted">Loading dashboard…</p>}
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <section className="dashboard-section">
        <h2>My restaurants</h2>
        {!loading && restaurants.length === 0 && (
          <div className="card empty"><p>You have not added a restaurant yet. Use the form below.</p></div>
        )}
        <div className="list">
          {restaurants.map((r) => {
            const id = r._id || r.id
            const tables = tablesByRestaurant[id] || []
            const tf = tableForm[id] || { tableNumber: '', capacity: 2, type: 'Indoor' }
            return (
              <article key={id} className="card">
                <div className="list-item">
                  <div>
                    <h3>{r.name}</h3>
                    <p className="muted" style={{ margin: 0 }}>
                      {r.cuisine} · {r.location} · {r.priceRange || '₹₹'}
                      {r.rating != null ? ` · ★ ${Number(r.rating).toFixed(1)} (${r.reviewCount ?? 0} reviews)` : ''}
                      {r.totalSeats ? ` · ${r.totalSeats} seats` : ''}
                    </p>
                  </div>
                  <div className="actions">
                    <span className={`badge badge-${r.status || 'pending'}`}>{r.status || 'pending'}</span>
                    <Link className="btn btn-outline btn-sm" to={`/restaurant/${r.slug || id}`}>View page</Link>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => onStartEditRestaurant(r)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => onDeleteRestaurant(id, r.name)}>
                      Delete
                    </button>
                  </div>
                </div>

                {editingRestaurantId === id && editForm && (
                  <form className="card" onSubmit={onSaveEditRestaurant} style={{ marginTop: 16 }}>
                    <h3 style={{ marginTop: 0 }}>Edit restaurant</h3>
                    <div className="form-row">
                      <div>
                        <label htmlFor={`edit-name-${id}`}>Name</label>
                        <input id={`edit-name-${id}`} value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
                      </div>
                      <div>
                        <label htmlFor={`edit-cuisine-${id}`}>Cuisine</label>
                        <input id={`edit-cuisine-${id}`} value={editForm.cuisine} onChange={(e) => setEditForm({ ...editForm, cuisine: e.target.value })} placeholder="French" required />
                      </div>
                    </div>
                    <label htmlFor={`edit-desc-${id}`}>Description</label>
                    <textarea id={`edit-desc-${id}`} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} required />
                    <div className="form-row">
                      <div>
                        <label htmlFor={`edit-location-${id}`}>Location</label>
                        <input id={`edit-location-${id}`} value={editForm.location} onChange={(e) => setEditForm({ ...editForm, location: e.target.value })} placeholder="Manhattan, NY" required />
                      </div>
                      <div>
                        <label htmlFor={`edit-address-${id}`}>Address</label>
                        <input id={`edit-address-${id}`} value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} placeholder="420 Mercer St, New York, NY 10003" />
                      </div>
                    </div>
                    <div className="form-row">
                      <div>
                        <label htmlFor={`edit-price-${id}`}>Price range</label>
                        <select id={`edit-price-${id}`} value={editForm.priceRange} onChange={(e) => setEditForm({ ...editForm, priceRange: e.target.value })}>
                          <option value="$">$ — budget</option>
                          <option value="$$">$$ — moderate</option>
                          <option value="$$$">$$$ — premium</option>
                          <option value="$$$$">$$$$ — luxury</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`edit-chef-${id}`}>Chef</label>
                        <input id={`edit-chef-${id}`} value={editForm.chef} onChange={(e) => setEditForm({ ...editForm, chef: e.target.value })} placeholder="Executive chef name" />
                      </div>
                    </div>
                    <div className="form-row">
                      <div>
                        <label htmlFor={`edit-seats-${id}`}>Total seats</label>
                        <input id={`edit-seats-${id}`} type="number" min="1" value={editForm.totalSeats} onChange={(e) => setEditForm({ ...editForm, totalSeats: e.target.value })} placeholder="20" />
                      </div>
                      <div>
                        <label htmlFor={`edit-image-${id}`}>Image URL</label>
                        <input id={`edit-image-${id}`} type="url" value={editForm.image} onChange={(e) => setEditForm({ ...editForm, image: e.target.value })} placeholder="https://…" />
                      </div>
                    </div>
                    <p className="muted" style={{ margin: '8px 0 0' }}>
                      Rating, review count, featured/exclusive flags and approval status cannot be changed here.
                    </p>
                    <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                      <button className="btn btn-primary" type="submit" disabled={editSaving}>
                        {editSaving ? 'Saving…' : 'Save changes'}
                      </button>
                      <button type="button" className="btn btn-outline" onClick={() => { setEditingRestaurantId(null); setEditForm(null) }}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <h4 style={{ marginTop: 18 }}>Photo</h4>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {r.image && <img src={r.image} alt={r.name} style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 6 }} />}
                  <input
                    type="file" accept="image/*" aria-label={`Upload photo for ${r.name}`}
                    disabled={uploadingId === id}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) onUploadImage(id, f); e.target.value = '' }}
                  />
                  {uploadingId === id && <span className="muted">Uploading…</span>}
                </div>

                <h4 style={{ marginTop: 18 }}>Tables ({tables.length})</h4>
                {tables.length === 0 ? (
                  <p className="muted">No tables yet — add your first table below.</p>
                ) : (
                  <ul className="table-list">
                    {tables.map((t) => (
                      <li key={t._id || t.id}>
                        <span>Table {t.tableNumber} · {t.type || 'Indoor'} · seats {t.capacity}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={(e) => onAddTable(e, id)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                  <input
                    type="number" min="1" placeholder="Table no." aria-label="Table number"
                    style={{ flex: '1 1 110px' }} value={tf.tableNumber}
                    onChange={(e) => setTableForm((p) => ({ ...p, [id]: { ...tf, tableNumber: e.target.value } }))} required
                  />
                  <input
                    type="number" min="1" max="20" placeholder="Capacity" aria-label="Capacity"
                    style={{ flex: '1 1 110px' }} value={tf.capacity}
                    onChange={(e) => setTableForm((p) => ({ ...p, [id]: { ...tf, capacity: e.target.value } }))} required
                  />
                  <select
                    style={{ flex: '1 1 130px' }} value={tf.type} aria-label="Table type"
                    onChange={(e) => setTableForm((p) => ({ ...p, [id]: { ...tf, type: e.target.value } }))}
                  >
                    <option>Indoor</option>
                    <option>Outdoor</option>
                    <option>VIP</option>
                  </select>
                  <button className="btn btn-primary btn-sm" type="submit">Add table</button>
                </form>
              </article>
            )
          })}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Add a restaurant</h2>
        <form className="card" onSubmit={onCreateRestaurant}>
          <div className="form-row">
            <div>
              <label htmlFor="r-name">Name</label>
              <input id="r-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div>
              <label htmlFor="r-cuisine">Cuisine</label>
              <input id="r-cuisine" value={form.cuisine} onChange={(e) => setForm({ ...form, cuisine: e.target.value })} placeholder="French" required />
            </div>
          </div>
          <label htmlFor="r-desc">Description</label>
          <textarea id="r-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <div className="form-row">
            <div>
              <label htmlFor="r-location">Location</label>
              <input id="r-location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Manhattan, NY" required />
            </div>
            <div>
              <label htmlFor="r-price">Price range</label>
              <select id="r-price" value={form.priceRange} onChange={(e) => setForm({ ...form, priceRange: e.target.value })}>
                <option value="₹">₹ — budget</option>
                <option value="₹₹">₹₹ — moderate</option>
                <option value="₹₹₹">₹₹₹ — premium</option>
                <option value="₹₹₹₹">₹₹₹₹ — luxury</option>
              </select>
            </div>
          </div>
          <label htmlFor="r-image">Image URL (optional)</label>
          <input id="r-image" type="url" value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} placeholder="https://…" />
          <label htmlFor="r-image-file">Or upload an image (JPEG/PNG/WebP, max 5 MB)</label>
          <input
            id="r-image-file" type="file" accept="image/*"
            onChange={(e) => setImageFile(e.target.files?.[0] || null)}
          />
          {imageFile && <p className="muted" style={{ margin: '4px 0 0' }}>Selected: {imageFile.name}</p>}
          <div style={{ marginTop: 16 }}>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Submitting…' : 'Submit restaurant for approval'}
            </button>
          </div>
        </form>
      </section>

      <section className="dashboard-section">
        <h2>Bookings for my restaurants</h2>
        {bookings.length === 0 && !loading && (
          <div className="card empty"><p>No bookings for your restaurants yet.</p></div>
        )}
        <div className="list">
          {bookings.map((b) => {
            const id = b._id || b.id
            return (
              <article key={id} className="card list-item">
                <div>
                  <h3>{bookingName(b)}</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    {b.date ? new Date(b.date).toLocaleDateString('en-IN') : ''} · {b.timeSlot} · {b.guests} guests
                    {b.table?.tableNumber ? ` · Table ${b.table.tableNumber}` : ''}
                    {b.user?.name ? ` · ${b.user.name}` : ''}
                  </p>
                  {b.specialRequests && <p style={{ margin: '4px 0 0' }}>Note: {b.specialRequests}</p>}
                </div>
                <div className="actions">
                  <span className={`badge badge-${b.status || 'pending'}`}>{b.status || 'pending'}</span>
                  {b.status !== 'confirmed' && (
                    <button type="button" className="btn btn-primary btn-sm" disabled={updating === id} onClick={() => onStatus(id, 'confirmed')}>
                      Confirm
                    </button>
                  )}
                  {b.status !== 'cancelled' && (
                    <button type="button" className="btn btn-danger btn-sm" disabled={updating === id} onClick={() => onStatus(id, 'cancelled')}>
                      Decline
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>
      <section className="dashboard-section">
        <h2>Menu manager</h2>
        {restaurants.length === 0 ? (
          <div className="card empty"><p>Add a restaurant first to manage its menu.</p></div>
        ) : (
          <>
            <label htmlFor="menu-restaurant">Restaurant</label>
            <select
              id="menu-restaurant"
              value={menuRestaurantId}
              onChange={(e) => { setMenuRestaurantId(e.target.value); setMenuForm(emptyMenuForm); setEditingMenuId(null) }}
            >
              {restaurants.map((r) => (
                <option key={r._id || r.id} value={r._id || r.id}>{r.name}</option>
              ))}
            </select>
            {menuItems.length === 0 ? (
              <p className="muted" style={{ marginTop: 12 }}>No menu items yet for this restaurant.</p>
            ) : (
              <ul className="table-list" style={{ marginTop: 12 }}>
                {menuItems.map((item) => {
                  const itemId = item._id || item.id
                  return (
                    <li key={itemId}>
                      <span>
                        <strong>{item.name}</strong>{' '}
                        <span className={`badge ${item.isVeg ? 'badge-veg' : 'badge-nonveg'}`}>
                          {item.isVeg ? 'Veg' : 'Non-veg'}
                        </span>
                        {item.category ? ` · ${item.category}` : ''}
                        {item.description ? <span className="muted"> — {item.description}</span> : ''}
                        {item.available === false && <span className="badge"> Unavailable</span>}
                      </span>
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <strong>₹{Number(item.price).toFixed(0)}</strong>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => onEditMenuItem(item)}>
                          Edit
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => onDeleteMenuItem(itemId, item.name)}>
                          Delete
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
            <form className="card" onSubmit={onSaveMenuItem} style={{ marginTop: 16 }}>
              <h3 style={{ marginTop: 0 }}>{editingMenuId ? 'Edit menu item' : 'Add menu item'}</h3>
              <div className="form-row">
                <div>
                  <label htmlFor="menu-name">Name</label>
                  <input id="menu-name" value={menuForm.name} onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })} required />
                </div>
                <div>
                  <label htmlFor="menu-price">Price (₹)</label>
                  <input id="menu-price" type="number" min="0" step="1" value={menuForm.price} onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })} required />
                </div>
              </div>
              <label htmlFor="menu-desc">Description</label>
              <input id="menu-desc" value={menuForm.description} onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })} />
              <div className="form-row">
                <div>
                  <label htmlFor="menu-category">Category</label>
                  <input id="menu-category" value={menuForm.category} onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })} placeholder="Starters, Mains, Desserts…" />
                </div>
                <div>
                  <label htmlFor="menu-veg">Type</label>
                  <select id="menu-veg" value={menuForm.isVeg ? 'veg' : 'nonveg'} onChange={(e) => setMenuForm({ ...menuForm, isVeg: e.target.value === 'veg' })}>
                    <option value="veg">Veg</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                </div>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={menuForm.available}
                  onChange={(e) => setMenuForm({ ...menuForm, available: e.target.checked })}
                />
                Available
              </label>
              <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" type="submit" disabled={menuBusy}>
                  {menuBusy ? 'Saving…' : editingMenuId ? 'Update item' : 'Add item'}
                </button>
                {editingMenuId && (
                  <button type="button" className="btn btn-outline" onClick={() => { setEditingMenuId(null); setMenuForm(emptyMenuForm) }}>
                    Cancel edit
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </section>

      <section className="dashboard-section">
        <h2>Reviews for my restaurants ({ownerReviews.length})</h2>
        {ownerReviews.length === 0 && !loading && (
          <div className="card empty"><p>No reviews for your restaurants yet.</p></div>
        )}
        <div className="list">
          {ownerReviews.map((r) => (
            <article key={r._id || r.id} className="card list-item">
              <div>
                <h3>{r.restaurantName}</h3>
                <p style={{ margin: 0 }}>
                  <strong>{'★'.repeat(Number(r.rating) || 0)}{'☆'.repeat(5 - (Number(r.rating) || 0))}</strong>{' '}
                  {r.comment}
                </p>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  {r.user?.name || r.userName || 'Guest'}
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleDateString('en-IN')}` : ''}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Waitlist for my restaurants ({ownerWaitlist.length})</h2>
        {ownerWaitlist.length === 0 && !loading && (
          <div className="card empty"><p>No one is on the waitlist for your restaurants.</p></div>
        )}
        <div className="list">
          {ownerWaitlist.map((w) => (
            <article key={w._id || w.id} className="card list-item">
              <div>
                <h3>{w.restaurantName}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {w.date ? new Date(w.date).toLocaleDateString('en-IN') : ''} · {w.timeSlot} · {w.guests} guests
                  {w.user?.name ? ` · ${w.user.name}` : ''}
                  {w.user?.email ? ` (${w.user.email})` : ''}
                </p>
              </div>
              <span className="badge">{w.status || 'waiting'}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="dashboard-section">
        <h2>Payments for my restaurants ({ownerPayments.length})</h2>
        <p className="muted">Payments via Razorpay — Test Mode until live keys are added.</p>
        {ownerPayments.length === 0 && !loading && (
          <div className="card empty"><p>No payments for your restaurants yet.</p></div>
        )}
        <div className="list">
          {ownerPayments.map((p) => (
            <article key={p._id || p.id} className="card list-item">
              <div>
                <h3>{p.restaurantName}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  ₹{Number(p.amount || 0).toFixed(0)}
                  {p.method ? ` · ${p.method}` : ''}
                  {p.booking?.date ? ` · ${new Date(p.booking.date).toLocaleDateString('en-IN')}` : ''}
                  {p.booking?.timeSlot ? ` · ${p.booking.timeSlot}` : ''}
                  {p.booking?.user?.name ? ` · ${p.booking.user.name}` : ''}
                </p>
              </div>
              <span className="badge">{p.status || 'pending'}</span>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}
