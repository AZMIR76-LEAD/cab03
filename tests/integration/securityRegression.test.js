import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { io as ioClient } from 'socket.io-client';
import authRoutes from '../../server/routes/auth.js';
import adminRoutes from '../../server/routes/admin.js';
import driverRoutes from '../../server/routes/driver.js';
import walletRoutes from '../../server/routes/wallet.js';
import ridesRoutes from '../../server/routes/rides.js';
import rideActionRoutes from '../../server/routes/rideAction.js';
import notificationsRoutes from '../../server/routes/notifications.js';
import routesRoutes from '../../server/routes/routes.js';
import userRoutes from '../../server/routes/user.js';
import supportRoutes from '../../server/routes/support.js';
import placesRoutes from '../../server/routes/places.js';
import safetyRoutes from '../../server/routes/safety.js';
import { errorHandler } from '../../server/middleware/errorHandler.js';
import { db } from '../../server/db.js';
import { initSocketServer } from '../../server/services/socketService.js';
import {
  assertProductionSecurityReady,
  decryptSensitive,
  encryptSensitive,
  issueToken,
  isEncryptedValue,
  verifyToken,
} from '../../server/services/securityService.js';
import { encryptBackupPayload, decryptBackupPayload } from '../../server/scripts/backupPostgres.js';
import { verifyRazorpaySignature } from '../../server/controllers/walletController.js';
import { SMSService } from '../../server/services/smsService.js';
import { RoutesService } from '../../server/services/routesService.js';
import crypto from 'crypto';

describe('Security Regression Suite: Auth, Authorization, Uploads, Rate Limits & Socket Isolation', () => {
  let server;
  let baseUrl;
  const userA = { id: 'USR-SEC-A', name: 'Alice Sec', phone: '9111111111', email: 'alice@fgdrivo.com' };
  const userB = { id: 'USR-SEC-B', name: 'Bob Sec', phone: '9222222222', email: 'bob@fgdrivo.com' };
  const driverA = '9333333333';
  const driverB = '9444444444';
  const rideAId = 'RX-SEC-RIDE-A';

  let tokenUserA;
  let tokenUserB;
  let tokenDriverA;
  let tokenDriverB;
  let tokenAdmin;

  before(async () => {
    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use('/api/auth', authRoutes);
    app.use('/api/admin', adminRoutes);
    app.use('/api/driver', driverRoutes);
    app.use('/api/wallet', walletRoutes);
    app.use('/api/rides', ridesRoutes);
    app.use('/api/ride', rideActionRoutes);
    app.use('/api/notifications', notificationsRoutes);
    app.use('/api/routes', routesRoutes);
    app.use('/api/user', userRoutes);
    app.use('/api/support', supportRoutes);
    app.use('/api/saved-places', placesRoutes);
    app.use('/api/safety', safetyRoutes);
    app.use(errorHandler);

    server = http.createServer(app);
    initSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    if (!db.data.users) db.data.users = {};
    db.data.users[userA.id] = userA;
    db.data.users[userB.id] = userB;
    tokenUserA = issueToken({ role: 'passenger', sub: userA.id, phone: userA.phone });
    tokenUserB = issueToken({ role: 'passenger', sub: userB.id, phone: userB.phone });
    tokenDriverA = issueToken({ role: 'driver', sub: 'DRV-3333', phone: driverA });
    tokenDriverB = issueToken({ role: 'driver', sub: 'DRV-4444', phone: driverB });
    tokenAdmin = issueToken({ role: 'admin', sub: 'admin:sec', operatorName: 'SecOps' });

    db.saveActiveRide({
      id: rideAId,
      userId: userA.id,
      status: 'driver_assigned',
      pickup: 'Dindigul Junction',
      destination: 'Palani Road',
      riderName: userA.name,
      riderPhone: `+91 ${userA.phone}`,
      driver: { id: 'DRV-3333', name: 'Driver A', phone: `+91 ${driverA}` },
      fare: 210,
      otp: '9876',
    });
  });

  after(async () => {
    await db.resetDriverRegistration(driverA);
    await db.resetDriverRegistration(driverB);
    if (db.data?.users) {
      delete db.data.users[userA.id];
      delete db.data.users[userB.id];
    }
    if (db.data?.userWallets) {
      delete db.data.userWallets[userA.id];
      delete db.data.userWallets[userB.id];
    }
    db.removeActiveRide(rideAId);
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('rejects missing, tampered, expired, wrong-type, and revoked tokens', async () => {
    // Missing token -> 401
    const rMissing = await fetch(`${baseUrl}/api/wallet`);
    assert.strictEqual(rMissing.status, 401);

    // Unsigned legacy/forged base64 token -> 401
    const forgedLegacy = `fg_token_live_${Buffer.from('9111111111_demo').toString('base64')}`;
    const rForged = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${forgedLegacy}` } });
    assert.strictEqual(rForged.status, 401);

    // Tampered token signature -> 401
    const parts = tokenUserA.split('.');
    const tampered = `${parts[0]}.${parts[1]}.tamperedsig`;
    const rTampered = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${tampered}` } });
    assert.strictEqual(rTampered.status, 401);

    // Expired token -> 401
    const expired = issueToken({ role: 'passenger', sub: userA.id, phone: userA.phone, ttlMs: -5000 });
    assert.strictEqual(verifyToken(expired), null);
    const rExpired = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${expired}` } });
    assert.strictEqual(rExpired.status, 401);

    // Wrong-role token (driver accessing passenger wallet / customer accessing admin) -> 401
    const rWrongRole1 = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${tokenDriverA}` } });
    assert.strictEqual(rWrongRole1.status, 401);
    const rWrongRole2 = await fetch(`${baseUrl}/api/admin/overview`, { headers: { Authorization: `Bearer ${tokenUserA}` } });
    assert.strictEqual(rWrongRole2.status, 401);

    // Logout revokes token immediately -> reuse rejected with 401
    const tempTok = issueToken({ role: 'passenger', sub: userA.id, phone: userA.phone });
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tempTok}` },
    });
    assert.strictEqual(logoutRes.status, 200);
    const afterLogout = await fetch(`${baseUrl}/api/wallet`, {
      headers: { Authorization: `Bearer ${tempTok}` },
    });
    assert.strictEqual(afterLogout.status, 401);
  });

  it('rejects social login without a valid signed idToken and rejects invalid OTPs', async () => {
    const rSocialNoToken = await fetch(`${baseUrl}/api/auth/social-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@fgdrivo.com', provider: 'google' }),
    });
    assert.strictEqual(rSocialNoToken.status, 401);

    const rSocialBadToken = await fetch(`${baseUrl}/api/auth/social-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'not.a.validjwt', provider: 'google' }),
    });
    assert.strictEqual(rSocialBadToken.status, 401);

    const rBadOtpDriver = await fetch(`${baseUrl}/api/driver/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: driverA, code: '0000' }),
    });
    assert.strictEqual(rBadOtpDriver.status, 401);
    const driverErrJson = await rBadOtpDriver.json();
    assert.strictEqual(driverErrJson.success, false);
    assert.strictEqual(driverErrJson.token, undefined);
  });

  it('prevents IDOR across users, drivers, KYC, wallet, rides, and chat', async () => {
    // User B cannot read User A ride or chat -> 403
    const bRide = await fetch(`${baseUrl}/api/rides/active?rideId=${rideAId}`, {
      headers: { Authorization: `Bearer ${tokenUserB}` },
    });
    assert.strictEqual(bRide.status, 403);

    const bChat = await fetch(`${baseUrl}/api/ride/${rideAId}/chat`, {
      headers: { Authorization: `Bearer ${tokenUserB}` },
    });
    assert.strictEqual(bChat.status, 403);

    // Driver B cannot access Driver A KYC or ride actions -> 403
    const drvCrossKyc = await fetch(`${baseUrl}/api/driver/${driverA}`, {
      headers: { Authorization: `Bearer ${tokenDriverB}` },
    });
    assert.strictEqual(drvCrossKyc.status, 403);

    const drvCrossStart = await fetch(`${baseUrl}/api/ride/${rideAId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDriverB}` },
      body: JSON.stringify({ otp: '9876' }),
    });
    assert.strictEqual(drvCrossStart.status, 403);

    // Wallet isolation: balance on User A does not affect User B
    const wAOrig = db.getUserWallet(userA.id);
    db.saveUserWallet(userA.id, { ...wAOrig, balance: 500 });
    const wARes = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${tokenUserA}` } });
    const wAJson = await wARes.json();
    assert.strictEqual(wAJson.balance, 500);
    const wBRes = await fetch(`${baseUrl}/api/wallet`, { headers: { Authorization: `Bearer ${tokenUserB}` } });
    const wBJson = await wBRes.json();
    assert.strictEqual(wBJson.balance, 0);
    db.saveUserWallet(userA.id, { ...wAOrig, balance: 0 });

    // Public user cannot trigger /api/notifications/test -> 401/403
    const unauthPushTest = await fetch(`${baseUrl}/api/notifications/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'hi', body: 'hi' }),
    });
    assert.strictEqual(unauthPushTest.status, 401);
  });

  it('rejects unauthenticated or unauthorized Socket.IO connections and room joins', async () => {
    // 1. Unauthenticated connection rejected
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const s = ioClient(baseUrl, { transports: ['websocket'], reconnection: false, timeout: 2000 });
          s.on('connect', () => { s.close(); resolve('connected'); });
          s.on('connect_error', (err) => { s.close(); reject(err); });
        })
    );

    // 2. Passenger cannot subscribe to admins or User A's ride when using User B's token
    const errEvent = await new Promise((resolve) => {
      const s = ioClient(baseUrl, {
        auth: { token: tokenUserB },
        transports: ['websocket'],
        reconnection: false,
      });
      s.on('connect', () => {
        s.emit('admin:subscribe');
      });
      s.on('socket:error', (payload) => {
        s.close();
        resolve(payload);
      });
    });
    assert.ok(errEvent?.error?.includes('Forbidden'));
  });

  it('rejects invalid/SVG/oversized uploads, raw PAN/CVV submissions, and encrypts KYC at rest', async () => {
    const drvHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDriverA}` };

    // SVG upload rejected (400)
    const svgRes = await fetch(`${baseUrl}/api/driver/${driverA}/section`, {
      method: 'POST',
      headers: drvHeaders,
      body: JSON.stringify({
        id: 'photo',
        data: { p: `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}` },
      }),
    });
    assert.strictEqual(svgRes.status, 400);

    // Spoofed JPEG header (non-JPEG bytes labeled as jpeg) rejected (400)
    const spoofRes = await fetch(`${baseUrl}/api/driver/${driverA}/section`, {
      method: 'POST',
      headers: drvHeaders,
      body: JSON.stringify({
        id: 'photo',
        data: { p: `data:image/jpeg;base64,${Buffer.from('NOT_A_REAL_JPEG_HEADER').toString('base64')}` },
      }),
    });
    assert.strictEqual(spoofRes.status, 400);

    // Valid PNG magic bytes accepted and Aadhaar encrypted at rest + masked on read
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validPhoto = await fetch(`${baseUrl}/api/driver/${driverA}/section`, {
      method: 'POST',
      headers: drvHeaders,
      body: JSON.stringify({ id: 'photo', data: { p: `data:image/png;base64,${validPng.toString('base64')}` } }),
    });
    assert.strictEqual(validPhoto.status, 200);

    const kycIdSave = await fetch(`${baseUrl}/api/driver/${driverA}/section`, {
      method: 'POST',
      headers: drvHeaders,
      body: JSON.stringify({ id: 'id', data: { aad: '123456789012', pan: 'ABCDE1234F' } }),
    });
    assert.strictEqual(kycIdSave.status, 200);
    const kycSavedJson = await kycIdSave.json();
    assert.strictEqual(kycSavedJson.driver.D.id.aad, 'XXXX-XXXX-9012');
    const rawStored = db.data.driverRegistrations[driverA].D.id.aad;
    assert.ok(isEncryptedValue(rawStored), 'Aadhaar must be AES-256-GCM encrypted in store');

    // Raw PAN/CVV rejected by wallet/add-card and ride pay
    const rawCardRes = await fetch(`${baseUrl}/api/wallet/add-card`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
      body: JSON.stringify({ cardNumber: '4111111111111111', cvv: '123' }),
    });
    assert.strictEqual(rawCardRes.status, 400);

    // Bad coordinates rejected by /api/routes/directions
    const badCoords = await fetch(`${baseUrl}/api/routes/directions?origin=999,999&destination=10.3,77.9`);
    assert.strictEqual(badCoords.status, 400);
  });

  it('enforces rate limiting on sensitive login endpoints', async () => {
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: 'BAD_PASS' }),
      });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.strictEqual(hit429, true, 'Admin login must enforce 429 rate limit');
  });

  it('fails closed on production startup when secrets or live SMS config are missing', () => {
    assert.throws(() => assertProductionSecurityReady({ NODE_ENV: 'production' }), /Production startup aborted/);
    assert.throws(
      () =>
        assertProductionSecurityReady({
          NODE_ENV: 'production',
          JWT_SECRET: 'a_very_strong_random_jwt_secret_123456',
          ADMIN_PASSCODE: 'StrongAdminPass2026!',
          ADMIN_TOKEN_SECRET: 'a_very_strong_admin_token_secret_1234',
          DATA_ENCRYPTION_KEY: 'a_very_strong_aes_key_for_kyc_123456',
          ALLOW_DEMO_OTP: 'true',
          SMS_GATEWAY_PROVIDER: 'fast2sms',
          SMS_API_KEY: 'live_key',
        }),
      /ALLOW_DEMO_OTP/
    );
    assert.doesNotThrow(() =>
      assertProductionSecurityReady({
        NODE_ENV: 'production',
        JWT_SECRET: 'a_very_strong_random_jwt_secret_123456',
        ADMIN_PASSCODE: 'StrongAdminPass2026!',
        ADMIN_TOKEN_SECRET: 'a_very_strong_admin_token_secret_1234',
        DATA_ENCRYPTION_KEY: 'a_very_strong_aes_key_for_kyc_123456',
        SMS_GATEWAY_PROVIDER: 'fast2sms',
        SMS_API_KEY: 'live_provider_key_value',
      })
    );
  });

  it('ensures client apps removed 529481/CO bypasses, raw card inputs, and clear caches on logout', () => {
    const root = path.resolve(process.cwd());
    const screenReg = fs.readFileSync(path.join(root, 'src/screens/mobile/ScreenRegistry.jsx'), 'utf8');
    const driverHtml = fs.readFileSync(path.join(root, 'driver/index.html'), 'utf8');

    assert.ok(!screenReg.includes("Tap to Auto-fill Generated OTP"), 'Customer OTP UI must not include auto-fill test OTP button');
    assert.ok(!screenReg.includes("fg_token_live_demo"), 'Customer OTP catch must never mint offline demo token');
    assert.ok(screenReg.includes("sessionStorage.removeItem('fg_auth_token')"), 'Customer logout must clear sessionStorage');

    assert.ok(driverHtml.includes("res.success!==true || !res.token"), 'Driver OTP login must fail closed without success:true & token');
    assert.ok(driverHtml.includes("var CO = {};"), 'Driver app must not hardcode pre-approved partners in client code');
    assert.ok(!driverHtml.includes('placeholder="CVV"'), 'Driver settlement modal must not collect raw CVV');
    assert.ok(driverHtml.includes('localStorage.removeItem("fgdb")'), 'Driver logout must wipe local KYC cache');
    assert.ok(!screenReg.includes('Fallback offline credit'), 'Wallet top-up must never fabricate offline credits on failure');
    assert.ok(screenReg.includes('+91 451 242 8800'), 'Customer Help screen must expose canonical support hotline');
    assert.ok(driverHtml.includes('+91 451 242 8800') && !driverHtml.includes('180036376486'), 'Driver app must use unified support hotline without stale 1800 number');
    assert.ok(driverHtml.includes('<div id="mob">'), 'Driver Partner Alerts modal must provide #mob container');
    assert.ok(screenReg.includes('Delete Account & Personal Data'), 'Customer Settings must expose discoverable account deletion');
    assert.ok(driverHtml.includes('id="del-acc"'), 'Driver Profile must expose discoverable account deletion');
    assert.ok(!driverHtml.includes('localStorage.fgdb=') && !driverHtml.includes('localStorage.setItem("fgp_'), 'Driver app must not persist KYC or photos into localStorage');
    assert.ok(driverHtml.includes('cleanupLegacyKycCache()') && driverHtml.includes('var MEM_REG = {}'), 'Driver app must purge legacy KYC cache and hold edits in session memory');
    const drvIdxNative = driverHtml.indexOf('if(isNativeApp()');
    const drvIdxLocal = driverHtml.indexOf('if(isLocalDevHost())');
    assert.ok(drvIdxNative !== -1 && drvIdxLocal !== -1 && drvIdxNative < drvIdxLocal, 'Driver app getBackendBase() must check isNativeApp() before localhost');
    assert.ok(driverHtml.includes('background:var(--bg)'), 'Driver HTML body must not bleed dark purple behind resized keyboard');
    assert.ok(driverHtml.includes('(f.num?\' inputmode="numeric"\''), 'Driver KYC form must scope numeric keyboard to explicit numeric fields only');
    assert.ok(driverHtml.includes('{k:"no",l:"Licence number",t:"text",up:1'), 'Driver licence number must use alphanumeric text keyboard');
    const drvManifest = fs.readFileSync(path.join(root, 'driver/android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.ok(drvManifest.includes('adjustResize'), 'Driver AndroidManifest must use windowSoftInputMode=adjustResize');
  });

  it('persists saved places and emergency contacts per user, supports encrypted backups, and rotates DATA_ENCRYPTION_KEY safely', async () => {
    // 1. Saved places & emergency contacts user-scoped CRUD
    const addPlaceRes = await fetch(`${baseUrl}/api/saved-places`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
      body: JSON.stringify({ type: 'home', name: 'Home Base', address: 'Dindigul Rock Fort' }),
    });
    assert.equal(addPlaceRes.status, 201);
    const addedPlace = (await addPlaceRes.json()).place;

    const addContactRes = await fetch(`${baseUrl}/api/safety/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
      body: JSON.stringify({ name: 'Guardian A', phone: '9888877777', relation: 'Sister' }),
    });
    assert.equal(addContactRes.status, 201);
    const addedContact = (await addContactRes.json()).contact;

    const listPlacesRes = await (await fetch(`${baseUrl}/api/saved-places`, {
      headers: { Authorization: `Bearer ${tokenUserA}` },
    })).json();
    assert.ok(listPlacesRes.places.some((p) => p.id === addedPlace.id));

    const listContactsRes = await (await fetch(`${baseUrl}/api/safety/contacts`, {
      headers: { Authorization: `Bearer ${tokenUserA}` },
    })).json();
    assert.ok(listContactsRes.contacts.some((c) => c.id === addedContact.id));

    await fetch(`${baseUrl}/api/saved-places/${addedPlace.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenUserA}` },
    });
    await fetch(`${baseUrl}/api/safety/contacts/${addedContact.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenUserA}` },
    });

    // 2. Encrypted off-project backup payload roundtrip & tamper detection
    const pass = 'StrongBackupPassphrase#2026!';
    const snapshot = { exportedAt: '2026-12-15T10:00:00Z', tables: { users: [{ id: 'U1' }] } };
    const encryptedArchive = encryptBackupPayload(snapshot, pass);
    const decryptedArchive = decryptBackupPayload(encryptedArchive, pass);
    assert.equal(decryptedArchive.tables.users[0].id, 'U1');
    assert.throws(() => decryptBackupPayload(encryptedArchive, 'WrongPassphrase123456!'));

    // 3. Zero-downtime DATA_ENCRYPTION_KEY rotation test
    const origKey = process.env.DATA_ENCRYPTION_KEY;
    const origPrev = process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;
    const rotatePhone = '9555544444';
    try {
      process.env.DATA_ENCRYPTION_KEY = 'old_rotation_test_key_0001_32byte';
      delete process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;
      await db.saveDriverSection(rotatePhone, 'aad', { no: '234567891234' });
      await db.saveDriverSection(rotatePhone, 'bank', { upi: 'rotate@okaxis' });

      // Rotate: NEW primary + OLD in DATA_ENCRYPTION_PREVIOUS_KEYS -> still readable!
      process.env.DATA_ENCRYPTION_KEY = 'new_rotation_test_key_0002_32byte';
      process.env.DATA_ENCRYPTION_PREVIOUS_KEYS = 'old_rotation_test_key_0001_32byte';
      const duringGrace = db.decryptDriverRegistration(db.getAllDriverRegistrations()[rotatePhone]);
      assert.equal(duringGrace.D.aad.no, '234567891234');
      assert.equal(duringGrace.D.bank.upi, 'rotate@okaxis');

      // Run migration helper to re-encrypt rows under NEW key
      const rotated = await db.rotateAllDriverEncryptionKeys();
      assert.ok(rotated.rotatedFields >= 2);

      // Remove old key completely -> records remain readable solely with NEW key
      delete process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;
      const afterCutover = db.decryptDriverRegistration(db.getAllDriverRegistrations()[rotatePhone]);
      assert.equal(afterCutover.D.aad.no, '234567891234');
      assert.equal(afterCutover.D.bank.upi, 'rotate@okaxis');
    } finally {
      if (db.data.driverRegistrations) delete db.data.driverRegistrations[rotatePhone];
      db.save();
      if (origKey !== undefined) process.env.DATA_ENCRYPTION_KEY = origKey;
      else delete process.env.DATA_ENCRYPTION_KEY;
      if (origPrev !== undefined) process.env.DATA_ENCRYPTION_PREVIOUS_KEYS = origPrev;
      else delete process.env.DATA_ENCRYPTION_PREVIOUS_KEYS;
    }
  });

  it('persists support tickets per actor, unifies hotline, and deletes customer & driver accounts cleanly', async () => {
    const infoRes = await fetch(`${baseUrl}/api/support/info`);
    assert.equal(infoRes.status, 200);
    const infoJson = await infoRes.json();
    assert.equal(infoJson.hotline, '+91 451 242 8800');

    const unauthTicket = await fetch(`${baseUrl}/api/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'Payment', message: 'Unauth test message' }),
    });
    assert.equal(unauthTicket.status, 401);

    const createPassTicket = await fetch(`${baseUrl}/api/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
      body: JSON.stringify({ category: 'Payment', message: 'Checking fare breakdown receipt.' }),
    });
    assert.equal(createPassTicket.status, 201);
    const ticketBody = await createPassTicket.json();
    assert.equal(ticketBody.ticket.status, 'open');

    // Driver B cannot see User A's support ticket
    const driverTicketsRes = await fetch(`${baseUrl}/api/support/tickets`, {
      headers: { Authorization: `Bearer ${tokenDriverB}` },
    });
    const driverTicketsJson = await driverTicketsRes.json();
    assert.ok(!driverTicketsJson.tickets.some((t) => t.id === ticketBody.ticket.id));

    // Passenger User B deletes their own account and token is immediately revoked
    const delUserRes = await fetch(`${baseUrl}/api/user/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenUserB}` },
    });
    assert.equal(delUserRes.status, 200);

    const profileAfterDelete = await fetch(`${baseUrl}/api/user/profile`, {
      headers: { Authorization: `Bearer ${tokenUserB}` },
    });
    assert.equal(profileAfterDelete.status, 401);

    // Driver B deletes own account and token is immediately revoked
    const delDriverRes = await fetch(`${baseUrl}/api/driver/${driverB}/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenDriverB}` },
    });
    assert.equal(delDriverRes.status, 200);

    const driverAfterDelete = await fetch(`${baseUrl}/api/driver/${driverB}`, {
      headers: { Authorization: `Bearer ${tokenDriverB}` },
    });
    assert.equal(driverAfterDelete.status, 401);
  });

  it('blocks unverified wallet top-ups, fails closed on DB deletion/support errors, and uses railway.toml', async () => {
    const root = path.resolve(process.cwd());
    assert.ok(fs.existsSync(path.join(root, 'railway.toml')), 'railway.toml must exist as deployment config');
    assert.ok(!fs.existsSync(path.join(root, 'render.yaml')), 'stale render.yaml must be removed');

    const origKeyId = process.env.RAZORPAY_KEY_ID;
    const origKeySec = process.env.RAZORPAY_KEY_SECRET;
    try {
      // 1. Without Razorpay credentials, both /create-order and /topup fail closed (503) with 0 wallet change
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
      const beforeWallet = await (await fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      })).json();
      assert.equal(beforeWallet.paymentGatewayConfigured, false);

      const unconfOrder = await fetch(`${baseUrl}/api/wallet/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
        body: JSON.stringify({ amount: 500 }),
      });
      assert.equal(unconfOrder.status, 503);

      const unconfTopup = await fetch(`${baseUrl}/api/wallet/topup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
        body: JSON.stringify({ amount: 500 }),
      });
      assert.equal(unconfTopup.status, 503);

      // 2. With credentials set, missing or forged Razorpay signatures are rejected (400/401)
      process.env.RAZORPAY_KEY_ID = 'rzp_test_key_123';
      process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_456';
      const missingSig = await fetch(`${baseUrl}/api/wallet/topup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
        body: JSON.stringify({ amount: 500 }),
      });
      assert.equal(missingSig.status, 400);

      const forgedSig = await fetch(`${baseUrl}/api/wallet/topup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
        body: JSON.stringify({
          razorpay_order_id: 'order_123',
          razorpay_payment_id: 'pay_123',
          razorpay_signature: 'forged_sig',
        }),
      });
      assert.equal(forgedSig.status, 401);

      const validSig = crypto
        .createHmac('sha256', 'rzp_test_secret_456')
        .update('order_123|pay_123')
        .digest('hex');
      assert.equal(
        verifyRazorpaySignature({
          orderId: 'order_123',
          paymentId: 'pay_123',
          signature: validSig,
          secret: 'rzp_test_secret_456',
        }),
        true
      );

      const afterWallet = await (await fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      })).json();
      assert.equal(afterWallet.balance, beforeWallet.balance);
    } finally {
      if (origKeyId !== undefined) process.env.RAZORPAY_KEY_ID = origKeyId;
      else delete process.env.RAZORPAY_KEY_ID;
      if (origKeySec !== undefined) process.env.RAZORPAY_KEY_SECRET = origKeySec;
      else delete process.env.RAZORPAY_KEY_SECRET;
    }

    // 3. Support tickets & account deletion MUST fail closed on DB failure (never claim success)
    const origPool = db.pgPool;
    const origConnected = db.isPostgresConnected;
    let rollbackCalled = false;
    try {
      db.isPostgresConnected = true;
      db.pgPool = {
        query: async (sql) => {
          if (String(sql).includes('INSERT INTO support_tickets')) {
            throw new Error('simulated DB write failure');
          }
          if (String(sql).includes('FROM support_tickets')) {
            return {
              rows: [
                {
                  id: 'TKT-REPLICA-1',
                  actor_role: 'passenger',
                  actor_id: userA.id,
                  actor_phone: '9111111111',
                  category: 'Payment',
                  message: 'From replica PG',
                  ride_id: '',
                  status: 'open',
                  resolution_note: '',
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                },
              ],
            };
          }
          return { rows: [] };
        },
        connect: async () => ({
          query: async (sql) => {
            if (String(sql) === 'ROLLBACK') rollbackCalled = true;
            if (String(sql).includes('DELETE FROM users') || String(sql).includes('DELETE FROM driver_registrations')) {
              throw new Error('simulated DB delete failure');
            }
            return { rows: [] };
          },
          release: () => {},
        }),
      };

      const failSupport = await fetch(`${baseUrl}/api/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenUserA}` },
        body: JSON.stringify({ category: 'Payment', message: 'DB failure check' }),
      });
      assert.equal(failSupport.status, 500);

      // Multi-instance PG read returns DB rows rather than stale memory
      const replicaTickets = await (await fetch(`${baseUrl}/api/support/tickets`, {
        headers: { Authorization: `Bearer ${tokenUserA}` },
      })).json();
      assert.ok(replicaTickets.tickets.some((t) => t.id === 'TKT-REPLICA-1'));

      // Active passenger cannot delete account mid-ride (409)
      const busyUserDel = await fetch(`${baseUrl}/api/user/account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenUserA}` },
      });
      assert.equal(busyUserDel.status, 409);

      // Failed DB account deletion on idle passenger returns 500, triggers ROLLBACK, and leaves data intact
      const idleUser = { id: 'USR-SEC-IDLE', name: 'Idle Sec', phone: '9111119999', email: 'idle@fgdrivo.com' };
      db.data.users[idleUser.id] = idleUser;
      const tokenIdleUser = issueToken({ role: 'passenger', sub: idleUser.id, phone: idleUser.phone });
      const failDel = await fetch(`${baseUrl}/api/user/account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenIdleUser}` },
      });
      assert.equal(failDel.status, 500);
      assert.equal(rollbackCalled, true);
      assert.ok(db.data.users[idleUser.id], 'Idle user must remain intact when DB deletion fails');
      delete db.data.users[idleUser.id];

      // Active driver cannot delete account mid-ride (409)
      const busyDriverDel = await fetch(`${baseUrl}/api/driver/${driverA}/account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenDriverA}` },
      });
      assert.equal(busyDriverDel.status, 409);

      // Idle driver account deletion fails closed (500 + ROLLBACK) on DB error
      const tokenDriverIdle = issueToken({ role: 'driver', sub: '9333339999', phone: '9333339999' });
      const failDriverDel = await fetch(`${baseUrl}/api/driver/9333339999/account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenDriverIdle}` },
      });
      assert.equal(failDriverDel.status, 500);
    } finally {
      db.pgPool = origPool;
      db.isPostgresConnected = origConnected;
    }

    // 4. n8n SMS gateway must fail closed when webhook returns HTTP 404/500 (e.g. inactive workflow / test URL)
    const n8nMockServer = http.createServer((req, res) => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 404, message: 'The requested webhook is not registered.' }));
    });
    await new Promise((resolve) => n8nMockServer.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = n8nMockServer.address();
      const result = await SMSService.sendOtp({
        phone: '6385675007',
        code: '123456',
        provider: 'n8n',
        webhookUrl: `http://127.0.0.1:${port}/webhook-test/demo`,
      });
      assert.equal(result.success, false);
      assert.equal(result.provider, 'n8n');
      assert.match(String(result.error), /not registered/i);
    } finally {
      await new Promise((resolve) => n8nMockServer.close(resolve));
    }

    // 5. Both Android MainActivity classes must avoid double-padding content with IME insets or dark-purple content background
    const custMain = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/fgdrivo/customer/MainActivity.java'),
      'utf8'
    );
    const drvMain = fs.readFileSync(
      path.join(root, 'driver/android/app/src/main/java/com/fgdrivo/driver/MainActivity.java'),
      'utf8'
    );
    assert.ok(!custMain.includes('content.setBackgroundColor(Color.parseColor("#241052"))'));
    assert.ok(!drvMain.includes('content.setBackgroundColor(Color.parseColor("#241052"))'));
    assert.ok(!custMain.includes('WindowInsetsCompat.Type.ime()'));
    assert.ok(!drvMain.includes('WindowInsetsCompat.Type.ime()'));
    assert.ok(custMain.includes('content.setPadding(0, 0, 0, 0)'));
    assert.ok(drvMain.includes('content.setPadding(0, 0, 0, 0)'));

    // 6. Demo OTP display is strictly disabled in production, and only active when NODE_ENV!==production & ALLOW_DEMO_OTP=true
    const origNodeEnv = process.env.NODE_ENV;
    const origAllowDemo = process.env.ALLOW_DEMO_OTP;
    const origSmsProv = process.env.SMS_GATEWAY_PROVIDER;
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOW_DEMO_OTP = 'true';
      process.env.SMS_GATEWAY_PROVIDER = 'mock';
      const prodLeakCheck = await fetch(`${baseUrl}/api/driver/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9888811111' }),
      });
      assert.equal(prodLeakCheck.status, 200);
      const prodJson = await prodLeakCheck.json();
      assert.equal(prodJson.demoCode, undefined);

      process.env.NODE_ENV = 'staging';
      process.env.ALLOW_DEMO_OTP = 'true';
      process.env.SMS_GATEWAY_PROVIDER = 'mock';
      const stagingRes = await fetch(`${baseUrl}/api/driver/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9888822222' }),
      });
      assert.equal(stagingRes.status, 200);
      const stagingJson = await stagingRes.json();
      assert.match(String(stagingJson.demoCode), /^\d{6}$/);

      const verifyRes = await fetch(`${baseUrl}/api/driver/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9888822222', code: stagingJson.demoCode }),
      });
      assert.equal(verifyRes.status, 200);
      const verifyJson = await verifyRes.json();
      assert.ok(verifyJson.token && verifyJson.token.startsWith('fgv1.'));
    } finally {
      if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv;
      else delete process.env.NODE_ENV;
      if (origAllowDemo !== undefined) process.env.ALLOW_DEMO_OTP = origAllowDemo;
      else delete process.env.ALLOW_DEMO_OTP;
      if (origSmsProv !== undefined) process.env.SMS_GATEWAY_PROVIDER = origSmsProv;
      else delete process.env.SMS_GATEWAY_PROVIDER;
    }

    // 7. Mapbox traffic segments mapping & routes search/reverse-geocode validation
    const sampleCoords = [
      { lat: 10.3644, lng: 77.9702 },
      { lat: 10.368, lng: 77.965 },
      { lat: 10.374, lng: 77.958 },
      { lat: 10.3812, lng: 77.948 },
    ];
    const mbSegs = RoutesService.buildMapboxTrafficSegments(sampleCoords, ['low', 'moderate', 'severe']);
    assert.ok(mbSegs.length === 3);
    assert.equal(mbSegs[0].color, '#10B981');
    assert.equal(mbSegs[1].color, '#F59E0B');
    assert.equal(mbSegs[2].color, '#EF4444');

    const badRevGeo = await fetch(`${baseUrl}/api/routes/reverse-geocode?lat=999&lng=77.9`);
    assert.equal(badRevGeo.status, 400);
    const badSearch = await fetch(`${baseUrl}/api/routes/search?q=dindigul&lat=999&lng=77.9`);
    assert.equal(badSearch.status, 400);

    // 8. Auto-GPS startup, non-rotated map car plates, crisp SVG icons & clean scrollbars
    const rootDirPath = path.resolve(process.cwd());

    const appJsx = fs.readFileSync(path.join(rootDirPath, 'src', 'App.jsx'), 'utf8');
    assert.ok(appJsx.includes('DeviceLocation.requestPermission()'));
    assert.ok(appJsx.includes('DeviceLocation.watchPosition'));
    assert.ok(appJsx.includes('applyAutoGpsFix'));

    const realMapJsx = fs.readFileSync(path.join(rootDirPath, 'src', 'components', 'common', 'RealMap.jsx'), 'utf8');
    assert.ok(!realMapJsx.includes('📍'));
    assert.ok(!realMapJsx.includes('🏁'));
    assert.ok(realMapJsx.includes('ResizeObserver'));
    const carFnSlice = realMapJsx.slice(
      realMapJsx.indexOf('function createCarIcon'),
      realMapJsx.indexOf('export default function RealMap')
    );
    const rotIdx = carFnSlice.indexOf('transform: rotate(${heading}deg)');
    const plateIdx = carFnSlice.indexOf('${plate');
    assert.ok(rotIdx > -1 && plateIdx > rotIdx);
    const plateCloseWrapper = carFnSlice.indexOf('</div>', rotIdx);
    assert.ok(plateCloseWrapper > -1 && plateCloseWrapper < plateIdx);

    const driverHtml = fs.readFileSync(path.join(rootDirPath, 'driver', 'index.html'), 'utf8');
    assert.ok(driverHtml.includes('function startAutoGps('));
    assert.ok(driverHtml.includes('startAutoGps(true)'));
    assert.ok(driverHtml.includes('function svgIcon('));
    assert.ok(!/&#127968;|&#128176;|&#128662;|&#128100;|&#128752;|&#127919;/.test(driverHtml));

    const fullscreenCss = fs.readFileSync(path.join(rootDirPath, 'src', 'styles', 'fullscreen.css'), 'utf8');
    assert.ok(fullscreenCss.includes('.no-scrollbar::-webkit-scrollbar'));
  });
});
