// FG DRIVO Real-time Telematics & Socket.IO Gateway Engine
import { Server } from 'socket.io';
import { db } from '../db.js';

let ioInstance = null;

export function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance.on('connection', (socket) => {
    console.log(`\x1b[36m[Socket.IO]\x1b[0m Client connected: ${socket.id}`);

    // Join ride-specific room for targeted live updates
    socket.on('ride:subscribe', (rideId) => {
      if (rideId) {
        socket.join(`ride:${rideId}`);
        console.log(`\x1b[36m[Socket.IO]\x1b[0m ${socket.id} subscribed to room ride:${rideId}`);
      }
    });

    socket.on('ride:unsubscribe', (rideId) => {
      if (rideId) {
        socket.leave(`ride:${rideId}`);
        console.log(`\x1b[36m[Socket.IO]\x1b[0m ${socket.id} unsubscribed from room ride:${rideId}`);
      }
    });

    socket.on('admin:subscribe', () => {
      socket.join('admins');
    });

    socket.on('user:subscribe', (payload) => {
      const cleanPhone = db.normalizePhone10(typeof payload === 'string' ? payload : payload?.phone);
      if (cleanPhone) socket.join(`user:${cleanPhone}`);
    });

    socket.on('ride:chat_send', async (data) => {
      const rideId = data?.rideId;
      const text = (data?.text || '').trim();
      if (!rideId || !text) return;
      const sender = data?.sender === 'driver' ? 'driver' : 'passenger';
      const msg = await db.addRideMessage({
        rideId,
        sender,
        senderName: data?.senderName,
        text,
      });
      if (msg) {
        ioInstance.to(`ride:${rideId}`).emit('ride:chat_message', msg);
      }
    });

    // Driver companion registration
    socket.on('driver:register', async (data) => {
      socket.join('drivers');
      socket.driverData = data;
      const drivers = db.get('drivers') || [];
      const cleanPhone = (data?.phone || '').replace(/\D/g, '').slice(-10);
      if (cleanPhone) socket.join(`driver:${cleanPhone}`);
      const driverId = data?.driverId || `DRV-${cleanPhone.slice(-4) || '8821'}`;
      const kyc = cleanPhone ? await db.getDriverRegistration(cleanPhone) : null;
      const isKycBlocked = kyc && (kyc.status === 'rejected' || kyc.status === 'suspended');

      const driverProfile = {
        id: driverId,
        name: data?.name || 'Driver Partner',
        phone: data?.phone || '+91 98765 43210',
        rating: Number(data?.rating) || 4.88,
        tripsCount: 150,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
        vehicle: {
          model: data?.vehicleType || 'SUV',
          category: (data?.vehicleType || 'suv').toLowerCase(),
          licensePlate: data?.vehicleNumber || 'TN 57',
        },
        coords: data?.coords || { lat: 10.3673, lng: 77.9803 },
        kycStatus: kyc?.status || 'approved',
        isOnline: !isKycBlocked,
        socketId: socket.id,
      };

      const existingIdx = drivers.findIndex((d) => d.id === driverId || d.phone === data?.phone);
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
      console.log(`\x1b[32m[Socket.IO]\x1b[0m Driver ${driverProfile.name} (${driverProfile.vehicle.model} • ${driverProfile.vehicle.licensePlate}) registered in dispatch pool.`);
    });

    // Driver live telematics forwarding to passenger
    socket.on('driver:telemetry', (data) => {
      const activeRide = db.getActiveRide(data?.rideId);
      if (activeRide && data?.coords) {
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

    socket.on('driver:status', (data) => {
      const drivers = db.get('drivers') || [];
      const dIdx = drivers.findIndex((d) => d.socketId === socket.id || d.id === data?.driverId);
      if (dIdx >= 0) {
        drivers[dIdx].isOnline = Boolean(data?.isOnline);
        db.set('drivers', drivers);
        console.log(`\x1b[33m[Socket.IO]\x1b[0m Driver ${drivers[dIdx].name} set isOnline=${data?.isOnline}`);
      }
    });

    socket.on('disconnect', (reason) => {
      console.log(`\x1b[36m[Socket.IO]\x1b[0m Client disconnected: ${socket.id} (${reason})`);
      if (socket.driverData) {
        const drivers = db.get('drivers') || [];
        const dIdx = drivers.findIndex((d) => d.socketId === socket.id || d.id === socket.driverData?.driverId);
        if (dIdx >= 0) {
          drivers[dIdx].isOnline = false;
          db.set('drivers', drivers);
          console.log(`\x1b[33m[Socket.IO]\x1b[0m Driver ${drivers[dIdx].name} marked offline on disconnect`);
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

export function emitDriverTelemetry(rideId, telemetry) {
  if (!ioInstance) return;
  emitRideEvent(rideId, 'driver:telematics', telemetry);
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
