// FG DRIVO Strict Request Validation Middleware
import { ApiError } from './errorHandler.js';
import { validateImageDataUri } from '../services/securityService.js';

export function isValidLatLng(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
}

export function validateSendOtp(req, res, next) {
  const { phone, email } = req.body || {};
  const hasValidPhone = typeof phone === 'string' && /^[0-9+\-\s]{8,20}$/.test(phone.trim());
  const hasValidEmail = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && email.trim().length <= 120;
  if (!hasValidPhone && !hasValidEmail) {
    throw new ApiError('A valid mobile phone number or email address is required to dispatch OTP.', 400);
  }
  next();
}

export function validateVerifyOtp(req, res, next) {
  const { phone, email, otp } = req.body || {};
  const hasPhone = typeof phone === 'string' && phone.trim().length >= 8 && phone.trim().length <= 20;
  const hasEmail = typeof email === 'string' && email.includes('@') && email.trim().length <= 120;
  if (!hasPhone && !hasEmail) {
    throw new ApiError('Phone number or email address is required for verification.', 400);
  }
  if (!otp || typeof otp !== 'string' || !/^\d{4,6}$/.test(otp.trim())) {
    throw new ApiError('A valid 4 to 6 digit verification code is required.', 400);
  }
  next();
}

export function validateBooking(req, res, next) {
  const { category, pickup, destination, pickupCoords, destinationCoords } = req.body || {};
  if (category && !['mini', 'sedan', 'suv', 'premium'].includes(String(category).toLowerCase())) {
    throw new ApiError(`Invalid vehicle category '${category}'. Must be mini, sedan, suv, or premium.`, 400);
  }
  if (!pickup || typeof pickup !== 'string' || pickup.trim().length > 240) {
    throw new ApiError('Valid pickup location address (max 240 chars) is required.', 400);
  }
  if (!destination || typeof destination !== 'string' || destination.trim().length > 240) {
    throw new ApiError('Valid destination location address (max 240 chars) is required.', 400);
  }
  if (pickupCoords && !isValidLatLng(pickupCoords.lat, pickupCoords.lng)) {
    throw new ApiError('Invalid pickup GPS coordinates.', 400);
  }
  if (destinationCoords && !isValidLatLng(destinationCoords.lat, destinationCoords.lng)) {
    throw new ApiError('Invalid destination GPS coordinates.', 400);
  }
  next();
}

export function validateTopup(req, res, next) {
  const { amount, cardNumber, cvv, cardCvv } = req.body || {};
  if (cardNumber || cvv || cardCvv) {
    throw new ApiError('Raw payment card numbers and CVV are prohibited. Use tokenized gateway checkout or UPI.', 400);
  }
  const num = parseFloat(amount);
  if (isNaN(num) || num <= 0 || num > 50000) {
    throw new ApiError('Top-up amount must be a positive number up to ₹50,000.', 400);
  }
  next();
}

export function validateTokenizedCard(req, res, next) {
  const { cardNumber, number, cvv, cardCvv, tokenId, gatewayToken, last4, expiry } = req.body || {};
  if (cardNumber || number || cvv || cardCvv) {
    throw new ApiError('Raw PAN and CVV submission is rejected for PCI compliance. Submit gateway tokenId and last4 only.', 400);
  }
  if (!tokenId && !gatewayToken) {
    throw new ApiError('Payment gateway tokenId is required.', 400);
  }
  if (!last4 || !/^\d{4}$/.test(String(last4))) {
    throw new ApiError('Valid 4-digit card last4 is required.', 400);
  }
  if (expiry && !/^\d{2}\/\d{2}$/.test(String(expiry))) {
    throw new ApiError('Expiry must be formatted MM/YY.', 400);
  }
  next();
}

export function validateSavedPlace(req, res, next) {
  const { name, address, type } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
    throw new ApiError('Place name (max 80 chars) is required.', 400);
  }
  if (!address || typeof address !== 'string' || !address.trim() || address.trim().length > 240) {
    throw new ApiError('Place address (max 240 chars) is required.', 400);
  }
  if (type && !['home', 'work', 'favorite'].includes(String(type))) {
    throw new ApiError('Place type must be home, work, or favorite.', 400);
  }
  next();
}

export function validateEmergencyContact(req, res, next) {
  const { name, phone, relation } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
    throw new ApiError('Contact name (max 80 chars) is required.', 400);
  }
  if (!phone || typeof phone !== 'string' || !/^[0-9+\-\s]{8,20}$/.test(phone.trim())) {
    throw new ApiError('A valid phone number is required for emergency dispatch.', 400);
  }
  if (relation && (typeof relation !== 'string' || relation.trim().length > 40)) {
    throw new ApiError('Relation must be under 40 characters.', 400);
  }
  next();
}

const ALLOWED_KYC_SECTIONS = new Set(['photo', 'prof', 'id', 'dl', 'addr', 'city', 'bank']);
const IMAGE_FIELD_KEYS = new Set(['p', 'front', 'back']);

export function validateDriverSectionPayload(req, res, next) {
  const { id, data } = req.body || {};
  if (!id || typeof id !== 'string' || !ALLOWED_KYC_SECTIONS.has(id)) {
    throw new ApiError('Invalid KYC section identifier.', 400);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError('Section data payload must be a plain object.', 400);
  }

  for (const [key, val] of Object.entries(data)) {
    if (key.length > 32 || val === undefined) {
      throw new ApiError(`Invalid KYC field key '${key}'.`, 400);
    }
    if (IMAGE_FIELD_KEYS.has(key) && val) {
      const check = validateImageDataUri(val, 750 * 1024);
      if (!check.valid) {
        throw new ApiError(`Upload rejected for ${key}: ${check.error}`, 400);
      }
      data[key] = check.value;
    } else if (typeof val === 'string') {
      if (val.length > 300) {
        throw new ApiError(`Field '${key}' exceeds maximum length (300 chars).`, 400);
      }
    } else if (typeof val !== 'boolean' && typeof val !== 'number') {
      throw new ApiError(`Unsupported value type for field '${key}'.`, 400);
    }
  }
  next();
}

export function validateDriverLocationPayload(req, res, next) {
  const { lat, lng, name } = req.body || {};
  if (lat !== undefined || lng !== undefined) {
    if (!isValidLatLng(lat, lng)) {
      throw new ApiError('Invalid driver GPS coordinates.', 400);
    }
  }
  if (name !== undefined && (typeof name !== 'string' || name.length > 80)) {
    throw new ApiError('Driver name must be under 80 characters.', 400);
  }
  next();
}

export function validateChatMessagePayload(req, res, next) {
  const { text } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim() || text.trim().length > 600) {
    throw new ApiError('Message text (1-600 characters) is required.', 400);
  }
  next();
}

export function validateProfilePayload(req, res, next) {
  const { name, phone, email, avatar } = req.body || {};
  if (name !== undefined && (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 80)) {
    throw new ApiError('Name must be between 1 and 80 characters.', 400);
  }
  if (phone !== undefined && (typeof phone !== 'string' || !/^[0-9+\-\s]{8,20}$/.test(phone.trim()))) {
    throw new ApiError('Invalid phone number format.', 400);
  }
  if (email !== undefined && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()))) {
    throw new ApiError('Invalid email format.', 400);
  }
  if (avatar !== undefined && avatar !== '') {
    if (typeof avatar === 'string' && avatar.startsWith('data:')) {
      const check = validateImageDataUri(avatar, 400 * 1024);
      if (!check.valid) throw new ApiError(`Invalid avatar image: ${check.error}`, 400);
      req.body.avatar = check.value;
    } else if (typeof avatar === 'string' && !/^https:\/\/[a-z0-9.-]+/i.test(avatar)) {
      throw new ApiError('Avatar must be a safe HTTPS URL or valid base64 image.', 400);
    }
  }
  next();
}
