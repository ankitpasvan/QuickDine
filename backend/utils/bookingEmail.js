// Booking confirmation / cancellation emails — rich HTML (with a plain
// text fallback) sent once per booking event.
//
// Idempotency: send* atomically claims the booking's
// confirmationEmailSentAt / cancellationEmailSentAt stamp (null -> now)
// before sending, so duplicate gateway callbacks / webhook deliveries
// can never send the same email twice. If the send does not happen
// (SMTP unconfigured, send failure, missing user email) the claim is
// RELEASED (stamp back to null) so the email can still go out once
// SMTP is configured — an unconfigured SMTP must not permanently
// swallow a customer's confirmation.
//
// The render* functions are pure (no DB, no env) so they are unit
// testable. The send* functions never throw: email is best-effort and
// must never break a payment confirmation / cancellation request.
const Booking = require('../models/Booking');
const User = require('../models/User');
const Restaurant = require('../models/Restaurant');
const Table = require('../models/Table');
const Payment = require('../models/Payment');
const { sendEmail } = require('./email');

const GATEWAY_LABELS = {
  razorpay: 'Razorpay',
  phonepe: 'PhonePe',
  paytm: 'Paytm',
};

// Escape every interpolated string before it lands in HTML — restaurant
// names, user names etc. are user-controlled data.
const escapeHtml = (value) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Subjects are headers, not HTML: strip CR/LF so a crafted name can
// never inject extra headers.
const cleanSubjectPart = (value) =>
  String(value === undefined || value === null ? '' : value).replace(/[\r\n]+/g, ' ').trim();

// e.g. "Sat, 27 Dec 2026" (en-IN, Asia/Kolkata so a date stored as
// IST midnight renders as the day the customer booked).
const formatBookingDate = (date) => {
  if (!date) return '';
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return String(date);
  // Assembled from parts: en-IN's default layout inserts an extra
  // comma before the year ("Sat, 26 Dec, 2026").
  const parts = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).formatToParts(parsed);
  const part = (type) => {
    const found = parts.find((p) => p.type === type);
    return found ? found.value : '';
  };
  return `${part('weekday')}, ${part('day')} ${part('month')} ${part('year')}`;
};

// e.g. "Rs 398" / "Rs 1,199" (Indian digit grouping).
const formatAmount = (amount) => {
  const value = Number(amount);
  if (amount === undefined || amount === null || Number.isNaN(value)) return '';
  return `Rs ${value.toLocaleString('en-IN')}`;
};

const gatewayLabel = (payment) => {
  if (!payment || !payment.gateway) return '';
  return GATEWAY_LABELS[payment.gateway] || String(payment.gateway);
};

// Build the shared detail rows ([label, value] pairs, plain strings) for
// both emails. Rows with no known value are omitted.
const buildDetailRows = ({ booking, restaurant, table, payment }) => {
  const rows = [];

  if (restaurant && restaurant.name) {
    rows.push(['Restaurant', String(restaurant.name)]);
  }
  if (restaurant && restaurant.location) {
    rows.push(['Location', String(restaurant.location)]);
  }
  const formattedDate = formatBookingDate(booking && booking.date);
  if (formattedDate) rows.push(['Date', formattedDate]);
  if (booking && booking.timeSlot) rows.push(['Time', String(booking.timeSlot)]);
  if (booking && booking.guests !== undefined && booking.guests !== null) {
    rows.push(['Guests', String(booking.guests)]);
  }
  if (table && (table.tableNumber !== undefined && table.tableNumber !== null || table.type)) {
    const numberPart =
      table.tableNumber !== undefined && table.tableNumber !== null
        ? `Table ${table.tableNumber}`
        : '';
    const typePart = table.type ? `(${table.type})` : '';
    rows.push(['Table', [numberPart, typePart].filter(Boolean).join(' ')]);
  }

  const amount = payment && payment.amount !== undefined && payment.amount !== null
    ? payment.amount
    : booking && booking.totalAmount;
  const formattedAmount = formatAmount(amount);
  if (formattedAmount) {
    rows.push([payment ? 'Amount paid' : 'Booking amount', formattedAmount]);
  }
  const gateway = gatewayLabel(payment);
  if (gateway) rows.push(['Paid via', gateway]);

  if (booking && booking._id) rows.push(['Booking ID', String(booking._id)]);

  return rows;
};

// Refund line for the cancellation email — only when money was actually
// taken. No payment (or a payment that never captured) -> no refund line.
const refundLineFor = (payment) => {
  if (!payment) return '';
  if (
    payment.refundStatus === 'initiated' ||
    payment.refundStatus === 'processed' ||
    payment.status === 'refund_initiated' ||
    payment.status === 'refunded'
  ) {
    return (
      'Refund initiated to your original payment method. ' +
      'It may take a few business days to reflect in your account.'
    );
  }
  if (payment.status === 'captured' || payment.status === 'paid') {
    return (
      'A refund will be processed to your original payment method. ' +
      'It may take a few business days to reflect in your account.'
    );
  }
  return '';
};

// Email-safe, table-based HTML with inline CSS. Premium black / white /
// gold QuickDine look — flat colours only, no gradients or glow.
const renderHtml = ({ heading, greeting, intro, rows, note }) => {
  const detailRows = rows
    .map(
      ([label, value]) => `
              <tr>
                <td style="padding:10px 16px;border-bottom:1px solid #eeeeee;color:#777777;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;white-space:nowrap;">${escapeHtml(label)}</td>
                <td style="padding:10px 16px;border-bottom:1px solid #eeeeee;color:#111111;font-size:15px;text-align:right;">${escapeHtml(value)}</td>
              </tr>`
    )
    .join('');

  const noteBlock = note
    ? `
          <tr>
            <td style="padding:16px 32px 0 32px;">
              <p style="margin:0;padding:14px 16px;background-color:#faf7ef;border-left:3px solid #c9a227;color:#333333;font-size:14px;line-height:1.6;">${escapeHtml(note)}</p>
            </td>
          </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f4;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f4;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e5e5e5;">
          <tr>
            <td style="background-color:#111111;padding:28px 32px;text-align:center;">
              <span style="color:#ffffff;font-size:26px;font-weight:bold;letter-spacing:0.08em;">QUICK<span style="color:#c9a227;">DINE</span></span>
            </td>
          </tr>
          <tr>
            <td style="background-color:#c9a227;height:3px;line-height:3px;font-size:3px;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 32px 0 32px;">
              <h1 style="margin:0 0 16px 0;color:#111111;font-size:22px;font-weight:bold;">${escapeHtml(heading)}</h1>
              <p style="margin:0 0 12px 0;color:#333333;font-size:15px;line-height:1.6;">${escapeHtml(greeting)}</p>
              <p style="margin:0;color:#333333;font-size:15px;line-height:1.6;">${escapeHtml(intro)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 0 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #eeeeee;">
${detailRows}
              </table>
            </td>
          </tr>${noteBlock}
          <tr>
            <td style="padding:28px 32px 32px 32px;">
              <p style="margin:0;color:#777777;font-size:13px;line-height:1.6;">Thank you for booking with QuickDine. We look forward to serving you.</p>
              <p style="margin:16px 0 0 0;color:#111111;font-size:14px;">— Team QuickDine</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

// Plain-text mirror of the HTML content.
const renderText = ({ heading, greeting, intro, rows, note }) => {
  const lines = [
    'QUICKDINE',
    '',
    heading,
    '',
    greeting,
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
  ];
  if (note) lines.push('', note);
  lines.push(
    '',
    'Thank you for booking with QuickDine. We look forward to serving you.',
    '',
    '— Team QuickDine'
  );
  return lines.join('\n');
};

const greetingFor = (user) =>
  user && user.name ? `Hi ${user.name},` : 'Hi there,';

// renderBookingConfirmationEmail({ user, booking, restaurant, table,
// payment }) -> { subject, html, text }. Pure: no DB, no env.
const renderBookingConfirmationEmail = ({ user, booking, restaurant, table, payment } = {}) => {
  const restaurantName = restaurant && restaurant.name ? String(restaurant.name) : '';
  const subject = restaurantName
    ? `QuickDine — booking confirmed at ${cleanSubjectPart(restaurantName)}`
    : 'QuickDine — booking confirmed';
  const parts = {
    heading: 'Your table is confirmed',
    greeting: greetingFor(user),
    intro: restaurantName
      ? `Your booking at ${restaurantName} is confirmed. Here are your booking details:`
      : 'Your booking is confirmed. Here are your booking details:',
    rows: buildDetailRows({ booking, restaurant, table, payment }),
    note: '',
  };
  return { subject, html: renderHtml(parts), text: renderText(parts) };
};

// renderBookingCancellationEmail({ user, booking, restaurant, table,
// payment }) -> { subject, html, text }. Pure: no DB, no env.
const renderBookingCancellationEmail = ({ user, booking, restaurant, table, payment } = {}) => {
  const restaurantName = restaurant && restaurant.name ? String(restaurant.name) : '';
  const subject = restaurantName
    ? `QuickDine — booking cancelled at ${cleanSubjectPart(restaurantName)}`
    : 'QuickDine — booking cancelled';
  const parts = {
    heading: 'Your booking has been cancelled',
    greeting: greetingFor(user),
    intro: restaurantName
      ? `Your booking at ${restaurantName} has been cancelled. Here are the details of the cancelled booking:`
      : 'Your booking has been cancelled. Here are the details of the cancelled booking:',
    rows: buildDetailRows({ booking, restaurant, table, payment }),
    note: refundLineFor(payment),
  };
  return { subject, html: renderHtml(parts), text: renderText(parts) };
};

// Shared send path for both emails. `stampField` is the idempotency
// stamp on the booking; `render` is the matching pure renderer.
// Returns true only when an email was actually sent. Never throws.
const sendBookingEmail = async (bookingId, stampField, render) => {
  if (!bookingId) return false;

  let claimedAt = null;
  try {
    // Atomic claim: only the caller that flips null -> now may send.
    claimedAt = new Date();
    const booking = await Booking.findOneAndUpdate(
      { _id: bookingId, [stampField]: null },
      { $set: { [stampField]: claimedAt } },
      { new: true }
    );
    if (!booking) return false; // already sent (or booking does not exist)

    const releaseClaim = async () => {
      try {
        // Release only our own claim, so a later successful send's
        // stamp is never cleared by this attempt.
        await Booking.updateOne(
          { _id: booking._id, [stampField]: claimedAt },
          { $set: { [stampField]: null } }
        );
      } catch (err) {
        console.warn('Failed to release booking email claim:', err.message);
      }
    };

    try {
      const [user, restaurant, table] = await Promise.all([
        User.findById(booking.user).select('name email'),
        Restaurant.findById(booking.restaurant).select('name location'),
        Table.findById(booking.table).select('tableNumber type'),
      ]);

      if (!user || !user.email) {
        await releaseClaim();
        return false;
      }

      // The captured payment carries the amount + gateway shown in the
      // email (refund states included for cancellations); fall back to
      // the latest attempt when nothing captured.
      let payment = await Payment.findOne({
        booking: booking._id,
        status: { $in: ['captured', 'paid', 'refund_initiated', 'refunded'] },
      }).sort({ createdAt: -1 });
      if (!payment) {
        payment = await Payment.findOne({ booking: booking._id }).sort({ createdAt: -1 });
      }

      const { subject, html, text } = render({ user, booking, restaurant, table, payment });
      const sent = await sendEmail({ to: user.email, subject, html, text });
      if (!sent) {
        // SMTP unconfigured / send failed: release the claim so the
        // email can still be sent once SMTP is configured.
        await releaseClaim();
        return false;
      }
      return true;
    } catch (err) {
      console.warn('Booking email failed (claim released):', err.message);
      await releaseClaim();
      return false;
    }
  } catch (err) {
    console.warn('Booking email failed:', err.message);
    return false;
  }
};

// sendBookingConfirmationEmail(bookingId) -> Promise<boolean>.
// True only when the confirmation email was sent by this call.
const sendBookingConfirmationEmail = (bookingId) =>
  sendBookingEmail(bookingId, 'confirmationEmailSentAt', renderBookingConfirmationEmail);

// sendBookingCancellationEmail(bookingId) -> Promise<boolean>.
// True only when the cancellation email was sent by this call.
const sendBookingCancellationEmail = (bookingId) =>
  sendBookingEmail(bookingId, 'cancellationEmailSentAt', renderBookingCancellationEmail);

module.exports = {
  renderBookingConfirmationEmail,
  renderBookingCancellationEmail,
  sendBookingConfirmationEmail,
  sendBookingCancellationEmail,
};
