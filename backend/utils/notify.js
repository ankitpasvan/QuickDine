// Notification helper — single place that creates in-app notifications.
// Every notification is saved to MongoDB; an email copy is attempted only
// when SMTP is configured (utils/email.js), and an email failure never
// breaks the calling request.
const Notification = require('../models/Notification');
const User = require('../models/User');
const { sendEmail } = require('./email');

const EMAIL_SUBJECTS = {
  booking_created: 'QuickDine — booking confirmed',
  booking_cancelled: 'QuickDine — booking cancelled',
  waitlist_promoted: 'QuickDine — a table opened up for you',
  payment: 'QuickDine — payment update',
  review: 'QuickDine — new review on your restaurant',
};

// createNotification(userId, type, message, bookingId?) — saves the
// notification and (best-effort) emails the user. Never throws.
const createNotification = async (userId, type, message, bookingId = null) => {
  if (!userId || !type || !message) return null;
  try {
    const notification = await Notification.create({
      user: userId,
      type,
      message,
      booking: bookingId || null,
    });
    // Best-effort email copy — skipped (logged) when SMTP is not configured.
    try {
      const user = await User.findById(userId).select('email name');
      if (user && user.email) {
        await sendEmail({
          to: user.email,
          subject: EMAIL_SUBJECTS[type] || 'QuickDine notification',
          text: `Hi ${user.name || ''},\n\n${message}\n\n— QuickDine`,
        });
      }
    } catch (err) {
      console.warn('Notification email failed (notification kept in DB):', err.message);
    }
    return notification;
  } catch (err) {
    console.warn('Failed to create notification:', err.message);
    return null;
  }
};

module.exports = { createNotification };
