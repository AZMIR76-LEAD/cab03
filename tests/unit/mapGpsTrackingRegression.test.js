import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  resolveDriverCoords,
  normalizeDriverCoordsArray,
  resolveRideMapEndpoints,
  searchPlacesFromApi,
  geocodePlaceQuery,
} from '../../src/services/mapUtils.js';

const ROOT = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function extractDriverGpsSnippet(html) {
  const start = html.indexOf('function isNativeGeo()');
  const end = html.indexOf('\nstartAutoGps(true);', start);
  assert.ok(start > 0 && end > start, 'Expected startAutoGps block in driver/index.html');
  return html.slice(start, end);
}

describe('Regression Tests: Map, GPS, Geocoding & Live Tracking Fixes', () => {
  it('#1 resolveDriverCoords and normalizeDriverCoordsArray handle arrays, objects, heading, and invalid inputs', () => {
    assert.deepStrictEqual(resolveDriverCoords([10.3712, 77.9654]), [10.3712, 77.9654, 45]);
    assert.deepStrictEqual(resolveDriverCoords([10.3712, 77.9654, 180]), [10.3712, 77.9654, 180]);
    assert.deepStrictEqual(resolveDriverCoords({ lat: 10.3712, lng: 77.9654, heading: 92 }), [10.3712, 77.9654, 92]);
    assert.deepStrictEqual(resolveDriverCoords({ lat: '10.3712', lng: '77.9654' }), [10.3712, 77.9654, 45]);
    assert.deepStrictEqual(resolveDriverCoords({ x: 38, y: 70, angle: 120 }), [10.3644, 77.9702, 120]);
    assert.strictEqual(resolveDriverCoords(null), null);
    assert.strictEqual(resolveDriverCoords([NaN, 77.9]), null);
    assert.strictEqual(resolveDriverCoords({ lat: 'bad', lng: 77.9 }), null);

    assert.deepStrictEqual(
      normalizeDriverCoordsArray({ coords: { latitude: 10.36, longitude: 77.97, heading: 135 } }),
      [10.36, 77.97, 135]
    );
    assert.deepStrictEqual(
      normalizeDriverCoordsArray({ driverCoords: { lat: 10.365, lng: 77.975 } }),
      [10.365, 77.975]
    );
    assert.deepStrictEqual(
      normalizeDriverCoordsArray([10.361, 77.971, 210]),
      [10.361, 77.971, 210]
    );

    const mapCanvasSrc = readRepoFile('src/components/common/MapCanvas.jsx');
    assert.match(mapCanvasSrc, /resolveDriverCoords\(driverPosition\)/);
  });

  it('#2 resolveRideMapEndpoints uses active ride coords and all trip screens pass pickup/destination to MapCanvas', () => {
    const rideEndpoints = resolveRideMapEndpoints({
      ride: {
        pickup: 'Kodaikanal Stand',
        destination: 'Palani Temple',
        pickupCoords: { lat: 10.2381, lng: 77.4892 },
        destinationCoords: { lat: 10.45, lng: 77.5162 },
      },
      pickupCoords: [10.3644, 77.9702],
      destinationCoords: [10.3812, 77.948],
      pickupName: 'Fallback Pickup',
      destinationName: 'Fallback Dest',
    });
    assert.deepStrictEqual(rideEndpoints, {
      pickup: { name: 'Kodaikanal Stand', lat: 10.2381, lng: 77.4892 },
      destination: { name: 'Palani Temple', lat: 10.45, lng: 77.5162 },
    });

    const fallbackEndpoints = resolveRideMapEndpoints({
      ride: null,
      pickupCoords: [10.35, 77.96],
      destinationCoords: [10.39, 77.99],
      pickupName: 'Custom Pickup',
      destinationName: 'Custom Dest',
    });
    assert.deepStrictEqual(fallbackEndpoints, {
      pickup: { name: 'Custom Pickup', lat: 10.35, lng: 77.96 },
      destination: { name: 'Custom Dest', lat: 10.39, lng: 77.99 },
    });

    const registrySrc = readRepoFile('src/screens/mobile/ScreenRegistry.jsx');
    const screenChecks = [
      'Screen14FindingDriver',
      'Screen15DriverAssigned',
      'Screen16DriverArriving',
      'Screen17DriverArrived',
      'Screen18TripStarted',
      'Screen19TripInProgress',
      'Screen24RideDetails',
    ];
    for (const fnName of screenChecks) {
      const idx = registrySrc.indexOf(`export function ${fnName}(`);
      assert.ok(idx !== -1, `Missing ${fnName}`);
      const nextExport = registrySrc.indexOf('\nexport function ', idx + 1);
      const slice = registrySrc.slice(idx, nextExport > idx ? nextExport : registrySrc.length);
      assert.match(slice, /<MapCanvas[\s\S]*?pickup=/, `${fnName} must pass pickup prop to MapCanvas`);
      assert.match(slice, /<MapCanvas[\s\S]*?destination=/, `${fnName} must pass destination prop to MapCanvas`);
    }
  });

  it('#4 driver startAutoGps strictly awaits permissions on Capacitor native, avoids navigator fallback, and unwraps watch ID', async () => {
    const driverHtml = readRepoFile('driver/index.html');
    const snippet = extractDriverGpsSnippet(driverHtml);

    const events = [];
    const cleared = [];
    const failures = [];
    const fixes = [];
    let navCalled = false;
    let watchCount = 0;

    const createSandbox = (granted) => {
      const ctx = {
        Promise,
        Date,
        setInterval: () => 42,
        clearInterval: () => {},
        S: { trip: null, ph: '' },
        _gpsWatchId: null,
        _capGpsWatchId: null,
        _capGpsWatchPending: false,
        _lastGpsFixAt: 0,
        _gpsWatchdog: null,
        onLivePosition: (coords, force) => fixes.push({ coords, force }),
        onGpsFailure: (err) => failures.push(err),
        navigator: {
          geolocation: {
            getCurrentPosition: () => { navCalled = true; },
            watchPosition: () => { navCalled = true; return 1; },
            clearWatch: () => {},
          },
        },
        window: {
          Capacitor: {
            isNativePlatform: () => true,
            Plugins: {
              Geolocation: {
                checkPermissions: async () => {
                  events.push('checkPermissions');
                  return { location: 'prompt' };
                },
                requestPermissions: async () => {
                  events.push('requestPermissions');
                  await Promise.resolve();
                  events.push('requestPermissionsResolved');
                  return { location: granted ? 'granted' : 'denied' };
                },
                getCurrentPosition: async () => {
                  events.push('getCurrentPosition');
                  return { coords: { latitude: 10.3673, longitude: 77.9803, heading: 90 } };
                },
                watchPosition: async (_opts, cb) => {
                  watchCount += 1;
                  events.push(`watchPosition:${watchCount}`);
                  cb({ coords: { latitude: 10.3675, longitude: 77.9805, heading: 95 } }, null);
                  return 'cap-watch-123';
                },
                clearWatch: async ({ id }) => {
                  cleared.push(id);
                },
              },
            },
          },
        },
      };
      vm.createContext(ctx);
      vm.runInContext(snippet, ctx);
      return ctx;
    };

    const flush = async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
    };

    // Case A: granted — sequential permission -> watch/getCurrentPosition, single watch, unwrapped clearWatch
    const grantedCtx = createSandbox(true);
    grantedCtx.startAutoGps(true);
    grantedCtx.startAutoGps(false); // duplicate call must not create second watch
    await flush();

    assert.strictEqual(navCalled, false, 'navigator.geolocation must not be called on Capacitor native');
    assert.ok(events.indexOf('requestPermissionsResolved') < events.indexOf('getCurrentPosition'));
    assert.ok(events.indexOf('requestPermissionsResolved') < events.indexOf('watchPosition:1'));
    assert.strictEqual(watchCount, 1, 'watchPosition must not be duplicated');
    assert.ok(fixes.length >= 1, 'Expected live GPS fixes to be forwarded');
    assert.strictEqual(grantedCtx._capGpsWatchId, 'cap-watch-123');

    grantedCtx.stopAutoGps();
    await flush();
    assert.deepStrictEqual(cleared, ['cap-watch-123']);

    // Case B: denied — never calls getCurrentPosition or watchPosition
    events.length = 0;
    failures.length = 0;
    watchCount = 0;
    const deniedCtx = createSandbox(false);
    deniedCtx.startAutoGps(true);
    await flush();

    assert.strictEqual(events.includes('getCurrentPosition'), false);
    assert.strictEqual(events.includes('watchPosition:1'), false);
    assert.strictEqual(failures.length, 1);
    assert.strictEqual(failures[0].code, 1);
  });

  it('#6 geocodePlaceQuery and searchPlacesFromApi resolve coords and fail closed on empty/HTTP/network errors', async () => {
    const okFetch = async (url) => {
      assert.match(url, /\/api\/routes\/search\?q=Palani%20Temple/);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          places: [
            { id: '1', name: 'Palani Temple', address: 'Palani, TN', lat: 10.439, lng: 77.5205 },
          ],
        }),
      };
    };
    const found = await geocodePlaceQuery({ query: 'Palani Temple', serverBase: 'https://example.test', fetchImpl: okFetch });
    assert.strictEqual(found.ok, true);
    assert.strictEqual(found.place.lat, 10.439);
    assert.strictEqual(found.place.lng, 77.5205);

    const emptyFetch = async () => ({ ok: true, status: 200, json: async () => ({ places: [] }) });
    const notFound = await geocodePlaceQuery({ query: 'Nowhere XYZ', serverBase: 'https://example.test', fetchImpl: emptyFetch });
    assert.strictEqual(notFound.ok, false);
    assert.match(notFound.error, /No coordinates found/);

    const errFetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    const httpErr = await searchPlacesFromApi({ query: 'Dindigul', serverBase: 'https://example.test', fetchImpl: errFetch });
    assert.strictEqual(httpErr.ok, false);
    assert.match(httpErr.error, /503/);

    const netErr = await geocodePlaceQuery({
      query: 'Madurai',
      serverBase: 'https://example.test',
      fetchImpl: async () => { throw new Error('Network offline'); },
    });
    assert.strictEqual(netErr.ok, false);
    assert.match(netErr.error, /Network offline/);

    let called = false;
    const tooShort = await geocodePlaceQuery({
      query: 'a',
      serverBase: 'https://example.test',
      fetchImpl: async () => { called = true; return { ok: true, json: async () => ({}) }; },
    });
    assert.strictEqual(tooShort.ok, false);
    assert.strictEqual(called, false);

    const registrySrc = readRepoFile('src/screens/mobile/ScreenRegistry.jsx');
    assert.match(registrySrc, /onLocationSelect=\{handleMapPick\}/);
    assert.match(registrySrc, /onMapMoveEnd=\{handleMapPick\}/);
    assert.match(registrySrc, /resolveAndSelectDestination\(dest\.trim\(\)\)/);
    assert.match(registrySrc, /resolveAndSelectDestination\(selected\)/);
  });

  it('#3 #5 #8 #9 #11 #12 supporting config, manifest, CSP, and reverse-geocode guardrails are in place', () => {
    const driverManifest = readRepoFile('driver/android/app/src/main/AndroidManifest.xml');
    assert.doesNotMatch(driverManifest, /android\.permission\.ACCESS_BACKGROUND_LOCATION/);
    assert.match(driverManifest, /android\.permission\.FOREGROUND_SERVICE/);
    assert.match(driverManifest, /android\.permission\.FOREGROUND_SERVICE_LOCATION/);

    const deviceLoc = readRepoFile('src/services/deviceLocation.js');
    assert.doesNotMatch(deviceLoc, /['"]User-Agent['"]\s*:/);
    assert.doesNotMatch(deviceLoc, /nominatim\.openstreetmap\.org/);

    const driverHtml = readRepoFile('driver/index.html');
    assert.match(driverHtml, /if\(NM && DM\)\{ try\{ DM\.setLatLng\(c\); \}/);
    assert.match(driverHtml, /if\(!getMbTok\(\)\) fetchDriverConfig\(\)/);

    const serverIndex = readRepoFile('server/index.js');
    assert.match(serverIndex, /https:\/\/events\.mapbox\.com/);
    assert.match(serverIndex, /workerSrc:\s*\["'self'",\s*'blob:'\]/);

    const driverRoute = readRepoFile('server/routes/driver.js');
    assert.match(driverRoute, /Number\.isFinite\(latNum\) && Number\.isFinite\(lngNum\)/);
  });
});
