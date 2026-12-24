// Email helper (nodemailer) — used ONLY when SMTP is configured in .env.
// If SMTP_HOST / SMTP_USER / SMTP_PASS are not set, every call logs and
// skips silently: notifications still land in the DB (utils/notify.js),
// email is best-effort only. No SMTP credentials are invented anywhere.

// Lazily required so a missing nodemailer install never breaks the app
// when email is not configured.
let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch {
  nodemailer = null;
}

const isEmailConfigured = () =>
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && nodemailer);

// Build a transporter only when SMTP is actually configured.
const getTransporter = () => {
  if (!isEmailConfigured()) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
};

// Send one email. Never throws: on missing config or a send failure it
// logs and returns false, so a notification email can never break a request.
// `html` is optional — when given, the mail is multipart (html + text
// fallback); plain-text notification copies pass text only.
const sendEmail = async ({ to, subject, text, html }) => {
  if (!to) return false;
  const transporter = getTransporter();
  if (!transporter) {
    console.log(`Email skipped (SMTP not configured) — to ${to}: ${subject}`);
    return false;
  }
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
    });
    return true;
  } catch (err) {
    console.warn('Email send failed (notification kept in DB):', err.message);
    return false;
  }
};

module.exports = { sendEmail, isEmailConfigured };
