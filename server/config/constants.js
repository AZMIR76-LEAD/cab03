// FG DRIVO Enterprise Mobility Engine
// System Constants & Regional Master Configurations

export const CITY_INFO = {
  name: 'Dindigul',
  state: 'Tamil Nadu',
  country: 'India',
  rtoCode: 'TN 57',
  centerCoords: {
    lat: 10.3673,
    lng: 77.9803,
  },
  bounds: {
    minX: 10,
    maxX: 90,
    minY: 10,
    maxY: 90,
  },
};

export const VEHICLE_PRICING = {
  mini: {
    id: 'mini',
    name: 'FG DRIVO Mini',
    subtitle: 'Compact hatchback for quick city hops',
    base: 45,
    perKm: 12,
    perMin: 1.5,
    capacity: 4,
    luggage: 2,
    icon: 'car-compact',
  },
  sedan: {
    id: 'sedan',
    name: 'FG DRIVO Sedan',
    subtitle: 'Comfortable air-conditioned sedan',
    base: 69,
    perKm: 15,
    perMin: 2.0,
    capacity: 4,
    luggage: 3,
    icon: 'car',
  },
  suv: {
    id: 'suv',
    name: 'FG DRIVO SUV',
    subtitle: 'Spacious 6-seater for family & outstation',
    base: 99,
    perKm: 21,
    perMin: 2.5,
    capacity: 6,
    luggage: 5,
    icon: 'truck',
  },
  premium: {
    id: 'premium',
    name: 'FG DRIVO Premium',
    subtitle: 'Luxury executive sedans with top-rated captains',
    base: 149,
    perKm: 28,
    perMin: 3.5,
    capacity: 4,
    luggage: 4,
    icon: 'star',
  },
};

export const RIDE_STATUSES = {
  FINDING_DRIVER: 'finding_driver',
  DRIVER_ASSIGNED: 'driver_assigned',
  DRIVER_ARRIVING: 'driver_arriving',
  DRIVER_ARRIVED: 'driver_arrived',
  TRIP_STARTED: 'trip_started',
  TRIP_IN_PROGRESS: 'trip_in_progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

export const RIDE_LIFECYCLE_STEPS = [
  RIDE_STATUSES.FINDING_DRIVER,
  RIDE_STATUSES.DRIVER_ASSIGNED,
  RIDE_STATUSES.DRIVER_ARRIVING,
  RIDE_STATUSES.DRIVER_ARRIVED,
  RIDE_STATUSES.TRIP_STARTED,
  RIDE_STATUSES.TRIP_IN_PROGRESS,
  RIDE_STATUSES.COMPLETED,
];

export const TAX_RATE = 0.05; // 5% GST for mobility
export const PLATFORM_FEE = 15.0; // ₹15 platform booking fee
export const DEFAULT_PROMO_DISCOUNT = 20.0; // ₹20 first ride / loyalty discount
export const DRIVER_COMMISSION_RATE = 0.10; // Authoritative 10% platform fee on fare (0% on driver tips)

export const ACTIVE_DRIVER_TRIP_STATUSES = new Set([
  RIDE_STATUSES.DRIVER_ASSIGNED,
  'accepted',
  RIDE_STATUSES.DRIVER_ARRIVING,
  RIDE_STATUSES.DRIVER_ARRIVED,
  RIDE_STATUSES.TRIP_STARTED,
  RIDE_STATUSES.TRIP_IN_PROGRESS,
  'in_progress',
]);

export function findActiveRideForDriver(rides = [], phoneOrDigits = '', excludeRideId = '') {
  const cleanPhone = String(phoneOrDigits || '').replace(/\D/g, '').slice(-10);
  const driverId = cleanPhone ? `DRV-${cleanPhone.slice(-4)}` : '';
  if (!cleanPhone) return null;
  return (Array.isArray(rides) ? rides : []).find((r) => {
    if (!r) return false;
    if (excludeRideId && r.id === excludeRideId) return false;
    if (!ACTIVE_DRIVER_TRIP_STATUSES.has(String(r.status || '').toLowerCase())) return false;
    const assignedPhone = String(r.driver?.phone || '').replace(/\D/g, '').slice(-10);
    if (assignedPhone) return assignedPhone === cleanPhone;
    return Boolean(driverId && r.driver?.id === driverId);
  }) || null;
}

export function computeDriverEarningsSummary(fare = 0, tipAmount = 0, commissionRate = DRIVER_COMMISSION_RATE) {
  const baseFare = Math.max(0, Math.round(Number(fare) || 0));
  const tip = Math.max(0, Math.round(Number(tipAmount) || 0));
  const platformFee = Number((baseFare * commissionRate).toFixed(2));
  const fareNet = Number((baseFare - platformFee).toFixed(2));
  const netEarnings = Number((fareNet + tip).toFixed(2));
  const grossCollected = Number((baseFare + tip).toFixed(2));
  return {
    fare: baseFare,
    tipAmount: tip,
    commissionRate,
    platformFee,
    netEarnings,
    grossCollected,
  };
}

export const SUPPORT_INFO = {
  hotline: '+91 451 242 8800',
  tel: '+914512428800',
  hours: '24/7',
};
