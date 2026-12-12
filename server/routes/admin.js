// FG DRIVO — Fleet Operations & Driver KYC Admin Gateway (/api/admin)
import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../db.js';
import { PushService } from '../services/pushService.js';
import { emitAdminEvent, getIO } from '../services/socketService.js';

const router = Router();
const FALLBACK_SECRET = crypto.randomBytes(24).toString('hex');

function getAdminSecret() {
  return process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_PASSCODE || FALLBACK_SECRET;
}

function getExpectedPasscode() {
  return process.env.ADMIN_PASSCODE || 'DRIVO2026';
}

function signAdminToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getAdminSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', getAdminSecret()).update(data).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const session = verifyAdminToken(token);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Valid Fleet Admin session token required.' });
  }
  req.adminSession = session;
  next();
}

const KYC_SECTION_IDS = ['photo', 'prof', 'id', 'dl', 'addr', 'city', 'bank'];

// 1. Admin Auth Config / Login
router.get('/auth-meta', (req, res) => {
  const isCustomConfigured = Boolean(process.env.ADMIN_PASSCODE);
  res.json({
    success: true,
    customPasscodeConfigured: isCustomConfigured,
    defaultPasscodeHint: isCustomConfigured ? null : 'DRIVO2026',
  });
});

router.post('/login', (req, res) => {
  const { passcode = '', operatorName = 'Fleet Supervisor' } = req.body || {};
  const expected = getExpectedPasscode();
  if (String(passcode).trim() !== String(expected).trim()) {
    return res.status(401).json({ success: false, error: 'Invalid Fleet Admin passcode.' });
  }
  const token = signAdminToken({
    role: 'fleet_admin',
    operatorName: String(operatorName).trim() || 'Fleet Supervisor',
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000,
  });
  res.json({
    success: true,
    token,
    operator: { name: operatorName, role: 'Fleet Operations & KYC Manager' },
  });
});

// Protect all operational endpoints below
router.use(requireAdmin);

// 2. Fleet Overview & KPI Dashboard Summary
router.get('/overview', (req, res) => {
  const registrations = db.getAllDriverRegistrations();
  const drivers = db.get('drivers') || [];
  const activeRides = db.getAllActiveRides();
  const historicalRides = db.get('rides') || [];
  const sosAlerts = db.getSosAlerts();
  const pushStatus = PushService.getStatus();

  const regList = Object.entries(registrations);
  const kycCounts = {
    total: regList.length,
    approved: regList.filter(([, r]) => r.status === 'approved').length,
    pending: regList.filter(([, r]) => r.status === 'submitted' || r.status === 'draft').length,
    rejected: regList.filter(([, r]) => r.status === 'rejected').length,
    suspended: regList.filter(([, r]) => r.status === 'suspended').length,
  };

  const mergedRidesMap = new Map();
  historicalRides.forEach((r) => r?.id && mergedRidesMap.set(r.id, r));
  activeRides.forEach((r) => r?.id && mergedRidesMap.set(r.id, r));
  const allRides = Array.from(mergedRidesMap.values());

  const completedRides = allRides.filter((r) => String(r.status || '').toLowerCase() === 'completed');
  const liveRides = allRides.filter((r) => !['completed', 'cancelled'].includes(String(r.status || '').toLowerCase()));
  const grossRevenue = completedRides.reduce((sum, r) => sum + (Number(r.fare) || 0), 0);
  const platformCommission = Math.round(grossRevenue * 0.10);

  const onlineDrivers = drivers.filter((d) => d.isOnline);
  const openSos = sosAlerts.filter((a) => a.status === 'open');
  const io = getIO();

  res.json({
    success: true,
    kpis: {
      totalDrivers: Math.max(regList.length, drivers.length),
      onlineDrivers: onlineDrivers.length,
      pendingKyc: kycCounts.pending,
      approvedKyc: kycCounts.approved,
      liveRides: liveRides.length,
      completedRides: completedRides.length,
      grossRevenue,
      platformCommission,
      openSosCount: openSos.length,
      registeredPushDevices: pushStatus.registeredDevices,
      connectedSockets: io ? io.engine.clientsCount : 0,
    },
    kycCounts,
    pushStatus,
    databaseConnected: db.isPostgresConnected,
    driversOnlineSnapshot: drivers.map((d) => ({
      id: d.id,
      name: d.name,
      phone: d.phone,
      isOnline: Boolean(d.isOnline),
      kycStatus: d.kycStatus || 'approved',
      vehicle: d.vehicle || {},
      coords: d.coords || { lat: 10.3673, lng: 77.9803 },
      rating: d.rating || 4.88,
    })),
    openSosAlerts: openSos,
  });
});

// 3. Detailed KYC & Fleet Partner Directory
router.get('/drivers', (req, res) => {
  const statusFilter = req.query.status ? String(req.query.status).toLowerCase() : '';
  const search = req.query.q ? String(req.query.q).trim().toLowerCase() : '';
  const registrations = db.getAllDriverRegistrations();
  const drivers = db.get('drivers') || [];

  const rowsByPhone = new Map();
  for (const [phone, rec] of Object.entries(registrations)) {
    const cleanPhone = db.normalizePhone10(phone);
    const live = drivers.find(
      (d) => db.normalizePhone10(d.phone) === cleanPhone || d.id === `DRV-${cleanPhone.slice(-4)}`
    );
    const details = rec?.D || {};
    const sectionsDone = KYC_SECTION_IDS.filter((k) => Boolean(details[k]));
    rowsByPhone.set(cleanPhone, {
      phone: cleanPhone,
      driverId: live?.id || `DRV-${cleanPhone.slice(-4)}`,
      name: details.prof?.name || live?.name || `Partner ${cleanPhone.slice(-4)}`,
      city: details.city?.c || 'Dindigul',
      vehicleType: details.city?.vt || live?.vehicle?.model || 'Sedan',
      vehicleNumber: details.city?.vn || live?.vehicle?.licensePlate || 'Pending',
      vendor: details.city?.vd || 'FG DRIVO Fleet',
      upiId: details.bank?.upi || '',
      aadhaarMasked: details.id?.aad ? `XXXX-XXXX-${String(details.id.aad).slice(-4)}` : 'Not uploaded',
      dlNumber: details.dl?.num || 'Not uploaded',
      dlExpiry: details.dl?.exp || '',
      address: details.addr?.line || '',
      status: rec?.status || 'draft',
      reviewNote: rec?.reviewNote || '',
      reviewedAt: rec?.reviewedAt || null,
      createdAt: rec?.created || Date.now(),
      isOnline: Boolean(live?.isOnline),
      coords: live?.coords || null,
      rating: live?.rating || 4.9,
      tripsCount: live?.tripsCount || 0,
      sectionsDoneCount: sectionsDone.length,
      sectionsTotal: KYC_SECTION_IDS.length,
      sectionsDone,
      details,
    });
  }

  for (const d of drivers) {
    const cleanPhone = db.normalizePhone10(d.phone);
    if (!cleanPhone || rowsByPhone.has(cleanPhone)) continue;
    rowsByPhone.set(cleanPhone, {
      phone: cleanPhone,
      driverId: d.id,
      name: d.name,
      city: 'Dindigul',
      vehicleType: d.vehicle?.model || 'Sedan',
      vehicleNumber: d.vehicle?.licensePlate || 'TN 57',
      vendor: 'FG DRIVO Fleet',
      upiId: '',
      aadhaarMasked: 'Verified Legacy',
      dlNumber: 'Verified Legacy',
      dlExpiry: '',
      address: '',
      status: d.kycStatus || 'approved',
      reviewNote: '',
      reviewedAt: null,
      createdAt: Date.now(),
      isOnline: Boolean(d.isOnline),
      coords: d.coords || null,
      rating: d.rating || 4.9,
      tripsCount: d.tripsCount || 0,
      sectionsDoneCount: 0,
      sectionsTotal: KYC_SECTION_IDS.length,
      sectionsDone: [],
      details: {},
    });
  }

  let list = Array.from(rowsByPhone.values());
  if (statusFilter && statusFilter !== 'all') {
    list = list.filter((item) => item.status.toLowerCase() === statusFilter);
  }
  if (search) {
    list = list.filter((item) =>
      [item.name, item.phone, item.driverId, item.vehicleNumber, item.city]
        .join(' ')
        .toLowerCase()
        .includes(search)
    );
  }

  list.sort((a, b) => {
    const rank = { submitted: 0, draft: 1, suspended: 2, rejected: 3, approved: 4 };
    const rDiff = (rank[a.status] ?? 5) - (rank[b.status] ?? 5);
    return rDiff !== 0 ? rDiff : (b.createdAt || 0) - (a.createdAt || 0);
  });

  res.json({ success: true, total: list.length, drivers: list });
});

// 4. Approve / Reject / Suspend Driver KYC
router.post('/drivers/:phone/decision', async (req, res) => {
  const { status, note = '' } = req.body || {};
  const allowed = ['approved', 'rejected', 'suspended', 'submitted'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, error: `Status must be one of: ${allowed.join(', ')}` });
  }

  const result = await db.updateDriverKycStatus(req.params.phone, status, note);
  if (!result) {
    return res.status(400).json({ success: false, error: 'Invalid driver phone number' });
  }

  const io = getIO();
  if (io) {
    io.to(`driver:${result.phone}`).emit('driver:kyc_updated', {
      phone: result.phone,
      status,
      reviewNote: note,
      reviewedAt: result.registration?.reviewedAt,
    });
  }
  emitAdminEvent('admin:fleet_updated', { type: 'kyc_decision', phone: result.phone, status });

  const statusMessages = {
    approved: {
      title: 'KYC Approved · Ready to Drive',
      body: 'Your FG DRIVO partner documents are verified. You can now GO ONLINE and accept rides!',
    },
    rejected: {
      title: 'KYC Update Required',
      body: note ? `Verification rejected: ${note}` : 'Please update your KYC documents and re-submit.',
    },
    suspended: {
      title: 'Partner Account Suspended',
      body: note ? `Reason: ${note}` : 'Your partner duty has been paused by Fleet Operations.',
    },
    submitted: {
      title: 'KYC Under Review',
      body: 'Your partner application is queued for manual verification.',
    },
  };
  const msgCopy = statusMessages[status];
  await PushService.send({
    role: 'driver',
    phone: result.phone,
    category: 'kyc',
    title: msgCopy.title,
    body: msgCopy.body,
    data: { status, note },
  });

  res.json({ success: true, phone: result.phone, status, driver: result.registration });
});

// 5. Active & Historical Rides Monitor
router.get('/rides', (req, res) => {
  const statusFilter = req.query.status ? String(req.query.status).toLowerCase() : '';
  const activeRides = db.getAllActiveRides();
  const historical = db.get('rides') || [];
  const merged = new Map();
  historical.forEach((r) => r?.id && merged.set(r.id, r));
  activeRides.forEach((r) => r?.id && merged.set(r.id, r));

  let rides = Array.from(merged.values()).map((r) => ({
    ...r,
    chatCount: db.getRideMessages(r.id).length,
  }));

  if (statusFilter === 'live') {
    rides = rides.filter((r) => !['completed', 'cancelled'].includes(String(r.status || '').toLowerCase()));
  } else if (statusFilter && statusFilter !== 'all') {
    rides = rides.filter((r) => String(r.status || '').toLowerCase() === statusFilter);
  }

  rides.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  res.json({ success: true, total: rides.length, rides });
});

router.get('/rides/:rideId/chat', (req, res) => {
  const messages = db.getRideMessages(req.params.rideId);
  res.json({ success: true, rideId: req.params.rideId, messages });
});

// 6. SOS Crisis Alerts & Resolution
router.get('/sos', (req, res) => {
  const alerts = db.getSosAlerts();
  res.json({ success: true, alerts });
});

router.post('/sos/:id/resolve', async (req, res) => {
  const { note = 'Resolved by Fleet Operations' } = req.body || {};
  const resolved = await db.resolveSosAlert(req.params.id, note);
  if (!resolved) {
    return res.status(404).json({ success: false, error: 'SOS alert not found' });
  }
  emitAdminEvent('admin:fleet_updated', { type: 'sos_resolved', id: resolved.id });
  res.json({ success: true, alert: resolved });
});

// 7. Registered Push Devices & Fleet Broadcasts
router.get('/devices', (req, res) => {
  const devices = db.getDeviceTokens().map((d) => ({
    id: d.id,
    role: d.role,
    targetId: d.targetId,
    phone: d.phone,
    platform: d.platform,
    deviceName: d.deviceName,
    tokenPreview: d.token.length > 16 ? `${d.token.slice(0, 8)}...${d.token.slice(-6)}` : d.token,
    updatedAt: d.updatedAt,
  }));
  res.json({
    success: true,
    pushStatus: PushService.getStatus(),
    devices,
  });
});

router.post('/notifications/broadcast', async (req, res) => {
  const { role = 'driver', phone = '', title, body } = req.body || {};
  if (!title || !body) {
    return res.status(400).json({ success: false, error: 'Title and body are required' });
  }
  const result = await PushService.send({
    role,
    phone,
    category: 'broadcast',
    title: String(title).trim(),
    body: String(body).trim(),
    data: { broadcast: true },
  });
  res.json(result);
});

export default router;
