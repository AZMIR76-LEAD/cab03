// FG DRIVO Centralized Authentication & Ownership Authorization Middleware
import { db } from '../db.js';
import { verifyToken, normalizePhone10 } from '../services/securityService.js';

export function extractBearerToken(req) {
  const authHeader = req?.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

export function requireAuth(...allowedRoles) {
  return async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication token required.' });
    }

    const claims = verifyToken(token, {
      expectedRoles: allowedRoles.length ? allowedRoles : null,
      isRevoked: (jti) => db.isTokenRevoked(jti),
    });

    if (!claims) {
      return res.status(401).json({ success: false, error: 'Invalid, expired, or revoked session token.' });
    }

    req.auth = claims;
    req.token = token;

    if (claims.role === 'passenger') {
      const user = await db.findUserByIdOrPhone(claims.sub, claims.phone);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Account no longer active.' });
      }
      req.authUser = user;
    }

    next();
  };
}

export const requirePassenger = requireAuth('passenger');
export const requireDriver = requireAuth('driver');
export const requireAdmin = requireAuth('admin');
export const requirePassengerOrDriver = requireAuth('passenger', 'driver');
export const requireAnyAuthenticated = requireAuth('passenger', 'driver', 'admin');

export function requireSelfPhone(paramName = 'phone') {
  return (req, res, next) => {
    if (!req.auth) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (req.auth.role === 'admin') return next();
    const targetPhone = normalizePhone10(req.params?.[paramName]);
    const actorPhone = normalizePhone10(req.auth.phone || req.auth.sub);
    if (!targetPhone || !actorPhone || targetPhone !== actorPhone) {
      return res.status(403).json({ success: false, error: 'Forbidden: cannot access another partner account.' });
    }
    next();
  };
}
