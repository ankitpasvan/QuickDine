// Token denylist — in-memory revocation for logged-out JWTs.
//
// POST /api/auth/logout adds the calling token's `jti` here until that
// token's expiry; middleware/auth.js rejects any token whose jti is listed.
// Expired entries are pruned lazily on every check/add, so the set stays
// bounded by the number of live (unexpired) revoked tokens.
//
// PRODUCTION NOTE: this is in-memory and therefore per-process. On a
// multi-instance deployment, replace this module's storage with Redis
// (e.g. SETEX `revoked:<jti>` with TTL = token expiry) so a logout on one
// instance revokes the token on every instance.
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
