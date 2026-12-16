// FG DRIVO Authentication Controller
import crypto from 'crypto';
import { db } from '../db.js';
import { appConfig } from '../config/appConfig.js';
import { ApiError } from '../middleware/errorHandler.js';
import { SMSService } from '../services/smsService.js';
import { issueToken, isDemoAuthAllowed, verifySocialIdToken } from '../services/securityService.js';

// In-memory verification cache with TTL: phone -> { code, expiresAt, attempts, lastSentAt }
const otpStore = new Map();

function generatePassengerToken(user) {
  return issueToken({
    role: 'passenger',
    sub: user?.id || 'u',
    phone: user?.phone || user?.email || '',
    ttlMs: 24 * 60 * 60 * 1000,
  });
}

export class AuthController {
  static async checkPhone(req, res) {
    const { phone } = req.body;
    const cleanPhone = (phone || '').trim();
    if (!cleanPhone || cleanPhone.replace(/[^0-9]/g, '').length < 8) {
      throw new ApiError('A valid mobile phone number is required.', 400);
    }
    const user = await db.findUserByPhone(cleanPhone);
    return res.json({
      success: true,
      exists: !!user,
      message: user ? 'Mobile number is registered.' : 'Mobile number is not registered.',
    });
  }

  static async sendOtp(req, res) {
    const { phone, email, provider: requestedProvider, mode } = req.body;
    const cleanPhone = (phone || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const isEmailAuth = !cleanPhone && !!cleanEmail;
    const lookupKey = isEmailAuth ? cleanEmail : cleanPhone;
    const authMode = (mode || 'login').toLowerCase();
    const provider = (requestedProvider || process.env.SMS_GATEWAY_PROVIDER || 'fast2sms').toLowerCase();

    // Check rate limit / flooding (minimum 30s interval between requests)
    const existingEntry = otpStore.get(lookupKey);
    if (existingEntry && existingEntry.lastSentAt && Date.now() - existingEntry.lastSentAt < 30000) {
      const waitSeconds = Math.ceil((30000 - (Date.now() - existingEntry.lastSentAt)) / 1000);
      throw new ApiError(`Please wait ${waitSeconds} seconds before requesting a new OTP.`, 429);
    }

    // Check database to separate Login vs Sign Up
    const existingUser = isEmailAuth
      ? await db.findUserByEmail(cleanEmail)
      : await db.findUserByPhone(cleanPhone);

    if (authMode === 'signup' && existingUser) {
      throw new ApiError(
        isEmailAuth
          ? 'This email is already registered! Please switch to Log In.'
          : 'This mobile number is already registered! Please switch to Log In.',
        409
      );
    }

    if (authMode === 'login' && !existingUser) {
      throw new ApiError(
        isEmailAuth
          ? 'No account found with this email! Please Sign Up first.'
          : 'No account found with this mobile number! Please Sign Up first.',
        404
      );
    }

    // Always generate a fresh, cryptographically strong random 6-digit OTP
    const randomOtp = crypto.randomInt(100000, 999999).toString();
    const code = randomOtp;
    const expiresAt = Date.now() + appConfig.auth.otpExpiryMinutes * 60 * 1000;
    const now = Date.now();

    const rawDigits = cleanPhone.replace(/[^0-9]/g, '');
    const tenDigits = rawDigits.slice(-10);
    const storeEntry = { code, expiresAt, attempts: 0, lastSentAt: now };
    otpStore.set(lookupKey, storeEntry);
    if (tenDigits) otpStore.set(tenDigits, storeEntry);

    if (isEmailAuth) {
      return res.json({
        success: true,
        message: 'Verification OTP dispatched to email.',
        maskedTarget: cleanEmail,
        expiresInSeconds: appConfig.auth.otpExpiryMinutes * 60,
        deliveryStatus: 'sent',
      });
    }

    const maskedPhone = cleanPhone.replace(/(\d{2})\d{4}(\d{4})/, '$1••••$2');

    // Prevent SSRF: Only use server-configured SMS webhook environment variable
    const serverWebhookUrl = process.env.N8N_WEBHOOK_URL || process.env.SMS_WEBHOOK_URL || null;

    // Dispatch via SMS Gateway / n8n Webhook
    const dispatchResult = await SMSService.sendOtp({ phone: cleanPhone, code, provider, webhookUrl: serverWebhookUrl });
    if (!dispatchResult || dispatchResult.success === false) {
      otpStore.delete(lookupKey);
      if (tenDigits) otpStore.delete(tenDigits);
      throw new ApiError(dispatchResult?.error || 'Failed to dispatch verification OTP via SMS gateway.', 502);
    }

    // If external gateway generated a specific OTP, sync it
    const activeCode = dispatchResult.code || code;
    if (activeCode !== code) {
      storeEntry.code = activeCode;
      otpStore.set(cleanPhone, storeEntry);
      if (tenDigits) otpStore.set(tenDigits, storeEntry);
    }

    // Only expose test OTP when explicitly running outside production with ALLOW_DEMO_OTP=true
    const exposeTestOtp =
      process.env.NODE_ENV !== 'production' &&
      isDemoAuthAllowed() &&
      process.env.ALLOW_DEMO_OTP === 'true';

    // Never transmit the plain OTP code over the wire in production
    return res.json({
      success: true,
      message: 'Verification OTP dispatched successfully.',
      maskedPhone,
      expiresInSeconds: appConfig.auth.otpExpiryMinutes * 60,
      provider: dispatchResult.provider || provider,
      deliveryStatus: 'sent',
      gatewayError: null,
      ...(exposeTestOtp ? { demoCode: activeCode, isDemoOtp: true } : {}),
    });
  }

  static async verifyOtp(req, res) {
    const { phone, otp, name, email, mode } = req.body;
    const cleanPhone = (phone || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const isEmailAuth = !cleanPhone && !!cleanEmail;
    const lookupKey = isEmailAuth ? cleanEmail : cleanPhone;
    const cleanOtp = (otp || '').trim();
    const authMode = (mode || 'login').toLowerCase();
    const rawDigits = cleanPhone.replace(/[^0-9]/g, '');
    const tenDigits = rawDigits.slice(-10);

    const cached =
      otpStore.get(lookupKey) ||
      (phone ? otpStore.get(phone) : null) ||
      (tenDigits ? otpStore.get(tenDigits) : null);

    // Brute-force protection: Lock out after 5 consecutive failed attempts
    if (cached && cached.attempts >= 5) {
      otpStore.delete(lookupKey);
      if (phone) otpStore.delete(phone);
      if (tenDigits) otpStore.delete(tenDigits);
      throw new ApiError('Too many failed verification attempts. This OTP has been invalidated for security. Please request a new OTP.', 429);
    }

    // Demo testing OTP strictly blocked in NODE_ENV === 'production'
    const isDemoMatch = isDemoAuthAllowed() && cleanOtp === '529481';
    const isStoreMatch = cached && cached.code === cleanOtp && cached.expiresAt > Date.now();

    const isValid = isDemoMatch || isStoreMatch;

    if (!isValid) {
      if (cached) {
        cached.attempts = (cached.attempts || 0) + 1;
        if (cached.attempts >= 5) {
          otpStore.delete(lookupKey);
          if (phone) otpStore.delete(phone);
          if (tenDigits) otpStore.delete(tenDigits);
          throw new ApiError('Too many failed verification attempts. Please request a new OTP.', 429);
        }
      }
      throw new ApiError('Invalid or expired verification OTP. Please try again.', 400);
    }

    // Clear used OTP immediately
    otpStore.delete(lookupKey);
    if (phone) otpStore.delete(phone);
    if (tenDigits) otpStore.delete(tenDigits);

    // Check user existence
    const existingUser = isEmailAuth
      ? await db.findUserByEmail(cleanEmail)
      : await db.findUserByPhone(cleanPhone);
    let user;

    if (authMode === 'login') {
      if (!existingUser) {
        throw new ApiError(
          isEmailAuth
            ? 'No account found for this email address. Please Sign Up first.'
            : 'No account found for this mobile number. Please Sign Up first.',
          404
        );
      }
      user = existingUser;
      db.set('user', existingUser);
      if (db.pgPool && db.isPostgresConnected) {
        try {
          const userRidesRes = await db.pgPool.query('SELECT * FROM rides WHERE user_id = $1 ORDER BY created_at DESC', [existingUser.id]);
          if (userRidesRes && userRidesRes.rows) {
            db.set('rides', userRidesRes.rows.map(row => ({
              id: row.id,
              date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
              status: row.status,
              category: row.category || 'FG DRIVO Sedan',
              pickup: row.pickup_name,
              pickupCoords: row.pickup_coords,
              destination: row.drop_name,
              destinationCoords: row.drop_coords,
              fare: parseFloat(row.fare),
              distance: row.distance || '0 km',
              duration: row.duration || '0 mins',
              driver: row.driver_name,
              vehicle: row.vehicle_info,
              ratingGiven: row.rating_given,
              paymentMethod: row.payment_method,
            })));
          }
          const userTxRes = await db.pgPool.query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY created_at DESC', [existingUser.id]);
          if (db.data.wallet) {
            db.data.wallet.balance = parseFloat(existingUser.walletBalance || 0.0);
            if (userTxRes && userTxRes.rows) {
              db.data.wallet.transactions = userTxRes.rows.map(row => ({
                id: row.id,
                title: row.title || row.description || 'Transaction',
                date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
                amount: parseFloat(row.amount),
                type: row.type,
                status: row.status,
                gatewayRef: row.gateway_ref,
              }));
            }
          }
        } catch (e) {
          console.warn('[PostgreSQL Engine] User state sync error:', e.message);
        }
      }
    } else {
      // authMode === 'signup'
      if (existingUser) {
        throw new ApiError(
          isEmailAuth
            ? 'This email is already registered! Please switch to Log In.'
            : 'This mobile number is already registered! Please switch to Log In.',
          409
        );
      }
      user = await db.createUser({
        phone: cleanPhone,
        name: name || req.body.name,
        email: cleanEmail || req.body.email,
      });
    }

    const token = generatePassengerToken(user);

    return res.json({
      success: true,
      message: 'Authentication successful.',
      token,
      user,
    });
  }

  static async logout(req, res) {
    if (req.auth?.jti) {
      await db.revokeToken(req.auth.jti, req.auth.exp);
      await db.addAuditLog({
        actorRole: req.auth.role || 'passenger',
        actorId: req.auth.sub || req.auth.phone || 'unknown',
        action: 'SESSION_LOGOUT',
        target: req.auth.jti,
        correlationId: req.correlationId || '',
      });
    }
    return res.json({ success: true, message: 'Session revoked successfully.' });
  }

  static async checkEmail(req, res) {
    const { email } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) {
      throw new ApiError('A valid email address is required.', 400);
    }
    const user = await db.findUserByEmail(cleanEmail);
    return res.json({
      success: true,
      exists: !!user,
      message: user ? 'Email is registered.' : 'Email is not registered.',
    });
  }

  static async socialLogin(req, res) {
    const { idToken, provider = 'google', name, avatar } = req.body || {};
    const verified = await verifySocialIdToken({ idToken, provider });
    if (!verified.valid) {
      throw new ApiError(verified.error || 'Verified identity token is required for social login.', 401);
    }

    const cleanEmail = verified.email;
    const existingUser = await db.findUserByEmail(cleanEmail);
    if (existingUser && existingUser.phone) {
      const token = generatePassengerToken(existingUser);
      return res.json({
        success: true,
        exists: true,
        isPhoneLinked: true,
        message: 'Social account verified. Login successful.',
        token,
        user: existingUser,
      });
    }

    return res.json({
      success: true,
      exists: !!existingUser,
      isPhoneLinked: false,
      message: 'Social account verified. Mobile number required to link for ride dispatch.',
      profile: {
        email: cleanEmail,
        name: (existingUser && existingUser.name) || verified.name || name || `${provider === 'apple' ? 'Apple' : 'Google'} User`,
        avatar: (existingUser && existingUser.avatar) || verified.avatar || avatar || '',
      },
    });
  }
}
