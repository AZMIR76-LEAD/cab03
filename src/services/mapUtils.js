// Pure helpers for map coordinate normalization and place geocoding

export function resolveDriverCoords(driverPosition) {
  if (!driverPosition) return null;

  if (Array.isArray(driverPosition) && driverPosition.length >= 2) {
    const lat = Number(driverPosition[0]);
    const lng = Number(driverPosition[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const heading = Number(driverPosition[2]);
    return [lat, lng, Number.isFinite(heading) ? heading : 45];
  }

  if (
    typeof driverPosition === 'object' &&
    driverPosition.lat !== undefined &&
    driverPosition.lng !== undefined
  ) {
    const lat = Number(driverPosition.lat);
    const lng = Number(driverPosition.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const heading = Number(driverPosition.heading);
    return [lat, lng, Number.isFinite(heading) ? heading : 45];
  }

  if (typeof driverPosition === 'object' && typeof driverPosition.x === 'number') {
    const y = typeof driverPosition.y === 'number' ? driverPosition.y : 70;
    const angle = Number(driverPosition.angle);
    return [
      10.3644 + (y - 70) * -0.0005,
      77.9702 + (driverPosition.x - 38) * 0.0005,
      Number.isFinite(angle) ? angle : 45,
    ];
  }

  return null;
}

export function normalizeDriverCoordsArray(coords) {
  if (!coords) return null;
  if (Array.isArray(coords) && coords.length >= 2) {
    const lat = Number(coords[0]);
    const lng = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const heading = coords.length >= 3 ? Number(coords[2]) : NaN;
    return Number.isFinite(heading) ? [lat, lng, heading] : [lat, lng];
  }
  const src = coords.coords || coords.driverCoords || coords;
  if (!src || typeof src !== 'object') return null;
  const lat = Number(src.lat ?? src.latitude);
  const lng = Number(src.lng ?? src.lon ?? src.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const heading = Number(src.heading ?? coords.heading);
  return Number.isFinite(heading) ? [lat, lng, heading] : [lat, lng];
}

export function resolveRideMapEndpoints({
  ride = null,
  pickupCoords = null,
  destinationCoords = null,
  pickupName = '',
  destinationName = '',
} = {}) {
  const rpLat = Number(ride?.pickupCoords?.lat);
  const rpLng = Number(ride?.pickupCoords?.lng);
  const rdLat = Number(ride?.destinationCoords?.lat);
  const rdLng = Number(ride?.destinationCoords?.lng);

  const fallbackPickupLat = Array.isArray(pickupCoords) && Number.isFinite(Number(pickupCoords[0]))
    ? Number(pickupCoords[0])
    : 10.3644;
  const fallbackPickupLng = Array.isArray(pickupCoords) && Number.isFinite(Number(pickupCoords[1]))
    ? Number(pickupCoords[1])
    : 77.9702;
  const fallbackDestLat = Array.isArray(destinationCoords) && Number.isFinite(Number(destinationCoords[0]))
    ? Number(destinationCoords[0])
    : 10.3812;
  const fallbackDestLng = Array.isArray(destinationCoords) && Number.isFinite(Number(destinationCoords[1]))
    ? Number(destinationCoords[1])
    : 77.9480;

  return {
    pickup: {
      name: ride?.pickup || pickupName || 'Pickup',
      lat: Number.isFinite(rpLat) ? rpLat : fallbackPickupLat,
      lng: Number.isFinite(rpLng) ? rpLng : fallbackPickupLng,
    },
    destination: {
      name: ride?.destination || destinationName || 'Destination',
      lat: Number.isFinite(rdLat) ? rdLat : fallbackDestLat,
      lng: Number.isFinite(rdLng) ? rdLng : fallbackDestLng,
    },
  };
}

export async function searchPlacesFromApi({
  query,
  lat = 10.3673,
  lng = 77.9803,
  serverBase = '',
  fetchImpl = globalThis.fetch,
}) {
  const cleanQ = String(query || '').trim();
  if (cleanQ.length < 2) {
    return { ok: true, places: [], error: '' };
  }
  const url = `${serverBase}/api/routes/search?q=${encodeURIComponent(cleanQ)}&lat=${lat}&lng=${lng}`;
  const res = await fetchImpl(url);
  if (!res || !res.ok) {
    return {
      ok: false,
      places: [],
      error: `Place search failed (${res?.status || 'network error'}). Please try again.`,
    };
  }
  const data = await res.json().catch(() => null);
  const places = Array.isArray(data?.places)
    ? data.places.filter((p) => Number.isFinite(Number(p?.lat)) && Number.isFinite(Number(p?.lng)))
    : [];
  return { ok: true, places, error: '' };
}

export async function geocodePlaceQuery({
  query,
  lat = 10.3673,
  lng = 77.9803,
  serverBase = '',
  fetchImpl = globalThis.fetch,
}) {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) {
    return { ok: false, place: null, error: 'Please enter a location or pick a suggestion.' };
  }
  if (cleanQ.length < 2) {
    return { ok: false, place: null, error: 'Enter at least 2 characters or select a suggested place.' };
  }
  try {
    const result = await searchPlacesFromApi({ query: cleanQ, lat, lng, serverBase, fetchImpl });
    if (!result.ok) {
      return { ok: false, place: null, error: result.error };
    }
    const top = result.places[0];
    if (!top) {
      return {
        ok: false,
        place: null,
        error: `No coordinates found for "${cleanQ}". Please select a suggested place from the list.`,
      };
    }
    return {
      ok: true,
      place: {
        ...top,
        name: top.name || cleanQ,
        lat: Number(top.lat),
        lng: Number(top.lng),
      },
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      place: null,
      error: err?.message || 'Unable to reach location search. Please pick a suggested place.',
    };
  }
}
