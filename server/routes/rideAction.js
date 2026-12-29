// FG DRIVO — Driver Single Ride Action Routes (/api/ride)
import crypto from 'crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { RIDE_STATUSES, findActiveRideForDriver, computeDriverEarningsSummary } from '../config/constants.js';
import { emitRideEvent, emitDriverTelemetry, emitAdminEvent, getIO } from '../services/socketService.js';
import { RideSimulationService } from '../services/rideSimulationService.js';
import { PushService } from '../services/pushService.js';
import { requireDriver, requirePassengerOrDriver } from '../middleware/auth.js';
import { validateChatMessagePayload } from '../middleware/validator.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';
import { normalizePhone10 } from '../services/securityService.js';
import { getRazorpayCredentials, verifyRazorpaySignature } from '../controllers/walletController.js';

const ridePaymentOrders = new Map(); // orderId -> { rideId, amountInr, tipAmount, method, mode, createdAt }

const router = Router();
router.use(requirePassengerOrDriver);

function isRideParticipant(ride, auth) {
  if (!ride || !auth) return false;
  if (auth.role === 'admin') return true;
  if (auth.role === 'passenger') {
    return Boolean(ride.userId && auth.sub && ride.userId === auth.sub);
  }
  if (auth.role === 'driver') {
    const actorPhone = normalizePhone10(auth.phone || auth.sub);
    const assignedPhone = normalizePhone10(ride.driver?.phone);
    return Boolean(actorPhone && assignedPhone && actorPhone === assignedPhone);
  }
  return false;
}

// Accept offer (Driver only; identity derived from verified token)
router.post('/:rideId/accept', requireDriver, sensitiveActionLimiter, async (req, res) => {
  const { rideId } = req.params;
  const { vehicleType, vehicleNumber, rating, coords, fare } = req.body || {};
  const cleanPhone = normalizePhone10(req.auth.phone || req.auth.sub);
  const reg = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
  if (reg && (reg.status === 'rejected' || reg.status === 'suspended')) {
    return res.status(403).json({ success: false, error: 'Driver account is not approved to accept rides.' });
  }

  RideSimulationService.stopSimulation();
  // Enforce one active ride per driver atomically before inspecting/updating ride state
  const busyRide = findActiveRideForDriver(db.getAllActiveRides(), cleanPhone, rideId);
  if (busyRide) {
    return res.status(409).json({
      ok: 0,
      success: false,
      error: `You already have an active ride (${busyRide.id}) in progress. Complete or cancel it first.`,
      activeRideId: busyRide.id,
    });
  }
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide) {
    return res.status(404).json({ ok: 0, success: false, error: 'Ride not found.' });
  }
  if (activeRide.driver && activeRide.status !== RIDE_STATUSES.FINDING_DRIVER && activeRide.status !== 'offered') {
    const sameDriver = normalizePhone10(activeRide.driver.phone) === cleanPhone;
    if (sameDriver) {
      return res.json({ ok: 1, success: true, status: activeRide.status, rideId, ride: activeRide, alreadyAssigned: true });
    }
    return res.status(409).json({ ok: 0, success: false, error: 'Ride already accepted by another partner.' });
  }

  activeRide.status = RIDE_STATUSES.DRIVER_ASSIGNED;
  const realDriver = {
    id: `DRV-${cleanPhone.slice(-4)}`,
    name: reg?.D?.prof?.name || 'Driver Partner',
    phone: `+91 ${cleanPhone}`,
    rating: Number(rating) || 4.8,
    tripsCount: 150,
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
    vehicle: {
      model: reg?.D?.city?.vt || vehicleType || 'Sedan',
      category: String(reg?.D?.city?.vt || vehicleType || 'sedan').toLowerCase(),
      licensePlate: reg?.D?.city?.vn || vehicleNumber || 'TN 57',
    },
  };
  activeRide.driver = realDriver;
  if (fare) activeRide.fare = Number(fare);
  if (coords && coords.lat) {
    activeRide.telematics = {
      ...activeRide.telematics,
      driverCoords: coords,
      lastUpdated: new Date().toISOString(),
    };
  }
  db.saveActiveRide(activeRide);

  emitRideEvent(activeRide.id, 'ride:driver_bid', {
    rideId: activeRide.id,
    driverId: realDriver.id,
    driverName: realDriver.name,
    rating: realDriver.rating,
    vehicle: `${realDriver.vehicle.model} (${realDriver.vehicle.licensePlate})`,
    eta: '2 min away',
    fare: activeRide.fare,
    type: 'accepted',
    driver: realDriver,
  });

  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:updated', activeRide);
  emitDriverTelemetry(activeRide.id, activeRide.telematics);
  emitAdminEvent('admin:fleet_updated', { type: 'ride_accepted', rideId: activeRide.id });
  PushService.send({
    role: 'passenger',
    phone: activeRide.riderPhone || '',
    category: 'ride',
    title: `${realDriver.name} accepted your ride`,
    body: `${realDriver.vehicle.model} (${realDriver.vehicle.licensePlate}) is arriving in ~2 mins.`,
    data: { rideId: activeRide.id, status: activeRide.status },
  }).catch(() => {});

  res.json({ ok: 1, success: true, status: 'accepted', rideId, ride: activeRide });
});

// Decline offer (Driver only)
router.post('/:rideId/decline', requireDriver, (req, res) => {
  const { rideId } = req.params;
  const cleanPhone = normalizePhone10(req.auth.phone || req.auth.sub);
  const driverId = `DRV-${cleanPhone.slice(-4)}`;
  const ride = db.getActiveRide(rideId);
  if (ride) {
    if (!ride.declinedBy) ride.declinedBy = [];
    if (cleanPhone && !ride.declinedBy.includes(cleanPhone)) {
      ride.declinedBy.push(cleanPhone);
    }
    if (driverId && !ride.declinedBy.includes(driverId)) {
      ride.declinedBy.push(driverId);
    }
    db.saveActiveRide(ride);
  }
  res.json({ ok: 1, success: true, status: 'declined', rideId });
});

// Driver-initiated cancellation of an accepted/active ride with clear passenger & audit updates
router.post('/:rideId/cancel', requireDriver, sensitiveActionLimiter, async (req, res) => {
  const { rideId } = req.params;
  const { reason = 'Driver had to cancel this trip' } = req.body || {};
  const cleanPhone = normalizePhone10(req.auth.phone || req.auth.sub);
  const driverId = `DRV-${cleanPhone.slice(-4)}`;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride is not assigned to this partner.' });
  }
  if (activeRide.status === RIDE_STATUSES.COMPLETED || activeRide.status === RIDE_STATUSES.CANCELLED) {
    return res.status(409).json({ ok: 0, success: false, error: `Cannot cancel ride in state '${activeRide.status}'.` });
  }

  const cleanReason = String(reason || 'Driver had to cancel this trip').trim().slice(0, 140);
  const driverName = activeRide.driver?.name || 'Driver Partner';
  activeRide.status = RIDE_STATUSES.CANCELLED;
  activeRide.cancelledBy = 'driver';
  activeRide.cancelReason = cleanReason;
  activeRide.cancelledAt = new Date().toISOString();
  activeRide.cancellationFee = 0;
  if (!Array.isArray(activeRide.declinedBy)) activeRide.declinedBy = [];
  if (cleanPhone && !activeRide.declinedBy.includes(cleanPhone)) activeRide.declinedBy.push(cleanPhone);
  if (!activeRide.declinedBy.includes(driverId)) activeRide.declinedBy.push(driverId);

  await db.addAuditLog({
    actorRole: 'driver',
    actorId: cleanPhone || driverId,
    action: 'DRIVER_CANCELLED_RIDE',
    target: activeRide.id,
    correlationId: req.correlationId || '',
    metadata: { reason: cleanReason, previousStatus: activeRide.status },
  });

  const payload = {
    rideId: activeRide.id,
    id: activeRide.id,
    status: RIDE_STATUSES.CANCELLED,
    cancelledBy: 'driver',
    driverName,
    reason: cleanReason,
    cancellationFee: 0,
    message: `${driverName} cancelled this ride (${cleanReason}). Please book another ride.`,
  };

  emitRideEvent(activeRide.id, 'ride:driver_cancelled', payload);
  emitRideEvent(activeRide.id, 'ride:cancelled', payload);
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: RIDE_STATUSES.CANCELLED,
    cancelledBy: 'driver',
    reason: cleanReason,
    message: payload.message,
  });
  emitAdminEvent('admin:fleet_updated', { type: 'ride_cancelled_by_driver', rideId: activeRide.id, reason: cleanReason });
  PushService.send({
    role: 'passenger',
    phone: activeRide.riderPhone || '',
    category: 'ride',
    title: 'Driver cancelled your ride',
    body: `${driverName} had to cancel (${cleanReason}). Tap to find another cab.`,
    data: { rideId: activeRide.id, status: RIDE_STATUSES.CANCELLED, cancelledBy: 'driver' },
  }).catch(() => {});

  db.update('rides', (list) => [
    { ...activeRide },
    ...(Array.isArray(list) ? list.filter((x) => x && x.id !== activeRide.id) : []),
  ]);
  db.removeActiveRide(activeRide.id);
  return res.json({
    ok: 1,
    success: true,
    status: 'cancelled',
    cancelledBy: 'driver',
    rideId: activeRide.id,
    reason: cleanReason,
    message: 'Ride cancelled and rider notified.',
  });
});

// Arrived at pickup (Assigned driver only)
router.post('/:rideId/arrived', requireDriver, (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride is not assigned to this partner.' });
  }
  activeRide.status = RIDE_STATUSES.DRIVER_ARRIVED;
  activeRide.arrivedAt = new Date().toISOString();
  db.saveActiveRide(activeRide);
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:updated', activeRide);
  emitAdminEvent('admin:fleet_updated', { type: 'driver_arrived', rideId: activeRide.id });
  PushService.send({
    role: 'passenger',
    phone: activeRide.riderPhone || '',
    category: 'ride',
    title: 'Driver has arrived at pickup',
    body: `Share your 4-digit trip OTP (${activeRide.otp}) to begin your trip.`,
    data: { rideId: activeRide.id, status: activeRide.status },
  }).catch(() => {});
  res.json({ ok: 1, success: true, status: 'arrived', rideId });
});

// Start trip with passenger OTP (Assigned driver only + strict OTP match)
router.post('/:rideId/start', requireDriver, (req, res) => {
  const { rideId } = req.params;
  const { otp } = req.body || {};
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride is not assigned to this partner.' });
  }
  if (!otp || String(otp).trim() !== String(activeRide.otp || '')) {
    return res.status(400).json({ ok: 0, error: 'Incorrect passenger OTP' });
  }

  activeRide.status = RIDE_STATUSES.TRIP_IN_PROGRESS;
  activeRide.startedAt = new Date().toISOString();
  db.saveActiveRide(activeRide);
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:updated', activeRide);
  emitAdminEvent('admin:fleet_updated', { type: 'ride_started', rideId: activeRide.id });
  PushService.send({
    role: 'passenger',
    phone: activeRide.riderPhone || '',
    category: 'ride',
    title: 'Trip started',
    body: `Heading to ${activeRide.destination}. Have a safe ride with FG DRIVO.`,
    data: { rideId: activeRide.id, status: activeRide.status },
  }).catch(() => {});
  return res.json({ ok: 1, success: true, status: 'in_progress', rideId });
});

// Complete trip (Assigned driver only)
router.post('/:rideId/complete', requireDriver, (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride is not assigned to this partner.' });
  }
  const summary = computeDriverEarningsSummary(activeRide.fare, activeRide.tipAmount || 0);
  activeRide.status = RIDE_STATUSES.COMPLETED;
  activeRide.completedAt = new Date().toISOString();
  activeRide.platformFee = summary.platformFee;
  activeRide.driverNetEarnings = summary.netEarnings;
  activeRide.commissionRate = summary.commissionRate;
  activeRide.fareBreakdown = {
    ...(activeRide.fareBreakdown || {}),
    platformFee: summary.platformFee,
    driverNetEarnings: summary.netEarnings,
    tipAmount: summary.tipAmount,
    grossCollected: summary.grossCollected,
  };
  db.saveActiveRide(activeRide);
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:completed', activeRide);
  emitAdminEvent('admin:fleet_updated', { type: 'ride_completed', rideId: activeRide.id });
  PushService.send({
    role: 'passenger',
    phone: activeRide.riderPhone || '',
    category: 'ride',
    title: 'Trip completed',
    body: `Total fare ₹${activeRide.fare}. Thank you for riding with FG DRIVO!`,
    data: { rideId: activeRide.id, status: activeRide.status },
  }).catch(() => {});
  res.json({ ok: 1, success: true, status: 'completed', rideId, tipAmount: summary.tipAmount, earnings: summary });
});

// Create ride payment order (Razorpay in prod when configured, or explicit Test Gateway in dev/test)
router.post('/:rideId/payment-order', sensitiveActionLimiter, async (req, res) => {
  const { rideId } = req.params;
  const { tipAmount = 0, method = 'UPI' } = req.body || {};
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: only ride participants can initiate payment.' });
  }
  const cleanTip = Math.max(0, Math.min(500, Math.round(Number(tipAmount) || 0)));
  const baseFare = Math.max(1, Math.round(Number(activeRide.fare) || 0));
  const totalInr = baseFare + cleanTip;
  const amountPaise = totalInr * 100;
  const { keyId, keySecret, configured } = getRazorpayCredentials();

  if (configured) {
    try {
      const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `fgr_${rideId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}_${Date.now()}`,
          notes: { rideId, tipAmount: cleanTip },
        }),
      });
      const rzpData = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !rzpData?.id) {
        return res.status(502).json({ ok: 0, success: false, error: rzpData?.error?.description || 'Failed to initialize Razorpay ride order.' });
      }
      ridePaymentOrders.set(rzpData.id, { rideId, amountInr: totalInr, tipAmount: cleanTip, method, mode: 'razorpay', createdAt: Date.now() });
      return res.json({ ok: 1, success: true, mode: 'razorpay', orderId: rzpData.id, keyId, amount: rzpData.amount, amountInr: totalInr, currency: 'INR' });
    } catch (err) {
      return res.status(502).json({ ok: 0, success: false, error: 'Unable to reach Razorpay payment gateway.' });
    }
  }

  const allowTestPay = process.env.NODE_ENV !== 'production' || process.env.ALLOW_TEST_PAYMENTS === 'true';
  if (!allowTestPay) {
    return res.status(503).json({
      ok: 0,
      success: false,
      error: 'Online payment gateway is not configured in production. Pay driver via Cash or configure Razorpay.',
    });
  }

  const testOrderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
  ridePaymentOrders.set(testOrderId, {
    rideId,
    amountInr: totalInr,
    tipAmount: cleanTip,
    method: String(method || 'UPI').slice(0, 32),
    mode: 'test',
    createdAt: Date.now(),
  });
  return res.json({
    ok: 1,
    success: true,
    mode: 'test',
    orderId: testOrderId,
    amount: amountPaise,
    amountInr: totalInr,
    currency: 'INR',
  });
});

// Pay / Settle trip (Participant only; raw PAN/CVV prohibited; handles paid/pending/failed/cancelled)
router.post('/:rideId/pay', sensitiveActionLimiter, async (req, res) => {
  const { rideId } = req.params;
  const {
    method = 'cash',
    amount,
    tipAmount = 0,
    outcome = '',
    orderId = '',
    razorpay_order_id = '',
    razorpay_payment_id = '',
    razorpay_signature = '',
    cardNumber,
    cvv,
  } = req.body || {};

  if (cardNumber || cvv) {
    return res.status(400).json({ ok: 0, success: false, error: 'Raw card numbers and CVV are prohibited. Use UPI, Cash, Wallet, or tokenized checkout.' });
  }
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: only ride participants can settle payment.' });
  }

  const normOutcome = String(outcome || '').trim().toLowerCase();
  if (normOutcome === 'cancelled') {
    activeRide.paymentStatus = 'Cancelled';
    db.saveActiveRide(activeRide);
    emitRideEvent(activeRide.id, 'ride:payment_updated', { rideId, paymentStatus: 'Cancelled' });
    return res.status(400).json({ ok: 0, success: false, paymentStatus: 'Cancelled', error: 'Payment was cancelled. Trip balance remains due.' });
  }
  if (normOutcome === 'failed') {
    activeRide.paymentStatus = 'Failed';
    db.saveActiveRide(activeRide);
    emitRideEvent(activeRide.id, 'ride:payment_updated', { rideId, paymentStatus: 'Failed' });
    return res.status(402).json({ ok: 0, success: false, paymentStatus: 'Failed', error: 'Payment authorization failed. Retry or select Cash/another method.' });
  }
  if (normOutcome === 'pending') {
    activeRide.paymentStatus = 'Pending';
    activeRide.paymentMethod = String(method || 'UPI').slice(0, 32);
    db.saveActiveRide(activeRide);
    emitRideEvent(activeRide.id, 'ride:payment_updated', { rideId, paymentStatus: 'Pending', method: activeRide.paymentMethod });
    return res.status(202).json({ ok: 0, success: false, paymentStatus: 'Pending', message: 'Payment is pending gateway confirmation.' });
  }

  const normMethod = String(method || 'cash').trim().toLowerCase();
  const cleanTip = Math.max(0, Math.min(500, Math.round(Number(tipAmount) || 0)));
  const settledBase = Math.max(1, Math.round(Number(amount) || Number(activeRide.fare) || 0));
  let transactionId = '';

  if (normMethod.includes('cash')) {
    transactionId = `CASH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  } else if (normMethod.includes('wallet')) {
    const payerId = activeRide.userId || (req.auth.role === 'passenger' ? req.auth.sub : '');
    if (!payerId) {
      return res.status(400).json({ ok: 0, success: false, paymentStatus: 'Failed', error: 'Passenger wallet account not linked to this ride.' });
    }
    const wallet = db.getUserWallet(payerId);
    const needed = settledBase + cleanTip;
    if ((wallet.balance || 0) < needed) {
      return res.status(402).json({
        ok: 0,
        success: false,
        paymentStatus: 'Failed',
        error: `Insufficient wallet balance (₹${wallet.balance || 0} available, ₹${needed} required).`,
      });
    }
    transactionId = `WLT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    wallet.balance = Number((wallet.balance - needed).toFixed(2));
    wallet.transactions = [
      {
        id: transactionId,
        title: `Ride Payment (${rideId})`,
        date: 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        amount: needed,
        type: 'debit',
        status: 'Successful',
      },
      ...(wallet.transactions || []),
    ];
    db.saveUserWallet(payerId, wallet);
  } else {
    const { keyId, keySecret, configured } = getRazorpayCredentials();
    if (configured) {
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return res.status(400).json({
          ok: 0,
          success: false,
          paymentStatus: 'Failed',
          error: 'Razorpay payment verification parameters are required.',
        });
      }
      const sigOk = verifyRazorpaySignature({
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        signature: razorpay_signature,
        secret: keySecret,
      });
      if (!sigOk) {
        return res.status(401).json({ ok: 0, success: false, paymentStatus: 'Failed', error: 'Invalid payment signature.' });
      }
      const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpPayRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
        headers: { Authorization: authHeader },
      });
      const rzpPayData = await rzpPayRes.json().catch(() => ({}));
      if (!rzpPayRes.ok || !['captured', 'authorized'].includes(rzpPayData.status)) {
        return res.status(402).json({
          ok: 0,
          success: false,
          paymentStatus: 'Failed',
          error: `Gateway reported status '${rzpPayData?.status || 'unverified'}'.`,
        });
      }
      transactionId = rzpPayData.acquirer_data?.upi_transaction_id || razorpay_payment_id;
    } else {
      const allowTestPay = process.env.NODE_ENV !== 'production' || process.env.ALLOW_TEST_PAYMENTS === 'true';
      if (!allowTestPay) {
        return res.status(503).json({
          ok: 0,
          success: false,
          paymentStatus: 'Failed',
          error: 'Live payment gateway is not configured in production. Use Cash or configure Razorpay.',
        });
      }
      const tracked = ridePaymentOrders.get(orderId || razorpay_order_id);
      if (!tracked || tracked.rideId !== rideId) {
        return res.status(400).json({
          ok: 0,
          success: false,
          paymentStatus: 'Failed',
          error: 'Valid test payment order required before settlement confirmation.',
        });
      }
      ridePaymentOrders.delete(orderId || razorpay_order_id);
      transactionId = `TEST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    }
  }

  const summary = computeDriverEarningsSummary(settledBase, cleanTip);
  activeRide.status = RIDE_STATUSES.COMPLETED;
  activeRide.paymentStatus = 'Paid';
  activeRide.paymentMethod = String(method || 'cash').slice(0, 32);
  activeRide.fare = settledBase;
  activeRide.tipAmount = cleanTip;
  activeRide.transactionId = transactionId;
  activeRide.platformFee = summary.platformFee;
  activeRide.driverNetEarnings = summary.netEarnings;
  activeRide.commissionRate = summary.commissionRate;
  if (activeRide.fareBreakdown) {
    activeRide.fareBreakdown.total = settledBase;
    activeRide.fareBreakdown.tipAmount = cleanTip;
    activeRide.fareBreakdown.driverPlatformFee = summary.platformFee;
    activeRide.fareBreakdown.driverNetEarnings = summary.netEarnings;
    activeRide.fareBreakdown.grossCollected = summary.grossCollected;
  }
  db.saveActiveRide(activeRide);

  emitRideEvent(activeRide.id, 'ride:payment_updated', {
    rideId: activeRide.id,
    paymentStatus: 'Paid',
    paymentMethod: activeRide.paymentMethod,
    transactionId,
    fare: activeRide.fare,
    amount: activeRide.fare,
    tipAmount: cleanTip,
    totalPaid: summary.grossCollected,
    platformFee: summary.platformFee,
    driverEarnings: summary.netEarnings,
    earnings: summary,
  });
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:completed', activeRide);

  res.json({
    ok: 1,
    success: true,
    paymentStatus: 'Paid',
    method: activeRide.paymentMethod,
    fare: activeRide.fare,
    amount: activeRide.fare,
    tipAmount: cleanTip,
    totalPaid: summary.grossCollected,
    platformFee: summary.platformFee,
    driverEarnings: summary.netEarnings,
    transactionId,
    rideId,
    earnings: summary,
  });
});

// Call customer relay (Participant only; returns masked relay or verified participant tel)
router.post('/:rideId/call', (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride access denied.' });
  }
  res.json({
    ok: 1,
    success: true,
    tel: activeRide.riderPhone || '+91 451 240 9988',
    maskedNumber: '+91 451 240 9988',
    customerPhone: activeRide.riderPhone || '',
  });
});

// Real-time two-way ride chat (Participants only)
router.get('/:rideId/chat', (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ success: false, error: 'Forbidden: only ride participants can read chat.' });
  }
  const messages = db.getRideMessages(rideId);
  res.json({ success: true, rideId, messages });
});

router.post('/:rideId/chat', sensitiveActionLimiter, validateChatMessagePayload, async (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ success: false, error: 'Forbidden: only ride participants can send chat messages.' });
  }

  const normalizedSender = req.auth.role === 'driver' ? 'driver' : 'passenger';
  const resolvedName =
    normalizedSender === 'driver' ? activeRide?.driver?.name || 'Driver Partner' : activeRide?.riderName || 'Passenger';

  const msg = await db.addRideMessage({
    rideId,
    sender: normalizedSender,
    senderName: resolvedName,
    text: String(req.body.text).trim(),
  });

  const io = getIO();
  if (io) {
    io.to(`ride:${rideId}`).emit('ride:chat_message', msg);
    if (normalizedSender === 'passenger' && activeRide?.driver?.phone) {
      const driverPh = db.normalizePhone10(activeRide.driver.phone);
      if (driverPh) io.to(`driver:${driverPh}`).emit('ride:chat_message', msg);
    }
    if (normalizedSender === 'driver' && activeRide?.riderPhone) {
      const riderPh = db.normalizePhone10(activeRide.riderPhone);
      if (riderPh) io.to(`user:${riderPh}`).emit('ride:chat_message', msg);
    }
  }

  PushService.send({
    role: normalizedSender === 'passenger' ? 'driver' : 'passenger',
    phone: normalizedSender === 'passenger' ? (activeRide?.driver?.phone || '') : (activeRide?.riderPhone || ''),
    category: 'chat',
    title: `${resolvedName} sent a message`,
    body: msg.text.slice(0, 120),
    data: { rideId, messageId: msg.id, sender: normalizedSender },
    persistInbox: false,
  }).catch(() => {});

  res.status(201).json({ success: true, message: msg });
});

export default router;
