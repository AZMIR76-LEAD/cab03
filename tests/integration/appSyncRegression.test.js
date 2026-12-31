import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import rideActionRoutes from '../../server/routes/rideAction.js';
import driverRoutes from '../../server/routes/driver.js';
import driversRoutes from '../../server/routes/drivers.js';
import { errorHandler } from '../../server/middleware/errorHandler.js';
import { db } from '../../server/db.js';
import { issueToken } from '../../server/services/securityService.js';
import { isEligibleDriverForOffer, getDispatchRadiusKm } from '../../server/services/socketService.js';

const ROOT = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

db.save = () => {};

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/ride', rideActionRoutes);
  app.use('/api/driver', driverRoutes);
  app.use('/api/drivers', driversRoutes);
  app.use(errorHandler);
  return app;
}

test('App Sync Regression: #1 #2 #6 #7 #11 #12 #13 client event wiring and guards', () => {
  const registrySrc = readRepoFile('src/screens/mobile/ScreenRegistry.jsx');
  const s14Start = registrySrc.indexOf('export function Screen14FindingDriver(');
  const s14End = registrySrc.indexOf('\nfunction normalizeDriverCoords(', s14Start);
  assert.ok(s14Start > 0 && s14End > s14Start);
  const s14 = registrySrc.slice(s14Start, s14End);

  // #1 handleStatus defined inside Screen14FindingDriver and handles all core states
  assert.match(s14, /const handleStatus = \(st, payload = \{\}\) =>/);
  assert.match(s14, /handleStatus\(data\.status, data\)/);
  assert.match(s14, /norm === 'driver_assigned' \|\| norm === 'accepted'/);
  assert.match(s14, /norm === 'driver_arrived'/);
  assert.match(s14, /norm === 'trip_started' \|\| norm === 'trip_in_progress' \|\| norm === 'in_progress'/);
  assert.match(s14, /norm === 'completed'/);
  assert.match(s14, /norm === 'cancelled'/);

  // #6 getActiveRideSnapshot, cancel with rideId + clearCustomerActiveRide, idempotent retry
  assert.match(s14, /const myRide = getActiveRideSnapshot\(\);/);
  assert.doesNotMatch(s14, /RideXAPI\.cancelRide\(\)/);
  assert.match(s14, /RideXAPI\.cancelRide\(rid\)/);
  assert.match(s14, /clearCustomerActiveRide\(\);/);
  assert.match(s14, /idempotencyKey:\s*`retry_/);

  // #2 & #11 socket.js coreEvents + auth connect_error handling
  const socketSrc = readRepoFile('src/services/socket.js');
  assert.match(socketSrc, /'ride:payment_updated'/);
  assert.match(socketSrc, /'ride:driver_cancelled'/);
  assert.match(socketSrc, /fg:socket-auth-error/);
  assert.match(readRepoFile('src/App.jsx'), /fg:socket-auth-error/);

  // #7, #8, #9, #11, #13 driver/index.html contracts
  const driverHtml = readRepoFile('driver/index.html');
  assert.match(driverHtml, /x\.timeoutSeconds/);
  assert.match(driverHtml, /r\.tel \|\| r\.customerPhone \|\| r\.maskedNumber/);
  assert.match(driverHtml, /socket\.on\("connect_error"/);
  assert.match(driverHtml, /res\.earnings && res\.earnings\.tipAmount/);
  assert.match(driverHtml, /function registerWithDispatch\(\)\{\s*var dPh = S\.ph \|\| \(S\.me && S\.me\.phone\);\s*if\(!dPh\) return;/);
  assert.match(driverHtml, /function pushLoc\(\)\{\s*var dPh = S\.ph \|\| \(S\.me && S\.me\.phone\);\s*if\(!dPh \|\| !S\.loc \|\| !Number\.isFinite\(Number\(S\.loc\.lat\)\) \|\| !Number\.isFinite\(Number\(S\.loc\.lng\)\)\) return;/);
  assert.doesNotMatch(driverHtml, /"9876543210"/);
  assert.doesNotMatch(driverHtml, /"TN 57 AZ 4821"/);

  // #12 DriverChatDrawer shows failed delivery + retry instead of fake reply when rideId exists
  const chatSrc = readRepoFile('src/components/common/DriverChatDrawer.jsx');
  assert.match(chatSrc, /Not sent · Tap to retry/);
  assert.match(chatSrc, /if \(rideId\) \{[\s\S]*?return;\s*\}/);
});

test('App Sync Regression: #3 dispatch eligibility filters online, KYC, category, and radius', () => {
  const prevRadius = process.env.DISPATCH_RADIUS_KM;
  delete process.env.DISPATCH_RADIUS_KM;
  assert.strictEqual(getDispatchRadiusKm(), 15);

  const pickup = { lat: 10.3644, lng: 77.9702 };
  const offer = { category: 'sedan', pickupCoords: pickup };

  // Eligible online sedan driver within 2 km
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'approved', vehicleType: 'sedan', coords: { lat: 10.37, lng: 77.975 } }, offer, 15),
    true
  );
  // Offline driver rejected
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: false, kycStatus: 'approved', vehicleType: 'sedan', coords: pickup }, offer, 15),
    false
  );
  // Rejected / suspended KYC rejected
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'suspended', vehicleType: 'sedan', coords: pickup }, offer, 15),
    false
  );
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'rejected', vehicleType: 'sedan', coords: pickup }, offer, 15),
    false
  );
  // Wrong category rejected
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'approved', vehicleType: 'suv', coords: pickup }, offer, 15),
    false
  );
  // Beyond 15 km radius rejected (~45 km away)
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'approved', vehicleType: 'sedan', coords: { lat: 10.75, lng: 78.1 } }, offer, 15),
    false
  );
  // Missing driver coordinates do not falsely exclude
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'approved', vehicleType: 'sedan', coords: null }, offer, 15),
    true
  );

  // Respects env override
  process.env.DISPATCH_RADIUS_KM = '1';
  assert.strictEqual(getDispatchRadiusKm(), 1);
  assert.strictEqual(
    isEligibleDriverForOffer({ isOnline: true, kycStatus: 'approved', vehicleType: 'sedan', coords: { lat: 10.385, lng: 77.9702 } }, offer),
    false
  );
  if (prevRadius === undefined) delete process.env.DISPATCH_RADIUS_KM;
  else process.env.DISPATCH_RADIUS_KM = prevRadius;

  const socketServiceSrc = readRepoFile('server/services/socketService.js');
  assert.match(socketServiceSrc, /if \(isOnline\) socket\.join\('drivers'\);\s*else socket\.leave\('drivers'\);/);
  assert.match(socketServiceSrc, /if \(nextOnline\) socket\.join\('drivers'\);\s*else socket\.leave\('drivers'\);/);
});

test('App Sync Regression: #5 PostgreSQL active-ride hydration on startup and missing-id fallback', async () => {
  const prevPool = db.pgPool;
  const prevConn = db.isPostgresConnected;
  const prevActive = { ...(db.data.activeRides || {}) };
  const prevActiveSingle = db.data.activeRide;

  const activeRow = {
    id: 'RX-PG-9001',
    user_id: 'usr-pg-1',
    driver_id: 'DRV-7788',
    pickup_name: 'PG Pickup',
    pickup_coords: { lat: 10.365, lng: 77.972 },
    drop_name: 'PG Drop',
    drop_coords: { lat: 10.385, lng: 77.95 },
    fare: '215.00',
    status: 'driver_arriving',
    payment_method: 'UPI',
    otp: '4321',
    driver_name: 'PG Driver',
    vehicle_info: 'Sedan',
    payload: {
      id: 'RX-PG-9001',
      userId: 'usr-pg-1',
      status: 'driver_arriving',
      paymentStatus: 'Pending',
      driver: { id: 'DRV-7788', name: 'PG Driver', phone: '+91 9777767788', vehicle: { model: 'Sedan', licensePlate: 'TN 57 PG 7788' } },
      telematics: { customerCoords: { lat: 10.365, lng: 77.972 } },
    },
  };
  const paidRow = { ...activeRow, id: 'RX-PG-PAID', status: 'completed', payload: { id: 'RX-PG-PAID', status: 'completed', paymentStatus: 'Paid' } };

  db.isPostgresConnected = true;
  db.pgPool = {
    query: async (sql, params) => {
      if (sql.includes('WHERE id = $1')) {
        return { rows: params[0] === 'RX-PG-9001' ? [activeRow] : [] };
      }
      if (sql.includes("NOT IN ('cancelled')")) {
        return { rows: [activeRow, paidRow] };
      }
      return { rows: [] };
    },
  };

  try {
    db.data.activeRides = {};
    db.data.activeRide = null;

    await db.syncFromPostgres();
    assert.ok(db.data.activeRides['RX-PG-9001'], 'Non-terminal ride must be hydrated on startup');
    assert.strictEqual(db.data.activeRides['RX-PG-PAID'], undefined, 'Completed & Paid ride must not hydrate as active');
    assert.strictEqual(db.data.activeRides['RX-PG-9001'].driver.phone, '+91 9777767788');

    // Clear memory and verify hydrateActiveRide fallback query
    db.data.activeRides = {};
    const hydrated = await db.hydrateActiveRide('RX-PG-9001');
    assert.ok(hydrated);
    assert.strictEqual(hydrated.id, 'RX-PG-9001');
    assert.strictEqual(hydrated.otp, '4321');
    assert.ok(db.data.activeRides['RX-PG-9001'], 'Hydrated ride should be cached in memory');
  } finally {
    db.pgPool = prevPool;
    db.isPostgresConnected = prevConn;
    db.data.activeRides = prevActive;
    db.data.activeRide = prevActiveSingle;
  }
});

test('App Sync Regression: #8 #9 #10 active-ride driver_arriving, complete tipAmount, /call tel, and /drivers/nearby {lat,lng}', async (t) => {
  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const drvPhone = '9444455555';
  const drvTok = issueToken({ sub: drvPhone, role: 'driver', phone: drvPhone });
  const prevDrivers = db.get('drivers');
  const prevActive = { ...(db.data.activeRides || {}) };

  try {
    db.data.activeRides = {
      'RX-SYNC-88': {
        id: 'RX-SYNC-88',
        userId: 'usr-sync-1',
        status: 'driver_arriving',
        pickup: 'Dindigul Bus Stand',
        destination: 'Palani Road',
        pickupCoords: { lat: 10.3629, lng: 77.9801 },
        destinationCoords: { lat: 10.3812, lng: 77.948 },
        fare: 200,
        tipAmount: 30,
        riderName: 'Sync Rider',
        riderPhone: '+91 9111122222',
        paymentStatus: 'Pending',
        driver: { id: 'DRV-5555', name: 'Sync Driver', phone: `+91 ${drvPhone}`, vehicle: { model: 'Sedan' } },
        telematics: { customerCoords: { lat: 10.3629, lng: 77.9801 } },
      },
      'RX-SYNC-OFFER': {
        id: 'RX-SYNC-OFFER',
        userId: 'usr-sync-2',
        status: 'finding_driver',
        vehicleType: 'sedan',
        category: 'FG DRIVO Sedan',
        pickup: 'Junction',
        destination: 'Bypass',
        pickupCoords: { lat: 10.3644, lng: 77.9702 },
        destinationCoords: { lat: 10.3812, lng: 77.948 },
        fare: 150,
        createdAt: new Date().toISOString(),
        declinedBy: [],
        telematics: { customerCoords: { lat: 10.3644, lng: 77.9702 } },
      },
    };
    db.data.drivers = [
      { id: 'DRV-REAL', name: 'Real Driver', phone: `+91 ${drvPhone}`, coords: { lat: 10.366, lng: 77.979 }, isOnline: true, vehicle: { category: 'sedan', model: 'Sedan' } },
      { id: 'DRV-DEMO', name: 'Demo Driver', phone: '+91 9000000001', coords: { x: 45, y: 60 }, isOnline: false, vehicle: { category: 'sedan', model: 'Sedan' } },
    ];

    const headers = { Authorization: `Bearer ${drvTok}`, 'Content-Type': 'application/json' };

    // #8 active-ride returns driver_arriving
    const activeRes = await fetch(`${baseUrl}/api/driver/${drvPhone}/active-ride`, { headers });
    const activeData = await activeRes.json();
    assert.strictEqual(activeRes.status, 200);
    assert.ok(activeData.ride);
    assert.strictEqual(activeData.ride.id, 'RX-SYNC-88');
    assert.strictEqual(activeData.ride.status, 'driver_arriving');

    // #7 poll response includes customerCoords and timeoutSeconds
    const pollRes = await fetch(`${baseUrl}/api/driver/9333344444/ride?vt=sedan`, {
      headers: { Authorization: `Bearer ${issueToken({ sub: '9333344444', role: 'driver', phone: '9333344444' })}` },
    });
    const pollData = await pollRes.json();
    assert.strictEqual(pollRes.status, 200);
    assert.ok(pollData.ride);
    assert.strictEqual(pollData.ride.timeoutSeconds, 30);
    assert.deepStrictEqual(pollData.ride.customerCoords, { lat: 10.3644, lng: 77.9702 });

    // #9 /call returns tel alongside maskedNumber & customerPhone
    const callRes = await fetch(`${baseUrl}/api/ride/RX-SYNC-88/call`, { method: 'POST', headers, body: '{}' });
    const callData = await callRes.json();
    assert.strictEqual(callRes.status, 200);
    assert.strictEqual(callData.tel, '+91 9111122222');
    assert.strictEqual(callData.customerPhone, '+91 9111122222');
    assert.ok(callData.maskedNumber);

    // #8 /complete returns top-level tipAmount and earnings.tipAmount
    const compRes = await fetch(`${baseUrl}/api/ride/RX-SYNC-88/complete`, { method: 'POST', headers, body: '{}' });
    const compData = await compRes.json();
    assert.strictEqual(compRes.status, 200);
    assert.strictEqual(compData.tipAmount, 30);
    assert.strictEqual(compData.earnings.tipAmount, 30);

    // #10 /api/drivers/nearby preserves { lat, lng } without NaN
    const nearbyRes = await fetch(`${baseUrl}/api/drivers/nearby`);
    const nearbyData = await nearbyRes.json();
    assert.strictEqual(nearbyRes.status, 200);
    const real = nearbyData.drivers.find((d) => d.id === 'DRV-REAL');
    const demo = nearbyData.drivers.find((d) => d.id === 'DRV-DEMO');
    assert.deepStrictEqual(real.coords, { lat: 10.366, lng: 77.979 });
    assert.ok(Number.isFinite(demo.coords.x) && Number.isFinite(demo.coords.y));
  } finally {
    db.data.drivers = prevDrivers;
    db.data.activeRides = prevActive;
  }
});
