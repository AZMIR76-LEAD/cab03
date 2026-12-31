// FG DRIVO Real-time Telematics & Authenticated Socket.IO Gateway Engine
import { Server } from 'socket.io';
import { db } from '../db.js';
import { appConfig } from '../config/appConfig.js';
import { verifyToken, normalizePhone10 } from './securityService.js';
import { DispatchAlgorithmService } from './dispatchAlgorithmService.js';

let ioInstance = null;

function extractSocketToken(socket) {
  const authTok = socket.handshake?.auth?.token;
  if (authTok && typeof authTok === 'string') return authTok.trim();
  const header = socket.handshake?.headers?.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return '';
}

function canJoinRideRoom(ride, auth) {
  if (!auth) return false;
  if (auth.role === 'admin') return true;
  if (!ride) return false;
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

export function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: appConfig.cors,
    transports: ['websocket', 'polling'],
  });

  // Strict Socket.IO Handshake Authentication
  ioInstance.use((socket, next) => {
    const token = extractSocketToken(socket);
    if (!token) {
      return next(new Error('Unauthorized: Authentication token required.'));
    }
    const claims = verifyToken(token, {
      isRevoked: (jti) => db.isTokenRevoked(jti),
    });
    if (!claims) {
      return next(new Error('Unauthorized: Invalid or expired session token.'));
    }
    socket.auth = claims;
    next();
  });

  ioInstance.on('connection', (socket) => {
    const auth = socket.auth;
    console.log(`\x1b[36m[Socket.IO]\x1b[0m Authenticated ${auth.role} connected: ${socket.id}`);

    // Join ride-specific room only if caller is ride participant or admin
    socket.on('ride:subscribe', (rideId) => {
      if (!rideId) return;
      const ride = db.getActiveRide(rideId);
      if (!canJoinRideRoom(ride, auth)) {
        socket.emit('socket:error', { error: 'Forbidden: cannot subscribe to another ride room.' });
        return;
      }
      socket.join(`ride:${rideId}`);
    });

    socket.on('ride:unsubscribe', (rideId) => {
      if (rideId) socket.leave(`ride:${rideId}`);
    });

    socket.on('admin:subscribe', () => {
      if (auth.role !== 'admin') {
        socket.emit('socket:error', { error: 'Forbidden: admin credentials required.' });
        return;
      }
      socket.join('admins');
    });

    socket.on('user:subscribe', () => {
      if (auth.role !== 'passenger') return;
      const cleanPhone = normalizePhone10(auth.phone);
      if (cleanPhone) socket.join(`user:${cleanPhone}`);
    });

    socket.on('ride:chat_send', async (data) => {
      const rideId = data?.rideId;
      const text = String(data?.text || '').trim().slice(0, 600);
      if (!rideId || !text) return;
      const ride = db.getActiveRide(rideId);
      if (!canJoinRideRoom(ride, auth)) {
        socket.emit('socket:error', { error: 'Forbidden: not a ride participant.' });
        return;
      }
      const sender = auth.role === 'driver' ? 'driver' : 'passenger';
      const senderName = sender === 'driver' ? ride?.driver?.name || 'Driver Partner' : ride?.riderName || 'Passenger';
      const msg = await db.addRideMessage({ rideId, sender, senderName, text });
      if (msg) {
        ioInstance.to(`ride:${rideId}`).emit('ride:chat_message', msg);
      }
    });

    // Driver companion registration (strictly bound to verified driver token)
    socket.on('driver:register', async (data) => {
      if (auth.role !== 'driver') {
        socket.emit('socket:error', { error: 'Forbidden: driver token required.' });
        return;
      }
      const cleanPhone = normalizePhone10(auth.phone || auth.sub);
      if (cleanPhone) socket.join(`driver:${cleanPhone}`);
      const driverId = `DRV-${cleanPhone.slice(-4) || '8821'}`;
      const kyc = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
      const isKycBlocked = Boolean(kyc && (kyc.status === 'rejected' || kyc.status === 'suspended'));
      const isOnline = !isKycBlocked && data?.isOnline !== false;
      const coords =
        data?.coords &&
        Number.isFinite(Number(data.coords.lat)) &&
        Number.isFinite(Number(data.coords.lng))
          ? { lat: Number(data.coords.lat), lng: Number(data.coords.lng) }
          : { lat: 10.3673, lng: 77.9803 };

      if (isOnline) socket.join('drivers');
      else socket.leave('drivers');

      socket.driverData = {
        driverId,
        phone: cleanPhone,
        vehicleType: data?.vehicleType || kyc?.D?.city?.vt || 'sedan',
        name: kyc?.D?.prof?.name || 'Driver Partner',
        kycStatus: kyc?.status || 'draft',
        isOnline,
        coords,
      };

      const drivers = db.get('drivers') || [];
      const driverProfile = {
        id: driverId,
        name: kyc?.D?.prof?.name || 'Driver Partner',
        phone: `+91 ${cleanPhone}`,
        rating: 4.88,
        tripsCount: 150,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
        vehicle: {
          model: data?.vehicleType || kyc?.D?.city?.vt || 'Sedan',
          category: String(data?.vehicleType || kyc?.D?.city?.vt || 'sedan').toLowerCase(),
          licensePlate: kyc?.D?.city?.vn || 'TN 57',
        },
        coords,
        kycStatus: kyc?.status || 'draft',
        isOnline,
        socketId: socket.id,
      };

      const existingIdx = drivers.findIndex((d) => d.id === driverId || normalizePhone10(d.phone) === cleanPhone);
      if (existingIdx >= 0) {
        drivers[existingIdx] = { ...drivers[existingIdx], ...driverProfile };
      } else {
        drivers.push(driverProfile);
      }
      db.set('drivers', drivers);
      if (isKycBlocked) {
        socket.emit('driver:kyc_updated', {
          phone: cleanPhone,
          status: kyc.status,
          reviewNote: kyc.reviewNote || '',
        });
      } else {
        ioInstance.to('admins').emit('admin:fleet_updated', { type: 'driver_online', driverId, phone: cleanPhone });
      }
    });

    // Driver live telematics forwarding to passenger (assigned driver only)
    socket.on('driver:telemetry', (data) => {
      if (auth.role !== 'driver') return;
      const activeRide = db.getActiveRide(data?.rideId);
      if (activeRide && canJoinRideRoom(activeRide, auth) && data?.coords) {
        const rawHeading = data.coords.heading;
        const parsedHeading =
          rawHeading === null || rawHeading === undefined || rawHeading === '' ? NaN : Number(rawHeading);
        const heading = Number.isFinite(parsedHeading)
          ? parsedHeading
          : (Number.isFinite(activeRide.telematics?.heading) ? activeRide.telematics.heading : null);

        const rawSpeed = data.coords.speed;
        const parsedSpeed =
          rawSpeed === null || rawSpeed === undefined || rawSpeed === '' ? NaN : Number(rawSpeed);
        const speed = Number.isFinite(parsedSpeed) && parsedSpeed >= 0 ? parsedSpeed : 0;

        const rawAccuracy = data.coords.accuracy;
        const parsedAccuracy =
          rawAccuracy === null || rawAccuracy === undefined || rawAccuracy === '' ? NaN : Number(rawAccuracy);
        const accuracy = Number.isFinite(parsedAccuracy) && parsedAccuracy >= 0 ? Math.round(parsedAccuracy) : null;

        activeRide.telematics = {
          ...activeRide.telematics,
          driverCoords: {
            ...data.coords,
            heading,
            speed,
            accuracy,
          },
          heading,
          speed,
          accuracy,
          lastUpdated: new Date().toISOString(),
        };
        emitDriverTelemetry(activeRide.id, activeRide.telematics);
      }
    });

    // Passenger live GPS sharing to assigned driver (active ride participant only)
    socket.on('passenger:telemetry', (data) => {
      if (auth.role !== 'passenger') return;
      const lat = Number(data?.coords?.lat);
      const lng = Number(data?.coords?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return;
      }
      const activeRide = db.getActiveRide(data?.rideId);
      if (activeRide && canJoinRideRoom(activeRide, auth)) {
        const accuracy = Number(data?.coords?.accuracy);
        const customerCoords = {
          lat,
          lng,
          accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
          updatedAt: new Date().toISOString(),
        };
        activeRide.telematics = {
          ...activeRide.telematics,
          customerCoords,
        };
        emitRideEvent(activeRide.id, 'passenger:telematics', {
          rideId: activeRide.id,
          customerCoords,
        });
      }
    });

    socket.on('driver:status', async (data) => {
      if (auth.role !== 'driver') return;
      const cleanPhone = normalizePhone10(auth.phone || auth.sub);
      const driverId = `DRV-${cleanPhone.slice(-4)}`;
      const kyc = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
      const isKycBlocked = Boolean(kyc && (kyc.status === 'rejected' || kyc.status === 'suspended'));
      const nextOnline = !isKycBlocked && Boolean(data?.isOnline);
      const nextCoords =
        data?.coords &&
        Number.isFinite(Number(data.coords.lat)) &&
        Number.isFinite(Number(data.coords.lng))
          ? { lat: Number(data.coords.lat), lng: Number(data.coords.lng) }
          : socket.driverData?.coords;

      socket.driverData = {
        ...(socket.driverData || { driverId, phone: cleanPhone }),
        kycStatus: kyc?.status || socket.driverData?.kycStatus || 'draft',
        isOnline: nextOnline,
        ...(nextCoords ? { coords: nextCoords } : {}),
      };
      if (nextOnline) socket.join('drivers');
      else socket.leave('drivers');

      const drivers = db.get('drivers') || [];
      const dIdx = drivers.findIndex((d) => d.id === driverId || normalizePhone10(d.phone) === cleanPhone);
      if (dIdx >= 0) {
        drivers[dIdx].isOnline = nextOnline;
        if (kyc?.status) drivers[dIdx].kycStatus = kyc.status;
        if (nextCoords) drivers[dIdx].coords = nextCoords;
        db.set('drivers', drivers);
      }
    });

    socket.on('disconnect', () => {
      if (socket.driverData) {
        const drivers = db.get('drivers') || [];
        const dIdx = drivers.findIndex((d) => d.socketId === socket.id || d.id === socket.driverData?.driverId);
        if (dIdx >= 0) {
          drivers[dIdx].isOnline = false;
          db.set('drivers', drivers);
        }
      }
    });
  });

  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function emitAdminEvent(eventName, data) {
  if (!ioInstance) return;
  ioInstance.to('admins').emit(eventName, data);
}

export function emitRideEvent(rideId, eventName, data) {
  if (!ioInstance) return;
  // STRICT ROOM ISOLATION: Only broadcast to clients subscribed to this ride's specific room
  if (rideId) {
    ioInstance.to(`ride:${rideId}`).emit(eventName, data);
    if (eventName === 'ride:cancelled') {
      ioInstance.to('drivers').emit(eventName, data);
    }
  } else {
    ioInstance.emit(eventName, data);
  }
}

export function emitDriverTelemetry(rideId, telemetry = {}) {
  if (!ioInstance) return;
  const base = telemetry && typeof telemetry === 'object' ? telemetry : {};
  const normalizedCoords = base.coords || base.driverCoords || null;
  emitRideEvent(rideId, 'driver:telematics', {
    ...base,
    rideId: base.rideId || rideId,
    coords: normalizedCoords,
    driverCoords: base.driverCoords || normalizedCoords,
  });
}

export function getDispatchRadiusKm() {
  const raw = Number(process.env.DISPATCH_RADIUS_KM);
  return Number.isFinite(raw) && raw > 0 ? raw : 15;
}

export function isEligibleDriverForOffer(driverData, offerData = {}, radiusKm = getDispatchRadiusKm()) {
  if (!driverData || driverData.isOnline !== true) return false;
  const kycStatus = String(driverData.kycStatus || '').toLowerCase();
  if (kycStatus === 'rejected' || kycStatus === 'suspended') return false;

  const normalizeCat = (cat) => {
    if (!cat) return '';
    const c = String(cat).toLowerCase().trim();
    if (c === 'all') return '';
    if (c.includes('suv')) return 'suv';
    if (c.includes('mini')) return 'mini';
    if (c.includes('premium')) return 'premium';
    if (c.includes('sedan')) return 'sedan';
    return c;
  };

  const offerCat = normalizeCat(offerData.category || offerData.vehicleType || offerData.categoryName);
  const driverVt = normalizeCat(
    driverData.vehicleType ||
    driverData.vehicle?.category ||
    driverData.vehicle?.model
  );
  if (offerCat && driverVt && driverVt !== offerCat) return false;

  const pLat = Number(offerData.pickupCoords?.lat);
  const pLng = Number(offerData.pickupCoords?.lng);
  const dLat = Number(driverData.coords?.lat);
  const dLng = Number(driverData.coords?.lng);
  if (Number.isFinite(pLat) && Number.isFinite(pLng) && Number.isFinite(dLat) && Number.isFinite(dLng)) {
    const distKm = DispatchAlgorithmService.haversineDistance(
      { lat: pLat, lng: pLng },
      { lat: dLat, lng: dLng }
    );
    if (Number.isFinite(distKm) && distKm > radiusKm) return false;
  }
  return true;
}

export function broadcastRideOffer(offerData) {
  if (!ioInstance) return { matchedCount: 0 };
  const radiusKm = getDispatchRadiusKm();
  let matchedCount = 0;

  ioInstance.sockets.sockets.forEach((s) => {
    if (!s.rooms.has('drivers')) return;
    if (!isEligibleDriverForOffer(s.driverData, offerData, radiusKm)) return;
    s.emit('ride:offer_broadcast', offerData);
    matchedCount++;
  });

  console.log(`\x1b[32m[Dispatch Gateway]\x1b[0m Offer ${offerData.offerId} (${offerData.category || 'all'}, <=${radiusKm}km) sent to ${matchedCount} matching driver socket(s).`);
  return { matchedCount };
}
