// Shared Trip Fare, Distance, Share & Offline Queue Helpers for FG DRIVO
import { RideXAPI } from '../services/api.js';

const TAX_RATE = 0.05;
const PLATFORM_FEE = 15;
const PROMO_DISCOUNT = 20;

export function computeRoadEstimate(originCoords, destCoords) {
  if (!Array.isArray(originCoords) || !Array.isArray(destCoords)) {
    return { distanceKm: 4.5, durationMin: 14, summary: 'City Route', isEstimate: true };
  }
  const [lat1, lon1] = originCoords.map(Number);
  const [lat2, lon2] = destCoords.map(Number);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) {
    return { distanceKm: 4.5, durationMin: 14, summary: 'City Route', isEstimate: true };
  }
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const straight = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const roadKm = Math.max(0.8, Number((straight * 1.28).toFixed(2)));
  const durMin = Math.max(4, Math.round(roadKm * 2.8));
  return { distanceKm: roadKm, durationMin: durMin, summary: 'Estimated City Route', isEstimate: true };
}

export function calculateVehicleFare(vehicle, distanceKm, durationMin, overrideTotal = null) {
  const safeDist = Math.max(0.5, Number(distanceKm) || 4.5);
  const safeDur = Math.max(2, Math.round(Number(durationMin) || Math.round(safeDist * 2.8)));
  const baseFare = Number(vehicle?.baseFare ?? 69);
  const perKm = Number(vehicle?.perKm ?? 15);
  const perMin = Number(vehicle?.perMin ?? 2.0);
  const distanceFare = Math.round(safeDist * perKm);
  const timeFare = Math.round(safeDur * perMin);
  const subtotal = baseFare + distanceFare + timeFare + PLATFORM_FEE;
  const taxes = Math.round(subtotal * TAX_RATE);
  const discount = PROMO_DISCOUNT;
  const computedTotal = Math.max(baseFare, Math.round(subtotal + taxes - discount));
  const finalTotal = overrideTotal && Number(overrideTotal) > 0 ? Math.round(Number(overrideTotal)) : computedTotal;
  return {
    distanceKm: Number(safeDist.toFixed(2)),
    durationMin: safeDur,
    baseFare,
    distanceFare,
    timeFare,
    platformFee: PLATFORM_FEE,
    taxes,
    discount,
    negotiatedAdjustment: finalTotal !== computedTotal ? finalTotal - computedTotal : 0,
    estimatedTotal: computedTotal,
    total: finalTotal,
  };
}

export async function shareLiveTripLink({ rideId, pickup, destination, driverName, licensePlate }) {
  let shareUrl = '';
  let backendErr = '';

  if (rideId) {
    try {
      const res = await RideXAPI.shareRideTrip(rideId);
      if (res && res.success && res.shareUrl) {
        shareUrl = res.shareUrl;
      }
    } catch (err) {
      backendErr = err?.message || 'Unable to generate live tracking link';
    }
  }

  if (!shareUrl) {
    return {
      ok: false,
      error: backendErr || 'Live trip sharing requires an active confirmed booking.',
    };
  }

  const shareText = `Track my FG DRIVO ride (${rideId || 'Active'}): ${pickup || 'Pickup'} -> ${destination || 'Drop'}${driverName ? ` with ${driverName}` : ''}${licensePlate ? ` (${licensePlate})` : ''}. Live status: ${shareUrl}`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        title: 'FG DRIVO Live Trip Tracking',
        text: shareText,
        url: shareUrl,
      });
      return { ok: true, method: 'native_share', url: shareUrl, message: 'Live trip link shared.' };
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, cancelled: true, url: shareUrl, error: 'Share sheet cancelled.' };
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      return { ok: true, method: 'clipboard', url: shareUrl, message: 'Tracking link copied to clipboard.' };
    }
  } catch { /* fall through to manual display */ }

  return {
    ok: true,
    method: 'manual',
    url: shareUrl,
    message: 'Copy the live tracking link below to share:',
  };
}
