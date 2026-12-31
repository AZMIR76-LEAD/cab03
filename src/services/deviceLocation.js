// FG DRIVO Device Location Service
// Bridges Native Android GPS Sensor (@capacitor/geolocation) with React & Google Maps

import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import { getServerBase } from './api';

// Default fallback coordinate (Dindigul central hub, Tamil Nadu TN 57)
export const DEFAULT_FALLBACK_LOCATION = {
  latitude: 10.3673,
  longitude: 77.9803,
  address: 'Dindigul Central Hub, Tamil Nadu',
  isFallback: true,
};

let lastKnownPosition = null;

export const DeviceLocation = {
  /**
   * Request native Android runtime location permissions
   */
  async requestPermission() {
    try {
      if (Capacitor.isNativePlatform()) {
        const isGranted = (perm) =>
          Boolean(perm && (perm.location === 'granted' || perm.coarseLocation === 'granted'));
        const check = await Geolocation.checkPermissions();
        if (isGranted(check)) {
          return true;
        }
        const request = await Geolocation.requestPermissions();
        return isGranted(request);
      }

      // Browser Web fallback
      if ('geolocation' in navigator) {
        return new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            () => resolve(true),
            () => resolve(false),
            { timeout: 5000 }
          );
        });
      }

      return false;
    } catch (err) {
      console.warn('[DeviceLocation] Permission error:', err.message);
      return false;
    }
  },

  /**
   * Get current device GPS fix with high accuracy
   */
  async getCurrentPosition(options = {}) {
    const opts = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 5000,
      ...options,
    };

    try {
      let position;
      if (Capacitor.isNativePlatform()) {
        position = await Geolocation.getCurrentPosition(opts);
      } else if ('geolocation' in navigator) {
        position = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, opts);
        });
      } else {
        throw new Error('Geolocation not supported on this platform');
      }

      const result = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        heading: position.coords.heading,
        speed: position.coords.speed,
        timestamp: position.timestamp || Date.now(),
        isFallback: false,
      };

      lastKnownPosition = result;
      return result;
    } catch (err) {
      const errorCode = err?.code ?? null;
      const errorMessage = err?.message || 'Unable to get GPS fix';
      console.warn('[DeviceLocation] Failed to get GPS fix, using fallback:', errorMessage);
      if (lastKnownPosition) {
        return { ...lastKnownPosition, isCached: true, errorCode, errorMessage };
      }
      return { ...DEFAULT_FALLBACK_LOCATION, errorCode, errorMessage };
    }
  },

  /**
   * Watch location changes continuously (useful during active ride or pickup tuning)
   */
  async watchPosition(callback, onError = null) {
    try {
      if (Capacitor.isNativePlatform()) {
        const watchId = await Geolocation.watchPosition(
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 },
          (position, err) => {
            if (err) {
              console.warn('[DeviceLocation] Watch error:', err);
              if (typeof onError === 'function') onError(err);
              return;
            }
            if (position) {
              const res = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: position.coords.accuracy,
                heading: position.coords.heading,
                speed: position.coords.speed,
                timestamp: position.timestamp,
                isFallback: false,
              };
              lastKnownPosition = res;
              callback(res);
            }
          }
        );
        return () => Geolocation.clearWatch({ id: watchId });
      }

      if ('geolocation' in navigator) {
        const id = navigator.geolocation.watchPosition(
          (pos) => {
            const res = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              heading: pos.coords.heading,
              speed: pos.coords.speed,
              timestamp: pos.timestamp,
              isFallback: false,
            };
            lastKnownPosition = res;
            callback(res);
          },
          (err) => {
            console.warn('[DeviceLocation] Web watch error:', err);
            if (typeof onError === 'function') onError(err);
          },
          { enableHighAccuracy: true }
        );
        return () => navigator.geolocation.clearWatch(id);
      }
    } catch (err) {
      console.warn('[DeviceLocation] Watch failed to initialize:', err.message);
      if (typeof onError === 'function') onError(err);
      return () => {};
    }
  },

  /**
   * Reverse geocode coordinates to human-readable address string
   */
  async reverseGeocode(latitude, longitude) {
    // 1. If Google Maps JavaScript API is loaded in window
    if (window.google && window.google.maps && window.google.maps.Geocoder) {
      try {
        const geocoder = new window.google.maps.Geocoder();
        const response = await geocoder.geocode({
          location: { lat: latitude, lng: longitude },
        });
        if (response.results && response.results[0]) {
          return response.results[0].formatted_address;
        }
      } catch (err) {
        console.warn('[DeviceLocation] Google reverse geocoding failed:', err.message);
      }
    }

    // 2. Backend Mapbox / Nominatim reverse geocode proxy (server-side handles Nominatim User-Agent safely)
    try {
      const proxyRes = await fetch(`${getServerBase()}/api/routes/reverse-geocode?lat=${latitude}&lng=${longitude}`);
      if (proxyRes.ok) {
        const proxyData = await proxyRes.json();
        if (proxyData?.address) return proxyData.address;
        console.warn('[DeviceLocation] Reverse geocode proxy returned empty address.');
      } else {
        console.warn(`[DeviceLocation] Reverse geocode proxy HTTP ${proxyRes.status}`);
      }
    } catch (err) {
      console.warn('[DeviceLocation] Reverse geocode proxy failed:', err?.message || err);
    }

    return `${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)}`;
  },
};
