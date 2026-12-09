const revoked = new Map(); // jti -> expiry timestamp (ms since epoch)

const pruneExpired = (now = Date.now()) => {
  for (const [jti, expMs] of revoked) {
    if (expMs <= now) revoked.delete(jti);
  }
};

// add(jti, expMs): revoke `jti` until `expMs` (token expiry, ms epoch).
const add = (jti, expMs) => {
  if (!jti || !expMs) return;
  pruneExpired();
  if (expMs > Date.now()) revoked.set(jti, expMs);
};

// has(jti): true when the token is revoked and not yet expired.
const has = (jti) => {
  if (!jti) return false;
  pruneExpired();
  return revoked.has(jti);
};

module.exports = { add, has, revokeToken: add, isTokenRevoked: has };
