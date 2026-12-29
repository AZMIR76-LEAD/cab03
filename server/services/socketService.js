// FG DRIVO Real-time Telematics & Authenticated Socket.IO Gateway Engine
import { Server } from 'socket.io';
import { db } from '../db.js';
import { appConfig } from '../config/appConfig.js';
import { verifyToken, normalizePhone10 } from './securityService.js';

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
      socket.join('drivers');
      const cleanPhone = normalizePhone10(auth.phone || auth.sub);
      if (cleanPhone) socket.join(`driver:${cleanPhone}`);
      const driverId = `DRV-${cleanPhone.slice(-4) || '8821'}`;
      const kyc = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
      const isKycBlocked = kyc && (kyc.status === 'rejected' || kyc.status === 'suspended');

      socket.driverData = {
        driverId,
        phone: cleanPhone,
        vehicleType: data?.vehicleType || kyc?.D?.city?.vt || 'sedan',
        name: kyc?.D?.prof?.name || 'Driver Partner',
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
        coords: data?.coords || { lat: 10.3673, lng: 77.9803 },
        kycStatus: kyc?.status || 'draft',
        isOnline: !isKycBlocked && data?.isOnline !== false,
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
        activeRide.telematics = {
          ...activeRide.telematics,
          driverCoords: data.coords,
          heading: data.coords.heading || 90,
          speed: data.coords.speed || 35,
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

    socket.on('driver:status', (data) => {
      if (auth.role !== 'driver') return;
      const cleanPhone = normalizePhone10(auth.phone || auth.sub);
      const driverId = `DRV-${cleanPhone.slice(-4)}`;
      const drivers = db.get('drivers') || [];
      const dIdx = drivers.findIndex((d) => d.id === driverId || normalizePhone10(d.phone) === cleanPhone);
      if (dIdx >= 0) {
        drivers[dIdx].isOnline = Boolean(data?.isOnline);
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

export function broadcastRideOffer(offerData) {
  if (!ioInstance) return;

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
  let matchedCount = 0;

  ioInstance.sockets.sockets.forEach((s) => {
    if (s.rooms.has('drivers')) {
      const driverVt = normalizeCat(
        s.driverData?.vehicleType ||
        s.driverData?.vehicle?.category ||
        s.driverData?.vehicle?.model
      );

      // Category matching filter: If both offer category and driver vehicle type are defined, match them
      if (offerCat && driverVt && driverVt !== offerCat) {
        console.log(`\x1b[33m[Dispatch Gateway]\x1b[0m Skipping offer ${offerData.offerId} (${offerCat}) for driver ${s.driverData?.name || s.id} (${driverVt})`);
        return;
      }

      s.emit('ride:offer_broadcast', offerData);
      matchedCount++;
    }
  });

  console.log(`\x1b[32m[Dispatch Gateway]\x1b[0m Offer ${offerData.offerId} (${offerCat || 'all'}) sent to ${matchedCount} matching driver socket(s).`);
}
