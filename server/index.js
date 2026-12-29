// FG DRIVO Enterprise Mobility Engine
// Main Application Gateway & Real-time Server

try { process.loadEnvFile?.(); } catch (e) {}

import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');

import { appConfig } from './config/appConfig.js';
import { CITY_INFO } from './config/constants.js';
import { requestLogger } from './middleware/logger.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { globalApiLimiter } from './middleware/rateLimiter.js';
import { assertProductionSecurityReady } from './services/securityService.js';
import { initSocketServer } from './services/socketService.js';
import { RideSimulationService } from './services/rideSimulationService.js';

// Route imports
import authRoutes from './routes/auth.js';
import ridesRoutes from './routes/rides.js';
import walletRoutes from './routes/wallet.js';
import placesRoutes from './routes/places.js';
import safetyRoutes from './routes/safety.js';
import userRoutes from './routes/user.js';
import driversRoutes from './routes/drivers.js';
import driverRoutes from './routes/driver.js';
import rideActionRoutes from './routes/rideAction.js';
import notificationsRoutes from './routes/notifications.js';
import routesRoutes from './routes/routes.js';
import adminRoutes from './routes/admin.js';
import supportRoutes from './routes/support.js';
import { RidesController } from './controllers/ridesController.js';
import { PushService } from './services/pushService.js';
import { db } from './db.js';

// 0. Fail closed in production if mandatory secrets or live SMS config are missing
assertProductionSecurityReady();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const httpServer = http.createServer(app);

// 1. Initialize Real-time Socket.IO Engine
const io = initSocketServer(httpServer);

// 2. Global Security Headers, CORS & Rate Limiting Middlewares
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://maps.googleapis.com', 'https://apis.google.com', 'https://checkout.razorpay.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://*.basemaps.cartocdn.com', 'https://server.arcgisonline.com', 'https://api.mapbox.com', 'https://*.tiles.mapbox.com', 'https://images.unsplash.com', 'https://maps.gstatic.com', 'https://maps.googleapis.com'],
        connectSrc: ["'self'", 'wss:', 'ws:', 'https://fg-drivo-api-production.up.railway.app', 'https://api.mapbox.com', 'https://*.tiles.mapbox.com', 'https://events.mapbox.com', 'https://nominatim.openstreetmap.org', 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://maps.googleapis.com', 'https://routes.googleapis.com', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
        workerSrc: ["'self'", 'blob:'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com', 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: appConfig.env === 'production' ? [] : null,
      },
    },
    hsts: appConfig.env === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);
app.use(cors(appConfig.cors));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(requestLogger);
app.use('/api', globalApiLimiter);

// 3. API Directory & Documentation Endpoint
app.get('/api/docs', (req, res) => {
  res.json({
    platform: 'FG DRIVO Mobility Enterprise Engine',
    version: '2.0.0',
    region: `${CITY_INFO.name}, ${CITY_INFO.state} (${CITY_INFO.rtoCode})`,
    socketServer: 'Online (WebSocket / Polling)',
    endpoints: {
      health: {
        'GET /api/health': 'Service uptime, memory usage, and telematics health',
      },
      auth: {
        'POST /api/auth/send-otp': 'Dispatch SMS verification OTP ({ phone })',
        'POST /api/auth/verify-otp': 'Verify phone credentials & issue session token ({ phone, otp })',
      },
      rides: {
        'GET /api/rides/estimate': 'Dynamic pricing calculation across fleet tiers (?distanceKm, ?durationMin)',
        'POST /api/rides/book': 'Dispatch ride request and initiate captain assignment',
        'GET /api/rides/active': 'Retrieve live active trip, unpaid completion, or terminal status (?rideId)',
        'POST /api/rides/advance-simulation': 'Step through lifecycle states manually (non-production only)',
        'POST /api/rides/cancel': 'Cancel active booking (passenger)',
        'POST /api/ride/:rideId/cancel': 'Cancel active assigned ride (driver)',
        'POST /api/rides/:id/rate': 'Submit star rating and trip feedback tags',
        'GET /api/rides/history': 'Retrieve past trip logs (?status=completed|cancelled)',
        'GET /api/rides/:id/receipt': 'Generate detailed itemized GST tax invoice',
      },
      captains: {
        'GET /api/drivers/nearby': 'Fetch live GPS driver coordinates in Dindigul zone',
        'GET /api/driver/earnings': 'Reconciled partner gross fare, 10% fee, tips, and net earnings',
      },
      wallet: {
        'GET /api/wallet': 'Passenger wallet balance, cashback, and linked payment methods',
        'POST /api/wallet/create-order': 'Initialize payment gateway order for wallet top-up',
        'POST /api/wallet/topup': 'Verify gateway settlement and credit FG DRIVO Money',
        'POST /api/wallet/add-card': 'Save tokenized card metadata (raw PAN/CVV rejected)',
      },
      places: {
        'GET /api/saved-places': 'List saved bookmarks (Home, Work, Favorites)',
        'POST /api/saved-places': 'Add new location bookmark ({ name, address, type })',
        'DELETE /api/saved-places/:id': 'Remove saved location bookmark',
      },
      safety: {
        'GET /api/safety/contacts': 'List trusted emergency contacts',
        'POST /api/safety/contacts': 'Add emergency guardian ({ name, phone, relation })',
        'DELETE /api/safety/contacts/:id': 'Delete emergency guardian',
        'POST /api/safety/sos': 'Trigger 24/7 Police (112) & guardian crisis alert',
      },
      user: {
        'GET /api/user/profile': 'Retrieve authenticated passenger profile',
        'PUT /api/user/profile': 'Update passenger name, email, or contact details',
      },
      notifications: {
        'GET /api/notifications': 'Retrieve passenger in-app notifications and promos',
        'POST /api/notifications/mark-read': 'Mark all notification alerts as read',
      },
    },
  });
});

// 4. Mount API Routes
app.use('/api/auth', authRoutes);
app.use('/api/rides', ridesRoutes);
app.use('/api/ride', rideActionRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/saved-places', placesRoutes);
app.use('/api/safety', safetyRoutes);
app.use('/api/user', userRoutes);
app.use('/api/drivers', driversRoutes);
app.use('/api/driver', driverRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/routes', routesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);

// Public read-only live trip share endpoint (token-scoped, no passenger PII)
app.get('/api/track/:token', (req, res, next) => {
  try {
    return RidesController.getSharedTrack(req, res);
  } catch (err) {
    next(err);
  }
});

// Clean HTML landing view when shared /track/:token link is opened in browser
app.get('/track/:token', (req, res) => {
  const token = String(req.params.token || '').replace(/[^a-zA-Z0-9_-]/g, '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FG DRIVO Live Trip Tracking</title><style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#F6F1FF;color:#24153F;padding:20px} .card{max-width:440px;margin:0 auto;background:#fff;border-radius:18px;padding:18px;border:1.5px solid #E5DFF0;box-shadow:0 8px 24px rgba(84,39,168,.12)} .hd{background:#5427A8;color:#fff;padding:14px 16px;border-radius:12px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center} .badge{background:#F5C400;color:#24153F;font-weight:800;font-size:12px;padding:4px 10px;border-radius:99px} .row{padding:10px 0;border-bottom:1px solid #F0EAF8;font-size:14px} .row b{display:block;font-size:11px;color:#6B5B7D;text-transform:uppercase}</style></head><body><div class="card"><div class="hd"><strong>FG DRIVO Live Trip</strong><span class="badge" id="st">Loading...</span></div><div id="info">Fetching live telemetry...</div></div><script>function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]});}async function load(){try{var r=await fetch('/api/track/'+encodeURIComponent('${token}'));var d=await r.json();if(!r.ok||!d.ride){document.getElementById('st').textContent='Unavailable';document.getElementById('info').textContent=d.error||'Tracking link expired.';return;}var x=d.ride;document.getElementById('st').textContent=String(x.status||'active').replace(/_/g,' ').toUpperCase();document.getElementById('info').innerHTML='<div class="row"><b>Pickup</b>'+esc(x.pickup)+'</div><div class="row"><b>Destination</b>'+esc(x.destination)+'</div><div class="row"><b>Driver & Vehicle</b>'+esc(x.driverFirstName)+' · '+esc(x.vehicleModel||x.category)+' '+esc(x.licensePlate||'')+'</div><div class="row" style="border:0"><b>ETA & Distance</b>'+esc(x.etaMinutes||'--')+' min · '+esc(x.distanceKm||'--')+' km</div>';}catch(e){document.getElementById('st').textContent='Offline';document.getElementById('info').textContent='Unable to reach tracking server.';}}load();setInterval(load,8000);</script></body></html>`);
});

// 5. Minimal Public Health Check (detailed diagnostics live on /api/admin/health)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'FG DRIVO Mobility Backend Engine',
    version: '2.0.0',
    region: `${CITY_INFO.name}, ${CITY_INFO.state} (${CITY_INFO.rtoCode})`,
    database: {
      connected: db.isPostgresConnected,
    },
    timestamp: new Date().toISOString(),
  });
});

// 6. Static Admin Portal & Frontend Delivery (Production SPA Serving)
const adminSourcePath = path.resolve(__dirname, '../admin/index.html');
const adminDistPath = path.join(distPath, 'admin/index.html');
app.get(['/admin', '/admin/'], (req, res, next) => {
  if (fs.existsSync(adminDistPath)) return res.sendFile(adminDistPath);
  if (fs.existsSync(adminSourcePath)) return res.sendFile(adminSourcePath);
  next();
});

if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));

  // SPA Route Fallback (Express 5 Compatible)
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/socket.io')) {
      if (req.path.startsWith('/admin')) {
        if (fs.existsSync(adminDistPath)) return res.sendFile(adminDistPath);
        if (fs.existsSync(adminSourcePath)) return res.sendFile(adminSourcePath);
      }
      if (req.path.startsWith('/driver')) {
        const driverIndexPath = path.join(distPath, 'driver/index.html');
        if (fs.existsSync(driverIndexPath)) {
          return res.sendFile(driverIndexPath);
        }
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    }
    next();
  });
}

// 7. 404 API Route Catcher
app.use(notFoundHandler);

// 7. Centralized Error Handler
app.use(errorHandler);

// 8. Server Bootstrapping
const PORT = appConfig.port;
const HOST = appConfig.host;

httpServer.listen(PORT, HOST, () => {
  const reset = '\x1b[0m';
  const green = '\x1b[32m';
  const cyan = '\x1b[36m';
  const bold = '\x1b[1m';
  const yellow = '\x1b[33m';

  console.log(`\n${bold}${cyan}╔══════════════════════════════════════════════════════════════╗${reset}`);
  console.log(`${bold}${cyan}║          FG DRIVO MOBILITY ENTERPRISE BACKEND ENGINE         ║${reset}`);
  console.log(`${bold}${cyan}╚══════════════════════════════════════════════════════════════╝${reset}`);
  console.log(`  ${green}●${reset} HTTP Gateway:       ${bold}http://${HOST}:${PORT}${reset}`);
  console.log(`  ${green}●${reset} Health Monitor:     ${cyan}http://${HOST}:${PORT}/api/health${reset}`);
  console.log(`  ${green}●${reset} Interactive Docs:   ${cyan}http://${HOST}:${PORT}/api/docs${reset}`);
  console.log(`  ${green}●${reset} WebSocket Server:   ${yellow}ws://${HOST}:${PORT} (Socket.IO Ready)${reset}`);
  console.log(`  ${green}●${reset} Regional Boundary:  ${bold}${CITY_INFO.name}, ${CITY_INFO.state} (${CITY_INFO.rtoCode})${reset}\n`);
});

// 9. Graceful Shutdown Handlers
function handleGracefulShutdown(signal) {
  console.log(`\n\x1b[33m[Shutdown]\x1b[0m Received ${signal}. Terminating active services gracefully...`);
  RideSimulationService.stopSimulation();

  httpServer.close(() => {
    console.log('\x1b[32m[Shutdown]\x1b[0m HTTP and WebSocket server closed cleanly.');
    process.exit(0);
  });

  // Force exit after 5s timeout if lingering handles exist
  setTimeout(() => {
    console.error('\x1b[31m[Shutdown]\x1b[0m Forcefully closing after timeout.');
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));
process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));

export { app, httpServer };
