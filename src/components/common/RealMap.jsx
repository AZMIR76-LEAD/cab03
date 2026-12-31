// FG DRIVO Real World Interactive Map Component
// Powered by Leaflet & Mapbox Streets / Navigation Night + Live Road Traffic Polylines

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navigation, Plus, Minus, Layers, Crosshair } from 'lucide-react';
import { getServerBase } from '../../services/api';

// Dindigul Regional Geographic Coordinates
export const DINDIGUL_GEO = {
  center: [10.3673, 77.9803],
  pickupDefault: [10.3644, 77.9702], // Dindigul Railway Station
  destDefault: [10.3812, 77.9480],   // Palani Road Bypass
  nearbyCaptains: [
    { id: 1, lat: 10.3695, lng: 77.9740, heading: 45, plate: 'TN 57 CE 4819' },
    { id: 2, lat: 10.3610, lng: 77.9650, heading: 120, plate: 'TN 57 MJ 3321' },
    { id: 3, lat: 10.3730, lng: 77.9600, heading: 210, plate: 'TN 57 AB 8912' },
    { id: 4, lat: 10.3580, lng: 77.9780, heading: 90, plate: 'TN 57 EQ 7780' },
  ],
};

// Custom Leaflet HTML Pin Generators
function createPinIcon(type, label = '') {
  const isPickup = type === 'pickup';
  const color = isPickup ? '#159957' : '#5427A8';
  const glow = isPickup ? 'rgba(21, 153, 87, 0.35)' : 'rgba(84, 39, 168, 0.35)';
  const innerSvg = isPickup
    ? `<circle cx="12" cy="12" r="4.5" fill="#FFFFFF"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-opacity="0.7"/>`
    : `<rect x="7" y="7" width="10" height="10" rx="2" fill="#F5C400"/><circle cx="12" cy="12" r="2.2" fill="#24153F"/>`;

  const html = `
    <div style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: pointer;">
      <div style="
        width: 32px;
        height: 32px;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        background-color: ${color};
        border: 2.5px solid #FFFFFF;
        box-shadow: 0 0 12px ${glow}, 0 4px 10px rgba(0,0,0,0.28);
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" style="transform: rotate(45deg); display: block;">${innerSvg}</svg>
      </div>
      ${label ? `
        <div style="
          margin-top: 6px;
          background: rgba(24, 9, 59, 0.9);
          backdrop-filter: blur(4px);
          color: #FFFFFF;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 6px;
          white-space: nowrap;
          border: 1px solid rgba(255,255,255,0.16);
          box-shadow: 0 2px 6px rgba(0,0,0,0.25);
        ">${label}</div>
      ` : ''}
    </div>
  `;

  return L.divIcon({
    html,
    className: 'fg-drivo-custom-pin',
    iconSize: [34, 46],
    iconAnchor: [17, 34],
  });
}

function createCarIcon(heading = 0, isAssigned = true, plate = '') {
  const bgColor = isAssigned ? '#F5C400' : '#FFFFFF';
  const strokeColor = '#24153F';
  const borderColor = isAssigned ? '#5427A8' : '#5427A8';
  const iconHtml = `
    <div style="
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
    ">
      <div style="
        width: 30px;
        height: 30px;
        transform: rotate(${heading}deg);
        transition: transform 0.4s ease-out;
        background: ${bgColor};
        border: 2px solid ${borderColor};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 3px 10px rgba(24,9,59,0.28);
      ">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2 16 8h1.5A1.5 1.5 0 0 1 19 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-9A1.5 1.5 0 0 1 6.5 8H8l4-6z"/>
          <path d="M7.5 12.5h9"/>
          <path d="M8 16.5h8"/>
        </svg>
      </div>
      ${plate && isAssigned ? `
        <div style="
          margin-top: 3px;
          background: #1E1236;
          color: #F5C400;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 8.5px;
          font-weight: 800;
          padding: 1px 5px;
          border-radius: 4px;
          border: 1px solid rgba(245,196,0,0.45);
          white-space: nowrap;
          letter-spacing: 0.4px;
          box-shadow: 0 2px 6px rgba(0,0,0,0.25);
        ">${plate}</div>
      ` : ''}
    </div>
  `;

  return L.divIcon({
    html: iconHtml,
    className: 'fg-drivo-car-icon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

export default function RealMap({
  pickupCoords = null,       // [lat, lng] or null
  destinationCoords = null,  // [lat, lng] or null
  driverCoords = null,       // [lat, lng, heading] or null
  driverPlate = 'TN 57 FG 5007',
  pickupName = 'Dindigul Junction',
  destName = 'Palani Road Bypass',
  tripState = 'idle',        // idle, arriving, in_progress, completed
  showRoute = true,
  height = '100%',
  interactive = true,
  onLocationSelect = null,
  onMapClick = null,
  onMapMoveEnd = null,
  className = '',
  safeTop = false,
  compact = false,
  onRouteMeta = null,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markersRef = useRef({ pickup: null, dest: null, driver: null, nearby: [] });
  const routeLayersRef = useRef([]);
  const onLocationSelectRef = useRef(onLocationSelect);
  const onMapClickRef = useRef(onMapClick);
  const onMapMoveEndRef = useRef(onMapMoveEnd);
  const userMovedRef = useRef(false);
  useEffect(() => { onLocationSelectRef.current = onLocationSelect; }, [onLocationSelect]);
  useEffect(() => { onMapClickRef.current = onMapClick; }, [onMapClick]);
  useEffect(() => { onMapMoveEndRef.current = onMapMoveEnd; }, [onMapMoveEnd]);

  const [mapStyle, setMapStyle] = useState('voyager'); // 'voyager' | 'dark'
  const [routeMeta, setRouteMeta] = useState(null);
  const [tileFallback, setTileFallback] = useState(false);
  const [routeError, setRouteError] = useState('');
  const mapboxToken = (import.meta.env?.VITE_MAPBOX_ACCESS_TOKEN || '').trim();

  // Default coordinate resolutions
  const pickup = pickupCoords || DINDIGUL_GEO.pickupDefault;
  const destination = destinationCoords || DINDIGUL_GEO.destDefault;

  // 1. Initialize Map Instance
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: pickup,
        zoom: 14,
        zoomControl: false,
        attributionControl: false,
        dragging: interactive,
        touchZoom: interactive,
        scrollWheelZoom: interactive,
      });

      mapInstanceRef.current = map;

      // Click callback (map surface taps only; floating controls stop propagation)
      map.on('click', (e) => {
        if (onLocationSelectRef.current) {
          onLocationSelectRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
        } else if (onMapClickRef.current) {
          onMapClickRef.current();
        }
      });

      // User drag -> moveend callback (guarded so programmatic setView/fitBounds never loops)
      map.on('dragstart', () => {
        userMovedRef.current = true;
      });
      map.on('moveend', () => {
        if (!userMovedRef.current) return;
        userMovedRef.current = false;
        if (onMapMoveEndRef.current) {
          const center = map.getCenter();
          onMapMoveEndRef.current({ lat: center.lat, lng: center.lng });
        }
      });
    }

    const containerEl = mapContainerRef.current;
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && containerEl) {
      resizeObserver = new ResizeObserver(() => {
        if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
      });
      resizeObserver.observe(containerEl);
    }
    const t1 = setTimeout(() => mapInstanceRef.current && mapInstanceRef.current.invalidateSize(), 160);
    const t2 = setTimeout(() => mapInstanceRef.current && mapInstanceRef.current.invalidateSize(), 550);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (resizeObserver) resizeObserver.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // 2. Tile style updater (Mapbox Streets / Navigation Night with CartoDB fallback)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const mountTileLayer = (useFallback = false) => {
      if (tileLayerRef.current) {
        map.removeLayer(tileLayerRef.current);
        tileLayerRef.current = null;
      }
      let errors = 0;
      const useMapbox = !useFallback && mapboxToken.startsWith('pk.');
      const styleId = mapStyle === 'dark' ? 'navigation-night-v1' : 'streets-v12';
      const tileUrl = useMapbox
        ? `https://api.mapbox.com/styles/v1/mapbox/${styleId}/tiles/256/{z}/{x}/{y}@2x?access_token=${encodeURIComponent(mapboxToken)}`
        : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

      const layer = L.tileLayer(tileUrl, {
        maxZoom: 19,
        tileSize: 256,
      }).addTo(map);

      if (useMapbox) {
        setTileFallback(false);
        layer.on('tileerror', (ev) => {
          errors += 1;
          if (errors >= 3) {
            console.warn('[RealMap] Mapbox tile errors reached threshold; falling back to OpenStreetMap tiles.', ev?.error || ev?.tile?.src || '');
            setTileFallback(true);
            mountTileLayer(true);
          }
        });
      } else if (useFallback) {
        setTileFallback(true);
      } else {
        console.warn('[RealMap] Mapbox token missing; using OpenStreetMap fallback tiles.');
        setTileFallback(true);
      }
      tileLayerRef.current = layer;
    };

    mountTileLayer(false);
  }, [mapStyle, mapboxToken]);

  // 3. Update Markers & Live Mapbox Road Traffic Route
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const clearRouteLayers = () => {
      routeLayersRef.current.forEach((l) => {
        try { map.removeLayer(l); } catch {}
      });
      routeLayersRef.current = [];
    };

    // A. Pickup Marker
    if (markersRef.current.pickup) map.removeLayer(markersRef.current.pickup);
    markersRef.current.pickup = L.marker(pickup, {
      icon: createPinIcon('pickup', pickupName),
    }).addTo(map);

    // B. Destination Marker
    if (markersRef.current.dest) map.removeLayer(markersRef.current.dest);
    if (showRoute) {
      markersRef.current.dest = L.marker(destination, {
        icon: createPinIcon('dest', destName),
      }).addTo(map);
    }

    // D. Moving Captain Driver Marker (only draw hardcoded idle Dindigul pins when near Dindigul)
    if (markersRef.current.driver) {
      map.removeLayer(markersRef.current.driver);
      markersRef.current.driver = null;
    }

    const isNearDindigul =
      Math.abs(Number(pickup[0]) - DINDIGUL_GEO.center[0]) < 0.25 &&
      Math.abs(Number(pickup[1]) - DINDIGUL_GEO.center[1]) < 0.25;

    const midPt = [(pickup[0] + destination[0]) / 2 + 0.002, (pickup[1] + destination[1]) / 2 - 0.002];
    const hasExplicitDriver = Boolean(driverCoords && Array.isArray(driverCoords));
    let currentDriverPos = hasExplicitDriver ? driverCoords : null;
    if (!currentDriverPos) {
      if (tripState === 'arriving') {
        currentDriverPos = [pickup[0] + 0.006, pickup[1] - 0.005, 135];
      } else if (tripState === 'in_progress') {
        currentDriverPos = [midPt[0], midPt[1], 80];
      } else if (tripState === 'arrived') {
        currentDriverPos = [pickup[0] + 0.0003, pickup[1] + 0.0002, 90];
      } else if (isNearDindigul) {
        currentDriverPos = [DINDIGUL_GEO.nearbyCaptains[0].lat, DINDIGUL_GEO.nearbyCaptains[0].lng, 45];
      }
    }

    if (currentDriverPos) {
      markersRef.current.driver = L.marker([currentDriverPos[0], currentDriverPos[1]], {
        icon: createCarIcon(currentDriverPos[2] || 0, true, driverPlate),
      }).addTo(map);
    }

    // E. Nearby Idle Captains (decorative non-interactive fleet pins — Dindigul region only)
    markersRef.current.nearby.forEach((m) => map.removeLayer(m));
    markersRef.current.nearby = [];

    if (isNearDindigul) {
      DINDIGUL_GEO.nearbyCaptains.slice(1).forEach((c) => {
        const nm = L.marker([c.lat, c.lng], {
          icon: createCarIcon(c.heading, false, c.plate),
          interactive: false,
          keyboard: false,
        }).addTo(map);
        markersRef.current.nearby.push(nm);
      });
    }

    // C. Real Road Directions & Traffic Polyline
    clearRouteLayers();
    let cancelled = false;
    if (showRoute) {
      const previewLine = L.polyline([pickup, midPt, destination], {
        color: '#5427A8',
        weight: 4,
        opacity: 0.65,
        dashArray: '8, 8',
      }).addTo(map);
      routeLayersRef.current.push(previewLine);

      setRouteError('');
      fetch(
        `${getServerBase()}/api/routes/directions?origin=${pickup[0]},${pickup[1]}&destination=${destination[0]},${destination[1]}`
      )
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`Directions HTTP ${r.status}`);
          }
          return r.json();
        })
        .then((data) => {
          if (cancelled || !mapInstanceRef.current) return;
          if (!data?.route) {
            throw new Error('Empty route response');
          }
          setRouteError('');
          const rt = data.route;
          const metaPayload = {
            distanceKm: rt.distanceKm,
            durationMin: rt.durationMin,
            summary: rt.summary,
            provider: rt.provider,
          };
          setRouteMeta(metaPayload);
          if (typeof onRouteMeta === 'function') {
            onRouteMeta(metaPayload);
          }
          clearRouteLayers();

          if (Array.isArray(rt.trafficSegments) && rt.trafficSegments.length) {
            rt.trafficSegments.forEach((seg) => {
              if (!seg.points || seg.points.length < 2) return;
              const latLngs = seg.points.map((pt) => [pt.lat, pt.lng]);
              const casing = L.polyline(latLngs, { color: '#1E1236', weight: 8, opacity: 0.85, lineCap: 'round', lineJoin: 'round' }).addTo(map);
              const line = L.polyline(latLngs, { color: seg.color || '#10B981', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(map);
              routeLayersRef.current.push(casing, line);
            });
          } else if (Array.isArray(rt.coordinates) && rt.coordinates.length > 1) {
            const latLngs = rt.coordinates.map((pt) => [pt.lat, pt.lng]);
            const line = L.polyline(latLngs, { color: '#10B981', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(map);
            routeLayersRef.current.push(line);
          }

          const allPts = [pickup, destination];
          if (currentDriverPos && (hasExplicitDriver || tripState !== 'idle')) {
            allPts.push([currentDriverPos[0], currentDriverPos[1]]);
          }
          if (Array.isArray(rt.coordinates) && rt.coordinates.length > 1) {
            allPts.push([rt.coordinates[0].lat, rt.coordinates[0].lng]);
            allPts.push([rt.coordinates[Math.floor(rt.coordinates.length / 2)].lat, rt.coordinates[Math.floor(rt.coordinates.length / 2)].lng]);
          }
          map.fitBounds(L.latLngBounds(allPts), { padding: [44, 44], maxZoom: 16 });
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('[RealMap] Directions fetch failed:', err?.message || err);
          setRouteError('Route unavailable · approx preview');
        });

      const initialBoundPts = [pickup, destination];
      if (currentDriverPos && (hasExplicitDriver || tripState !== 'idle')) {
        initialBoundPts.push([currentDriverPos[0], currentDriverPos[1]]);
      }
      const bounds = L.latLngBounds(initialBoundPts);
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 });
    } else {
      setRouteMeta(null);
      map.setView(pickup, 15);
    }

    return () => {
      cancelled = true;
    };
  }, [pickupCoords?.[0], pickupCoords?.[1], destinationCoords?.[0], destinationCoords?.[1], tripState, pickupName, destName, showRoute]);

  // 4. Fast Real-Time Driver Marker Position Updater (moves smoothly without refetching route)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !Array.isArray(driverCoords)) return;
    const lat = Number(driverCoords[0]);
    const lng = Number(driverCoords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const heading = Number(driverCoords[2]) || 0;
    if (markersRef.current.driver) {
      markersRef.current.driver.setLatLng([lat, lng]);
      markersRef.current.driver.setIcon(createCarIcon(heading, true, driverPlate));
    } else {
      markersRef.current.driver = L.marker([lat, lng], {
        icon: createCarIcon(heading, true, driverPlate),
      }).addTo(map);
    }
  }, [driverCoords?.[0], driverCoords?.[1], driverCoords?.[2], driverPlate]);

  const handleZoomIn = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (mapInstanceRef.current) mapInstanceRef.current.zoomIn();
  };
  const handleZoomOut = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (mapInstanceRef.current) mapInstanceRef.current.zoomOut();
  };
  const handleRecenter = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo(pickup, 15, { duration: 1 });
    }
  };

  return (
    <div className={`relative w-full overflow-hidden select-none ${className}`} style={{ height, minHeight: '220px' }}>
      {/* Real Map Canvas */}
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />

      {/* Floating Map Controls */}
      <div
        style={{
          position: 'absolute',
          right: 12,
          top: safeTop ? 'calc(64px + env(safe-area-inset-top, 0px))' : 12,
          zIndex: 400,
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        {/* Style Toggle */}
        <button
          type="button"
          aria-label="Toggle map style"
          onClick={(e) => {
            e.stopPropagation();
            setMapStyle((s) => (s === 'voyager' ? 'dark' : 'voyager'));
          }}
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '24px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#1E1236',
          }}
          title="Toggle Street / Dark Map"
        >
          <Layers size={18} />
        </button>

        {/* Recenter Pin */}
        <button
          type="button"
          aria-label="Recenter map on pickup"
          onClick={handleRecenter}
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '24px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#4F46E5',
          }}
          title="Recenter on Pickup"
        >
          <Crosshair size={18} />
        </button>

        {/* Zoom In */}
        <button
          type="button"
          aria-label="Zoom in"
          onClick={handleZoomIn}
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '24px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#1E1236',
          }}
        >
          <Plus size={18} />
        </button>

        {/* Zoom Out */}
        <button
          type="button"
          aria-label="Zoom out"
          onClick={handleZoomOut}
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '24px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#1E1236',
          }}
        >
          <Minus size={18} />
        </button>
      </div>

      {/* Dindigul Live GPS Badge */}
      {!compact && (
        <div
          style={{
            position: 'absolute',
            left: 12,
            bottom: safeTop ? 24 : 12,
            zIndex: 400,
            backgroundColor: 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(8px)',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 10px rgba(0,0,0,0.08)',
            borderRadius: '20px',
            padding: '4px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: routeError || tileFallback ? '#F59E0B' : '#10B981', display: 'inline-block', boxShadow: routeError || tileFallback ? '0 0 6px #F59E0B' : '0 0 6px #10B981' }} />
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#1E293B' }}>
            {routeError
              ? routeError
              : routeMeta
                ? `${routeMeta.durationMin} min · ${routeMeta.distanceKm} km${tileFallback ? ' · Fallback tiles' : ''}`
                : (mapboxToken.startsWith('pk.') && !tileFallback ? 'Mapbox Live' : 'Fallback map tiles')}
          </span>
        </div>
      )}
    </div>
  );
}
