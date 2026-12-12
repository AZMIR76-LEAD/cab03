import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import express from 'express';
import adminRoutes from '../../server/routes/admin.js';
import driverRoutes from '../../server/routes/driver.js';
import notificationsRoutes from '../../server/routes/notifications.js';
import rideActionRoutes from '../../server/routes/rideAction.js';
import { db } from '../../server/db.js';
import { initSocketServer } from '../../server/services/socketService.js';

describe('Integration Tests: Fleet Admin KYC, Push Registration & Two-Way Ride Chat', () => {
  let server;
  let baseUrl;
  const testPhone = '9000112233';
  const testRideId = 'RX-CHAT-TEST-101';
  const testToken = 'fcm_test_token_9000112233';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
    app.use('/api/driver', driverRoutes);
    app.use('/api/notifications', notificationsRoutes);
    app.use('/api/ride', rideActionRoutes);

    server = http.createServer(app);
    initSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await db.resetDriverRegistration(testPhone);
    await db.removeDeviceToken(testToken);
    if (db.data?.rideMessages) delete db.data.rideMessages[testRideId];
    db.removeActiveRide(testRideId);
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('rejects unauthenticated /api/admin/overview and allows valid passcode login', async () => {
    const unauth = await fetch(`${baseUrl}/api/admin/overview`);
    assert.strictEqual(unauth.status, 401);

    const badLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'WRONG_PASS' }),
    });
    assert.strictEqual(badLogin.status, 401);

    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatorName: 'Test Supervisor', passcode: process.env.ADMIN_PASSCODE || 'DRIVO2026' }),
    });
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.ok(loginJson.token, 'Admin JWT/HMAC token must be issued');

    const ovRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    assert.strictEqual(ovRes.status, 200);
    const ov = await ovRes.json();
    assert.strictEqual(ov.success, true);
    assert.ok(typeof ov.kpis.totalDrivers === 'number');
  });

  it('persists driver KYC sections, enforces suspended block, and allows admin re-approval', async () => {
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: process.env.ADMIN_PASSCODE || 'DRIVO2026' }),
    });
    const { token } = await loginRes.json();
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    await fetch(`${baseUrl}/api/driver/${testPhone}/section`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'prof', data: { name: 'Karthik Test', dob: '1995-05-10' } }),
    });
    await fetch(`${baseUrl}/api/driver/${testPhone}/section`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'city', data: { c: 'Dindigul', vt: 'Sedan', vn: 'TN 57 TT 9999', vd: 'FG DRIVO fleet' } }),
    });

    // Admin suspends partner with note
    const suspendRes = await fetch(`${baseUrl}/api/admin/drivers/${testPhone}/decision`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ status: 'suspended', note: 'DL renewal check required' }),
    });
    assert.strictEqual(suspendRes.status, 200);

    // Suspended driver attempting to go online via location heartbeat must be blocked
    const blockedOnline = await fetch(`${baseUrl}/api/driver/${testPhone}/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 10.3673, lng: 77.9803, online: true }),
    });
    assert.strictEqual(blockedOnline.status, 403);
    const blockedJson = await blockedOnline.json();
    assert.strictEqual(blockedJson.kycBlocked, true);
    assert.strictEqual(blockedJson.isOnline, false);

    // Admin approves partner -> online succeeds
    const approveRes = await fetch(`${baseUrl}/api/admin/drivers/${testPhone}/decision`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ status: 'approved', note: 'Verified' }),
    });
    assert.strictEqual(approveRes.status, 200);

    const allowOnline = await fetch(`${baseUrl}/api/driver/${testPhone}/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 10.3673, lng: 77.9803, online: true }),
    });
    assert.strictEqual(allowOnline.status, 200);
    const allowJson = await allowOnline.json();
    assert.strictEqual(allowJson.isOnline, true);
  });

  it('registers push notification devices and supports two-way ride chat + SOS resolution', async () => {
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: process.env.ADMIN_PASSCODE || 'DRIVO2026' }),
    });
    const { token } = await loginRes.json();

    // 1. Register Push Device Token
    const regRes = await fetch(`${baseUrl}/api/notifications/register-device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'driver',
        phone: testPhone,
        token: testToken,
        platform: 'android_fcm',
        deviceName: 'Pixel Test',
      }),
    });
    assert.strictEqual(regRes.status, 200);
    const regJson = await regRes.json();
    assert.strictEqual(regJson.success, true);
    assert.ok(regJson.pushStatus.driverDevices >= 1);

    // 2. Two-way Passenger <-> Driver Chat
    db.saveActiveRide({
      id: testRideId,
      status: 'driver_assigned',
      pickup: 'Dindigul Junction',
      destination: 'Palani Road',
      riderName: 'Ashfar',
      riderPhone: '+91 98765 11223',
      driver: { id: 'DRV-2233', name: 'Karthik Test', phone: `+91 ${testPhone}` },
      fare: 190,
      otp: '1234',
    });

    const pMsg = await fetch(`${baseUrl}/api/ride/${testRideId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'passenger', senderName: 'Ashfar', text: 'Waiting at main entrance' }),
    });
    assert.strictEqual(pMsg.status, 201);

    const dMsg = await fetch(`${baseUrl}/api/ride/${testRideId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'driver', senderName: 'Karthik Test', text: 'Arriving in 1 min' }),
    });
    assert.strictEqual(dMsg.status, 201);

    const histRes = await fetch(`${baseUrl}/api/ride/${testRideId}/chat`);
    assert.strictEqual(histRes.status, 200);
    const histJson = await histRes.json();
    assert.strictEqual(histJson.messages.length, 2);
    assert.strictEqual(histJson.messages[0].sender, 'passenger');
    assert.strictEqual(histJson.messages[1].sender, 'driver');

    // 3. Driver 112 SOS -> Admin Resolve
    const sosRes = await fetch(`${baseUrl}/api/driver/${testPhone}/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 10.365, lng: 77.971, rideId: testRideId }),
    });
    assert.strictEqual(sosRes.status, 200);
    const sosJson = await sosRes.json();
    assert.ok(sosJson.alertId);

    const resolveRes = await fetch(`${baseUrl}/api/admin/sos/${sosJson.alertId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ note: 'Test SOS cleared' }),
    });
    assert.strictEqual(resolveRes.status, 200);
    const resolvedJson = await resolveRes.json();
    assert.strictEqual(resolvedJson.alert.status, 'resolved');
  });
});
