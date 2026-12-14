// FG DRIVO — Driver Single Ride Action Routes (/api/ride)
import { Router } from 'express';
import { db } from '../db.js';
import { RIDE_STATUSES } from '../config/constants.js';
import { emitRideEvent, emitDriverTelemetry, emitAdminEvent, getIO } from '../services/socketService.js';
import { RideSimulationService } from '../services/rideSimulationService.js';
import { PushService } from '../services/pushService.js';
import { requireDriver, requirePassengerOrDriver } from '../middleware/auth.js';
import { validateChatMessagePayload } from '../middleware/validator.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';
import { normalizePhone10 } from '../services/securityService.js';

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
  activeRide.status = RIDE_STATUSES.COMPLETED;
  activeRide.completedAt = new Date().toISOString();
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
  res.json({ ok: 1, success: true, status: 'completed', rideId });
});

// Pay / Settle trip (Participant only; raw PAN/CVV prohibited)
router.post('/:rideId/pay', sensitiveActionLimiter, (req, res) => {
  const { rideId } = req.params;
  const { method = 'cash', amount, cardNumber, cvv } = req.body || {};
  if (cardNumber || cvv) {
    return res.status(400).json({ ok: 0, success: false, error: 'Raw card numbers and CVV are prohibited. Use UPI, Cash, or tokenized checkout.' });
  }
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: only ride participants can settle payment.' });
  }
  activeRide.status = RIDE_STATUSES.COMPLETED;
  activeRide.paymentStatus = 'Paid';
  activeRide.paymentMethod = String(method || 'cash').slice(0, 32);
  activeRide.fare = Number(amount) || activeRide.fare;
  db.saveActiveRide(activeRide);
  emitRideEvent(activeRide.id, 'ride:status_changed', {
    rideId: activeRide.id,
    status: activeRide.status,
    telematics: activeRide.telematics,
    ride: activeRide,
  });
  emitRideEvent(activeRide.id, 'ride:completed', activeRide);
  res.json({ ok: 1, success: true, method: activeRide.paymentMethod, amount: activeRide.fare, rideId });
});

// Call customer relay (Participant only; returns masked relay or verified participant tel)
router.post('/:rideId/call', (req, res) => {
  const { rideId } = req.params;
  const activeRide = db.getActiveRide(rideId);
  if (!activeRide || !isRideParticipant(activeRide, req.auth)) {
    return res.status(403).json({ ok: 0, success: false, error: 'Forbidden: ride access denied.' });
  }
  res.json({ ok: 1, success: true, maskedNumber: '+91 451 240 9988', customerPhone: activeRide.riderPhone || '' });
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
