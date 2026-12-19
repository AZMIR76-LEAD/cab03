// FG DRIVO Smart Map Canvas
// Uses Mapbox-powered RealMap by default, or GoogleMapCanvas when an explicit Google Maps API key is configured

import React from 'react';
import GoogleMapCanvas from './GoogleMapCanvas';
import RealMap from './RealMap';

export default function MapCanvas({
  pickup = { name: 'Dindigul Junction', lat: 10.3644, lng: 77.9702, x: 38, y: 70 },
  destination = { name: 'Palani Road, Dindigul', lat: 10.3812, lng: 77.9480, x: 72, y: 32 },
  driverPosition = null,
  showRoute = true,
  tripState = 'idle',
  progress = null,
  driverName = 'Arjun K.',
  carModel = 'Swift Dzire',
  interactive = true,
  onMapClick = null,
  height = '100%',
  className = '',
  safeTop = false,
  compact = false,
  onRouteMeta = null,
}) {
  // Convert coordinates to real Dindigul Lat/Lng
  const pickupLat = pickup?.lat || (10.3644 + ((pickup?.y || 70) - 70) * -0.0005);
  const pickupLng = pickup?.lng || (77.9702 + ((pickup?.x || 38) - 38) * 0.0005);
  const destLat = destination?.lat || (10.3812 + ((destination?.y || 32) - 32) * -0.0005);
  const destLng = destination?.lng || (77.9480 + ((destination?.x || 72) - 72) * 0.0005);

  let driverCoords = null;
  if (driverPosition && driverPosition.lat && driverPosition.lng) {
    driverCoords = [driverPosition.lat, driverPosition.lng, driverPosition.heading || 45];
  } else if (driverPosition && typeof driverPosition.x === 'number') {
    driverCoords = [
      10.3644 + (driverPosition.y - 70) * -0.0005,
      77.9702 + (driverPosition.x - 38) * 0.0005,
      driverPosition.angle || 45,
    ];
  }

  const hasGoogleKey = Boolean(
    (typeof window !== 'undefined' && localStorage.getItem('fg_gmaps_api_key')) ||
      (import.meta.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim()
  );

  return (
    <div
      className={`relative w-full overflow-hidden select-none ${className}`}
      style={{ height, minHeight: '220px', position: 'relative', cursor: onMapClick ? 'pointer' : 'default' }}
      onClick={onMapClick}
    >
      {hasGoogleKey ? (
        <GoogleMapCanvas
          pickupCoords={[pickupLat, pickupLng]}
          destinationCoords={[destLat, destLng]}
          driverCoords={driverCoords}
          pickupName={pickup?.name || 'Dindigul Junction'}
          destName={destination?.name || 'Palani Road, Dindigul'}
          tripState={tripState}
          height="100%"
        />
      ) : (
        <RealMap
          pickupCoords={[pickupLat, pickupLng]}
          destinationCoords={[destLat, destLng]}
          driverCoords={driverCoords}
          pickupName={pickup?.name || 'Dindigul Junction'}
          destName={destination?.name || 'Palani Road, Dindigul'}
          tripState={tripState}
          showRoute={showRoute}
          interactive={interactive}
          safeTop={safeTop}
          compact={compact}
          onRouteMeta={onRouteMeta}
          height="100%"
        />
      )}
      {onMapClick && (
        <div
          style={{ position: 'absolute', inset: 0, zIndex: 15, cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation();
            onMapClick();
          }}
        />
      )}
    </div>
  );
}
