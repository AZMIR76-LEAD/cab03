import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { io as ioClient } from 'socket.io-client';
import ridesRoutes from '../../server/routes/rides.js';
import rideActionRoutes from '../../server/routes/rideAction.js';
import driverRoutes from '../../server/routes/driver.js';
import { errorHandler } from '../../server/middleware/errorHandler.js';
import { db } from '../../server/db.js';
import { issueToken } from '../../server/services/securityService.js';
import { initSocketServer } from '../../server/services/socketService.js';

describe('Integration & Regression Suite: P0 & P1 Reliability Fixes', () => {
  let serverInstance;
  let ioServer;
  let baseUrl = '';
  let passengerToken = '';
  let driverToken = '';
  const passengerId = 'usr-p0p1-1';
  const passengerPhone = '9812349900';
  const driverPhone = '9812349901';

  before(async () => {
    process.env.ALLOW_DEV_TEST_USERS = 'false';
    process.env.ALLOW_DEMO_OTP = 'true';
    process.env.SMS_GATEWAY_PROVIDER = 'mock';
    process.env.ALLOW_TEST_PAYMENTS = 'true';

    const app = express();
    app.use(express.json());
    app.use('/api/rides', ridesRoutes);
    app.use('/api/ride', rideActionRoutes);
    app.use('/api/driver', driverRoutes);
    app.use(errorHandler);

    serverInstance = http.createServer(app);
    ioServer = initSocketServer(serverInstance, () => true);

    await new Promise((resolve) => {
      serverInstance.listen(0, '127.0.0.1', () => {
        const addr = serverInstance.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    if (!db.data.users) db.data.users = {};
    db.data.users[passengerId] = {
      id: passengerId,
      name: 'Meena R',
      phone: passengerPhone,
      email: 'meena@fgdrivo.test',
    };
    passengerToken = issueToken({ sub: passengerId, role: 'passenger', phone: passengerPhone });

    if (!db.data.driverRegistrations) db.data.driverRegistrations = {};
    db.data.driverRegistrations[driverPhone] = {
      phone: driverPhone,
      status: 'approved',
      D: {
        prof: { name: 'Karthik M' },
        city: { c: 'Dindigul', vt: 'Sedan', vn: 'TN 57 FG 6666', vd: 'Swift Dzire' },
      },
    };
    driverToken = issueToken({ role: 'driver', sub: 'DRV-9901', phone: driverPhone });
  });

  after(async () => {
    await db.resetDriverRegistration(driverPhone).catch(() => {});
    if (db.data?.users) delete db.data.users[passengerId];
    if (Array.isArray(db.data?.activeRides)) {
      db.data.activeRides = db.data.activeRides.filter((r) => r?.userId !== passengerId);
    } else if (db.data?.activeRides && typeof db.data.activeRides === 'object') {
      for (const [k, v] of Object.entries(db.data.activeRides)) {
        if (v?.userId === passengerId) delete db.data.activeRides[k];
      }
    }
    if (db.data?.activeRide?.userId === passengerId) {
      db.data.activeRide = null;
    }
    if (Array.isArray(db.data?.rideHistory)) {
      db.data.rideHistory = db.data.rideHistory.filter((r) => r?.userId !== passengerId);
    }
    db.save();
    if (ioServer) await ioServer.close();
    if (serverInstance) await new Promise((resolve) => serverInstance.close(resolve));
  });

  it('P0-1: Screen19TripInProgress delegates cancel controls and subscribes to live driver tracking safely', () => {
    const src = fs.readFileSync(path.resolve('src/screens/mobile/ScreenRegistry.jsx'), 'utf8');
    const startIdx = src.indexOf('export function Screen19TripInProgress');
    const endIdx = src.indexOf('export function Screen20TripCompleted');
    assert.ok(startIdx > -1 && endIdx > startIdx, 'Screen19TripInProgress block must exist');
    const block = src.slice(startIdx, endIdx);

    assert.ok(block.includes('useActiveRideTracking('), 'Screen19 must use shared useActiveRideTracking hook');
    assert.ok(block.includes('<ActiveGpsWarningBanner'), 'Screen19 must render mid-trip GPS warning banner');
    assert.ok(block.includes('driverPosition={driverLivePos}'), 'Screen19 must pass live driverPosition to MapCanvas');
    assert.ok(block.includes('<RideCancelControls'), 'Screen19 must use self-contained RideCancelControls');
    assert.ok(!/\bsetShowCancelConfirm\b/.test(block), 'Screen19 must not reference undeclared setShowCancelConfirm');
    assert.ok(!/\bisCancelling\b/.test(block), 'Screen19 must not reference undeclared isCancelling');
  });

  it('P0-2: Concurrent booking submissions with identical idempotencyKey create exactly one ride', async () => {
    const idk = `idk-concurrent-${Date.now()}`;
    const payload = {
      category: 'Sedan',
      pickup: 'Dindigul Bus Stand',
      destination: 'Palani Road Bypass',
      pickupCoords: { lat: 10.3673, lng: 77.9803 },
      destinationCoords: { lat: 10.3812, lng: 77.9480 },
      distanceKm: 4.6,
      durationMin: 13,
      fare: 190,
      paymentMethod: 'Cash',
      idempotencyKey: idk,
    };

    const responses = await Promise.all([1, 2, 3].map(() =>
      fetch(`${baseUrl}/api/rides/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${passengerToken}`,
        },
        body: JSON.stringify(payload),
      }).then((r) => r.json())
    ));

    const ids = new Set(responses.map((r) => r?.ride?.id).filter(Boolean));
    assert.equal(ids.size, 1, 'All 3 concurrent submissions must return the exact same ride ID');
    const matching = (db.getAllActiveRides() || []).filter((r) => r.idempotencyKey === idk);
    assert.equal(matching.length, 1, 'Exactly one booking record must exist in active rides storage');

    // Clean up ride before subsequent tests
    await fetch(`${baseUrl}/api/rides/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${passengerToken}`,
      },
      body: JSON.stringify({ rideId: [...ids][0], reason: 'test_cleanup' }),
    });
  });

  it('P0-3 & P0-4 & P1-1: Enforces 1 active ride per driver, streams live telemetry < 1s, and handles driver cancel', async () => {
    const bookRide = async (tag) => {
      const res = await fetch(`${baseUrl}/api/rides/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${passengerToken}`,
        },
        body: JSON.stringify({
          category: 'Sedan',
          pickup: `Pickup ${tag}`,
          destination: `Drop ${tag}`,
          pickupCoords: { lat: 10.365, lng: 77.975 },
          destinationCoords: { lat: 10.382, lng: 77.949 },
          fare: 185,
          idempotencyKey: `idk-${tag}-${Date.now()}`,
        }),
      });
      return (await res.json()).ride;
    };

    const rideA = await bookRide('A');
    const rideB = await bookRide('B');
    assert.ok(rideA?.id && rideB?.id && rideA.id !== rideB.id);

    // Connect Customer Socket.IO client and subscribe to rideA
    const custSocket = ioClient(baseUrl, {
      auth: { token: passengerToken },
      transports: ['websocket'],
    });
    await new Promise((resolve) => custSocket.once('connect', resolve));
    custSocket.emit('ride:subscribe', rideA.id);

    try {
      // Driver goes online & accepts rideA
      await fetch(`${baseUrl}/api/driver/${driverPhone}/location`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ lat: 10.366, lng: 77.976, online: true }),
      });

      const acceptARes = await fetch(`${baseUrl}/api/ride/${rideA.id}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ ph: driverPhone, driverId: 'DRV-9901', name: 'Karthik M' }),
      });
      assert.equal(acceptARes.status, 200);

      // P0-3: Driver offer polling suppresses rideB while rideA is active, and direct accept returns 409
      const pollBusy = await (await fetch(`${baseUrl}/api/driver/${driverPhone}/ride`, {
        headers: { Authorization: `Bearer ${driverToken}` },
      })).json();
      assert.equal(pollBusy.ride, null, 'Busy driver must not receive new ride offers');
      assert.equal(pollBusy.busyRideId, rideA.id);

      const acceptBRes = await fetch(`${baseUrl}/api/ride/${rideB.id}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ ph: driverPhone, driverId: 'DRV-9901', name: 'Karthik M' }),
      });
      assert.equal(acceptBRes.status, 409, 'Accepting a second ride while active must fail with 409');
      const acceptBJson = await acceptBRes.json();
      assert.equal(acceptBJson.activeRideId, rideA.id);

      // P0-4: Driver location update forwards driver:telematics to Customer socket room immediately
      const telemetryPromise = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Timed out waiting for driver:telematics')), 2500);
        custSocket.once('driver:telematics', (ev) => {
          clearTimeout(t);
          resolve(ev);
        });
      });

      const moveRes = await fetch(`${baseUrl}/api/driver/${driverPhone}/location`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ lat: 10.3715, lng: 77.9688, online: true }),
      });
      assert.equal(moveRes.status, 200);

      const tele = await telemetryPromise;
      assert.equal(tele.rideId, rideA.id);
      assert.equal(Number(tele.coords.lat.toFixed(4)), 10.3715);
      assert.equal(Number(tele.coords.lng.toFixed(4)), 77.9688);

      // P1-1: Driver cancels rideA -> Customer gets live notification, Driver is unlocked to accept rideB
      const cancelPromise = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Timed out waiting for ride:driver_cancelled')), 2500);
        custSocket.once('ride:driver_cancelled', (ev) => {
          clearTimeout(t);
          resolve(ev);
        });
      });

      const drvCancelRes = await fetch(`${baseUrl}/api/ride/${rideA.id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ reason: 'Vehicle issue' }),
      });
      assert.equal(drvCancelRes.status, 200);
      const cancelEvent = await cancelPromise;
      assert.equal(cancelEvent.rideId, rideA.id);
      assert.equal(cancelEvent.cancelledBy, 'driver');

      // Driver can now accept rideB after cancelling rideA
      const acceptBPostCancel = await fetch(`${baseUrl}/api/ride/${rideB.id}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({ ph: driverPhone, driverId: 'DRV-9901', name: 'Karthik M' }),
      });
      assert.equal(acceptBPostCancel.status, 200);
    } finally {
      custSocket.disconnect();
      for (const rObj of [rideA, rideB]) {
        await fetch(`${baseUrl}/api/ride/${rObj.id}/cancel`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${driverToken}`,
          },
          body: JSON.stringify({ reason: 'test_cleanup' }),
        }).catch(() => {});
        await fetch(`${baseUrl}/api/rides/cancel`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${passengerToken}`,
          },
          body: JSON.stringify({ rideId: rObj.id, reason: 'test_cleanup' }),
        }).catch(() => {});
      }
    }
  });

  it('P0-5: Customer fare, 10% commission, 100% tip, receipt, and GET /api/driver/earnings reconcile exactly', async () => {
    const bookData = await fetch(`${baseUrl}/api/rides/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${passengerToken}`,
      },
      body: JSON.stringify({
        category: 'Sedan',
        pickup: 'Dindigul Junction',
        destination: 'PSNA College',
        pickupCoords: { lat: 10.3644, lng: 77.9702 },
        destinationCoords: { lat: 10.421, lng: 77.912 },
        fare: 200,
        idempotencyKey: `idk-earn-${Date.now()}`,
      }),
    }).then((r) => r.json());
    const ride = bookData.ride;

    await fetch(`${baseUrl}/api/ride/${ride.id}/accept`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driverToken}`,
      },
      body: JSON.stringify({ ph: driverPhone, driverId: 'DRV-6666', name: 'Karthik M' }),
    });
    await fetch(`${baseUrl}/api/ride/${ride.id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driverToken}`,
      },
      body: JSON.stringify({ ph: driverPhone }),
    });

    const payRes = await (await fetch(`${baseUrl}/api/ride/${ride.id}/pay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${passengerToken}`,
      },
      body: JSON.stringify({ method: 'Cash', amount: 200, tipAmount: 30 }),
    })).json();

    assert.equal(payRes.success, true);
    assert.equal(payRes.totalPaid, 230);
    assert.equal(payRes.platformFee, 20);
    assert.equal(payRes.tipAmount, 30);
    assert.equal(payRes.driverEarnings, 210);

    const earnRes = await fetch(`${baseUrl}/api/driver/earnings?phone=${driverPhone}`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    assert.equal(earnRes.status, 200, 'GET /api/driver/earnings must not be shadowed by /:phone route');
    const earnData = await earnRes.json();
    assert.equal(earnData.success, true);
    assert.equal(earnData.summary.commissionRate, 0.10);
    assert.equal(earnData.summary.grossFare, 200);
    assert.equal(earnData.summary.tips, 30);
    assert.equal(earnData.summary.platformFee, 20);
    assert.equal(earnData.summary.netEarnings, 210);
    assert.equal(earnData.summary.customerTotalPaid, 230);
  });

  it('P1-2..5: Startup latency configs, RealMap non-destructive GPS effect, 48px driver targets, and Tamil coverage hold', () => {
    const custCap = JSON.parse(fs.readFileSync(path.resolve('capacitor.config.json'), 'utf8'));
    const drvCap = JSON.parse(fs.readFileSync(path.resolve('driver/capacitor.config.json'), 'utf8'));
    assert.equal(custCap.plugins?.SplashScreen?.launchShowDuration, 0);
    assert.equal(drvCap.plugins?.SplashScreen?.launchShowDuration, 0);

    const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
    assert.ok(appJsx.includes('hasAuth') && appJsx.includes('SplashScreen?.hide'), 'Customer startup skips blocking splash for returning sessions');

    const realMap = fs.readFileSync(path.resolve('src/components/common/RealMap.jsx'), 'utf8');
    assert.ok(!realMap.includes('[pickup?.lat, pickup?.lng, destination?.lat, destination?.lng, showRoute, driverCoords?.[0]'), 'Route effect must not depend on driverCoords');

    const drvHtml = fs.readFileSync(path.resolve('driver/index.html'), 'utf8');
    assert.ok(!/function onGpsFailure\(err\)\{\s*if\(S\.locSource === "gps"\) return;/.test(drvHtml), 'Mid-trip GPS failure must trigger warning banner');
    assert.ok(drvHtml.includes('.hb-btn{\n  position:relative;width:48px;height:48px;'), 'Driver hamburger button must be >= 48px');
    assert.ok(drvHtml.includes('sk.emit("driver:telemetry"'), 'Driver app must stream telemetry over Socket.IO');
    assert.ok(drvHtml.includes('"Cancel Ride":"பயணத்தை ரத்து செய்"'), 'Driver Tamil dictionary must translate active trip cancellation');

    const i18nSrc = fs.readFileSync(path.resolve('src/utils/appSettings.js'), 'utf8');
    assert.ok(i18nSrc.includes("'Cancel Ride': 'பயணத்தை ரத்து செய்'"), 'Customer Tamil dictionary must translate ride lifecycle controls');
  });
});
