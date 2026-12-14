// FG DRIVO Abuse Prevention & Server-Side Rate Limiting Middleware
import { rateLimit } from 'express-rate-limit';

function buildLimiter({ windowMs, max, message, skipInTest = false }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => skipInTest && process.env.DISABLE_RATE_LIMIT === 'true',
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: message || 'Too many requests. Please slow down and try again shortly.',
        statusCode: 429,
      });
    },
  });
}

export const globalApiLimiter = buildLimiter({
  windowMs: 60 * 1000,
  max: 180,
  message: 'API rate limit exceeded. Please wait a minute before retrying.',
  skipInTest: true,
});

export const otpSendLimiter = buildLimiter({
  windowMs: 10 * 60 * 1000,
  max: 8,
  message: 'Too many OTP requests. Please wait 10 minutes before requesting another code.',
});

export const authVerifyLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Too many verification attempts. Please wait 15 minutes and try again.',
});

export const adminLoginLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many failed admin login attempts. Account locked for 15 minutes.',
});

export const sensitiveActionLimiter = buildLimiter({
  windowMs: 5 * 60 * 1000,
  max: 40,
  message: 'Too many operational requests. Please pause briefly.',
});
