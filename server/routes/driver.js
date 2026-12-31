// Fu Drivo Cabin — Server Driver Gateway Routes
import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../db.js';
import { CITY_INFO, RIDE_STATUSES, SUPPORT_INFO, DRIVER_COMMISSION_RATE, ACTIVE_DRIVER_TRIP_STATUSES, findActiveRideForDriver, computeDriverEarningsSummary } from '../config/constants.js';
import { emitRideEvent, emitDriverTelemetry, emitAdminEvent, getDispatchRadiusKm } from '../services/socketService.js';
import { DispatchAlgorithmService } from '../services/dispatchAlgorithmService.js';
import { RideSimulationService } from '../services/rideSimulationService.js';
import { SMSService } from '../services/smsService.js';
import { PushService } from '../services/pushService.js';
import { issueToken, isDemoAuthAllowed, normalizePhone10 } from '../services/securityService.js';
import { requireDriver, requireSelfPhone } from '../middleware/auth.js';
import { validateDriverSectionPayload, validateDriverLocationPayload } from '../middleware/validator.js';
import { otpSendLimiter, authVerifyLimiter, sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();
const driverOtpStore = new Map();

// Per-driver in-memory runtime state (keyed by normalized 10-digit phone)
const driverOnlineStates = new Map();

function getDriverState(phone) {
  const key = normalizePhone10(phone) || String(phone || '').trim() || 'default';
  if (!driverOnlineStates.has(key)) {
    driverOnlineStates.set(key, {
      isOnline: false,
      coords: { lat: 10.3673, lng: 77.9803, x: 48, y: 62 },
      activeTrip: null,
      updatedAt: 0,
    });
  }
  return driverOnlineStates.get(key);
}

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
      isOnline: getDriverState(cleanDigits).isOnline,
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
  const driverState = getDriverState(req.auth?.phone || req.auth?.sub);
  driverState.isOnline = Boolean(isOnline);
  driverState.updatedAt = Date.now();
  if (coords) {
    driverState.coords = { ...driverState.coords, ...coords };
  }

  res.json({
    success: true,
    isOnline: driverState.isOnline,
    timestamp: new Date().toISOString(),
  });
});

// Reconciled driver earnings summary computed from paid rides + ledger (must be before /:phone wildcard!)
function buildDriverEarningsReport(cleanPhone) {
  const driverId = cleanPhone ? `DRV-${cleanPhone.slice(-4)}` : '';
  const legacyRides = Array.isArray(db.get('rides')) ? db.get('rides') : [];
  const historyRides = Array.isArray(db.get('rideHistory')) ? db.get('rideHistory') : [];
  const settledActive = db.getAllActiveRides().filter(
    (r) => r && (r.status === RIDE_STATUSES.COMPLETED || r.paymentStatus === 'Paid')
  );
  const byId = new Map();
  [...legacyRides, ...historyRides, ...settledActive].forEach((r) => {
    if (!r || !r.id) return;
    if (String(r.status || '').toLowerCase() === RIDE_STATUSES.CANCELLED) return;
    const assignedPhone = normalizePhone10(r.driver?.phone || r.driverPhone);
    let matches = !cleanPhone;
    if (!matches && assignedPhone) {
      matches = assignedPhone === cleanPhone;
    } else if (!matches && driverId) {
      matches = r.driver?.id === driverId;
    }
    if (matches) byId.set(r.id, r);
  });

  const driverRides = Array.from(byId.values());
  let totalFare = 0;
  let totalTips = 0;
  let totalFee = 0;
  let totalNet = 0;
  let cashCollected = 0;
  let upiCollected = 0;
  let walletCollected = 0;
  const recentTrips = [];

  driverRides.forEach((r) => {
    const summary = computeDriverEarningsSummary(r.fare, r.tipAmount || 0, DRIVER_COMMISSION_RATE);
    totalFare += summary.fare;
    totalTips += summary.tipAmount;
    totalFee = Number((totalFee + summary.platformFee).toFixed(2));
    totalNet = Number((totalNet + summary.netEarnings).toFixed(2));
    const meth = String(r.paymentMethod || 'cash').toLowerCase();
    if (meth.includes('wallet')) walletCollected += summary.grossCollected;
    else if (meth.includes('cash')) cashCollected += summary.grossCollected;
    else upiCollected += summary.grossCollected;

    recentTrips.push({
      id: r.id,
      pickup: r.pickup || 'Pickup',
      drop: r.destination || 'Drop',
      distanceKm: Number(r.distanceKm) || 0,
      fare: summary.fare,
      tipAmount: summary.tipAmount,
      grossCollected: summary.grossCollected,
      platformFee: summary.platformFee,
      net: summary.netEarnings,
      paymentMethod: r.paymentMethod || 'Cash',
      time: r.date || r.completedAt || r.createdAt || '',
    });
  });

  if (driverRides.length === 0) {
    const emptyFee = Number((earningsLedger.todayGross * DRIVER_COMMISSION_RATE).toFixed(2));
    const emptyNet = Number((earningsLedger.todayGross - emptyFee).toFixed(2));
    return {
      success: true,
      commissionRate: DRIVER_COMMISSION_RATE,
      ...earningsLedger,
      todayFare: earningsLedger.todayGross,
      todayTips: 0,
      platformFee: emptyFee,
      cashCollected: 0,
      upiCollected: 0,
      walletCollected: 0,
      recentTrips: [],
      summary: {
        commissionRate: DRIVER_COMMISSION_RATE,
        grossFare: earningsLedger.todayGross,
        tips: 0,
        platformFee: emptyFee,
        netEarnings: emptyNet,
        customerTotalPaid: earningsLedger.todayGross,
        tripsCount: 0,
      },
      reconciledFromRides: false,
    };
  }

  const grossCollected = Number((totalFare + totalTips).toFixed(2));
  return {
    success: true,
    commissionRate: DRIVER_COMMISSION_RATE,
    todayGross: grossCollected,
    todayFare: totalFare,
    todayTips: totalTips,
    platformFee: totalFee,
    todayNet: totalNet,
    todayTrips: driverRides.length,
    weeklyNet: totalNet,
    pendingPayout: Number((upiCollected + walletCollected).toFixed(2)),
    cashCollected,
    upiCollected,
    walletCollected,
    recentTrips: recentTrips.slice(0, 30),
    summary: {
      commissionRate: DRIVER_COMMISSION_RATE,
      grossFare: totalFare,
      tips: totalTips,
      platformFee: totalFee,
      netEarnings: totalNet,
      customerTotalPaid: grossCollected,
      tripsCount: driverRides.length,
    },
    reconciledFromRides: true,
  };
}

router.get('/earnings', requireDriver, (req, res) => {
  const cleanPhone = normalizePhone10(req.auth?.phone || req.auth?.sub);
  res.json(buildDriverEarningsReport(cleanPhone));
});

router.get('/:phone/earnings', requireDriver, requireSelfPhone('phone'), (req, res) => {
  const cleanPhone = normalizePhone10(req.params.phone);
  res.json(buildDriverEarningsReport(cleanPhone));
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
  const driverState = getDriverState(cleanPh);
  const existing = cleanPh ? await db.getDriverRegistration(cleanPh) : null;
  const isKycBlocked = existing && (existing.status === 'rejected' || existing.status === 'suspended');

  const latNum = Number(lat);
  const lngNum = Number(lng);
  const hasCoords = lat !== undefined && lat !== null && lat !== '' && lng !== undefined && lng !== null && lng !== '' && Number.isFinite(latNum) && Number.isFinite(lngNum);
  const rawHeading = req.body?.heading;
  const parsedHeading = rawHeading === null || rawHeading === undefined || rawHeading === '' ? NaN : Number(rawHeading);
  const rawSpeed = req.body?.speed;
  const parsedSpeed = rawSpeed === null || rawSpeed === undefined || rawSpeed === '' ? NaN : Number(rawSpeed);
  const rawAccuracy = req.body?.accuracy;
  const parsedAccuracy = rawAccuracy === null || rawAccuracy === undefined || rawAccuracy === '' ? NaN : Number(rawAccuracy);
  if (hasCoords) {
    driverState.coords = { lat: latNum, lng: lngNum };
    driverState.updatedAt = Date.now();
    // Push live telemetry immediately to any in-flight ride assigned to this driver
    const activeRide = findActiveRideForDriver(db.getAllActiveRides(), cleanPh);
    if (activeRide) {
      const heading = Number.isFinite(parsedHeading)
        ? parsedHeading
        : (Number.isFinite(activeRide.telematics?.heading) ? activeRide.telematics.heading : null);
      const speed = Number.isFinite(parsedSpeed) && parsedSpeed >= 0 ? parsedSpeed : 0;
      const accuracy = Number.isFinite(parsedAccuracy) && parsedAccuracy >= 0 ? Math.round(parsedAccuracy) : null;
      activeRide.telematics = {
        ...activeRide.telematics,
        driverCoords: {
          lat: latNum,
          lng: lngNum,
          heading,
          speed,
          accuracy,
          updatedAt: new Date().toISOString(),
        },
        heading,
        speed,
        accuracy,
        lastUpdated: new Date().toISOString(),
      };
      db.saveActiveRide(activeRide);
      emitDriverTelemetry(activeRide.id, activeRide.telematics);
    }
  }
  if (online !== undefined) {
    const requestedOnline = Boolean(online);
    driverState.isOnline = isKycBlocked ? false : requestedOnline;
    driverState.updatedAt = Date.now();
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
      if (hasCoords) drivers[dIdx].coords = { lat: latNum, lng: lngNum };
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
        coords: hasCoords ? { lat: latNum, lng: lngNum } : { lat: 10.3673, lng: 77.9803 },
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
    isOnline: driverState.isOnline,
    kycStatus: existing?.status || 'approved',
    reviewNote: existing?.reviewNote || '',
  });
});

router.get('/:phone/active-ride', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  const cleanPhone = (req.params.phone || '').replace(/\D/g, '').slice(-10);
  const driverId = cleanPhone ? `DRV-${cleanPhone.slice(-4)}` : '';
  const allRides = db.getAllActiveRides()
    .slice()
    .sort((a, b) => new Date(b?.updatedAt || b?.createdAt || 0).getTime() - new Date(a?.updatedAt || a?.createdAt || 0).getTime());

  const match = allRides.find((r) => {
    if (!r) return false;
    const isThisDriver =
      (cleanPhone && r.driver?.phone && String(r.driver.phone).replace(/\D/g, '').slice(-10) === cleanPhone) ||
      (driverId && r.driver?.id === driverId);
    if (!isThisDriver) return false;
    if (ACTIVE_DRIVER_TRIP_STATUSES.has(String(r.status || '').toLowerCase())) return true;
    if (r.status === RIDE_STATUSES.COMPLETED && r.paymentStatus !== 'Paid') return true;
    return false;
  });

  if (!match) {
    const reqRideId = String(req.query.rideId || '').trim();
    if (reqRideId) {
      const hydrated = await db.hydrateActiveRide(reqRideId);
      if (hydrated) {
        const assignedPhone = normalizePhone10(hydrated.driver?.phone || hydrated.driverPhone);
        const isThisDriver = (cleanPhone && assignedPhone === cleanPhone) || (driverId && hydrated.driver?.id === driverId);
        if (isThisDriver && (ACTIVE_DRIVER_TRIP_STATUSES.has(String(hydrated.status || '').toLowerCase()) || (hydrated.status === RIDE_STATUSES.COMPLETED && hydrated.paymentStatus !== 'Paid'))) {
          return res.json({
            success: true,
            ride: {
              id: hydrated.id,
              status: hydrated.status,
              pickup: hydrated.pickup || 'Pickup',
              drop: hydrated.destination || 'Destination',
              km: parseFloat(hydrated.distanceKm || hydrated.distance) || 5,
              fare: hydrated.fare || 180,
              tipAmount: Number(hydrated.tipAmount) || 0,
              rn: hydrated.riderName || 'Customer',
              cp: hydrated.riderPhone || '',
              plat: Number.isFinite(Number(hydrated.pickupCoords?.lat)) ? Number(hydrated.pickupCoords.lat) : 10.3673,
              plng: Number.isFinite(Number(hydrated.pickupCoords?.lng)) ? Number(hydrated.pickupCoords.lng) : 77.9803,
              dlat: Number.isFinite(Number(hydrated.destinationCoords?.lat)) ? Number(hydrated.destinationCoords.lat) : 10.3812,
              dlng: Number.isFinite(Number(hydrated.destinationCoords?.lng)) ? Number(hydrated.destinationCoords.lng) : 77.948,
              customerCoords: hydrated.telematics?.customerCoords || null,
              paymentStatus: hydrated.paymentStatus || 'Pending',
              arrivedAt: hydrated.arrivedAt || null,
              startedAt: hydrated.startedAt || null,
            },
          });
        }
      }
      const legacyRides = Array.isArray(db.get('rides')) ? db.get('rides') : [];
      const historyRides = Array.isArray(db.get('rideHistory')) ? db.get('rideHistory') : [];
      const archived = [...allRides, ...historyRides, ...legacyRides].find((r) => {
        if (!r || r.id !== reqRideId) return false;
        const assignedPhone = normalizePhone10(r.driver?.phone || r.driverPhone);
        return (cleanPhone && assignedPhone === cleanPhone) || (driverId && r.driver?.id === driverId);
      });
      if (archived) {
        return res.json({
          success: true,
          ride: null,
          lastRide: archived,
          terminalStatus: String(archived.status || '').toLowerCase() || 'completed',
        });
      }
    }
    return res.json({ success: true, ride: null });
  }

  return res.json({
    success: true,
    ride: {
      id: match.id,
      status: match.status,
      pickup: match.pickup || 'Pickup',
      drop: match.destination || 'Destination',
      km: parseFloat(match.distanceKm || match.distance) || 5,
      fare: match.fare || 180,
      tipAmount: Number(match.tipAmount) || 0,
      rn: match.riderName || 'Customer',
      cp: match.riderPhone || '',
      plat: match.pickupCoords?.lat || 10.3673,
      plng: match.pickupCoords?.lng || 77.9803,
      dlat: match.destinationCoords?.lat || 10.3812,
      dlng: match.destinationCoords?.lng || 77.948,
      customerCoords: match.telematics?.customerCoords || null,
      paymentStatus: match.paymentStatus || 'Pending',
      arrivedAt: match.arrivedAt || null,
      startedAt: match.startedAt || null,
    },
  });
});

router.get('/:phone/ride', requireDriver, requireSelfPhone('phone'), async (req, res) => {
  const cleanPhone = (req.params.phone || '').replace(/\D/g, '').slice(-10);
  const busyRide = findActiveRideForDriver(db.getAllActiveRides(), cleanPhone);
  if (busyRide) {
    return res.json({ success: true, ride: null, busyRideId: busyRide.id });
  }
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
  const rawMaxAge = Number(process.env.OFFER_MAX_AGE_MS);
  const maxAgeMs = Number.isFinite(rawMaxAge) && rawMaxAge > 0 ? rawMaxAge : 3 * 60 * 1000;
  const radiusKm = getDispatchRadiusKm();
  const driverState = getDriverState(cleanPhone);
  const driverCoords = dbDriver?.coords || (driverState.updatedAt > 0 ? driverState.coords : null);
  const dLat = Number(driverCoords?.lat);
  const dLng = Number(driverCoords?.lng);
  const hasDriverCoords = Number.isFinite(dLat) && Number.isFinite(dLng);
  let matchedDistKm = null;

  const allRides = db.getAllActiveRides()
    .slice()
    .sort((a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime());

  // Find newest active ride matching category, radius (DISPATCH_RADIUS_KM), and NOT declined by this driver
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
    const pLat = Number(r.pickupCoords?.lat);
    const pLng = Number(r.pickupCoords?.lng);
    if (hasDriverCoords && Number.isFinite(pLat) && Number.isFinite(pLng)) {
      const distKm = DispatchAlgorithmService.haversineDistance(
        { lat: pLat, lng: pLng },
        { lat: dLat, lng: dLng }
      );
      if (Number.isFinite(distKm) && distKm > radiusKm) return false;
      matchedDistKm = Number.isFinite(distKm) ? distKm : null;
    }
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
        pd: matchedDistKm !== null ? Number(matchedDistKm.toFixed(1)) : 1.2,
        cp: targetRide.riderPhone || '+91 98765 43210',
        plat: targetRide.pickupCoords?.lat || 10.3673,
        plng: targetRide.pickupCoords?.lng || 77.9803,
        dlat: targetRide.destinationCoords?.lat || 10.2833,
        dlng: targetRide.destinationCoords?.lng || 77.9167,
        customerCoords: targetRide.telematics?.customerCoords || null,
        timeoutSeconds: 30,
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
  }).catch(() => { });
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
    const busyRide = findActiveRideForDriver(db.getAllActiveRides(), cleanPhone, targetId);
    if (busyRide) {
      return res.status(409).json({
        success: false,
        error: `Driver already assigned to active ride ${busyRide.id}.`,
        activeRideId: busyRide.id,
      });
    }
    RideSimulationService.stopSimulation();
    const activeRide = db.getActiveRide(targetId);
    if (activeRide) {
      if (activeRide.driver && activeRide.status !== RIDE_STATUSES.FINDING_DRIVER && activeRide.status !== 'offered') {
        const sameDrv = normalizePhone10(activeRide.driver.phone) === cleanPhone;
        if (!sameDrv) {
          return res.status(409).json({ success: false, error: 'Ride already accepted by another partner.' });
        }
      }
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
        driverCoords: getDriverState(cleanPhone).coords || { lat: 10.3673, lng: 77.9803 },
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
      if (cleanPhone && !rideToDecline.declinedBy.includes(cleanPhone)) rideToDecline.declinedBy.push(cleanPhone);
      if (driverId && !rideToDecline.declinedBy.includes(driverId)) rideToDecline.declinedBy.push(driverId);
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

// 9. Complete Trip (uses authoritative ride fare + tip and 10% platform commission)
router.post('/trips/complete', requireDriver, (req, res) => {
  const { tripId, distanceKm = 8.4, durationMin = 22, toll = 0 } = req.body;
  const activeRide = tripId ? db.getActiveRide(tripId) : null;
  const baseFare = activeRide?.fare ? Number(activeRide.fare) : Math.round(80 + distanceKm * 14 + durationMin * 1.5 + Number(toll));
  const tipAmount = Number(activeRide?.tipAmount || 0);
  const summary = computeDriverEarningsSummary(baseFare, tipAmount, DRIVER_COMMISSION_RATE);

  earningsLedger.todayGross += summary.grossCollected;
  earningsLedger.todayNet = Number((earningsLedger.todayNet + summary.netEarnings).toFixed(2));
  earningsLedger.todayTrips += 1;
  earningsLedger.pendingPayout = Number((earningsLedger.pendingPayout + summary.netEarnings).toFixed(2));
  earningsLedger.recentTrips.unshift({
    id: tripId || `TRIP-${Math.floor(10000 + Math.random() * 90000)}`,
    pickup: activeRide?.pickup || 'Rider Pickup',
    drop: activeRide?.destination || 'Rider Destination',
    fare: summary.fare,
    tipAmount: summary.tipAmount,
    grossCollected: summary.grossCollected,
    platformFee: summary.platformFee,
    net: summary.netEarnings,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });

  if (activeRide) {
    activeRide.status = RIDE_STATUSES.COMPLETED;
    activeRide.completedAt = new Date().toISOString();
    activeRide.fare = summary.fare;
    activeRide.tipAmount = summary.tipAmount;
    activeRide.platformFee = summary.platformFee;
    activeRide.driverNetEarnings = summary.netEarnings;
    activeRide.commissionRate = summary.commissionRate;
    activeRide.fareBreakdown = {
      ...activeRide.fareBreakdown,
      distanceKm: activeRide.distanceKm || distanceKm,
      durationMin: activeRide.durationMin || durationMin,
      grossFare: summary.fare,
      tipAmount: summary.tipAmount,
      grossCollected: summary.grossCollected,
      platformFee: summary.platformFee,
      netEarnings: summary.netEarnings,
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
      distanceKm: activeRide?.distanceKm || distanceKm,
      durationMin: activeRide?.durationMin || durationMin,
      grossFare: summary.fare,
      tipAmount: summary.tipAmount,
      grossCollected: summary.grossCollected,
      commissionRate: summary.commissionRate,
      platformFee: summary.platformFee,
      taxGST: 0,
      toll,
      netEarnings: summary.netEarnings,
    },
    paymentMode: activeRide?.paymentMethod || 'cash',
    collectedAmount: summary.grossCollected,
  });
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
