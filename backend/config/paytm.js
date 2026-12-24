// Paytm Payment Gateway configuration + checksum helpers.
//
// Implemented against Paytm's official developer documentation
// (checked 2026-12-24; Paytm PG now lives on paytmpayments.com /
// paytmpayments.in — the older securegw*.paytm.in hosts in old
// tutorials are superseded by the hosts below):
//   Initiate Transaction API:
//     https://developers.paytm.com/docs/initiate-transaction-api
//   Transaction Status API:
//     https://developers.paytm.com/docs/apis/v3/transaction-status-api
//   Refund API:
//     https://developers.paytm.com/docs/refund-api
//   Callback / webhook parameters:
//     https://developers.paytm.com/docs/payment-success-webhook/
//   Checksum (what it is + JSON-string vs form-param signing):
//     https://www.paytmpayments.com/docs/checksum/
//     https://www.paytmpayments.com/docs/checksum-implementation
//   Hosted payment page (showPaymentPage) + staging/production hosts:
//     https://www.paytmpayments.com/docs/all-in-one-sdk/sdk-based-integration/
//
// Hosts (two different domains — mixing them up causes 404s):
//   checkout side (initiateTransaction, showPaymentPage):
//     staging    https://securestage.paytmpayments.com
//     production https://secure.paytmpayments.com
//   gateway side (transaction status, refund):
//     staging    https://securegw-stage.paytmpayments.in
//     production https://securegw.paytmpayments.in
//
// Credentials come ONLY from environment variables — never hardcode,
// invent, log, or send the merchant key to the frontend:
//   PAYTM_ENV           staging | production   (default: staging)
//   PAYTM_MERCHANT_ID   MID from the Paytm dashboard (test MID for
//                       staging; production MID only after account
//                       activation / KYC)
//   PAYTM_MERCHANT_KEY  merchant key used for checksums (server only)
//   PAYTM_WEBSITE       websiteName (default: WEBSTAGING; production
//                       is normally DEFAULT or the value Paytm issued)
//   PAYTM_INDUSTRY_TYPE default: Retail (kept in config for parity
//                       with the legacy form-post params; the current
//                       initiateTransaction JSON body has no
//                       industryType field, so it is not sent)
//   PAYTM_CHANNEL_ID    default: WEB (WAP for mobile web)
//
// Checksum recipe (Paytm's official algorithm, implemented here with
// Node crypto — no external checksum library):
//   1. paramString = the exact JSON string of the request body
//      (JSON APIs), OR for form-post params (the callback) the values
//      of all params except CHECKSUMHASH, keys sorted ascending,
//      joined with '|'.
//   2. salt = random 4 characters;
//      hash = SHA256(paramString + '|' + salt) as hex, salt appended.
//   3. checksum = Base64(AES-128-CBC encrypt(hash + salt) with the
//      merchant key and Paytm's fixed IV '@@@@&&&&####$$$$').
// Verification decrypts the checksum, recovers the salt from its last
// 4 characters, recomputes the hash, and compares in constant time.
const crypto = require('crypto');

// Paytm's fixed IV for checksum encryption (part of the published
// algorithm — not a secret; the merchant key is the secret).
const CHECKSUM_IV = '@@@@&&&&####$$$$';

const HOSTS = {
  staging: {
    checkoutHost: 'https://securestage.paytmpayments.com',
    gatewayHost: 'https://securegw-stage.paytmpayments.in',
  },
  production: {
    checkoutHost: 'https://secure.paytmpayments.com',
    gatewayHost: 'https://securegw.paytmpayments.in',
  },
};

// Snapshot of the Paytm env config, read fresh on every call so tests
// and a restarted process always see current values. `host` is kept
// as an alias of checkoutHost (initiate / showPaymentPage); status and
// refund calls must use gatewayHost.
const getPaytmConfig = () => {
  const env =
    String(process.env.PAYTM_ENV || 'staging').trim().toLowerCase() === 'production'
      ? 'production'
      : 'staging';
  const hosts = HOSTS[env];
  return {
    env,
    isProduction: env === 'production',
    merchantId: (process.env.PAYTM_MERCHANT_ID || '').trim(),
    merchantKey: (process.env.PAYTM_MERCHANT_KEY || '').trim(),
    website: (process.env.PAYTM_WEBSITE || 'WEBSTAGING').trim(),
    industryType: (process.env.PAYTM_INDUSTRY_TYPE || 'Retail').trim(),
    channelId: (process.env.PAYTM_CHANNEL_ID || 'WEB').trim(),
    host: hosts.checkoutHost,
    checkoutHost: hosts.checkoutHost,
    gatewayHost: hosts.gatewayHost,
  };
};

// True only when both a merchant id and a merchant key are present.
// Callers return a clear 503 when this is false — exactly like
// Razorpay — instead of attempting a doomed gateway call.
const isPaytmConfigured = () => {
  const config = getPaytmConfig();
  return Boolean(config.merchantId && config.merchantKey);
};

// Form-post param string: values of every param except CHECKSUMHASH,
// keys sorted ascending, joined with '|'. Null/undefined/'null'
// values become empty strings, matching Paytm's checksum utility.
const getStringByParams = (params) => {
  const data = {};
  Object.keys(params)
    .sort()
    .forEach((key) => {
      if (key === 'CHECKSUMHASH') return;
      const value = params[key];
      data[key] =
        value === null || value === undefined || String(value).toLowerCase() === 'null'
          ? ''
          : String(value);
    });
  return Object.values(data).join('|');
};

// AES-CBC cipher for the merchant key. Paytm merchant keys are
// 16 bytes (AES-128); 24/32-byte keys map to AES-192/256 so a longer
// key still works instead of throwing. Returns null for any other
// key length.
const createCipher = (merchantKey, encrypt) => {
  const key = Buffer.from(merchantKey, 'utf8');
  const algorithm =
    key.length === 16
      ? 'aes-128-cbc'
      : key.length === 24
        ? 'aes-192-cbc'
        : key.length === 32
          ? 'aes-256-cbc'
          : null;
  if (!algorithm) return null;
  const iv = Buffer.from(CHECKSUM_IV, 'utf8');
  return encrypt
    ? crypto.createCipheriv(algorithm, key, iv)
    : crypto.createDecipheriv(algorithm, key, iv);
};

// Generate a Paytm checksum signature.
//   data — string: signed as-is (pass JSON.stringify(body) for the
//          JSON APIs, and send that exact string as the body);
//          object: form-post params, signed via getStringByParams.
// Pure helper — returns null on any malformed input, never throws.
const generateChecksum = (data, merchantKey) => {
  try {
    if (typeof merchantKey !== 'string' || !merchantKey) return null;
    let paramString;
    if (typeof data === 'string') {
      paramString = data;
    } else if (data && typeof data === 'object' && !Array.isArray(data)) {
      paramString = getStringByParams(data);
    } else {
      return null;
    }
    // Random 4-character salt (3 random bytes -> 4 Base64 chars),
    // as in Paytm's checksum utility.
    const salt = crypto.randomBytes(3).toString('base64');
    const hash = crypto
      .createHash('sha256')
      .update(`${paramString}|${salt}`, 'utf8')
      .digest('hex');
    const cipher = createCipher(merchantKey, true);
    if (!cipher) return null;
    return Buffer.concat([
      cipher.update(`${hash}${salt}`, 'utf8'),
      cipher.final(),
    ]).toString('base64');
  } catch (err) {
    return null;
  }
};

// Verify a Paytm checksum signature. `data` follows the same
// string-vs-object rule as generateChecksum; for the callback, pass
// the received params object (CHECKSUMHASH is excluded automatically).
// Pure helper — returns false on any malformed input, never throws.
const verifyChecksum = (data, merchantKey, checksum) => {
  try {
    if (
      typeof merchantKey !== 'string' ||
      !merchantKey ||
      typeof checksum !== 'string' ||
      !checksum
    ) {
      return false;
    }
    let paramString;
    if (typeof data === 'string') {
      paramString = data;
    } else if (data && typeof data === 'object' && !Array.isArray(data)) {
      paramString = getStringByParams(data);
    } else {
      return false;
    }
    const decipher = createCipher(merchantKey, false);
    if (!decipher) return false;
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(checksum, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    // Decrypted form is SHA256 hex (64 chars) + salt (4 chars).
    if (decrypted.length !== 68) return false;
    const salt = decrypted.slice(64);
    const expectedHash = crypto
      .createHash('sha256')
      .update(`${paramString}|${salt}`, 'utf8')
      .digest('hex');
    const expectedBuf = Buffer.from(expectedHash, 'utf8');
    const actualBuf = Buffer.from(decrypted.slice(0, 64), 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch (err) {
    return false;
  }
};

module.exports = {
  isPaytmConfigured,
  getPaytmConfig,
  generateChecksum,
  verifyChecksum,
};
