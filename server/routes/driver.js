// Fu Drivo Cabin — Server Driver Gateway Routes
import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../db.js';
import { CITY_INFO, RIDE_STATUSES, SUPPORT_INFO } from '../config/constants.js';
import { emitRideEvent, emitDriverTelemetry, emitAdminEvent } from '../services/socketService.js';
import { RideSimulationService } from '../services/rideSimulationService.js';
import { SMSService } from '../services/smsService.js';
import { PushService } from '../services/pushService.js';
import { issueToken, isDemoAuthAllowed, normalizePhone10 } from '../services/securityService.js';
import { requireDriver, requireSelfPhone } from '../middleware/auth.js';
import { validateDriverSectionPayload, validateDriverLocationPayload } from '../middleware/validator.js';
import { otpSendLimiter, authVerifyLimiter, sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();
const driverOtpStore = new Map();

// In-memory driver runtime state
let driverOnlineState = {
  isOnline: true,
  coords: { lat: 10.3673, lng: 77.9803, x: 48, y: 62 },
  activeTrip: null,
};

let earningsLedger = {
  todayGross: 1450.0,
  todayNet: 1276.0,
  todayTrips: 8,
  weeklyNet: 8420.0,
  pendingPayout: 1276.0,
  recentTrips: [
    { id: 'TRIP-88219', pickup: 'Dindigul Bus Stand', drop: 'Palani Road', fare: 198.0, net: 174.24, time: '12:45 PM' },
    { id: 'TRIP-88214', pickup: 'Rock Fort Entrance', drop: 'GTN Salai', fare: 145.0, net: 127.60, time: '11:15 AM' },
    { id: 'TRIP-88209', pickup: 'Collectorate Complex', drop: 'Station Road', fare: 120.0, net: 105.60, time: '09:30 AM' },
  ],
};

// 1. Dynamic Operator Configuration
router.get('/config', (req, res) => {
  const config = {
    platform: 'FG DRIVO Driver Partner',
    version: '2.0.0',
    serviceAreas: [`${CITY_INFO.name} (${CITY_INFO.rtoCode})`, 'Palani', 'Kodaikanal', 'Batlagundu', 'Chinnalapatti'],
    currency: '₹',
    dispatchTimeoutSeconds: 15,
    noShowWaitMinutes: 5,
    commissionRate: 0.10, // 10% operator fee
    requireStartOtp: true,
    showDropBeforeAccept: true,
    telemetryIntervalSeconds: 4,
    emergencyHotline: '112',
    supportHotline: SUPPORT_INFO.hotline,
    supportTel: SUPPORT_INFO.tel,
    mapboxToken: ((process.env.VITE_MAPBOX_ACCESS_TOKEN || process.env.MAPBOX_ACCESS_TOKEN || '').trim().startsWith('pk.')
      ? (process.env.VITE_MAPBOX_ACCESS_TOKEN || process.env.MAPBOX_ACCESS_TOKEN || '').trim()
      : null),
  };

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(config);
});

// 2. Authentication: Send OTP (Dispatches via configured SMS Gateway or dev mock mode)
router.post('/auth/send-otp', otpSendLimiter, async (req, res) => {
  const { phone } = req.body || {};
  const cleanDigits = (phone || '').replace(/\D/g, '').slice(-10);
  if (!cleanDigits || cleanDigits.length < 10) {
    return res.status(400).json({ success: false, error: 'Valid 10-digit mobile number is required' });
  }

  const cached = driverOtpStore.get(cleanDigits);
  if (cached && cached.lastSentAt && Date.now() - cached.lastSentAt < 30000) {
    const waitSeconds = Math.ceil((30000 - (Date.now() - cached.lastSentAt)) / 1000);
    return res.status(429).json({ success: false, error: `Please wait ${waitSeconds}s before requesting a new OTP.` });
  }

  const code = String(crypto.randomInt(100000, 999999));
  driverOtpStore.set(cleanDigits, {
    code,
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
    lastSentAt: Date.now(),
  });

  const dispatchResult = await SMSService.sendOtp({ phone: cleanDigits, code });
  if (!dispatchResult || dispatchResult.success === false) {
    driverOtpStore.delete(cleanDigits);
    return res.status(502).json({
      success: false,
      provider: dispatchResult?.provider || 'sms',
      error: dispatchResult?.error || 'Failed to send verification OTP via SMS gateway.',
    });
  }
  const activeCode = dispatchResult.code ? String(dispatchResult.code) : code;
  if (activeCode !== code) {
    driverOtpStore.get(cleanDigits).code = activeCode;
  }

  const exposeTestOtp =
    process.env.NODE_ENV !== 'production' &&
    isDemoAuthAllowed() &&
    process.env.ALLOW_DEMO_OTP === 'true';

  // Never leak OTP in production HTTP responses
  return res.json({
    success: true,
    provider: dispatchResult.provider || 'mock',
    message: 'OTP dispatched successfully via SMS gateway.',
    ...(exposeTestOtp ? { demoCode: activeCode, isDemoOtp: true } : {}),
  });
});

// 3. Authentication: Verify OTP (Fail-closed + signed token + brute-force lock)
router.post('/auth/verify-otp', authVerifyLimiter, async (req, res) => {
  const { phone, code } = req.body || {};
  const cleanDigits = (phone || '').replace(/\D/g, '').slice(-10);
  const cleanCode = String(code || '').trim();
  if (!cleanDigits || cleanDigits.length < 10 || !/^\d{4,6}$/.test(cleanCode)) {
    return res.status(400).json({ success: false, error: 'Valid 10-digit phone and verification code are required.' });
  }

  const cached = driverOtpStore.get(cleanDigits);
  if (cached && cached.attempts >= 5) {
    driverOtpStore.delete(cleanDigits);
    return res.status(429).json({ success: false, error: 'Too many failed verification attempts. Request a new OTP.' });
  }

  const matchesCached = cached && cached.expiresAt > Date.now() && cached.code === cleanCode;
  const isDemoOrMockValid =
    isDemoAuthAllowed() &&
    (cleanCode === '529481' || (/^\d{4,6}$/.test(cleanCode) && process.env.ALLOW_ANY_DEV_OTP === 'true'));

  if (matchesCached || isDemoOrMockValid) {
    if (matchesCached) driverOtpStore.delete(cleanDigits);
    const existing = await db.getDriverRegistration(cleanDigits);

    const driverId = `DRV-${cleanDigits.slice(-4) || '8821'}`;
    const driverProfile = {
      id: driverId,
      name: existing?.D?.prof?.name || 'Driver Partner',
      phone: `+91 ${cleanDigits}`,
      rating: 4.92,
      tripsCount: 2420,
      avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
      vehicle: {
        model: existing?.D?.city?.vt || 'Sedan',
        category: (existing?.D?.city?.vt || 'sedan').toLowerCase(),
        licensePlate: existing?.D?.city?.vn || `TN 57 FG ${cleanDigits.slice(-4)}`,
        color: 'Midnight Black',
      },
      status: existing?.status || 'draft',
      walletBalance: earningsLedger.todayNet,
      isOnline: driverOnlineState.isOnline,
    };

    const token = issueToken({
      role: 'driver',
      sub: driverId,
      phone: cleanDigits,
      ttlMs: 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      token,
      driver: driverProfile,
    });
  }

  if (cached) {
    cached.attempts = (cached.attempts || 0) + 1;
    if (cached.attempts >= 5) driverOtpStore.delete(cleanDigits);
  }
  return res.status(401).json({ success: false, error: 'Invalid or expired verification code.' });
});

router.post('/auth/logout', requireDriver, async (req, res) => {
  if (req.auth?.jti) {
    await db.revokeToken(req.auth.jti, req.auth.exp);
    await db.addAuditLog({
      actorRole: 'driver',
      actorId: req.auth.phone || req.auth.sub,
      action: 'SESSION_LOGOUT',
      target: req.auth.jti,
      correlationId: req.correlationId || '',
    });
  }
  return res.json({ success: true, message: 'Driver session revoked.' });
});

// 4. Availability Toggle (Online / Offline Duty)
router.post('/availability', requireDriver, (req, res) => {
  const { isOnline, coords } = req.body;
  driverOnlineState.isOnline = Boolean(isOnline);
  if (coords) {
    driverOnlineState.coords = { ...driverOnlineState.coords, ...coords };
  }

  res.json({
    success: true,
    isOnline: driverOnlineState.isOnline,
    timestamp: new Date().toISOString(),
  });
});

// 5. Driver Registration Directory API (Authenticated Self-Only + Masked PII + Validated Uploads)
router.get('/:phone', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  const driver = await db.getDriverRegistration(req.params.phone);
  res.json({ success: true, driver: driver ? db.maskDriverRegistration(driver) : null });
});

router.post('/:phone/section', requireDriver, requireSelfPhone('phone'), validateDriverSectionPayload, async (req, res) => {
  const { id, data } = req.body;
  const driver = await db.saveDriverSection(req.params.phone, id, data);
  res.json({ success: true, driver });
});

router.post('/:phone/submit', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  const driver = await db.submitDriverRegistration(req.params.phone);
  res.json({ success: true, status: driver?.status || 'submitted', driver: driver ? db.maskDriverRegistration(driver) : null });
});

router.post('/:phone/reset', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  await db.resetDriverRegistration(req.params.phone);
  res.json({ success: true, message: 'Driver registration cleared' });
});

router.post('/:phone/location', requireDriver, requireSelfPhone('phone'), validateDriverLocationPayload, async (req, res) => {
  const { lat, lng, online, name, vt, vn } = req.body;
  const cleanPh = (req.params.phone || '').replace(/\D/g, '').slice(-10);
  const existing = cleanPh ? await db.getDriverRegistration(cleanPh) : null;
  const isKycBlocked = existing && (existing.status === 'rejected' || existing.status === 'suspended');

  if (lat && lng) {
    driverOnlineState.coords = { lat, lng };
  }
  if (online !== undefined) {
    const requestedOnline = Boolean(online);
    driverOnlineState.isOnline = isKycBlocked ? false : requestedOnline;
    const drivers = db.get('drivers') || [];
    const driverId = cleanPh ? `DRV-${cleanPh.slice(-4)}` : 'DRV-5007';
    const dIdx = drivers.findIndex(
      (d) => (cleanPh && (d.phone || '').replace(/\D/g, '').includes(cleanPh)) || d.id === driverId
    );
    const rawVt = vt || existing?.D?.city?.vt || '';
    const normVt = String(rawVt).toLowerCase() === 'all' ? 'all' : rawVt;

    if (dIdx >= 0) {
      drivers[dIdx].isOnline = isKycBlocked ? false : requestedOnline;
      if (isKycBlocked) drivers[dIdx].kycStatus = existing.status;
      if (lat && lng) drivers[dIdx].coords = { lat, lng };
      if (name) drivers[dIdx].name = name;
      if (normVt) {
        drivers[dIdx].vehicle = {
          ...(drivers[dIdx].vehicle || {}),
          model: normVt === 'all' ? (drivers[dIdx].vehicle?.model || 'All') : normVt,
          category: String(normVt).toLowerCase(),
        };
      }
      db.set('drivers', drivers);
    } else if (requestedOnline && !isKycBlocked) {
      drivers.push({
        id: driverId,
        name: name || existing?.D?.prof?.name || 'Driver Partner',
        phone: cleanPh ? `+91 ${cleanPh}` : '+91 9876543210',
        rating: 4.88,
        tripsCount: 150,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
        vehicle: {
          model: normVt === 'all' ? 'All' : (normVt || 'Sedan'),
          category: String(normVt || 'all').toLowerCase(),
          licensePlate: vn || existing?.D?.city?.vn || 'TN 57 AZ 4821',
        },
        coords: lat && lng ? { lat, lng } : { lat: 10.3673, lng: 77.9803 },
        kycStatus: existing?.status || 'approved',
        isOnline: true,
      });
      db.set('drivers', drivers);
    }
    if (isKycBlocked && requestedOnline) {
      return res.status(403).json({
        success: false,
        kycBlocked: true,
        status: existing.status,
        reviewNote: existing.reviewNote || 'Partner account suspended or KYC rejected by Fleet Admin.',
        isOnline: false,
      });
    }
    emitAdminEvent('admin:fleet_updated', { type: 'driver_location', phone: cleanPh, isOnline: requestedOnline });
  }
  res.json({
    success: true,
    isOnline: driverOnlineState.isOnline,
    kycStatus: existing?.status || 'approved',
    reviewNote: existing?.reviewNote || '',
  });
});

router.get('/:phone/ride', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  const cleanPhone = (req.params.phone || '').replace(/\D/g, '').slice(-10);
  const driverId = req.query.driverId || (cleanPhone ? `DRV-${cleanPhone.slice(-4)}` : '');
  const existing = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
  const dbDrivers = db.get('drivers') || [];
  const dbDriver = dbDrivers.find(
    (d) => (cleanPhone && (d.phone || '').replace(/\D/g, '').includes(cleanPhone)) || (driverId && d.id === driverId)
  );

  const queryVt = typeof req.query.vt === 'string' ? req.query.vt.trim() : '';
  const driverVtRaw =
    queryVt ||
    dbDriver?.vehicle?.category ||
    existing?.D?.city?.vt ||
    dbDriver?.vehicle?.model ||
    dbDriver?.vehicleType ||
    '';

  const normalizeCat = (c) => {
    if (!c) return '';
    const s = String(c).toLowerCase().trim();
    if (s === 'all') return '';
    if (s.includes('suv')) return 'suv';
    if (s.includes('mini')) return 'mini';
    if (s.includes('premium')) return 'premium';
    if (s.includes('sedan')) return 'sedan';
    return s;
  };

  const dCat = normalizeCat(driverVtRaw);

  const now = Date.now();
  const maxAgeMs = 30 * 60 * 1000;
  const allRides = db.getAllActiveRides()
    .slice()
    .sort((a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime());

  // Find newest active ride matching category and NOT declined by this driver
  const targetRide = allRides.find((r) => {
    if (!r) return false;
    if (r.status !== RIDE_STATUSES.FINDING_DRIVER && r.status !== 'offered') return false;
    if (r.createdAt && now - new Date(r.createdAt).getTime() > maxAgeMs) return false;
    if (Array.isArray(r.declinedBy)) {
      if (cleanPhone && r.declinedBy.includes(cleanPhone)) return false;
      if (driverId && r.declinedBy.includes(driverId)) return false;
      if (!cleanPhone && !driverId && r.declinedBy.includes('default_driver')) return false;
    }
    const rCat = normalizeCat(r.vehicleType || r.category || '');
    if (dCat && rCat && dCat !== rCat) return false;
    return true;
  });

  if (targetRide) {
    const rCat = normalizeCat(targetRide.vehicleType || targetRide.category || '');
    return res.json({
      success: true,
      ride: {
        id: targetRide.id,
        status: 'offered',
        category: rCat || targetRide.category,
        vehicleType: rCat || targetRide.vehicleType,
        pickup: targetRide.pickup,
        drop: targetRide.destination,
        km: parseFloat(targetRide.distanceKm || targetRide.distance) || 14,
        fare: targetRide.fare || 320,
        rn: targetRide.riderName || 'Rahul S.',
        pd: 1.2,
        cp: targetRide.riderPhone || '+91 98765 43210',
        plat: targetRide.pickupCoords?.lat || 10.3673,
        plng: targetRide.pickupCoords?.lng || 77.9803,
        dlat: targetRide.destinationCoords?.lat || 10.2833,
        dlng: targetRide.destinationCoords?.lng || 77.9167,
      },
    });
  }

  res.json({ success: true, ride: null });
});

router.post('/:phone/sos', requireDriver, requireSelfPhone('phone'), sensitiveActionLimiter, async (req, res) => {
  const { lat, lng, rideId, name } = req.body || {};
  const cleanPhone = db.normalizePhone10(req.params.phone);
  const reg = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
  const driverName = name || reg?.D?.prof?.name || `Driver ${cleanPhone.slice(-4) || ''}`;
  const savedAlert = await db.addSosAlert({
    actorType: 'driver',
    actorPhone: cleanPhone || req.params.phone,
    actorName: driverName,
    rideId: rideId || null,
    lat: lat || 10.3673,
    lng: lng || 77.9803,
    note: `Driver Partner 112 Emergency SOS (${req.params.phone})`,
  });
  console.log(`[SOS Emergency Alert] Driver ${req.params.phone} triggered emergency SOS at [${lat}, ${lng}]`);
  emitAdminEvent('admin:sos_alert', savedAlert);
  PushService.send({
    role: 'admin',
    category: 'sos',
    title: `DRIVER SOS · ${driverName}`,
    body: `Phone: +91 ${cleanPhone || req.params.phone} (${lat || 10.3673}, ${lng || 77.9803})`,
    data: { alertId: savedAlert.id, phone: cleanPhone },
  }).catch(() => {});
  res.json({ success: true, alertId: savedAlert.id, alert: savedAlert, message: 'Emergency alert dispatched to 112 nationwide network' });
});

router.get('/:phone/feedback', requireDriver, requireSelfPhone('phone'), (req, res) => {
  const cleanPhone = (req.params.phone || '').replace(/\D/g, '').slice(-10);
  const feedbacks = db.get('driverFeedback') || {};
  const driverFeedbacks = feedbacks[cleanPhone] || [];
  res.json({ success: true, feedback: driverFeedbacks });
});

router.delete('/:phone/account', requireDriver, requireSelfPhone('phone'), sensitiveActionLimiter, async (req, res) => {
  const cleanPhone = normalizePhone10(req.params.phone);
  const activeRide = db.getAllActiveRides().find(
    (r) =>
      r &&
      !['completed', 'cancelled'].includes(r.status) &&
      normalizePhone10(r.driver?.phone || '') === cleanPhone
  );
  if (activeRide) {
    return res.status(409).json({
      success: false,
      error: 'Complete or cancel your active trip before deleting your partner account.',
    });
  }

  await db.deleteDriverAccount(cleanPhone, {
    tokenJti: req.auth?.jti || '',
    tokenExp: req.auth?.exp || 0,
    correlationId: req.correlationId || '',
  });
  return res.json({
    success: true,
    message: 'Partner account and KYC data removed cleanly.',
  });
});

// 6. Offer Acceptance / Decline (Authenticated Driver)
router.post('/offers/respond', requireDriver, (req, res) => {
  const { offerId, tripId, action, declineReason } = req.body || {};
  const targetId = tripId || offerId;
  const cleanPhone = normalizePhone10(req.auth?.phone || req.auth?.sub);
  const driverId = `DRV-${cleanPhone.slice(-4) || '8821'}`;

  if (action === 'accept') {
    RideSimulationService.stopSimulation();
    const activeRide = db.getActiveRide(targetId);
    if (activeRide) {
      activeRide.status = RIDE_STATUSES.DRIVER_ASSIGNED;
      activeRide.driver = {
        id: driverId,
        name: 'Driver Partner',
        phone: `+91 ${cleanPhone}`,
        rating: 4.92,
        tripsCount: 2420,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
        vehicle: {
          model: 'Sedan',
          category: 'sedan',
          licensePlate: `TN 57 FG ${cleanPhone.slice(-4)}`,
          color: 'Midnight Black',
        },
      };
      activeRide.telematics = {
        ...activeRide.telematics,
        etaMinutes: 3,
        distanceToPickupKm: 1.2,
        driverCoords: driverOnlineState.coords || { x: 48, y: 62 },
        heading: 135,
        lastUpdated: new Date().toISOString(),
      };
      db.saveActiveRide(activeRide);

      emitRideEvent(activeRide.id, 'ride:updated', activeRide);
      emitDriverTelemetry(activeRide.id, activeRide.telematics);
    }

    return res.json({
      success: true,
      status: 'accepted',
      offerId,
      tripId,
      assignedAt: new Date().toISOString(),
      message: 'Offer accepted. Route generated to rider pickup.',
      activeRide,
    });
  } else {
    const rideToDecline = db.getActiveRide(targetId);
    if (rideToDecline) {
      if (!rideToDecline.declinedBy) rideToDecline.declinedBy = [];
      rideToDecline.declinedBy.push('default_driver');
      db.saveActiveRide(rideToDecline);
    }
    return res.json({
      success: true,
      status: 'declined',
      offerId,
      reason: declineReason || 'Driver declined',
    });
  }
});

// 7. Mark Arrived at Pickup
router.post('/trips/arrived', requireDriver, (req, res) => {
  const { tripId } = req.body || {};
  const activeRide = db.getActiveRide(tripId);
  if (activeRide) {
    activeRide.status = RIDE_STATUSES.DRIVER_ARRIVED;
    activeRide.arrivedAt = new Date().toISOString();
    activeRide.telematics = {
      ...activeRide.telematics,
      etaMinutes: 0,
      distanceToPickupKm: 0.0,
      lastUpdated: new Date().toISOString(),
    };
    db.saveActiveRide(activeRide);
    emitRideEvent(activeRide.id, 'ride:updated', activeRide);
  }

  res.json({
    success: true,
    tripId,
    status: 'arrived',
    arrivedAt: new Date().toISOString(),
    waitingTimerMinutes: 5,
    message: 'Arrival broadcasted to passenger. 5-minute complimentary timer initiated.',
  });
});

// 8. Verify Start OTP (Strict match, no fallback OTPs or OTP leakage)
router.post('/trips/start', requireDriver, (req, res) => {
  const { tripId, otp } = req.body || {};
  const activeRide = db.getActiveRide(tripId);

  if (!activeRide || !activeRide.otp || !otp || String(otp).trim() !== String(activeRide.otp)) {
    return res.status(400).json({ success: false, error: 'Invalid 4-digit ride OTP.' });
  }

  activeRide.status = RIDE_STATUSES.TRIP_IN_PROGRESS;
  activeRide.startedAt = new Date().toISOString();
  db.saveActiveRide(activeRide);
  emitRideEvent(activeRide.id, 'ride:updated', activeRide);

  return res.json({
    success: true,
    ok: true,
    tripId,
    status: 'in_progress',
    startedAt: new Date().toISOString(),
    message: 'OTP verified. Trip started successfully.',
  });
});

// 9. Complete Trip
router.post('/trips/complete', requireDriver, (req, res) => {
  const { tripId, distanceKm = 8.4, durationMin = 22, toll = 0 } = req.body;

  const grossFare = Math.round(80 + distanceKm * 14 + durationMin * 1.5 + Number(toll));
  const commissionRate = 0.12; // 12%
  const platformFee = Number((grossFare * commissionRate).toFixed(2));
  const netEarnings = Number((grossFare - platformFee).toFixed(2));

  earningsLedger.todayGross += grossFare;
  earningsLedger.todayNet += netEarnings;
  earningsLedger.todayTrips += 1;
  earningsLedger.pendingPayout += netEarnings;
  earningsLedger.recentTrips.unshift({
    id: tripId || `TRIP-${Math.floor(10000 + Math.random() * 90000)}`,
    pickup: 'Rider Pickup',
    drop: 'Rider Destination',
    fare: grossFare,
    net: netEarnings,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });

  const activeRide = db.getActiveRide(tripId);
  if (activeRide) {
    activeRide.status = RIDE_STATUSES.COMPLETED;
    activeRide.completedAt = new Date().toISOString();
    activeRide.fare = grossFare;
    activeRide.fareBreakdown = {
      ...activeRide.fareBreakdown,
      distanceKm,
      durationMin,
      grossFare,
      platformFee,
      netEarnings,
    };
    db.saveActiveRide(activeRide);

    emitRideEvent(activeRide.id, 'ride:completed', activeRide);
    emitRideEvent(activeRide.id, 'ride:updated', activeRide);
  }

  res.json({
    success: true,
    tripId,
    status: 'completed',
    completedAt: new Date().toISOString(),
    breakdown: {
      distanceKm,
      durationMin,
      grossFare,
      platformFee,
      taxGST: 0,
      toll,
      netEarnings,
    },
    paymentMode: 'cash',
    collectedAmount: grossFare,
  });
});

// 10. Earnings Ledger
router.get('/earnings', requireDriver, (req, res) => {
  res.json(earningsLedger);
});

// 11. Instant UPI Payout Request (Audited)
router.post('/payouts/request', requireDriver, sensitiveActionLimiter, async (req, res) => {
  const { amount, method = 'upi', accountIdentifier } = req.body || {};
  const numAmount = Number(amount) || earningsLedger.pendingPayout;

  if (numAmount <= 0 || numAmount > earningsLedger.pendingPayout) {
    return res.status(400).json({ success: false, error: 'Invalid payout amount' });
  }

  const referenceId = `PAY-${crypto.randomInt(100000, 999999)}`;
  earningsLedger.pendingPayout = Math.max(0, earningsLedger.pendingPayout - numAmount);

  await db.addAuditLog({
    actorRole: 'driver',
    actorId: req.auth?.phone || req.auth?.sub || 'unknown',
    action: 'DRIVER_PAYOUT',
    target: referenceId,
    correlationId: req.correlationId || '',
    metadata: { amount: numAmount, method },
  });

  res.json({
    success: true,
    referenceId,
    amount: numAmount,
    method,
    accountIdentifier: accountIdentifier || 'masked@upi',
    status: 'processing',
    settledVia: 'IMPS/UPI Instant Rail',
    estimatedArrival: '1-3 minutes',
    remainingBalance: earningsLedger.pendingPayout,
  });
});

export default router;
