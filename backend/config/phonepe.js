// PhonePe Payment Gateway configuration + callback verification + HTTP.
//
// API VERSION: PhonePe PG v2 (Standard Checkout, website API integration).
// The legacy v1 flow (merchantId + salt key/index, X-VERIFY checksum,
// base64 payloads, /pg/v1/*) is DEPRECATED: PhonePe's own troubleshooting
// page says v1 credentials can no longer be generated and salt keys used
// against the v2 flow fail. New merchants only get v2 credentials
// (client_id / client_secret / client_version) from the PhonePe Business
// Dashboard -> Developer Settings, so v1 is not a practical test path and
// is deliberately NOT implemented here. PHONEPE_SALT_KEY /
// PHONEPE_SALT_INDEX are therefore unused by this integration.
//
// Official docs this file was written against (developer.phonepe.com):
//   Website checkout overview / endpoint list:
//     https://developer.phonepe.com/payment-gateway/website-integration-2/api-integration-website
//   Create Payment (POST /checkout/v2/pay):
//     https://developer.phonepe.com/payment-gateway/website-integration/standard-checkout/api-integration/api-reference/initiate-payment/create-payment-2
//   Authorization (POST /v1/oauth/token, client_credentials):
//     https://developer.phonepe.com/payment-gateway/partners-integration/payment-links/authorization
//   Standard Checkout webhook (events + payload shapes):
//     https://developer.phonepe.com/payment-gateway/partnership-integration/developer-tools/webhooks/webhook-2
//   Webhook setup / SHA verification (SHA256(username:password)):
//     https://developer.phonepe.com/payment-gateway/mobile-app-integration/standard-checkout-mobile/webhook-handling
//   Order Status (GET /checkout/v2/order/{merchantOrderId}/status):
//     https://developer.phonepe.com/v1/reference/order-status-standard-checkout
//   Refund (POST /payments/v2/refund):
//     https://developer.phonepe.com/payment-gateway/autopay/api-integration/api-reference/refund
//   v1 deprecation:
//     https://developer.phonepe.com/payment-gateway/website-integration/standard-checkout/api-integration/troubleshoot
//
// AUTH MODEL (v2): OAuth client-credentials. POST the form-encoded
// client_id / client_secret / client_version / grant_type=client_credentials
// to the token endpoint, receive { access_token, expires_at (epoch
// seconds), token_type: 'O-Bearer' }, then send
// `Authorization: O-Bearer <access_token>` on every API call. Tokens are
// cached in memory until shortly before expires_at.
//
// HOSTS:
//   sandbox    auth: https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token
//              api:  https://api-preprod.phonepe.com/apis/pg-sandbox
//   production auth: https://api.phonepe.com/apis/identity-manager/v1/oauth/token
//              api:  https://api.phonepe.com/apis/pg
// (Note production auth lives under /apis/identity-manager while the
// payment APIs live under /apis/pg — that asymmetry is PhonePe's.)
//
// ENV VARS (see backend/.env.example / PAYMENTS_SETUP.md):
//   PHONEPE_ENV               sandbox | production (default sandbox)
//   PHONEPE_CLIENT_ID         required — Dashboard -> Developer Settings
//   PHONEPE_CLIENT_SECRET     required — secret, env only, never logged
//   PHONEPE_CLIENT_VERSION    required — as issued with the client id
//   PHONEPE_CALLBACK_USERNAME webhook (SHA auth) username you configure in
//   PHONEPE_CALLBACK_PASSWORD the Dashboard webhook tab; required for the
//                             server-to-server webhook to be accepted
//   PHONEPE_MERCHANT_ID       optional; only for partner integrations,
//                             where PhonePe requires an X-MERCHANT-ID
//                             header. Leave unset for a direct merchant.
//   PHONEPE_SALT_KEY / PHONEPE_SALT_INDEX — legacy v1, unused (see above).
//
// Amounts sent to PhonePe are in PAISE (Rs 1 = 100). Payment documents
// store rupees; controllers convert. No secret is ever hardcoded, logged,
// returned by getPhonePeConfig(), or sent to the frontend. HTTP uses the
// global fetch (Node 22+) — no new npm dependency. Unconfigured is a
// normal state: isPhonePeConfigured() is false and callers answer 503,
// exactly like Razorpay (backend/config/razorpay.js).
const crypto = require('crypto');

const HOSTS = {
  sandbox: {
    authUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
    apiBaseUrl: 'https://api-preprod.phonepe.com/apis/pg-sandbox',
  },
  production: {
    authUrl: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
    apiBaseUrl: 'https://api.phonepe.com/apis/pg',
  },
};

const getEnvName = () => {
  const raw = String(process.env.PHONEPE_ENV || 'sandbox').trim().toLowerCase();
  return raw === 'production' || raw === 'prod' || raw === 'live' ? 'production' : 'sandbox';
};

const getClientId = () => process.env.PHONEPE_CLIENT_ID || '';
const getClientSecret = () => process.env.PHONEPE_CLIENT_SECRET || '';
const getClientVersion = () => process.env.PHONEPE_CLIENT_VERSION || '';
const getMerchantId = () => process.env.PHONEPE_MERCHANT_ID || '';
const getCallbackUsername = () => process.env.PHONEPE_CALLBACK_USERNAME || '';
const getCallbackPassword = () => process.env.PHONEPE_CALLBACK_PASSWORD || '';

// True only when the v2 OAuth trio the API needs is present. The webhook
// username/password are checked separately (isPhonePeCallbackConfigured)
// because the redirect + order-status flow works without a webhook,
// while a webhook without configured credentials must fail closed.
const isPhonePeConfigured = () =>
  Boolean(getClientId() && getClientSecret() && getClientVersion());

const isPhonePeCallbackConfigured = () =>
  Boolean(getCallbackUsername() && getCallbackPassword());

// Env snapshot for callers/diagnostics. Deliberately contains NO secret
// values (no client secret, no callback password, no salt key) so it is
// safe to log or return from a health check.
const getPhonePeConfig = () => {
  const env = getEnvName();
  return {
    env,
    isProduction: env === 'production',
    configured: isPhonePeConfigured(),
    callbackConfigured: isPhonePeCallbackConfigured(),
    clientId: getClientId(),
    clientVersion: getClientVersion(),
    merchantId: getMerchantId(),
    callbackUsername: getCallbackUsername(),
    authUrl: HOSTS[env].authUrl,
    apiBaseUrl: HOSTS[env].apiBaseUrl,
    hosts: {
      sandbox: { ...HOSTS.sandbox },
      production: { ...HOSTS.production },
    },
  };
};

// --- Webhook (S2S callback) verification, pure helpers -------------------
// When the webhook is configured in the Dashboard with SHA authentication,
// PhonePe sends `Authorization: SHA256(username:password)` — i.e. the
// lowercase hex SHA-256 of "username:password" — on every webhook POST.
// Verification is recomputing that hash from the configured credentials
// and comparing in constant time. Pure functions: never throw, return
// ''/false on malformed input.
const computeCallbackAuthorization = (username, password) => {
  try {
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return '';
    }
    return crypto.createHash('sha256').update(`${username}:${password}`, 'utf8').digest('hex');
  } catch (err) {
    return '';
  }
};

const verifyCallbackAuthorization = (authorizationHeader, username, password) => {
  try {
    if (typeof authorizationHeader !== 'string' || !authorizationHeader) return false;
    const expected = computeCallbackAuthorization(username, password);
    if (!expected) return false;
    // Docs describe the header value as the hash itself; tolerate a
    // literal "SHA256 " prefix some setups send, and hex case.
    const provided = authorizationHeader.trim().replace(/^sha256\s+/i, '').toLowerCase();
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (expectedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch (err) {
    return false;
  }
};

// --- OAuth token + API HTTP ----------------------------------------------
// Errors thrown from here carry a .status (503 unconfigured, 502 gateway
// failure) so controllers can map them straight to a response. Messages
// include PhonePe's own code/message when available, never credentials.
const gatewayError = (message, status = 502) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

let cachedToken = null; // { cacheKey, accessToken, expiresAtMs }

const fetchAccessToken = async () => {
  const config = getPhonePeConfig();
  const body = new URLSearchParams({
    client_id: getClientId(),
    client_secret: getClientSecret(),
    client_version: getClientVersion(),
    grant_type: 'client_credentials',
  });
  let response;
  try {
    response = await fetch(config.authUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw gatewayError(`Could not reach PhonePe for authorization: ${err.message}`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !data.access_token) {
    const detail = data && (data.message || data.code) ? ` (${data.code || ''} ${data.message || ''})`.trim() : '';
    throw gatewayError(`PhonePe authorization failed with HTTP ${response.status}${detail ? ` ${detail}` : ''}`);
  }
  // expires_at is epoch SECONDS per docs; tolerate milliseconds too.
  let expiresAtMs = Number(data.expires_at) * 1000;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) expiresAtMs = Date.now() + 5 * 60 * 1000;
  if (Number(data.expires_at) > 1e12) expiresAtMs = Number(data.expires_at);
  return { accessToken: data.access_token, expiresAtMs };
};

// Returns a valid access token, reusing the cached one until 60s before
// expiry. Throws (with .status) when unconfigured or PhonePe refuses.
const getPhonePeAccessToken = async () => {
  if (!isPhonePeConfigured()) {
    throw gatewayError('Payments are not configured — PhonePe credentials are missing', 503);
  }
  const cacheKey = `${getEnvName()}:${getClientId()}:${getClientVersion()}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && Date.now() < cachedToken.expiresAtMs - 60000) {
    return cachedToken.accessToken;
  }
  const fresh = await fetchAccessToken();
  cachedToken = { cacheKey, ...fresh };
  return cachedToken.accessToken;
};

// One authenticated JSON API call, e.g. phonePeApiRequest('/checkout/v2/pay',
// { method: 'POST', body: {...} }). Returns the parsed JSON body on 2xx.
// Throws an Error with .status 503/502 otherwise — a non-2xx from PhonePe
// is a gateway failure for our caller, never a fake success. A single
// 401 retry with a fresh token covers a token revoked/expired early.
const phonePeApiRequest = async (path, { method = 'GET', body } = {}, isRetry = false) => {
  const config = getPhonePeConfig();
  const accessToken = await getPhonePeAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `O-Bearer ${accessToken}`,
  };
  // X-MERCHANT-ID is mandatory only for partner integrations (docs);
  // send it only when explicitly configured.
  if (config.merchantId) headers['X-MERCHANT-ID'] = config.merchantId;

  let response;
  try {
    response = await fetch(`${config.apiBaseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw gatewayError(`Could not reach PhonePe: ${err.message}`);
  }

  if (response.status === 401 && !isRetry) {
    cachedToken = null;
    return phonePeApiRequest(path, { method, body }, true);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && (data.message || data.code) ? `: ${data.code || ''} ${data.message || ''}`.trimEnd() : '';
    const err = gatewayError(`PhonePe request failed with HTTP ${response.status}${detail}`);
    if (data && data.code) err.phonePeCode = data.code;
    throw err;
  }
  return data || {};
};

module.exports = {
  isPhonePeConfigured,
  isPhonePeCallbackConfigured,
  getPhonePeConfig,
  computeCallbackAuthorization,
  verifyCallbackAuthorization,
  getPhonePeAccessToken,
  phonePeApiRequest,
};
