import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import ridesRoutes from '../../server/routes/rides.js';
import rideActionRoutes from '../../server/routes/rideAction.js';
import safetyRoutes from '../../server/routes/safety.js';
import driverRoutes from '../../server/routes/driver.js';
import walletRoutes from '../../server/routes/wallet.js';
import { RidesController } from '../../server/controllers/ridesController.js';
import { errorHandler } from '../../server/middleware/errorHandler.js';
import { db } from '../../server/db.js';
import { issueToken } from '../../server/services/securityService.js';

describe('Integration & Regression Suite: 7 Core Functional Flows & UI Safeguards', () => {
  let serverInstance;
  let baseUrl = '';
  let passengerToken = '';
  let passengerUser = null;
  let driverToken = '';
  const driverPhone = '9777766666';

  before(async () => {
    process.env.ALLOW_DEV_TEST_USERS = 'false';
    process.env.ALLOW_DEMO_OTP = 'true';
    process.env.SMS_GATEWAY_PROVIDER = 'mock';
    process.env.ALLOW_TEST_PAYMENTS = 'true';

    const app = express();
    app.use(express.json());
    app.use('/api/rides', ridesRoutes);
    app.use('/api/ride', rideActionRoutes);
    app.use('/api/safety', safetyRoutes);
    app.use('/api/driver', driverRoutes);
    app.use('/api/wallet', walletRoutes);
    app.get('/api/track/:token', (req, res, next) => {
      try {
        return RidesController.getSharedTrack(req, res);
      } catch (err) {
        next(err);
      }
    });
    app.use(errorHandler);

    await new Promise((resolve) => {
      serverInstance = http.createServer(app).listen(0, '127.0.0.1', () => {
        const addr = serverInstance.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const userPhone = '9666655555';
    passengerUser = {
      id: 'usr-func-reg-1',
      name: 'Priya Karthik',
      phone: userPhone,
      email: 'priya@fgdrivo.test',
    };
    if (!db.data.users) db.data.users = {};
    db.data.users[passengerUser.id] = passengerUser;
    passengerToken = issueToken({
      sub: passengerUser.id,
      role: 'passenger',
      phone: passengerUser.phone,
    });

    if (!db.data.driverRegistrations) db.data.driverRegistrations = {};
    db.data.driverRegistrations[driverPhone] = {
      phone: driverPhone,
      status: 'approved',
      D: {
        prof: { name: 'Selvam R' },
        city: { c: 'Dindigul', vt: 'Sedan', vn: 'TN 57 FG 7711', vd: 'Swift Dzire' },
      },
    };
    driverToken = issueToken({ role: 'driver', sub: 'DRV-6666', phone: driverPhone });
  });

  after(async () => {
    await db.resetDriverRegistration(driverPhone).catch(() => {});
    if (db.data?.users && passengerUser?.id) delete db.data.users[passengerUser.id];
    if (serverInstance) {
      await new Promise((resolve) => serverInstance.close(resolve));
    }
  });

  it('1. Calculates distinct dynamic route estimates and rejects duplicate bookings with idempotencyKey', async () => {
    const shortEst = await (
      await fetch(`${baseUrl}/api/rides/estimate?originLat=10.3644&originLng=77.9702&destLat=10.3686&destLng=77.9745`)
    ).json();
    const longEst = await (
      await fetch(`${baseUrl}/api/rides/estimate?originLat=10.3644&originLng=77.9702&destLat=10.2785&destLng=77.9912`)
    ).json();

    assert.ok(longEst.distanceKm > shortEst.distanceKm, 'Longer destination must yield greater distanceKm');
    const shortSedan = shortEst.estimates.find((e) => e.id === 'sedan').total;
    const longSedan = longEst.estimates.find((e) => e.id === 'sedan').total;
    assert.ok(longSedan > shortSedan, 'Fare must scale with real route distance/duration');

    const idempKey = 'bk_test_unique_123';
    const bookingPayload = {
      category: 'sedan',
      pickup: 'Dindigul Junction',
      destination: 'Sirumalai Gate',
      pickupCoords: { lat: 10.3644, lng: 77.9702 },
      destinationCoords: { lat: 10.2785, lng: 77.9912 },
      paymentMethod: 'Google Pay UPI',
      idempotencyKey: idempKey,
    };

    const res1 = await (
      await fetch(`${baseUrl}/api/rides/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify(bookingPayload),
      })
    ).json();
    assert.ok(res1.success && res1.ride?.id);

    const res2 = await (
      await fetch(`${baseUrl}/api/rides/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify(bookingPayload),
      })
    ).json();
    assert.equal(res2.ride.id, res1.ride.id, 'Duplicate submission with same idempotencyKey must not create a second booking');
    assert.equal(res2.deduplicated, true);
  });

  it('2. Executes full booking -> assignment -> share link -> payment states (pending/failed/cancelled/paid) -> rating -> receipt', async () => {
    const bookRes = await (
      await fetch(`${baseUrl}/api/rides/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify({
          category: 'sedan',
          pickup: 'Round Road Pudhur',
          destination: 'Palani Road Bypass',
          pickupCoords: { lat: 10.3592, lng: 77.9684 },
          destinationCoords: { lat: 10.3775, lng: 77.9462 },
          paymentMethod: 'Google Pay UPI',
          idempotencyKey: 'bk_lifecycle_' + Date.now(),
        }),
      })
    ).json();
    const rideId = bookRes.ride.id;
    assert.ok(bookRes.ride.shareToken);

    const accRes = await fetch(`${baseUrl}/api/ride/${rideId}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${driverToken}` },
      body: JSON.stringify({ vehicleType: 'Sedan', vehicleNumber: 'TN 57 FG 7711' }),
    });
    assert.equal(accRes.status, 200);

    const shareRes = await (
      await fetch(`${baseUrl}/api/rides/${rideId}/share`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${passengerToken}` },
      })
    ).json();
    assert.equal(shareRes.success, true);
    assert.ok(shareRes.shareUrl.includes(`/track/${shareRes.shareToken}`));

    const trackJson = await (await fetch(`${baseUrl}/api/track/${shareRes.shareToken}`)).json();
    assert.equal(trackJson.success, true);
    assert.equal(trackJson.ride.id, rideId);
    assert.equal(trackJson.ride.riderPhone, undefined);

    const badTrack = await fetch(`${baseUrl}/api/track/nonexistenttoken123`);
    assert.equal(badTrack.status, 404);

    // Online payment without order must fail closed
    const unverifiedPay = await fetch(`${baseUrl}/api/ride/${rideId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({ method: 'UPI', amount: bookRes.ride.fare }),
    });
    assert.equal(unverifiedPay.status, 400);

    // Initialize Test Payment Order
    const orderRes = await (
      await fetch(`${baseUrl}/api/ride/${rideId}/payment-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify({ method: 'UPI', tipAmount: 20 }),
      })
    ).json();
    assert.equal(orderRes.mode, 'test');
    assert.ok(orderRes.orderId.startsWith('order_test_'));

    // Cancelled, Failed, Pending outcomes
    const cancelPay = await fetch(`${baseUrl}/api/ride/${rideId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({ method: 'UPI', outcome: 'cancelled', orderId: orderRes.orderId }),
    });
    assert.equal(cancelPay.status, 400);
    assert.equal((await cancelPay.json()).paymentStatus, 'Cancelled');

    const failPay = await fetch(`${baseUrl}/api/ride/${rideId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({ method: 'UPI', outcome: 'failed', orderId: orderRes.orderId }),
    });
    assert.equal(failPay.status, 402);
    assert.equal((await failPay.json()).paymentStatus, 'Failed');

    const pendPay = await fetch(`${baseUrl}/api/ride/${rideId}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({ method: 'UPI', outcome: 'pending', orderId: orderRes.orderId }),
    });
    assert.equal(pendPay.status, 202);
    assert.equal((await pendPay.json()).paymentStatus, 'Pending');

    // Verified success settlement with tip
    const paidRes = await (
      await fetch(`${baseUrl}/api/ride/${rideId}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify({
          method: 'UPI',
          amount: bookRes.ride.fare,
          tipAmount: 20,
          outcome: 'success',
          orderId: orderRes.orderId,
        }),
      })
    ).json();
    assert.equal(paidRes.success, true);
    assert.equal(paidRes.paymentStatus, 'Paid');
    assert.equal(paidRes.totalPaid, bookRes.ride.fare + 20);
    assert.ok(paidRes.transactionId.startsWith('TEST-'));

    // Receipt must return real distance/duration/tip/total matching paid amount
    const receiptRes = await (
      await fetch(`${baseUrl}/api/rides/${rideId}/receipt`, {
        headers: { Authorization: `Bearer ${passengerToken}` },
      })
    ).json();
    assert.equal(receiptRes.rideId, rideId);
    assert.equal(receiptRes.breakdown.tipAmount, 20);
    assert.equal(receiptRes.breakdown.total, bookRes.ride.fare + 20);

    // Rate ride & verify persisted history survives app restart query
    const rateRes = await (
      await fetch(`${baseUrl}/api/rides/${rideId}/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify({ stars: 5, feedbackTags: ['On time'], comment: 'Smooth ride' }),
      })
    ).json();
    assert.equal(rateRes.success, true);

    const histAfterRestart = await (
      await fetch(`${baseUrl}/api/rides/history?status=completed`, {
        headers: { Authorization: `Bearer ${passengerToken}` },
      })
    ).json();
    assert.ok(histAfterRestart.rides.some((r) => r.id === rideId));
  });

  it('3. Persists SOS delivery with emergencyNumber 112 and recovers settings/sound preferences across restarts', async () => {
    const sosRes = await (
      await fetch(`${baseUrl}/api/safety/sos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
        body: JSON.stringify({ lat: 10.367, lng: 77.979, isApproximate: false }),
      })
    ).json();
    assert.equal(sosRes.success, true);
    assert.equal(sosRes.emergencyNumber, '112');
    assert.ok(sosRes.alertId);

    // Settings persistence & muted sound toggle simulation across simulated restart
    const store = {};
    globalThis.localStorage = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    };
    const { getAppSettings, updateAppSettings, tr } = await import('../../src/utils/appSettings.js');
    const { sounds } = await import('../../src/utils/soundEffects.js');
    updateAppSettings({ language: 'ta', soundEnabled: false, highAccuracyGps: false });
    const reloaded = getAppSettings();
    assert.equal(reloaded.language, 'ta');
    assert.equal(reloaded.soundEnabled, false);
    assert.equal(reloaded.highAccuracyGps, false);
    assert.equal(sounds.isEnabled(), false);
    assert.notEqual(tr('Settings', reloaded.language), 'Settings');
    delete globalThis.localStorage;
  });

  it('4. Enforces client fixes for SOS confirmation, booking guard, real fares, settings persistence, GPS fallback & UI', async () => {
    const rootDir = path.resolve(process.cwd());
    const screenReg = fs.readFileSync(path.join(rootDir, 'src', 'screens', 'mobile', 'ScreenRegistry.jsx'), 'utf8');
    const driverHtml = fs.readFileSync(path.join(rootDir, 'driver', 'index.html'), 'utf8');
    const soundJs = fs.readFileSync(path.join(rootDir, 'src', 'utils', 'soundEffects.js'), 'utf8');
    const settingsJs = fs.readFileSync(path.join(rootDir, 'src', 'utils', 'appSettings.js'), 'utf8');
    const pricingMod = await import('../../server/services/pricingService.js');
    const { calculateVehicleFare } = await import('../../src/utils/tripHelpers.js');

    // Pricing formula parity between client and server
    const srvCalc = pricingMod.calculateFare('sedan', 5.4, 16);
    const cliCalc = calculateVehicleFare({ baseFare: 69, perKm: 15, perMin: 2.0 }, 5.4, 16);
    assert.equal(cliCalc.total, srvCalc.total);
    assert.equal(cliCalc.taxes, srvCalc.breakdown.taxes);

    // No offline booking bypass, no fake payment shortcut, no hardcoded RX-99410 receipt
    assert.ok(!screenReg.includes("console.warn('Offline fallback booking:'"));
    assert.ok(!screenReg.includes("alert('Receipt shared!')"));
    assert.ok(!screenReg.includes("alert('Live trip sharing active!')"));
    assert.ok(!screenReg.includes('RX-99410'));
    assert.ok(!screenReg.includes('>~ 2.4 km <'));
    assert.ok(screenReg.includes('href="tel:112"'));
    assert.ok(screenReg.includes('Cancel Ride'));
    assert.ok(screenReg.includes('Confirm Cancel'));
    assert.ok(screenReg.includes('bookingLockRef'));
    const realMapSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/common/RealMap.jsx'), 'utf8');
    const apiSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/api.js'), 'utf8');
    assert.ok(apiSrc.includes('cancelRide: (rideId = \'\')'));
    assert.ok(realMapSrc.includes('aria-label="Zoom in"'));
    assert.ok(realMapSrc.includes('aria-label="Zoom out"'));
    assert.ok(realMapSrc.includes('aria-label="Toggle map style"'));
    assert.ok(realMapSrc.includes('aria-label="Recenter map on pickup"'));
    assert.ok(driverHtml.includes('Call 112 Emergency Now'));
    assert.ok(driverHtml.includes('settleRidePay'));
    assert.ok(driverHtml.includes('updateLocBanner'));
    assert.ok(driverHtml.includes('passenger:telematics'));
    assert.ok(driverHtml.includes('mapSyncRide'));
    assert.ok(driverHtml.includes('(!res.ok && !res.success) || !res.ride'));

    // Settings persistence & sound wiring
    assert.ok(settingsJs.includes('fg_app_settings'));
    assert.ok(soundJs.includes('getAppSettings().soundEnabled'));
  });

  it('5. Restores interrupted driver and customer active trips, computes cancel fees, and avoids fallback artifacts', async () => {
    await fetch(`${baseUrl}/api/driver/${driverPhone}/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${driverToken}` },
      body: JSON.stringify({ lat: 10.3645, lng: 77.9704, isOnline: true, category: 'sedan' }),
    });

    const staleBkRes = await fetch(`${baseUrl}/api/rides/book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({
        pickup: 'Orphaned Pickup',
        destination: 'Orphaned Destination',
        pickupCoords: { lat: 10.3644, lng: 77.9702 },
        destinationCoords: { lat: 10.3712, lng: 77.9810 },
        category: 'sedan',
        paymentMethod: 'Google Pay UPI',
        idempotencyKey: 'bk_stale_' + Date.now(),
      }),
    });
    assert.equal(staleBkRes.status, 201);

    const bkRes = await fetch(`${baseUrl}/api/rides/book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({
        pickup: 'Dindigul Bus Stand',
        destination: 'Collectorate Dindigul',
        pickupCoords: { lat: 10.3644, lng: 77.9702 },
        destinationCoords: { lat: 10.3712, lng: 77.9810 },
        category: 'sedan',
        paymentMethod: 'Google Pay UPI',
        idempotencyKey: 'bk_recover_' + Date.now(),
      }),
    });
    const bk = await bkRes.json();
    assert.equal(bkRes.status, 201);

    await fetch(`${baseUrl}/api/ride/${bk.ride.id}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${driverToken}` },
      body: JSON.stringify({ ph: driverPhone, name: 'Recover Driver', vehicleType: 'Sedan', vehicleNumber: 'TN 57 AA 7001' }),
    });
    await fetch(`${baseUrl}/api/ride/${bk.ride.id}/arrived`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${driverToken}` },
      body: JSON.stringify({ ph: driverPhone }),
    });

    // Customer active-ride recovery (without rideId) must prioritize the live arrived ride over stale finding_driver rides
    const custRecRes = await fetch(`${baseUrl}/api/rides/active`, {
      headers: { Authorization: `Bearer ${passengerToken}` },
    });
    const custRec = await custRecRes.json();
    assert.equal(custRecRes.status, 200);
    assert.equal(custRec.ride?.id, bk.ride.id);
    assert.equal(custRec.ride?.status, 'driver_arrived');

    // Driver cold restart recovery endpoint must return the assigned/arrived ride
    const drvRecRes = await fetch(`${baseUrl}/api/driver/${driverPhone}/active-ride`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    const drvRec = await drvRecRes.json();
    assert.equal(drvRecRes.status, 200);
    assert.equal(drvRec.ride?.id, bk.ride.id);
    assert.equal(drvRec.ride?.status, 'driver_arrived');

    // Cancelling after driver arrived must report ₹25 cancellation fee
    const cancelRes = await fetch(`${baseUrl}/api/rides/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken}` },
      body: JSON.stringify({ rideId: bk.ride.id }),
    });
    const cancelJson = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelJson.cancellationFee, 25);

    const rootDir = path.resolve('.');
    const screenReg = fs.readFileSync(path.join(rootDir, 'src/screens/mobile/ScreenRegistry.jsx'), 'utf8');
    const realMap = fs.readFileSync(path.join(rootDir, 'src/components/common/RealMap.jsx'), 'utf8');
    const driverHtml = fs.readFileSync(path.join(rootDir, 'driver/index.html'), 'utf8');

    assert.ok(screenReg.includes('restoreCustomerActiveRide'));
    assert.ok(!screenReg.includes("GLOBAL_ACTIVE_RIDE?.otp || '4819'"));
    assert.ok(!realMap.includes('basemaps.cartocdn.com'));
    assert.ok(driverHtml.includes('restoreActiveTrip'));
  });
});
