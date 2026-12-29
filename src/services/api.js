import { Capacitor } from '@capacitor/core';

// Resolve backend server origin dynamically:
// Production release builds enforce locked HTTPS origin and ignore client-tampered URLs.
export const getServerBase = () => {
  const isDev = Boolean(import.meta.env?.DEV);
  if (isDev && typeof localStorage !== 'undefined') {
    const custom = localStorage.getItem('fg_backend_url');
    if (custom) return custom.replace(/\/+$/, '');
  }
  if (Capacitor.isNativePlatform()) {
    if (import.meta.env.VITE_API_URL) {
      return import.meta.env.VITE_API_URL.replace(/\/+$/, '');
    }
    return isDev ? 'http://10.0.2.2:5000' : 'https://fg-drivo-api-production.up.railway.app';
  }
  if (isDev && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return window.location.port === '5000' ? '' : 'http://127.0.0.1:5000';
  }
  return '';
};

const getApiBase = () => `${getServerBase()}/api`;

async function request(endpoint, options = {}) {
  try {
    const token =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_auth_token')) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('fg_auth_token') : null);
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    const res = await fetch(`${getApiBase()}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...options.headers,
      },
      ...options,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.error || errData.message || `Request failed with status ${res.status}`);
      err.status = res.status;
      err.data = errData;
      throw err;
    }

    return await res.json();
  } catch (error) {
    console.warn(`[RideX API] Error calling ${endpoint}:`, error.message);
    throw error;
  }
}

export const RideXAPI = {
  // Health
  checkHealth: () => request('/health'),

  // Auth
  checkPhone: (phone) => request('/auth/check-phone', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  }),

  checkEmail: (email) => request('/auth/check-email', {
    method: 'POST',
    body: JSON.stringify({ email }),
  }),

  socialLogin: (socialData) => request('/auth/social-login', {
    method: 'POST',
    body: JSON.stringify(socialData),
  }),

  sendOtp: (phoneOrOpts, mode = 'login') => {
    const payload =
      phoneOrOpts && typeof phoneOrOpts === 'object'
        ? phoneOrOpts
        : { phone: phoneOrOpts, mode };
    return request('/auth/send-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyOtp: (phone, otp, name = '', email = '', mode = 'login') => request('/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ phone, otp, name, email, mode }),
  }),

  logout: () => request('/auth/logout', { method: 'POST' }),

  // User Profile
  getProfile: () => request('/user/profile'),
  updateProfile: (profile) => request('/user/profile', {
    method: 'PUT',
    body: JSON.stringify(profile),
  }),

  // Rides & Pricing
  getFareEstimates: ({ distanceKm, durationMin, originCoords, destCoords } = {}) => {
    const params = new URLSearchParams();
    if (Number.isFinite(Number(distanceKm)) && Number(distanceKm) > 0) params.set('distanceKm', String(distanceKm));
    if (Number.isFinite(Number(durationMin)) && Number(durationMin) > 0) params.set('durationMin', String(durationMin));
    if (Array.isArray(originCoords) && originCoords.length === 2) {
      params.set('originLat', String(originCoords[0]));
      params.set('originLng', String(originCoords[1]));
    }
    if (Array.isArray(destCoords) && destCoords.length === 2) {
      params.set('destLat', String(destCoords[0]));
      params.set('destLng', String(destCoords[1]));
    }
    return request(`/rides/estimate${params.toString() ? `?${params.toString()}` : ''}`);
  },

  bookRide: (bookingData) => request('/rides/book', {
    method: 'POST',
    body: JSON.stringify(bookingData),
  }),

  createRidePaymentOrder: (rideId, payload) => request(`/ride/${encodeURIComponent(rideId)}/payment-order`, {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  }),

  payRide: (rideId, payload) => request(`/ride/${encodeURIComponent(rideId)}/pay`, {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  }),

  shareRideTrip: (rideId) => request(`/rides/${encodeURIComponent(rideId)}/share`, {
    method: 'POST',
  }),

  getActiveRide: (rideId = '') => request(rideId ? `/rides/active?rideId=${encodeURIComponent(rideId)}` : '/rides/active'),

  advanceSimulation: () => request('/rides/advance-simulation', {
    method: 'POST',
  }),

  cancelRide: (rideId = '') => request('/rides/cancel', {
    method: 'POST',
    body: JSON.stringify(rideId ? { rideId } : {}),
  }),

  rateRide: (rideId, ratingData) => request(`/rides/${rideId}/rate`, {
    method: 'POST',
    body: JSON.stringify(ratingData),
  }),

  getRideHistory: (status) => request(status ? `/rides/history?status=${status}` : '/rides/history'),

  getReceipt: (rideId) => request(`/rides/${rideId}/receipt`),

  // Drivers
  getNearbyDrivers: () => request('/drivers/nearby'),
  getOnlineDriversCount: (category = '') => request(`/drivers/online-count${category ? `?category=${encodeURIComponent(category)}` : ''}`),

  // Wallet (Requires verified gateway order + settlement signature)
  getWallet: () => request('/wallet'),
  createWalletOrder: (amount) => request('/wallet/create-order', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  }),
  topupWallet: (settlementPayload) => request('/wallet/topup', {
    method: 'POST',
    body: JSON.stringify(settlementPayload),
  }),
  addCard: (cardData) => request('/wallet/add-card', {
    method: 'POST',
    body: JSON.stringify(cardData),
  }),

  // Saved Places
  getSavedPlaces: () => request('/saved-places'),
  addSavedPlace: (place) => request('/saved-places', {
    method: 'POST',
    body: JSON.stringify(place),
  }),
  deleteSavedPlace: (id) => request(`/saved-places/${id}`, {
    method: 'DELETE',
  }),

  // Safety & SOS
  getEmergencyContacts: () => request('/safety/contacts'),
  addEmergencyContact: (contact) => request('/safety/contacts', {
    method: 'POST',
    body: JSON.stringify(contact),
  }),
  deleteEmergencyContact: (id) => request(`/safety/contacts/${id}`, {
    method: 'DELETE',
  }),
  triggerSOS: (payload = {}) => request('/safety/sos', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  // Notifications & Push
  getNotifications: () => request('/notifications'),
  markNotificationsRead: () => request('/notifications/mark-read', {
    method: 'POST',
  }),
  registerPushDevice: (payload) => request('/notifications/register-device', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  // Real-time Two-Way Ride Chat
  getRideChat: (rideId) => request(`/ride/${encodeURIComponent(rideId)}/chat`),
  sendRideChat: (rideId, payload) => request(`/ride/${encodeURIComponent(rideId)}/chat`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  // Support Tickets & Unified Helpline
  getSupportTickets: () => request('/support/tickets'),
  createSupportTicket: (ticket) => request('/support/tickets', {
    method: 'POST',
    body: JSON.stringify(ticket),
  }),

  // Account Deletion
  deleteAccount: () => request('/user/account', { method: 'DELETE' }),
};
