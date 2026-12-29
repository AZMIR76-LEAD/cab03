import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import ridesRoutes from '../../server/routes/rides.js';
import rideActionRoutes from '../../server/routes/rideAction.js';
import driverRoutes from '../../server/routes/driver.js';
import { errorHandler } from '../../server/middleware/errorHandler.js';
import { db } from '../../server/db.js';
import { issueToken } from '../../server/services/securityService.js';

db.save = () => {};

function createTestApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/rides', ridesRoutes);
  app.use('/api/ride', rideActionRoutes);
  app.use('/api/driver', driverRoutes);
  app.use(errorHandler);
  return app;
}

test('Trip Interruption & Recovery: Customer & Driver terminal state sync, unpaid completion restore, and lifecycle guards', async (t) => {
  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const riderId = 'usr-rec-1';
  const riderPhone = '9555511111';
  const drvPhone = '9666622222';
  db.data.users = db.data.users || {};
  db.data.users[riderId] = { id: riderId, name: 'Recovery Rider', phone: riderPhone };
  db.data.rides = db.data.rides || [];
  db.data.rideHistory = db.data.rideHistory || [];
  db.data.activeRides = db.data.activeRides || {};
  db.data.driverRegistrations = db.data.driverRegistrations || {};
  db.data.driverRegistrations[drvPhone] = {
    phone: drvPhone,
    status: 'approved',
    D: { prof: { name: 'Recovery Driver' }, city: { c: 'Dindigul', vt: 'Sedan', vn: 'TN 57 RC 1001', vd: 'Dzire' } },
  };

  const riderTok = issueToken({ sub: riderId, role: 'passenger', phone: riderPhone });
  const drvTok = issueToken({ sub: drvPhone, role: 'driver', phone: drvPhone });

  const call = async (method, p, tok, body) => {
    const res = await fetch(`${baseUrl}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };

  // 1. Driver cancels while Customer app was closed -> Customer ?rideId returns terminalStatus: 'cancelled'
  const b1 = await call('POST', '/api/rides/book', riderTok, {
    category: 'sedan',
    pickup: 'Junction',
    destination: 'Bus Stand',
    pickupCoords: { lat: 10.3644, lng: 77.9702 },
    destinationCoords: { lat: 10.3812, lng: 77.9480 },
    distanceKm: 5.2,
    durationMin: 14,
    idempotencyKey: `rec_cancel_${Date.now()}`,
  });
  assert.equal(b1.status, 201);
  const rid1 = b1.data.ride.id;
  await call('POST', `/api/ride/${rid1}/accept`, drvTok, { ph: drvPhone });
  const cx = await call('POST', `/api/ride/${rid1}/cancel`, drvTok, { reason: 'Traffic closure' });
  assert.equal(cx.status, 200);

  const custResumeCancelled = await call('GET', `/api/rides/active?rideId=${encodeURIComponent(rid1)}`, riderTok);
  assert.equal(custResumeCancelled.status, 200);
  assert.equal(custResumeCancelled.data.active, false);
  assert.equal(custResumeCancelled.data.terminalStatus, 'cancelled');

  // 2. Trip completes (unpaid) -> Customer GET /api/rides/active (no rideId) & Driver active-ride both restore unpaid completion
  const b2 = await call('POST', '/api/rides/book', riderTok, {
    category: 'sedan',
    pickup: 'Dindigul Rock',
    destination: 'Collectorate',
    pickupCoords: { lat: 10.3644, lng: 77.9702 },
    destinationCoords: { lat: 10.3812, lng: 77.9480 },
    distanceKm: 6.1,
    durationMin: 15,
    idempotencyKey: `rec_pay_${Date.now()}`,
  });
  assert.equal(b2.status, 201);
  const rid2 = b2.data.ride.id;
  await call('POST', `/api/ride/${rid2}/accept`, drvTok, { ph: drvPhone });
  await call('POST', `/api/ride/${rid2}/arrived`, drvTok, {});
  await call('POST', `/api/ride/${rid2}/start`, drvTok, { otp: b2.data.ride.otp });
  await call('POST', `/api/ride/${rid2}/complete`, drvTok, {});

  const custUnpaid = await call('GET', '/api/rides/active', riderTok);
  assert.equal(custUnpaid.status, 200);
  assert.equal(custUnpaid.data.active, true);
  assert.equal(custUnpaid.data.ride.id, rid2);
  assert.equal(custUnpaid.data.ride.status, 'completed');

  const drvUnpaid = await call('GET', `/api/driver/${drvPhone}/active-ride?rideId=${encodeURIComponent(rid2)}`, drvTok);
  assert.equal(drvUnpaid.status, 200);
  assert.equal(drvUnpaid.data.ride.id, rid2);
  assert.equal(drvUnpaid.data.ride.status, 'completed');
  assert.ok(drvUnpaid.data.ride.arrivedAt);

  // 3. Payment completes while either app was closed -> ?rideId returns terminalStatus: 'completed' & paymentStatus: 'Paid'
  const paid = await call('POST', `/api/ride/${rid2}/pay`, riderTok, { method: 'cash', amount: b2.data.ride.fare, tipAmount: 25 });
  assert.equal(paid.status, 200);

  const custAfterPay = await call('GET', `/api/rides/active?rideId=${encodeURIComponent(rid2)}`, riderTok);
  assert.equal(custAfterPay.data.active, false);
  assert.equal(custAfterPay.data.terminalStatus, 'completed');
  assert.equal(custAfterPay.data.ride.paymentStatus, 'Paid');

  const drvAfterPay = await call('GET', `/api/driver/${drvPhone}/active-ride?rideId=${encodeURIComponent(rid2)}`, drvTok);
  assert.equal(drvAfterPay.data.ride, null);
  assert.equal(drvAfterPay.data.terminalStatus, 'completed');

  // 4. Static lifecycle guard checks in Customer & Driver sources
  const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.match(appJsx, /appStateChange/);
  assert.match(appJsx, /ACTIVE_RIDE_GUARD_SCREENS/);
  assert.match(appJsx, /inFlightSyncRef/);

  const screenReg = fs.readFileSync(path.resolve('src/screens/mobile/ScreenRegistry.jsx'), 'utf8');
  assert.match(screenReg, /fg_booking_draft/);
  assert.match(screenReg, /fg_last_receipt/);
  assert.match(screenReg, /fg_selected_vehicle/);
  assert.match(screenReg, /clearCustomerActiveRide\(\);/);

  const driverHtml = fs.readFileSync(path.resolve('driver/index.html'), 'utf8');
  assert.match(driverHtml, /fg_driver_online/);
  assert.match(driverHtml, /fg_driver_offer/);
  assert.match(driverHtml, /handleDriverBack/);
  assert.match(driverHtml, /appStateChange/);
  assert.match(driverHtml, /restored/);
  assert.match(driverHtml, /if\(\$\("navv"\)\)\{ nclose\(\); return; \}/);
  assert.match(driverHtml, /if\(\$\("cback"\)\) \$\("cback"\)\.click\(\)/);

  const driverPkg = JSON.parse(fs.readFileSync(path.resolve('driver/package.json'), 'utf8'));
  assert.ok(driverPkg.dependencies?.['@capacitor/app'], 'driver must include @capacitor/app for backButton/appStateChange');
  assert.ok(driverPkg.dependencies?.['@capacitor/geolocation'], 'driver must include @capacitor/geolocation');
});
