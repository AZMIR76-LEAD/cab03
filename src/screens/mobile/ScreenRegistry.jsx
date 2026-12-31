import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft, Search, MapPin, Navigation, Clock, Shield, Star, Phone, MessageSquare,
  Share2, AlertTriangle, Check, CheckCircle2, ChevronRight, Plus, Minus, Trash2, Edit3,
  CreditCard, Smartphone, Wallet as WalletIcon, Banknote, Bell, HelpCircle, Settings as SettingsIcon,
  User, Car, Heart, Briefcase, Home, ShieldAlert, Award, FileText, Download,
  ExternalLink, RotateCcw, Compass, Eye, EyeOff, Radio, Lock, LogOut, Sliders, Zap, Sparkles,
  Calendar, ChevronDown, ArrowRight, ShieldCheck, SlidersHorizontal, Mic, Tag, Headphones, Crosshair, Bus,
  LogIn, UserPlus, Mail, X, Delete, Camera, Image as ImageIcon
} from 'lucide-react';
import RideXLogo from '../../components/common/RideXLogo';
import FGDrivoIntroSplash from '../../components/splash/FGDrivoIntroSplash';
import FGDrivoOnboarding from '../../components/onboarding/FGDrivoOnboarding';
import MapCanvas from '../../components/common/MapCanvas';
import DriverChatDrawer from '../../components/common/DriverChatDrawer';
import DriverCallModal from '../../components/common/DriverCallModal';
import {
  BRAND, VEHICLE_CATEGORIES, CURRENT_USER, MOCK_DRIVER, SAVED_LOCATIONS,
  POPULAR_DESTINATIONS, RIDE_HISTORY, WALLET_DATA, NOTIFICATIONS_DATA,
  EMERGENCY_CONTACTS, FAQ_ITEMS
} from '../../data/mockData';
import { Capacitor } from '@capacitor/core';
import { RideXAPI, getServerBase } from '../../services/api';
import { socketService } from '../../services/socket';
import { sounds } from '../../utils/soundEffects';
import { DeviceLocation, DEFAULT_FALLBACK_LOCATION } from '../../services/deviceLocation';
import { FirebaseAuthService, isFirebaseConfigured } from '../../services/firebase';
import { useAppSettings, getAppSettings, tr } from '../../utils/appSettings';
import { computeRoadEstimate, calculateVehicleFare, shareLiveTripLink } from '../../utils/tripHelpers';
import {
  normalizeDriverCoordsArray,
  resolveRideMapEndpoints,
  searchPlacesFromApi,
  geocodePlaceQuery,
} from '../../services/mapUtils';

// Global Bargaining State & Location Coordinates
export let GLOBAL_BARGAIN_FARE = null;
export let GLOBAL_SELECTED_PAYMENT = 'pm-upi';
export let GLOBAL_PICKUP_LOCATION = '';
export let GLOBAL_PICKUP_COORDS = [10.3644, 77.9702];
export let GLOBAL_USER_GPS_COORDS = null;
export let GLOBAL_DESTINATION_LOCATION = '';
export let GLOBAL_DESTINATION_COORDS = null;
export let GLOBAL_GPS_META = { isFallback: false, permission: 'prompt', reason: '', accuracy: null };
export let GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
export let GLOBAL_SELECTED_HISTORY_RIDE = null;
export let GLOBAL_LAST_RECEIPT = null;
export let GLOBAL_PAYMENT_RETURN_SCREEN = 's13_fare_estimate';
export let GLOBAL_USER_PHONE = '';
export let GLOBAL_USER_NAME = '';
export let GLOBAL_USER_EMAIL = '';
export let GLOBAL_USER_DOB = '';
export let GLOBAL_AUTH_MODE = 'signup';
export let GLOBAL_FIREBASE_CONFIRMATION = null;
export let GLOBAL_LATEST_OTP = '';
export let GLOBAL_ACTIVE_RIDE = null;
export let GLOBAL_ACTIVE_DRIVER = null;
export let GLOBAL_ACTIVE_RIDE_NOTICE = null;
let GLOBAL_MANUAL_PICKUP_LOCKED = false;

export function persistLastReceipt(receipt) {
  if (!receipt) return;
  GLOBAL_LAST_RECEIPT = receipt;
  try {
    const str = JSON.stringify(receipt);
    if (typeof localStorage !== 'undefined') localStorage.setItem('fg_last_receipt', str);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_last_receipt', str);
  } catch (e) { }
}

export function persistBookingDraft(extra = {}) {
  try {
    const draft = {
      pickup: extra.pickup !== undefined ? extra.pickup : GLOBAL_PICKUP_LOCATION,
      pickupCoords: extra.pickupCoords !== undefined ? extra.pickupCoords : GLOBAL_PICKUP_COORDS,
      destination: extra.destination !== undefined ? extra.destination : GLOBAL_DESTINATION_LOCATION,
      destinationCoords: extra.destinationCoords !== undefined ? extra.destinationCoords : GLOBAL_DESTINATION_COORDS,
      routeMeta: extra.routeMeta !== undefined ? extra.routeMeta : GLOBAL_ROUTE_META,
      bargainFare: extra.bargainFare !== undefined ? extra.bargainFare : GLOBAL_BARGAIN_FARE,
      selectedPayment: extra.selectedPayment !== undefined ? extra.selectedPayment : GLOBAL_SELECTED_PAYMENT,
      savedAt: Date.now(),
    };
    const str = JSON.stringify(draft);
    if (typeof localStorage !== 'undefined') localStorage.setItem('fg_booking_draft', str);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_booking_draft', str);
  } catch (e) { }
}

function hydrateBookingDraft() {
  try {
    const raw =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_booking_draft')) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('fg_booking_draft'));
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        if (d.pickup) GLOBAL_PICKUP_LOCATION = d.pickup;
        if (Array.isArray(d.pickupCoords) && d.pickupCoords.length === 2) GLOBAL_PICKUP_COORDS = d.pickupCoords;
        if (d.destination) GLOBAL_DESTINATION_LOCATION = d.destination;
        if (Array.isArray(d.destinationCoords) && d.destinationCoords.length === 2) GLOBAL_DESTINATION_COORDS = d.destinationCoords;
        if (d.routeMeta && d.routeMeta.distanceKm) GLOBAL_ROUTE_META = d.routeMeta;
        if (Number.isFinite(Number(d.bargainFare)) && Number(d.bargainFare) > 0) GLOBAL_BARGAIN_FARE = Number(d.bargainFare);
        if (d.selectedPayment) GLOBAL_SELECTED_PAYMENT = d.selectedPayment;
      }
    }
    const rawRec =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_last_receipt')) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('fg_last_receipt'));
    if (rawRec) {
      const r = JSON.parse(rawRec);
      if (r && r.rideId) GLOBAL_LAST_RECEIPT = r;
    }
  } catch (e) { }
}
hydrateBookingDraft();

export function clearActiveRideNotice() {
  GLOBAL_ACTIVE_RIDE_NOTICE = null;
}

export function setDriverCancelledNotice(message) {
  GLOBAL_ACTIVE_RIDE_NOTICE = {
    type: 'driver_cancelled',
    message: message || 'Driver cancelled the ride. Please request another nearby cab.',
    at: Date.now(),
  };
}

export function setGlobalDestinationCoords(coords) {
  if (Array.isArray(coords) && coords.length === 2) {
    GLOBAL_DESTINATION_COORDS = coords;
    persistBookingDraft({ destinationCoords: coords });
  }
}

function persistCustomerRideSnapshot(ride) {
  if (!ride || !ride.id) return;
  GLOBAL_ACTIVE_RIDE = ride;
  if (ride.driver) setGlobalActiveDriver(ride.driver);
  try {
    const str = JSON.stringify(ride);
    if (typeof localStorage !== 'undefined') localStorage.setItem('fg_active_ride', str);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_active_ride', str);
  } catch (e) { }
}

export function getActiveRideSnapshot() {
  if (GLOBAL_ACTIVE_RIDE && GLOBAL_ACTIVE_RIDE.id) return GLOBAL_ACTIVE_RIDE;
  try {
    const raw =
      (typeof localStorage !== 'undefined' && localStorage.getItem('fg_active_ride')) ||
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_active_ride'));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id) {
        GLOBAL_ACTIVE_RIDE = parsed;
        return parsed;
      }
    }
  } catch (e) { }
  return null;
}

export function restoreCustomerActiveRide(ride) {
  if (!ride || !ride.id) return null;
  GLOBAL_ACTIVE_RIDE = ride;
  if (ride.pickup) GLOBAL_PICKUP_LOCATION = ride.pickup;
  if (ride.destination) GLOBAL_DESTINATION_LOCATION = ride.destination;
  if (ride.pickupCoords?.lat && ride.pickupCoords?.lng) {
    GLOBAL_PICKUP_COORDS = [Number(ride.pickupCoords.lat), Number(ride.pickupCoords.lng)];
  }
  if (ride.destinationCoords?.lat && ride.destinationCoords?.lng) {
    GLOBAL_DESTINATION_COORDS = [Number(ride.destinationCoords.lat), Number(ride.destinationCoords.lng)];
  }
  if (ride.distanceKm && ride.durationMin) {
    setRouteEstimateMeta({
      distanceKm: ride.distanceKm,
      durationMin: ride.durationMin,
      summary: ride.route?.summary || 'Confirmed Route',
      provider: ride.route?.provider || 'route',
    });
  }
  if (ride.fare) GLOBAL_BARGAIN_FARE = Number(ride.fare);
  if (ride.driver) setGlobalActiveDriver(ride.driver);
  try {
    const str = JSON.stringify(ride);
    if (typeof localStorage !== 'undefined') localStorage.setItem('fg_active_ride', str);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_active_ride', str);
  } catch (e) { }
  socketService.subscribeToRide(ride.id);

  const st = String(ride.status || '').toLowerCase();
  if (st === 'finding_driver' || st === 'offered') return 's14_finding_driver';
  if (st === 'driver_assigned' || st === 'accepted') return 's15_driver_assigned';
  if (st === 'driver_arrived') return 's17_driver_arrived';
  if (st === 'trip_started' || st === 'trip_in_progress' || st === 'in_progress') return 's19_trip_in_progress';
  if (st === 'completed' && ride.paymentStatus !== 'Paid') return 's20_trip_completed';
  if (st === 'completed' && ride.paymentStatus === 'Paid') {
    const fareNum = Number(ride.fare || GLOBAL_BARGAIN_FARE || 0);
    const tipNum = Number(ride.tipAmount || 0);
    persistLastReceipt({
      rideId: ride.id,
      distanceKm: ride.distanceKm || GLOBAL_ROUTE_META?.distanceKm || 5,
      durationMin: ride.durationMin || GLOBAL_ROUTE_META?.durationMin || 15,
      fare: fareNum,
      tipAmount: tipNum,
      total: fareNum + tipNum,
      platformFee: Number.isFinite(Number(ride.platformFee)) ? Number(ride.platformFee) : Number((fareNum * 0.10).toFixed(2)),
      driverEarnings: Number.isFinite(Number(ride.driverEarnings)) ? Number(ride.driverEarnings) : Number(((fareNum * 0.90) + tipNum).toFixed(2)),
      paymentMethod: ride.paymentMethod || 'UPI',
      paymentStatus: 'Paid',
      transactionId: ride.transactionId || '',
    });
    return 's23_receipt';
  }
  return null;
}

export function clearCustomerActiveRide() {
  GLOBAL_ACTIVE_RIDE = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('fg_active_ride');
      localStorage.removeItem('fg_booking_draft');
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('fg_active_ride');
      sessionStorage.removeItem('fg_booking_draft');
    }
  } catch (e) { }
}

export function setRouteEstimateMeta(meta) {
  if (!meta) return;
  const dist = Number(meta.distanceKm);
  const dur = Math.round(Number(meta.durationMin));
  if (Number.isFinite(dist) && dist > 0) {
    GLOBAL_ROUTE_META = {
      distanceKm: Number(dist.toFixed(2)),
      durationMin: Number.isFinite(dur) && dur > 0 ? dur : Math.max(4, Math.round(dist * 2.8)),
      summary: meta.summary || GLOBAL_ROUTE_META?.summary || 'Fastest Route',
      provider: meta.provider || 'route',
    };
    persistBookingDraft({ routeMeta: GLOBAL_ROUTE_META });
  }
}

export function getCurrentRouteMetrics() {
  if (GLOBAL_ACTIVE_RIDE?.distanceKm && GLOBAL_ACTIVE_RIDE?.durationMin) {
    return {
      distanceKm: Number(GLOBAL_ACTIVE_RIDE.distanceKm),
      durationMin: Number(GLOBAL_ACTIVE_RIDE.durationMin),
      summary: GLOBAL_ACTIVE_RIDE.route?.summary || GLOBAL_ROUTE_META?.summary || 'Confirmed Route',
    };
  }
  if (GLOBAL_ROUTE_META?.distanceKm && GLOBAL_ROUTE_META?.durationMin) {
    return GLOBAL_ROUTE_META;
  }
  const dest = GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480];
  return computeRoadEstimate(GLOBAL_PICKUP_COORDS, dest);
}

export function applyAutoGpsFix(lat, lng, fullAddress = '', force = false, extraMeta = {}) {
  const isFallbackFix = Boolean(extraMeta?.isFallback);
  if (extraMeta && typeof extraMeta === 'object') {
    GLOBAL_GPS_META = {
      isFallback: isFallbackFix,
      permission: extraMeta.permission || (isFallbackFix ? 'denied' : 'granted'),
      reason: extraMeta.reason || '',
      accuracy: extraMeta.accuracy ?? null,
    };
  }
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    const coords = [Number(lat), Number(lng)];
    if (!isFallbackFix) {
      GLOBAL_USER_GPS_COORDS = coords;
    }
    if (force) GLOBAL_MANUAL_PICKUP_LOCKED = false;
    if (!GLOBAL_MANUAL_PICKUP_LOCKED || force) {
      GLOBAL_PICKUP_COORDS = coords;
      if (fullAddress) {
        GLOBAL_PICKUP_LOCATION = String(fullAddress).split(',').slice(0, 2).join(',').trim();
      } else if (isFallbackFix && !GLOBAL_PICKUP_LOCATION) {
        GLOBAL_PICKUP_LOCATION = 'Approximate Zone (Enable GPS)';
      } else if (!GLOBAL_PICKUP_LOCATION) {
        GLOBAL_PICKUP_LOCATION = `${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`;
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fg:gps-updated', {
      detail: {
        coords: GLOBAL_PICKUP_COORDS,
        userCoords: GLOBAL_USER_GPS_COORDS,
        address: GLOBAL_PICKUP_LOCATION,
        gpsMeta: GLOBAL_GPS_META,
      },
    }));
  }
}

export function setGlobalActiveDriver(driver) {
  if (!driver) return;
  GLOBAL_ACTIVE_DRIVER = {
    id: driver.id || driver.driverId || 'DRV-1234',
    name: driver.name || driver.driverName || 'Driver Partner',
    phone: driver.phone || '+91 98765 43210',
    rating: Number(driver.rating) || 4.8,
    tripsCount: driver.tripsCount || 150,
    avatar: driver.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
    vehicle: driver.vehicle && typeof driver.vehicle === 'object' ? driver.vehicle : {
      model: driver.vehicleModel || driver.vehicleType || 'SUV',
      category: (driver.vehicleModel || 'suv').toLowerCase(),
      licensePlate: driver.vehicleNumber || driver.licensePlate || 'KA 01 AB 1234',
    },
    vehicleModel: (driver.vehicle && typeof driver.vehicle === 'object' ? driver.vehicle.model : null) || driver.vehicleModel || driver.vehicleType || 'SUV',
    vehicleNumber: (driver.vehicle && typeof driver.vehicle === 'object' ? driver.vehicle.licensePlate : null) || driver.vehicleNumber || driver.licensePlate || 'KA 01 AB 1234',
  };
  try {
    localStorage.setItem('fg_active_driver', JSON.stringify(GLOBAL_ACTIVE_DRIVER));
  } catch (e) { }
}

export function getActiveDriver() {
  const fallback = {
    id: 'DRV-1234',
    name: 'Driver Partner',
    phone: '+91 98765 43210',
    rating: 4.8,
    tripsCount: 150,
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
    vehicle: {
      model: 'SUV',
      category: 'suv',
      licensePlate: 'KA 01 AB 1234',
    },
    vehicleModel: 'SUV',
    vehicleNumber: 'KA 01 AB 1234',
  };
  let d = GLOBAL_ACTIVE_DRIVER;
  if (!d) {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('fg_active_driver') : null;
      if (raw) d = JSON.parse(raw);
    } catch (e) { }
  }
  if (!d) return fallback;
  return {
    ...fallback,
    ...d,
    avatar: d.avatar || fallback.avatar,
    vehicle: {
      ...fallback.vehicle,
      ...(d.vehicle && typeof d.vehicle === 'object' ? d.vehicle : {}),
      model: (d.vehicle && typeof d.vehicle === 'object' ? d.vehicle.model : null) || d.vehicleModel || d.vehicleType || fallback.vehicle.model,
      licensePlate: (d.vehicle && typeof d.vehicle === 'object' ? d.vehicle.licensePlate : null) || d.vehicleNumber || d.licensePlate || fallback.vehicle.licensePlate,
    },
  };
}

export function getStoredUser() {
  try {
    const raw =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_user')) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('fg_user') : null);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.name || parsed.phone)) {
        const fixedBalance = (parsed.walletBalance === 250 || parsed.walletBalance === 195) ? 0.0 : (typeof parsed.walletBalance === 'number' ? parsed.walletBalance : 0.0);
        return { ...CURRENT_USER, ...parsed, walletBalance: fixedBalance };
      }
    }
  } catch (e) { }
  const phone = GLOBAL_USER_PHONE || '+91 ••••• •••••';
  const name = GLOBAL_USER_NAME || 'Customer';
  const greetingName = name.split(' ')[0] || 'Customer';
  return {
    ...CURRENT_USER,
    name,
    greetingName,
    phone,
    email: GLOBAL_USER_EMAIL || 'customer@fgdrivo.com',
    walletBalance: 0.0,
  };
}

export function saveStoredUser(partial) {
  try {
    const prev = getStoredUser();
    const updated = { ...prev, ...partial };
    if (updated.name) {
      updated.greetingName = updated.name.split(' ')[0];
      GLOBAL_USER_NAME = updated.name;
    }
    if (updated.phone) GLOBAL_USER_PHONE = updated.phone;
    if (updated.email) GLOBAL_USER_EMAIL = updated.email;
    const str = JSON.stringify(updated);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('fg_user', str);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('fg_user', str);
    }
    return updated;
  } catch (e) {
    return partial;
  }
}

// Production Dynamic Initials & Photo Avatar (Designed for 10,000+ real users)
export function UserAvatar({ user, size = 48, border = 'none', style = {}, className = '' }) {
  const name = (user && user.name) || 'Passenger';
  const initial = name.trim().charAt(0).toUpperCase() || 'P';
  const avatarUrl = user && user.avatar;
  const hasValidPhoto = avatarUrl && typeof avatarUrl === 'string' && avatarUrl.trim().length > 0 && !avatarUrl.includes('unsplash.com');

  if (hasValidPhoto) {
    return (
      <div
        className={className}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          backgroundImage: `url(${avatarUrl})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          border,
          flexShrink: 0,
          ...style,
        }}
      />
    );
  }

  return (
    <div
      className={className}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        background: 'linear-gradient(135deg, #5427A8 0%, #7C3AED 100%)',
        color: '#FFFFFF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: `${Math.round(size * 0.42)}px`,
        fontWeight: 800,
        letterSpacing: '-0.5px',
        border,
        boxShadow: '0 3px 10px rgba(84, 39, 168, 0.25)',
        flexShrink: 0,
        userSelect: 'none',
        ...style,
      }}
    >
      {initial}
    </div>
  );
}


// Shared Bottom Nav for Mobile (White Background + Indigo Pill Indicator)
export function MobileBottomNav({ activeTab, onTabChange, onNavigate }) {
  const [settings] = useAppSettings();
  const tabs = [
    { id: 'home', label: tr('Home', settings.language), icon: Home, screen: 's07_home' },
    { id: 'rides', label: tr('Rides', settings.language), icon: Car, screen: 's23_ride_history' },
    { id: 'wallet', label: tr('Wallet', settings.language), icon: WalletIcon, screen: 's28_wallet' },
    { id: 'profile', label: tr('Profile', settings.language), icon: User, screen: 's29_profile' },
  ];

  const handleTabClick = (tab) => {
    if (onTabChange) onTabChange(tab.id, tab.screen);
    else if (onNavigate) onNavigate(tab.screen);
  };

  return (
    <div
      style={{
        marginTop: 'auto',
        backgroundColor: '#FFFFFF',
        borderTop: '1px solid #E2E8F0',
        boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.05)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '6px 12px 6px',
        zIndex: 40,
        position: 'sticky',
        bottom: 0,
        width: '100%',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-around',
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabClick(tab)}
              aria-label={tab.label}
              style={{
                minWidth: '48px',
                minHeight: '48px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                padding: '4px 12px',
                borderRadius: '16px',
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isActive ? (
                <div
                  style={{
                    width: '42px',
                    height: '26px',
                    borderRadius: '13px',
                    backgroundColor: '#4F46E5',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#FFFFFF',
                    boxShadow: '0 2px 8px rgba(79, 70, 229, 0.35)',
                  }}
                >
                  <Icon size={16} strokeWidth={2.2} />
                </div>
              ) : (
                <div
                  style={{
                    width: '42px',
                    height: '26px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#64748B',
                  }}
                >
                  <Icon size={19} strokeWidth={1.8} />
                </div>
              )}
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? '#4F46E5' : '#64748B',
                }}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* iOS Home Indicator Bar */}
      <div
        style={{
          width: '128px',
          height: '4px',
          backgroundColor: '#CBD5E1',
          borderRadius: '2px',
          marginTop: '6px',
          marginBottom: '2px',
        }}
      />
    </div>
  );
}

// -------------------------------------------------------------
// PHASE A — ENTRY
// -------------------------------------------------------------

// Screen 01 — Splash Screen
export function Screen01Splash({ onNavigate }) {
  useEffect(() => {
    try {
      sounds.playStartup();
    } catch (e) { }
  }, []);

  return (
    <div
      style={{
        flex: 1,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      <FGDrivoIntroSplash
        onFinish={() => {
          const hasAuth =
            typeof window !== 'undefined' &&
            Boolean(
              (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_auth_token')) ||
              (typeof localStorage !== 'undefined' && localStorage.getItem('fg_auth_token'))
            );
          const target = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('fg_target_screen') : null;
          if (target && target !== 's01_splash') {
            sessionStorage.removeItem('fg_target_screen');
            onNavigate(target);
            return;
          }
          const savedScreen = typeof localStorage !== 'undefined' ? localStorage.getItem('fg_active_screen') : null;
          if (hasAuth && savedScreen && savedScreen !== 's01_splash' && savedScreen !== 's02_onboarding') {
            onNavigate(savedScreen);
          } else {
            onNavigate(hasAuth ? 's07_home' : 's02_onboarding');
          }
        }}
        autoTransition={true}
        durationMs={250}
      />
    </div>
  );
}

// Screen 02 — Onboarding (FG DRIVO 3 Slides)
export function Screen02Onboarding({ onNavigate }) {
  return <FGDrivoOnboarding onNavigate={onNavigate} />;
}

// -------------------------------------------------------------
// PHASE B — AUTHENTICATION
// -------------------------------------------------------------

// Screen 03 — Login & Sign Up
export function Screen03Login({ onNavigate }) {
  const [authMode, setAuthMode] = useState('signup'); // Default to Sign Up first as mandatory
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const dateInputRef = useRef(null);

  const openDatePicker = () => {
    if (dateInputRef.current) {
      if (typeof dateInputRef.current.showPicker === 'function') {
        dateInputRef.current.showPicker();
      } else {
        dateInputRef.current.focus();
        dateInputRef.current.click();
      }
    }
  };

  const handleNativeDateChange = (e) => {
    const val = e.target.value; // Format: YYYY-MM-DD
    if (val) {
      const parts = val.split('-');
      if (parts.length === 3) {
        setDob(`${parts[2]}-${parts[1]}-${parts[0]}`);
      } else {
        setDob(val);
      }
    }
  };

  const nativeDateVal = dob && /^\d{2}-\d{2}-\d{4}$/.test(dob)
    ? dob.split('-').reverse().join('-')
    : '';

  const [useEmail, setUseEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  // Social linking modal state (Google / Apple)
  const [socialModal, setSocialModal] = useState(null); // 'google' | 'apple' | null
  const [socialPhone, setSocialPhone] = useState('');
  const [socialCountryCode, setSocialCountryCode] = useState('+91');
  const [socialName, setSocialName] = useState('');
  const [socialEmail, setSocialEmail] = useState('');
  const [socialAvatar, setSocialAvatar] = useState('');
  const [isOAuthVerified, setIsOAuthVerified] = useState(false);
  const [socialError, setSocialError] = useState('');
  const [socialLoading, setSocialLoading] = useState(false);
  const [socialBtnLoading, setSocialBtnLoading] = useState(null); // 'google' | 'apple' | null
  const [serverBaseLabel, setServerBaseLabel] = useState(() => getServerBase() || (typeof window !== 'undefined' ? window.location.origin : ''));

  const handleConfigureServer = () => {
    if (!import.meta.env?.DEV) return;
    const cur = getServerBase() || (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5000');
    const next = typeof window !== 'undefined' ? window.prompt('FG DRIVO Dev Server URL:', cur) : null;
    if (next && next.trim()) {
      const cleaned = next.trim().replace(/\/+$/, '');
      try {
        localStorage.setItem('fg_backend_url', cleaned);
      } catch (e) { }
      setServerBaseLabel(cleaned);
    }
  };

  const openSocialAuth = async (provider) => {
    setSocialBtnLoading(provider);
    setSocialError('');
    setSocialPhone('');

    try {
      const authPromise = provider === 'google'
        ? FirebaseAuthService.signInWithGoogle()
        : FirebaseAuthService.signInWithApple();
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('OAuth verification timed out')), 10000));
      const oauthProfile = await Promise.race([authPromise, timeoutPromise]);

      if (!oauthProfile || !oauthProfile.email || !oauthProfile.idToken) {
        throw new Error('Verified identity token not received from provider.');
      }

      setIsOAuthVerified(true);
      const resolvedName = oauthProfile.name || (provider === 'google' ? 'Google User' : 'Apple User');
      setSocialName(resolvedName);
      setSocialEmail(oauthProfile.email);
      setSocialAvatar(oauthProfile.photoUrl || '');

      const socialRes = await RideXAPI.socialLogin({
        idToken: oauthProfile.idToken,
        name: resolvedName,
        provider,
        avatar: oauthProfile.photoUrl,
      });

      if (socialRes && socialRes.isPhoneLinked && socialRes.token && socialRes.user) {
        saveStoredUser(socialRes.user);
        try {
          if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_auth_token', socialRes.token);
          localStorage.setItem('fg_auth_token', socialRes.token);
        } catch (e) { }
        setSocialBtnLoading(null);
        onNavigate('s07_home');
        return;
      }

      setSocialBtnLoading(null);
      setSocialModal(provider);
    } catch (err) {
      setSocialBtnLoading(null);
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Social sign-in could not be verified. Please sign in with your mobile OTP.');
      }
    }
  };

  const handleSocialSubmit = async () => {
    setSocialError('');
    const digitsOnly = socialPhone.replace(/[^0-9]/g, '');
    const rawNumber = digitsOnly.length > 10 ? digitsOnly.slice(-10) : digitsOnly;
    if (rawNumber.length < 10) {
      setSocialError('Mobile number is strictly mandatory! Please enter a 10-digit number.');
      return;
    }

    const cleanPhone = `${socialCountryCode} ${rawNumber}`;
    setSocialLoading(true);

    try {
      const checkRes = await RideXAPI.checkPhone(cleanPhone);
      const mode = checkRes && checkRes.exists ? 'login' : 'signup';

      GLOBAL_USER_PHONE = cleanPhone;
      GLOBAL_USER_NAME = socialName || (socialModal === 'google' ? 'Google Passenger' : 'Apple Passenger');
      GLOBAL_USER_EMAIL = socialEmail;
      GLOBAL_AUTH_MODE = mode;
      GLOBAL_LATEST_OTP = '';

      const otpRes = await RideXAPI.sendOtp({ phone: cleanPhone, email: socialEmail, mode });
      GLOBAL_LATEST_OTP = otpRes?.demoCode ? String(otpRes.demoCode) : '';
      setSocialLoading(false);
      setSocialModal(null);
      onNavigate('s04_otp');
    } catch (err) {
      setSocialLoading(false);
      setSocialError(err?.message || 'Unable to send verification OTP. Please check your connection and try again.');
    }
  };

  const handleProceed = async () => {
    setAuthError('');

    if (authMode === 'signup' && (!name || !name.trim())) {
      setAuthError('Full Name is required to create a new account.');
      return;
    }

    if (useEmail) {
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setAuthError('Please enter a valid email address.');
        return;
      }

      GLOBAL_USER_PHONE = '';
      GLOBAL_USER_EMAIL = cleanEmail;
      GLOBAL_AUTH_MODE = authMode;
      GLOBAL_LATEST_OTP = '';
      if (name && name.trim()) {
        GLOBAL_USER_NAME = name.trim();
      }
      if (dob && dob.trim()) {
        GLOBAL_USER_DOB = dob.trim();
      }

      setIsSubmitting(true);
      try {
        const checkRes = await RideXAPI.checkEmail(cleanEmail);
        if (checkRes) {
          if (authMode === 'signup' && checkRes.exists) {
            setIsSubmitting(false);
            setAuthError('This email is already registered! Please switch to Log In.');
            return;
          }
          if (authMode === 'login' && !checkRes.exists) {
            setIsSubmitting(false);
            setAuthError('No account found for this email! Please Sign Up first.');
            return;
          }
        }

        const otpRes = await RideXAPI.sendOtp({ email: cleanEmail, mode: authMode });
        GLOBAL_LATEST_OTP = otpRes?.demoCode ? String(otpRes.demoCode) : '';
        setIsSubmitting(false);
        onNavigate('s04_otp');
      } catch (err) {
        setIsSubmitting(false);
        setAuthError(err?.message || 'Unable to send email OTP. Please try again.');
      }
      return;
    }

    const digitsOnly = phone.replace(/[^0-9]/g, '');
    const rawNumber = digitsOnly.length > 10 ? digitsOnly.slice(-10) : digitsOnly;
    if (rawNumber.length < 10) {
      setAuthError('Please enter your 10-digit mobile number.');
      return;
    }

    const cleanPhone = `${countryCode} ${rawNumber}`;
    GLOBAL_USER_PHONE = cleanPhone;
    GLOBAL_AUTH_MODE = authMode;
    GLOBAL_LATEST_OTP = '';

    if (name && name.trim()) {
      GLOBAL_USER_NAME = name.trim();
    }
    if (dob && dob.trim()) {
      GLOBAL_USER_DOB = dob.trim();
    }
    if (email && email.trim()) {
      GLOBAL_USER_EMAIL = email.trim();
    }

    setIsSubmitting(true);
    try {
      const checkRes = await RideXAPI.checkPhone(cleanPhone);
      if (checkRes) {
        if (authMode === 'signup' && checkRes.exists) {
          setIsSubmitting(false);
          setAuthError('This mobile number is already registered! Please switch to Log In.');
          return;
        }
        if (authMode === 'login' && !checkRes.exists) {
          setIsSubmitting(false);
          setAuthError('No account found for this mobile number! Please Sign Up first.');
          return;
        }
      }

      const otpRes = await RideXAPI.sendOtp({ phone: cleanPhone, mode: authMode });
      GLOBAL_LATEST_OTP = otpRes?.demoCode ? String(otpRes.demoCode) : '';
      setIsSubmitting(false);
      onNavigate('s04_otp');
    } catch (err) {
      setIsSubmitting(false);
      setAuthError(err?.message || 'Unable to dispatch OTP. Please check your connection and try again.');
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#F0F4FA',
        background: 'linear-gradient(180deg, #E6F0FA 0%, #EEF4FB 18%, #F7F9FC 45%, #F0F4FA 100%)',
        position: 'relative',
        minHeight: '100%',
        overflowX: 'hidden',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {/* Invisible Firebase Recaptcha Container (must not be display:none) */}
      <div id="recaptcha-container" style={{ position: 'absolute', bottom: 0, right: 0, opacity: 0, pointerEvents: 'none', zIndex: -1 }} />

      {/* ----------------- TOP GRAPHIC & CITY CAR ART ----------------- */}
      <div
        style={{
          position: 'relative',
          padding: '16px 16px 4px',
          zIndex: 2,
        }}
      >
        {/* Right side City & Car Background Graphic */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: '56%',
            height: '190px',
            zIndex: 1,
            pointerEvents: 'none',
            overflow: 'hidden',
          }}
        >
          <img
            src="/login-city-car.jpg"
            alt="FG DRIVO City Journey"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: '80% center',
              maskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%), linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 40%)',
              WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%), linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 40%)',
              maskComposite: 'intersect',
              WebkitMaskComposite: 'destination-in',
              opacity: 0.95,
            }}
          />
        </div>

        {/* Script Slogan in Top-Right */}
        <div
          style={{
            position: 'absolute',
            top: '12px',
            right: '14px',
            zIndex: 3,
            textAlign: 'right',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              fontFamily: "'Caveat', cursive, sans-serif",
              fontSize: '23px',
              fontWeight: 700,
              color: '#1E3A8A',
              lineHeight: 1.05,
              transform: 'rotate(-4deg)',
              letterSpacing: '0.3px',
              textShadow: '0 1px 2px rgba(255, 255, 255, 0.8)',
            }}
          >
            Your Ride<br />Our Priority
          </div>
          <svg
            width="105"
            height="12"
            viewBox="0 0 105 12"
            fill="none"
            style={{ marginTop: '2px', float: 'right' }}
          >
            <path
              d="M4 8C32 2 74 2 101 7"
              stroke="#F5C400"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Brand Logo */}
        <div style={{ marginBottom: '14px', position: 'relative', zIndex: 3 }}>
          <img
            src="/fg-drivo-logo.png"
            alt="FG DRIVO"
            style={{
              height: '42px',
              width: 'auto',
              display: 'block',
              objectFit: 'contain',
              filter: 'drop-shadow(0 2px 6px rgba(84, 39, 168, 0.08))',
            }}
          />
        </div>

        {/* Welcome Back & Subtitle */}
        <div style={{ position: 'relative', zIndex: 3, maxWidth: '240px' }}>
          <h1
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: '#111827',
              margin: '0 0 6px',
              letterSpacing: '-0.5px',
              lineHeight: 1.15,
            }}
          >
            {authMode === 'login' ? 'Welcome Back!' : 'Create Account'}
          </h1>
          <p
            style={{
              fontSize: '12.5px',
              color: '#4B5563',
              lineHeight: 1.4,
              margin: 0,
              fontWeight: 500,
            }}
          >
            {authMode === 'login'
              ? 'Log in to your account and get moving with transparent city rides.'
              : 'Join FG DRIVO today for safe, reliable and transparent rides.'}
          </p>
          <div
            style={{
              width: '38px',
              height: '4px',
              backgroundColor: '#F5C400',
              borderRadius: '4px',
              marginTop: '10px',
              marginBottom: '10px',
            }}
          />
        </div>
      </div>

      {/* ----------------- MAIN WHITE FORM CARD ----------------- */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '22px',
          margin: '0 12px 14px',
          padding: '18px 16px',
          boxShadow: '0 10px 30px rgba(30, 41, 59, 0.08), 0 2px 8px rgba(30, 41, 59, 0.04)',
          border: '1px solid rgba(226, 232, 240, 0.9)',
          position: 'relative',
          zIndex: 4,
        }}
      >
        {/* Top Segmented Mode Tabs: Sign Up (Mandatory First) vs Log In */}
        <div
          style={{
            display: 'flex',
            backgroundColor: '#F1F5F9',
            borderRadius: '12px',
            padding: '4px',
            marginBottom: '16px',
            border: '1px solid #E2E8F0',
          }}
        >
          <button
            onClick={() => { setAuthMode('signup'); setAuthError(''); }}
            style={{
              flex: 1,
              padding: '9px 0',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: authMode === 'signup' ? '#5427A8' : 'transparent',
              color: authMode === 'signup' ? '#FFFFFF' : '#64748B',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: authMode === 'signup' ? '0 2px 8px rgba(84, 39, 168, 0.25)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <UserPlus size={15} />
            <span>Sign Up</span>
          </button>
          <button
            onClick={() => { setAuthMode('login'); setAuthError(''); }}
            style={{
              flex: 1,
              padding: '9px 0',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: authMode === 'login' ? '#5427A8' : 'transparent',
              color: authMode === 'login' ? '#FFFFFF' : '#64748B',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              boxShadow: authMode === 'login' ? '0 2px 8px rgba(84, 39, 168, 0.25)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <LogIn size={15} />
            <span>Log In</span>
          </button>
        </div>

        {/* Prominent Auth Error Banner */}
        {authError && (
          <div
            style={{
              backgroundColor: '#FEF2F2',
              border: '1.5px solid #F87171',
              borderRadius: '12px',
              padding: '12px 14px',
              marginBottom: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', color: '#991B1B', fontSize: '12.5px', fontWeight: 700, lineHeight: 1.4 }}>
              <AlertTriangle size={16} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{authError}</span>
            </div>
            {authError.includes('already registered') && (
              <button
                onClick={() => { setAuthMode('login'); setAuthError(''); }}
                style={{
                  alignSelf: 'flex-start',
                  marginTop: '4px',
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Switch to Log In →
              </button>
            )}
            {authError.includes('Sign Up first') && (
              <button
                type="button"
                onClick={() => { setAuthMode('signup'); setAuthError(''); }}
                style={{
                  alignSelf: 'flex-start',
                  marginTop: '4px',
                  backgroundColor: '#4338CA',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Switch to Sign Up →
              </button>
            )}
          </div>
        )}

        {/* Field 1: Mobile Number or Email */}
        {!useEmail ? (
          <div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#334155',
                marginBottom: '6px',
              }}
            >
              <Smartphone size={16} color="#4338CA" />
              <span>Mobile Number</span>
            </label>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                height: '46px',
                backgroundColor: '#F8FAFC',
                border: '1.5px solid #CBD5E1',
                borderRadius: '12px',
                padding: '0 12px',
                gap: '10px',
                marginBottom: '14px',
                transition: 'border-color 0.2s',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#1E293B' }}>
                  {countryCode}
                </span>
                <ChevronDown size={14} color="#64748B" />
              </div>
              <div style={{ width: '1px', height: '22px', backgroundColor: '#CBD5E1' }} />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter 10-digit number"
                style={{
                  flex: 1,
                  backgroundColor: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontSize: '15px',
                  fontWeight: 600,
                  color: '#1E293B',
                  letterSpacing: '0.5px',
                }}
              />
            </div>
          </div>
        ) : (
          <div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#334155',
                marginBottom: '6px',
              }}
            >
              <Lock size={16} color="#4338CA" />
              <span>Email Address</span>
            </label>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                height: '46px',
                backgroundColor: '#F8FAFC',
                border: '1.5px solid #CBD5E1',
                borderRadius: '12px',
                padding: '0 12px',
                gap: '10px',
                marginBottom: '14px',
              }}
            >
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                style={{
                  flex: 1,
                  backgroundColor: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#1E293B',
                }}
              />
            </div>
          </div>
        )}

        {/* Fields for Sign Up Mode: Name & Date of Birth */}
        {authMode === 'signup' && (
          <>
            {/* Field 2: Name */}
            <div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#334155',
                  marginBottom: '6px',
                }}
              >
                <User size={16} color="#4338CA" />
                <span>Full Name</span>
              </label>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: '46px',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: '12px',
                  padding: '0 12px',
                  gap: '10px',
                  marginBottom: '14px',
                }}
              >
                <User size={18} color="#94A3B8" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter full name"
                  style={{
                    flex: 1,
                    backgroundColor: 'transparent',
                    border: 'none',
                    outline: 'none',
                    fontSize: '14.5px',
                    fontWeight: 600,
                    color: '#1E293B',
                  }}
                />
              </div>
            </div>

            {/* Field 3: Date of Birth with OS Native DatePicker */}
            <div style={{ position: 'relative' }}>
              <input
                ref={dateInputRef}
                type="date"
                value={nativeDateVal}
                onChange={handleNativeDateChange}
                max={new Date().toISOString().split('T')[0]}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  opacity: 0,
                  pointerEvents: 'none',
                  zIndex: -1,
                }}
                tabIndex={-1}
              />
              <label
                onClick={openDatePicker}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#334155',
                  marginBottom: '6px',
                  cursor: 'pointer',
                }}
              >
                <Calendar size={16} color="#4338CA" />
                <span>Date of Birth</span>
              </label>
              <div
                onClick={openDatePicker}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: '46px',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: '12px',
                  padding: '0 12px',
                  gap: '10px',
                  marginBottom: '10px',
                  cursor: 'pointer',
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openDatePicker();
                  }}
                  aria-label="Pick date of birth"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    margin: 0,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Calendar size={18} color="#4338CA" />
                </button>
                <input
                  type="text"
                  value={dob}
                  onClick={(e) => {
                    e.stopPropagation();
                    openDatePicker();
                  }}
                  onChange={(e) => setDob(e.target.value)}
                  placeholder="DD-MM-YYYY"
                  style={{
                    flex: 1,
                    backgroundColor: 'transparent',
                    border: 'none',
                    outline: 'none',
                    fontSize: '14.5px',
                    fontWeight: 600,
                    color: '#1E293B',
                    cursor: 'pointer',
                  }}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openDatePicker();
                  }}
                  aria-label="Open Calendar Picker"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '4px',
                    margin: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Calendar size={18} color="#4338CA" />
                </button>
              </div>
            </div>
          </>
        )}

        {/* Link: Use Email / Mobile Instead */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '14px' }}>
          <Lock size={13} color="#4338CA" />
          <button
            type="button"
            onClick={() => { setUseEmail(!useEmail); setAuthError(''); }}
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: '#4338CA',
              textDecoration: 'underline',
              cursor: 'pointer',
              padding: 0,
              border: 'none',
              backgroundColor: 'transparent',
            }}
          >
            {useEmail ? 'Use Mobile Number Instead' : 'Use Email Instead'}
          </button>
        </div>

        {/* Primary Action Button */}
        <button
          type="button"
          onClick={handleProceed}
          disabled={isSubmitting}
          style={{
            width: '100%',
            height: '48px',
            backgroundColor: isSubmitting ? '#E2E8F0' : '#FFC820',
            color: isSubmitting ? '#64748B' : '#1E1B4B',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: isSubmitting ? 'not-allowed' : 'pointer',
            boxShadow: isSubmitting ? 'none' : '0 4px 14px rgba(245, 196, 0, 0.45)',
            border: 'none',
            marginBottom: '10px',
            transition: 'transform 0.15s ease',
          }}
        >
          {isSubmitting ? (
            <span>Sending verification code...</span>
          ) : authMode === 'login' ? (
            <>
              <LogIn size={18} strokeWidth={2.4} />
              <span>Log In</span>
            </>
          ) : (
            <>
              <UserPlus size={18} strokeWidth={2.4} />
              <span>Sign Up & Continue</span>
            </>
          )}
          {!isSubmitting && <ArrowRight size={18} strokeWidth={2.4} />}
        </button>

        {/* Individual Secondary Button: Switch or Direct Access */}
        <button
          onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
          style={{
            width: '100%',
            height: '44px',
            backgroundColor: '#FFFFFF',
            border: '1.5px solid #4338CA',
            color: '#4338CA',
            fontWeight: 700,
            fontSize: '13.5px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: 'pointer',
            marginBottom: '16px',
            transition: 'all 0.15s ease',
          }}
        >
          {authMode === 'login' ? (
            <>
              <UserPlus size={16} strokeWidth={2.2} />
              <span>New user? Sign Up here</span>
            </>
          ) : (
            <>
              <LogIn size={16} strokeWidth={2.2} />
              <span>Already have an account? Log In</span>
            </>
          )}
        </button>

        {/* Divider: OR CONTINUE WITH */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
          <div style={{ flex: 1, height: '1px', backgroundColor: '#E2E8F0' }} />
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', letterSpacing: '0.8px' }}>
            OR CONTINUE WITH
          </span>
          <div style={{ flex: 1, height: '1px', backgroundColor: '#E2E8F0' }} />
        </div>

        {/* Social Buttons: Google & Apple */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
          <button
            type="button"
            onClick={() => openSocialAuth('google')}
            disabled={socialBtnLoading !== null}
            style={{
              height: '44px',
              backgroundColor: socialBtnLoading === 'google' ? '#EFF6FF' : '#F8FAFC',
              border: socialBtnLoading === 'google' ? '1.5px solid #3B82F6' : '1px solid #E2E8F0',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#1E293B',
              cursor: socialBtnLoading ? 'default' : 'pointer',
              transition: 'all 0.2s',
            }}
          >
            {socialBtnLoading === 'google' ? (
              <>
                <div style={{ width: '16px', height: '16px', border: '2px solid #3B82F6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                <span style={{ color: '#2563EB', fontWeight: 700 }}>Verifying...</span>
              </>
            ) : (
              <>
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                </svg>
                <span>Google</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => openSocialAuth('apple')}
            disabled={socialBtnLoading !== null}
            style={{
              height: '44px',
              backgroundColor: socialBtnLoading === 'apple' ? '#F1F5F9' : '#F8FAFC',
              border: socialBtnLoading === 'apple' ? '1.5px solid #0F172A' : '1px solid #E2E8F0',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#1E293B',
              cursor: socialBtnLoading ? 'default' : 'pointer',
              transition: 'all 0.2s',
            }}
          >
            {socialBtnLoading === 'apple' ? (
              <>
                <div style={{ width: '16px', height: '16px', border: '2px solid #0F172A', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                <span style={{ color: '#0F172A', fontWeight: 700 }}>Verifying...</span>
              </>
            ) : (
              <>
                <svg width="17" height="17" viewBox="0 0 170 170" fill="#000000">
                  <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.69-3.04-7.59-7.71-11.71-14.01-6.19-9.46-11.08-20.2-14.67-32.22-3.59-12.02-5.39-23.2-5.39-33.56 0-14.58 3.64-26.68 10.92-36.3 7.28-9.62 16.4-14.51 27.36-14.68 4.79 0 10.22 1.25 16.3 3.76 6.08 2.51 10.15 3.82 12.22 3.93 1.96 0 6.13-1.37 12.51-4.1 6.38-2.73 11.97-4.01 16.78-3.85 12.63.65 22.84 5.34 30.64 14.07-11.1 6.74-16.54 16.03-16.32 27.87.22 9.35 3.86 17.18 10.93 23.49 7.07 6.31 15.55 9.89 25.44 10.74-2.18 6.53-4.96 13.52-8.34 20.97zM119.22 33.15c0-7.29 2.67-14.15 8.01-20.59 5.34-6.43 11.92-10.36 19.74-11.78.22 1.3.33 2.5.33 3.59 0 7.18-2.83 14.2-8.49 21.05-5.66 6.86-12.41 10.78-20.26 11.77-.22-1.3-.33-2.65-.33-4.04z" />
                </svg>
                <span>Apple</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ----------------- TERMS & PRIVACY LEGAL ----------------- */}
      <p style={{ fontSize: '10px', color: '#64748B', textAlign: 'center', lineHeight: 1.45, padding: '0 20px 6px', margin: 0 }}>
        By continuing, you agree to FG DRIVO's{' '}
        <span style={{ color: '#4338CA', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>
          Terms of Service
        </span>{' '}
        &amp;{' '}
        <span style={{ color: '#4338CA', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>
          Privacy Policy
        </span>.
      </p>
      {import.meta.env?.DEV && (
        <div style={{ textAlign: 'center', paddingBottom: '8px' }}>
          <button
            type="button"
            onClick={handleConfigureServer}
            style={{ background: 'none', border: 'none', color: '#64748B', fontSize: '11px', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
          >
            ⚙ Server: {serverBaseLabel}
          </button>
        </div>
      )}

      {/* ----------------- BOTTOM WAVE ACCENTS ----------------- */}
      <div style={{ width: '100%', height: '34px', position: 'relative', overflow: 'hidden', flexShrink: 0, marginTop: 'auto' }}>
        <svg viewBox="0 0 375 34" preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block' }}>
          <path d="M0,18 Q120,36 240,14 Q310,0 375,16 L375,34 L0,34 Z" fill="#F5C400" />
          <path d="M0,24 Q140,6 260,26 Q320,34 375,20 L375,34 L0,34 Z" fill="#24153F" />
        </svg>
      </div>

      {/* ----------------- SOCIAL AUTH MANDATORY MOBILE LINKING MODAL ----------------- */}
      {socialModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            zIndex: 9999,
          }}
          onClick={() => !socialLoading && setSocialModal(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '430px',
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 28px',
              boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.25)',
              position: 'relative',
              maxHeight: '92vh',
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Drag Indicator */}
            <div style={{ width: '38px', height: '4px', backgroundColor: '#CBD5E1', borderRadius: '2px', margin: '0 auto 16px' }} />

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {socialModal === 'google' ? (
                    <svg width="22" height="22" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                      <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                    </svg>
                  ) : (
                    <svg width="20" height="20" viewBox="0 0 170 170" fill="#000000">
                      <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.69-3.04-7.59-7.71-11.71-14.01-6.19-9.46-11.08-20.2-14.67-32.22-3.59-12.02-5.39-23.2-5.39-33.56 0-14.58 3.64-26.68 10.92-36.3 7.28-9.62 16.4-14.51 27.36-14.68 4.79 0 10.22 1.25 16.3 3.76 6.08 2.51 10.15 3.82 12.22 3.93 1.96 0 6.13-1.37 12.51-4.1 6.38-2.73 11.97-4.01 16.78-3.85 12.63.65 22.84 5.34 30.64 14.07-11.1 6.74-16.54 16.03-16.32 27.87.22 9.35 3.86 17.18 10.93 23.49 7.07 6.31 15.55 9.89 25.44 10.74-2.18 6.53-4.96 13.52-8.34 20.97zM119.22 33.15c0-7.29 2.67-14.15 8.01-20.59 5.34-6.43 11.92-10.36 19.74-11.78.22 1.3.33 2.5.33 3.59 0 7.18-2.83 14.2-8.49 21.05-5.66 6.86-12.41 10.78-20.26 11.77-.22-1.3-.33-2.65-.33-4.04z" />
                    </svg>
                  )}
                </div>
                <div>
                  <h3 style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                    {socialModal === 'google' ? 'Google Verification' : 'Apple ID Verification'}
                  </h3>
                  <p style={{ fontSize: '11.5px', color: isOAuthVerified ? '#16A34A' : '#64748B', fontWeight: isOAuthVerified ? 700 : 500, margin: 0 }}>
                    {isOAuthVerified ? '✓ Identity Verified Successfully' : 'Link mobile number to complete setup'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !socialLoading && setSocialModal(null)}
                style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Verified Account Card OR Email Notice */}
            {isOAuthVerified ? (
              <div
                style={{
                  backgroundColor: '#F0FDF4',
                  border: '1.5px solid #86EFAC',
                  borderRadius: '14px',
                  padding: '12px 14px',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                {socialAvatar ? (
                  <img
                    src={socialAvatar}
                    alt=""
                    style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #22C55E' }}
                  />
                ) : (
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '50%',
                      backgroundColor: '#DCFCE7',
                      color: '#15803D',
                      fontWeight: 800,
                      fontSize: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '2px solid #22C55E',
                    }}
                  >
                    {(socialName && socialName[0]) || 'U'}
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontWeight: 800, fontSize: '13.5px', color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {socialName}
                    </span>
                    <span style={{ backgroundColor: '#DCFCE7', color: '#15803D', fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <CheckCircle2 size={11} strokeWidth={3} /> VERIFIED
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#166534', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {socialEmail}
                  </div>
                </div>
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: '#EFF6FF',
                  border: '1px solid #BFDBFE',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  marginBottom: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <Mail size={18} color="#2563EB" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div style={{ fontSize: '12px', color: '#1E40AF', lineHeight: 1.45 }}>
                    <span style={{ fontWeight: 700 }}>Account link sent to your mail:</span>
                    <br />
                    <span style={{ fontWeight: 600 }}>{socialEmail}</span>
                    <div style={{ marginTop: '3px', fontSize: '11px', color: '#3B82F6' }}>
                      A verification confirmation has been dispatched to your email address.
                    </div>
                  </div>
                </div>

                {/* Option to retry popup authentication */}
                <button
                  type="button"
                  onClick={() => openSocialAuth(socialModal)}
                  disabled={socialBtnLoading !== null}
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: '1.5px solid #2563EB',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#2563EB',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Zap size={14} />
                  <span>Authenticate with {socialModal === 'google' ? 'Google' : 'Apple'} Popup</span>
                </button>
              </div>
            )}

            {/* Mandatory Mobile Notice */}
            <div
              style={{
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                borderRadius: '12px',
                padding: '12px 14px',
                marginBottom: '16px',
                display: 'flex',
                gap: '10px',
                alignItems: 'flex-start',
              }}
            >
              <Smartphone size={18} color="#D97706" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '12px', color: '#92400E', lineHeight: 1.45 }}>
                <span style={{ fontWeight: 700 }}>Mobile Number is strictly required:</span>
                <br />
                Every rider must link an active mobile number so drivers can call upon arrival and for dispatch tracking.
              </div>
            </div>

            {/* Phone Input Field */}
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                Mobile Number <span style={{ color: '#EF4444' }}>* (Mandatory)</span>
              </label>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: '12px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '0 12px',
                    height: '46px',
                    display: 'flex',
                    alignItems: 'center',
                    backgroundColor: '#F1F5F9',
                    borderRight: '1px solid #CBD5E1',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: '#334155',
                  }}
                >
                  🇮🇳 +91
                </div>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Enter 10-digit mobile number"
                  value={socialPhone}
                  onChange={(e) => {
                    setSocialPhone(e.target.value.replace(/[^0-9]/g, ''));
                    setSocialError('');
                  }}
                  style={{
                    flex: 1,
                    height: '46px',
                    border: 'none',
                    outline: 'none',
                    padding: '0 12px',
                    fontSize: '14px',
                    fontWeight: 600,
                    color: '#0F172A',
                    backgroundColor: 'transparent',
                  }}
                  autoFocus
                />
              </div>
            </div>

            {/* Full Name Field (Editable if not verified) */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                Full Name
              </label>
              <input
                type="text"
                value={socialName}
                onChange={(e) => setSocialName(e.target.value)}
                placeholder="Your full name"
                style={{
                  width: '100%',
                  height: '46px',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: '12px',
                  padding: '0 12px',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  color: '#0F172A',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {socialError && (
              <div
                style={{
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  color: '#B91C1C',
                  fontWeight: 600,
                  marginBottom: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <AlertTriangle size={15} color="#DC2626" />
                <span>{socialError}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => !socialLoading && setSocialModal(null)}
                style={{
                  flex: 1,
                  height: '48px',
                  backgroundColor: '#F1F5F9',
                  border: '1px solid #E2E8F0',
                  borderRadius: '12px',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSocialSubmit}
                disabled={socialLoading}
                style={{
                  flex: 2,
                  height: '48px',
                  backgroundColor: '#F5C400',
                  border: 'none',
                  borderRadius: '12px',
                  fontSize: '14px',
                  fontWeight: 800,
                  color: '#24153F',
                  cursor: socialLoading ? 'default' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)',
                }}
              >
                {socialLoading ? 'Sending OTP...' : (isOAuthVerified ? 'Link & Send OTP' : 'Send SMS OTP')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Screen 04 — OTP
export function Screen04OTP({ onNavigate }) {
  const isEmailMode = !GLOBAL_USER_PHONE && !!GLOBAL_USER_EMAIL;
  const currentPhone = GLOBAL_USER_PHONE || '';
  const maskedPhone = isEmailMode
    ? GLOBAL_USER_EMAIL
    : !currentPhone
      ? '+91 ••••• •••••'
      : currentPhone.replace(/(\d{2})\d{4}(\d{4})/, '$1••••$2');
  const [otpCode, setOtpCode] = useState('');
  const [demoOtpHint, setDemoOtpHint] = useState(() => GLOBAL_LATEST_OTP || '');
  const [isInputFocused, setIsInputFocused] = useState(true);
  const [countdown, setCountdown] = useState(28);
  const [isVerifying, setIsVerifying] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const singleInputRef = useRef(null);

  useEffect(() => {
    // Auto-focus single native overlay input on mount
    singleInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (countdown > 0) {
      const t = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [countdown]);

  const handleVerify = () => {
    const code = otpCode.trim();
    if (code.length < 4) {
      setHasError(true);
      setErrorMessage('Please enter the 6-digit OTP code.');
      return;
    }
    setIsVerifying(true);
    setHasError(false);

    const proceedSuccess = (token, user) => {
      setIsVerifying(false);
      const resolvedName = (user && user.name && user.name !== 'Ashfar Khan' && user.name !== 'Passenger' ? user.name : '') || GLOBAL_USER_NAME || 'Customer';
      const resolvedPhone = (currentPhone && !currentPhone.includes('•') ? currentPhone : '') || (user && user.phone) || '';
      const resolvedEmail = GLOBAL_USER_EMAIL || (user && user.email && !user.email.includes('ashfar') ? user.email : '') || `${resolvedName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'customer'}@fgdrivo.com`;
      saveStoredUser({
        ...(user || {}),
        name: resolvedName,
        greetingName: resolvedName.split(' ')[0] || 'Customer',
        phone: resolvedPhone,
        email: resolvedEmail,
        walletBalance: user && typeof user.walletBalance === 'number' ? user.walletBalance : 0,
        totalRides: user && typeof user.totalRides === 'number' ? user.totalRides : 0,
      });
      try {
        if (token) {
          if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('fg_auth_token', token);
          if (typeof localStorage !== 'undefined') localStorage.setItem('fg_auth_token', token);
        }
      } catch (e) { }
      onNavigate('s05_location_permission');
    };

    // Fail closed: authenticate ONLY when backend verifies OTP and returns a signed token
    RideXAPI.verifyOtp(currentPhone, code, GLOBAL_USER_NAME, GLOBAL_USER_EMAIL, GLOBAL_AUTH_MODE)
      .then((res) => {
        if (!res || !res.success || !res.token || !res.user) {
          setIsVerifying(false);
          setHasError(true);
          setErrorMessage('Invalid authentication response from server.');
          return;
        }
        proceedSuccess(res.token, res.user);
        GLOBAL_LATEST_OTP = '';
        setDemoOtpHint('');
      })
      .catch((err) => {
        setIsVerifying(false);
        setHasError(true);
        setErrorMessage(err?.message || 'Verification failed. Please check your OTP and network connection.');
      });
  };

  const handleResend = async () => {
    setCountdown(30);
    setHasError(false);
    try {
      const payload = isEmailMode
        ? { email: GLOBAL_USER_EMAIL, mode: GLOBAL_AUTH_MODE }
        : { phone: currentPhone, mode: GLOBAL_AUTH_MODE };
      const res = await RideXAPI.sendOtp(payload);
      if (res && res.demoCode) {
        const nextHint = String(res.demoCode);
        GLOBAL_LATEST_OTP = nextHint;
        setDemoOtpHint(nextHint);
      } else {
        GLOBAL_LATEST_OTP = '';
        setDemoOtpHint('');
      }
    } catch (err) {
      setHasError(true);
      setErrorMessage(err?.message || 'Unable to resend OTP. Please try again.');
      console.warn('[FG DRIVO] Resend OTP error:', err.message);
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        padding: '24px 20px',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {/* Blinking Cursor Animation */}
      <style>{`
        @keyframes otpBlinkCursor {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
      `}</style>

      <div>
        <button
          type="button"
          onClick={() => onNavigate('s03_login')}
          style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#5427A8', fontWeight: 700, marginBottom: '24px', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          <ArrowLeft size={18} />
          <span style={{ fontSize: '13px' }}>Back</span>
        </button>

        <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#24153F', marginBottom: '8px' }}>
          Verify your number
        </h1>
        <p style={{ fontSize: '14px', color: '#6B5B7D', marginBottom: demoOtpHint ? '14px' : '28px' }}>
          We sent a 6-digit confirmation code to <span style={{ color: '#5427A8', fontWeight: 700 }}>{maskedPhone}</span>
        </p>

        {demoOtpHint && (
          <div
            style={{
              marginBottom: '18px',
              padding: '10px 14px',
              borderRadius: '12px',
              backgroundColor: '#FFF7D1',
              border: '1.5px solid #F5C400',
              color: '#24153F',
              fontSize: '13px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>Test Mode OTP (SMS paused)</span>
            <span style={{ fontFamily: 'monospace', fontSize: '16px', fontWeight: 900, letterSpacing: '2px', color: '#5427A8' }}>
              {demoOtpHint}
            </span>
          </div>
        )}

        {/* 6-digit OTP Inputs with Single Native Overlay Input: Native Backspace Always Works */}
        <div
          style={{ position: 'relative', width: '100%', marginBottom: '12px' }}
          onClick={() => singleInputRef.current?.focus()}
        >
          {/* 6 Visual Display Boxes */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}>
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const digit = otpCode[idx] || '';
              const isCurrent = isInputFocused && (otpCode.length === idx || (otpCode.length === 6 && idx === 5));
              return (
                <div
                  key={idx}
                  style={{
                    height: '56px',
                    borderRadius: '12px',
                    backgroundColor: digit ? '#F5F3FF' : '#F8FAFC',
                    border: hasError
                      ? '2px solid #EF4444'
                      : isCurrent
                        ? '2.5px solid #5427A8'
                        : digit
                          ? '2px solid #7C3AED'
                          : '1.5px solid #CBD5E1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '22px',
                    fontWeight: 800,
                    color: '#24153F',
                    boxShadow: isCurrent ? '0 0 0 3px rgba(84, 39, 168, 0.18)' : 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {digit ? digit : isCurrent ? (
                    <span
                      style={{
                        display: 'inline-block',
                        width: '2px',
                        height: '22px',
                        backgroundColor: '#5427A8',
                        animation: 'otpBlinkCursor 1s infinite',
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Real Single Native Transparent Input: Native Backspace, Gboard, Paste, SMS Autofill */}
          <input
            ref={singleInputRef}
            type="tel"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            value={otpCode}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            onChange={(e) => {
              const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
              setOtpCode(val);
              setHasError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' || e.keyCode === 8) {
                // Explicit backup handler for any desktop or physical backspace
                setOtpCode((prev) => prev.slice(0, -1));
                setHasError(false);
              }
            }}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: '100%',
              opacity: 0.001,
              fontSize: '24px',
              cursor: 'pointer',
              zIndex: 10,
              border: 'none',
              outline: 'none',
              background: 'transparent',
            }}
            autoFocus
          />
        </div>

        {/* Dedicated Backspace & Clear Action Helper */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>
            {otpCode.length}/6 digits entered
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => {
                setOtpCode((prev) => prev.slice(0, -1));
                setHasError(false);
                singleInputRef.current?.focus();
              }}
              disabled={otpCode.length === 0}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: otpCode.length > 0 ? '#EEF2FF' : '#F8FAFC',
                border: '1px solid #CBD5E1',
                color: otpCode.length > 0 ? '#4338CA' : '#94A3B8',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: otpCode.length > 0 ? 'pointer' : 'default',
                transition: 'all 0.15s ease',
              }}
            >
              <Delete size={14} />
              <span>Backspace ⌫</span>
            </button>
            {otpCode.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOtpCode('');
                  setHasError(false);
                  singleInputRef.current?.focus();
                }}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#DC2626',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {hasError && (
          <p style={{ fontSize: '12px', color: '#EF4444', marginBottom: '16px', fontWeight: 600 }}>
            {errorMessage || 'Incorrect verification code. Please check and try again.'}
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px' }}>
          <span style={{ fontSize: '13px', color: '#6B5B7D' }}>
            {countdown > 0 ? `Resend code in 00:${countdown < 10 ? '0' : ''}${countdown}` : 'Ready to resend code'}
          </span>
          <button
            disabled={countdown > 0}
            onClick={handleResend}
            style={{
              fontSize: '13px',
              fontWeight: 700,
              color: countdown > 0 ? '#8A7A9E' : '#5427A8',
              background: 'none',
              border: 'none',
              cursor: countdown > 0 ? 'default' : 'pointer',
            }}
          >
            Resend Code
          </button>
        </div>

        <button
          onClick={handleVerify}
          disabled={isVerifying}
          style={{
            width: '100%',
            height: '52px',
            backgroundColor: '#F5C400',
            color: '#24153F',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '14px',
            boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isVerifying ? 'Verifying...' : 'Verify'}
        </button>
      </div>

      {import.meta.env?.DEV && (
        <div style={{ textAlign: 'center' }}>
          <button
            onClick={() => setHasError(!hasError)}
            style={{ fontSize: '11px', color: '#8A7A9E' }}
          >
            (Toggle simulated error state)
          </button>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// PHASE C — PERMISSIONS
// -------------------------------------------------------------

// Screen 05 — Location Permission
export function Screen05LocationPermission({ onNavigate }) {
  const [isRequesting, setIsRequesting] = useState(false);

  const handleAllowLocation = async () => {
    setIsRequesting(true);
    try {
      await DeviceLocation.requestPermission();
      const pos = await DeviceLocation.getCurrentPosition({ enableHighAccuracy: true });
      if (!pos.isFallback) {
        GLOBAL_USER_GPS_COORDS = [pos.latitude, pos.longitude];
        GLOBAL_PICKUP_COORDS = [pos.latitude, pos.longitude];
        const addr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude);
        if (addr) {
          GLOBAL_PICKUP_LOCATION = addr.split(',').slice(0, 2).join(',');
        }
      }
    } catch (err) {
      console.warn('[LocationPermission] Failed to obtain GPS fix:', err);
    } finally {
      setIsRequesting(false);
      onNavigate('s06_notification_permission');
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        padding: '32px 20px',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '20px' }}>
        <div
          style={{
            width: '140px',
            height: '140px',
            borderRadius: '28px',
            backgroundColor: '#F6F1FF',
            border: '2px solid #5427A8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 12px 32px rgba(84, 39, 168, 0.15)',
            marginBottom: '32px',
            position: 'relative',
          }}
        >
          <div style={{ position: 'absolute', width: '90px', height: '90px', borderRadius: '50%', backgroundColor: 'rgba(84, 39, 168, 0.1)', animation: 'pulseGlow 2s infinite' }} />
          <MapPin size={60} color="#5427A8" />
        </div>

        <h1 style={{ fontSize: '24px', fontWeight: 800, color: '#24153F', textAlign: 'center', marginBottom: '12px' }}>
          Enable Your Location
        </h1>
        <p style={{ fontSize: '14px', color: '#6B5B7D', textAlign: 'center', lineHeight: 1.6, maxWidth: '290px' }}>
          FG DRIVO uses your precise GPS location to locate you on the map, match nearby top-rated drivers, and optimize pickup routes.
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <button
          onClick={handleAllowLocation}
          disabled={isRequesting}
          style={{
            height: '52px',
            backgroundColor: isRequesting ? '#E2E8F0' : '#F5C400',
            color: '#24153F',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '14px',
            boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
            cursor: isRequesting ? 'wait' : 'pointer',
          }}
        >
          {isRequesting ? 'Detecting GPS Location...' : 'Allow Location'}
        </button>
        <button
          onClick={() => onNavigate('s06_notification_permission')}
          style={{
            height: '48px',
            color: '#6B5B7D',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          Not Now
        </button>
      </div>
    </div>
  );
}

// Screen 06 — Notification Permission
export function Screen06NotificationPermission({ onNavigate }) {
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        padding: '32px 20px',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '20px' }}>
        <div
          style={{
            width: '140px',
            height: '140px',
            borderRadius: '28px',
            backgroundColor: '#FFF9E6',
            border: '2px solid #F5C400',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 12px 32px rgba(245, 196, 0, 0.15)',
            marginBottom: '32px',
          }}
        >
          <Bell size={60} color="#D4A000" />
        </div>

        <h1 style={{ fontSize: '24px', fontWeight: 800, color: '#24153F', textAlign: 'center', marginBottom: '12px' }}>
          Enable Notifications
        </h1>
        <p style={{ fontSize: '14px', color: '#6B5B7D', textAlign: 'center', lineHeight: 1.6, maxWidth: '290px' }}>
          Receive live driver arrival alerts, trip confirmations, receipts, and important ride safety notifications in real time.
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <button
          onClick={() => onNavigate('s07_home')}
          style={{
            height: '52px',
            backgroundColor: '#F5C400',
            color: '#24153F',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '14px',
            boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
          }}
        >
          Enable Notifications
        </button>
        <button
          onClick={() => onNavigate('s07_home')}
          style={{
            height: '48px',
            color: '#6B5B7D',
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          Not Now
        </button>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// -------------------------------------------------------------
// VOICE DESTINATION SEARCH ENGINE (Web Speech API + Quick Dindigul Hubs)
// -------------------------------------------------------------
export function VoiceSearchModal({ isOpen, onClose, onSelectDestination }) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) { }
      }
      setIsListening(false);
      setTranscript('');
      setVoiceError('');
      return;
    }

    const SpeechRecognition = typeof window !== 'undefined'
      ? (window.SpeechRecognition || window.webkitSpeechRecognition)
      : null;

    if (!SpeechRecognition) {
      setVoiceError('Microphone speech recognition is not natively supported in this browser. Please tap any destination below.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-IN';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceError('');
      };

      recognition.onresult = (event) => {
        let text = '';
        for (let i = 0; i < event.results.length; i++) {
          text += event.results[i][0].transcript;
        }
        setTranscript(text);

        if (event.results[0] && event.results[0].isFinal) {
          const finalTrim = text.trim();
          if (finalTrim) {
            setTimeout(() => {
              onSelectDestination(finalTrim);
            }, 600);
          }
        }
      };

      recognition.onerror = (e) => {
        console.warn('Voice recognition error:', e.error);
        if (e.error === 'not-allowed') {
          setVoiceError('Microphone permission blocked. Please allow mic access or choose a destination below.');
        } else if (e.error === 'no-speech') {
          setVoiceError('Could not detect speech. Please speak again or select a location.');
        } else {
          setVoiceError('Voice input error. Tap any popular location below.');
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.warn('SpeechRecognition start failed:', err);
      setVoiceError('Microphone could not be started. Tap a destination below.');
      setIsListening(false);
    }

    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) { }
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const popularPlaces = [
    'Dindigul Bus Stand',
    'Palani Road',
    'Rock Fort Entrance',
    'Collectorate Complex',
    'Railway Junction',
    'GTN College, Karur Road',
    'Batlagundu Main Road',
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: 0,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          backgroundColor: '#FFFFFF',
          borderTopLeftRadius: '28px',
          borderTopRightRadius: '28px',
          padding: '24px 20px 30px',
          boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          animation: 'slideUpSheet 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Drag handle pill */}
        <div style={{ width: '40px', height: '4px', backgroundColor: '#CBD5E1', borderRadius: '999px', marginBottom: '16px' }} />

        {/* Top Header */}
        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>Voice Destination Search</div>
            <div style={{ fontSize: '12px', color: '#64748B' }}>Say where you want to go in Dindigul</div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              backgroundColor: '#F1F5F9',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#64748B',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Pulsing Mic Visualizer */}
        <div
          style={{
            position: 'relative',
            width: '90px',
            height: '90px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '12px 0 16px',
          }}
        >
          {isListening && (
            <>
              <div
                className="mic-radar-wave"
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  backgroundColor: 'rgba(99, 102, 241, 0.25)',
                  border: '1.5px solid rgba(99, 102, 241, 0.5)',
                }}
              />
              <div
                className="mic-radar-wave"
                style={{
                  position: 'absolute',
                  inset: '-10px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(245, 196, 0, 0.2)',
                  animationDelay: '0.6s',
                }}
              />
            </>
          )}

          <button
            onClick={() => {
              if (isListening && recognitionRef.current) {
                try { recognitionRef.current.stop(); } catch (e) { }
                setIsListening(false);
              } else if (recognitionRef.current) {
                try { recognitionRef.current.start(); } catch (e) { }
              }
            }}
            style={{
              position: 'relative',
              zIndex: 2,
              width: '68px',
              height: '68px',
              borderRadius: '50%',
              backgroundColor: isListening ? '#4F46E5' : '#64748B',
              border: '3px solid #FFFFFF',
              boxShadow: isListening ? '0 8px 24px rgba(79, 70, 229, 0.45)' : '0 4px 12px rgba(0,0,0,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            <Mic size={30} />
          </button>
        </div>

        {/* Listening / Audio Waveform Bars */}
        {isListening ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', height: '24px', marginBottom: '8px' }}>
            <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#4F46E5', borderRadius: '4px', animationDelay: '0s' }} />
            <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#6366F1', borderRadius: '4px', animationDelay: '0.15s' }} />
            <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#F5C400', borderRadius: '4px', animationDelay: '0.3s' }} />
            <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#6366F1', borderRadius: '4px', animationDelay: '0.45s' }} />
            <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#4F46E5', borderRadius: '4px', animationDelay: '0.6s' }} />
          </div>
        ) : (
          <div style={{ height: '24px', marginBottom: '8px', fontSize: '12px', color: '#64748B', fontWeight: 600 }}>
            {transcript ? 'Tap mic to speak again' : 'Tap mic to start speaking'}
          </div>
        )}

        {/* Live Transcript / Feedback */}
        <div
          style={{
            width: '100%',
            backgroundColor: '#F8FAFC',
            border: '1.5px solid #E2E8F0',
            borderRadius: '16px',
            padding: '12px 16px',
            textAlign: 'center',
            marginBottom: '16px',
            minHeight: '52px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {transcript ? (
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>
              "{transcript}"
            </div>
          ) : voiceError ? (
            <div style={{ fontSize: '12px', color: '#DC2626', fontWeight: 600 }}>
              {voiceError}
            </div>
          ) : (
            <div style={{ fontSize: '13px', color: isListening ? '#4F46E5' : '#94A3B8', fontWeight: 600 }}>
              {isListening ? 'Listening now... Speak destination' : 'e.g. "Dindigul Bus Stand" or "Palani Road"'}
            </div>
          )}
        </div>

        {/* Or tap popular destination */}
        <div style={{ width: '100%', marginBottom: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', letterSpacing: '0.5px', marginBottom: '8px', textTransform: 'uppercase' }}>
            Or One-Tap Destination
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {popularPlaces.map((place) => (
              <button
                key={place}
                onClick={() => onSelectDestination(place)}
                style={{
                  backgroundColor: '#F1F5F9',
                  border: '1px solid #E2E8F0',
                  borderRadius: '20px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#1E293B',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  transition: 'background 0.15s ease',
                }}
              >
                <MapPin size={12} color="#6366F1" />
                {place}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// PHASE D — HOME
// -------------------------------------------------------------

// Screen 07 — Customer Home (Core Hub)
export function Screen07Home({ onNavigate }) {
  const [settings] = useAppSettings();
  const [searchValue, setSearchValue] = useState('');
  const [isVoiceOpen, setIsVoiceOpen] = useState(false);
  const [homeRouteMeta, setHomeRouteMeta] = useState(null);
  const [gpsState, setGpsState] = useState(() => ({
    address: GLOBAL_PICKUP_LOCATION,
    coords: GLOBAL_PICKUP_COORDS,
    meta: GLOBAL_GPS_META,
  }));
  const [rideNotice, setRideNotice] = useState(() => GLOBAL_ACTIVE_RIDE_NOTICE);

  useEffect(() => {
    const syncFromGlobals = () => {
      setGpsState({
        address: GLOBAL_PICKUP_LOCATION,
        coords: [...GLOBAL_PICKUP_COORDS],
        meta: { ...GLOBAL_GPS_META },
      });
    };
    window.addEventListener('fg:gps-updated', syncFromGlobals);
    if (!GLOBAL_USER_GPS_COORDS) {
      DeviceLocation.requestPermission().then((granted) => {
        const highAcc = getAppSettings().highAccuracyGps !== false;
        return DeviceLocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout: 8000 }).then(async (pos) => {
          if (pos && !pos.isFallback) {
            const addr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude).catch(() => '');
            applyAutoGpsFix(pos.latitude, pos.longitude, addr, false, { isFallback: false, permission: 'granted', accuracy: pos.accuracy });
          } else {
            applyAutoGpsFix(pos?.latitude || 10.3673, pos?.longitude || 77.9803, '', false, {
              isFallback: true,
              permission: granted ? 'unavailable' : 'denied',
              reason: granted ? 'GPS signal unavailable — using approximate zone' : 'Location permission denied — set pickup manually',
            });
          }
        });
      }).catch(() => { });
    }
    return () => window.removeEventListener('fg:gps-updated', syncFromGlobals);
  }, []);

  const homePickupCoords = gpsState.coords || GLOBAL_PICKUP_COORDS;
  const homePickupName = gpsState.address || GLOBAL_PICKUP_LOCATION;
  const isApproxLocation = Boolean(gpsState.meta?.isFallback) && !GLOBAL_MANUAL_PICKUP_LOCKED;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#F4F7FC',
        position: 'relative',
        minHeight: '100%',
        overflowX: 'hidden',
        paddingBottom: '8px',
      }}
    >
      {/* ----------------- 1. TOP NAVIGATION HEADER ----------------- */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          padding: 'max(14px, calc(env(safe-area-inset-top, 0px) + 8px)) 8px 8px',
          gap: '5px',
          backgroundColor: '#F4F7FC',
          position: 'sticky',
          top: 0,
          zIndex: 30,
          maxWidth: '100%',
          boxSizing: 'border-box',
        }}
      >
        {/* Left: FG DRIVO brand pill */}
        <div
          onClick={() => onNavigate('s01_splash')}
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '10px',
            padding: '3px 6px',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
            border: '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
            cursor: 'pointer',
          }}
        >
          <img src="/fg-drivo-logo.png" alt="FG DRIVO" style={{ height: '19px', width: 'auto', display: 'block' }} />
        </div>

        {/* Center: Pickup Point Search Pill */}
        <div
          onClick={() => onNavigate('s08_pickup')}
          title="Search Pickup Point"
          style={{
            flex: '1 1 0',
            minWidth: 0,
            overflow: 'hidden',
            maxWidth: '200px',
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            padding: '5px 8px',
            border: '1.5px solid #DBEAFE',
            boxShadow: '0 2px 8px rgba(37, 99, 235, 0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <MapPin size={14} color="#2563EB" style={{ flexShrink: 0 }} />
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: '#1E293B',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
              flex: 1,
            }}
          >
            {homePickupName || 'Detecting GPS...'}
          </span>
          <ChevronDown size={13} color="#64748B" style={{ marginLeft: 'auto', flexShrink: 0 }} />
        </div>

        {/* Right: Notifications & Settings buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
          {/* Notifications & Settings buttons */}
          <button
            onClick={() => onNavigate('s33_notifications')}
            aria-label="Open notifications"
            style={{
              width: '48px',
              height: '48px',
              flexShrink: 0,
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              color: '#1E293B',
              cursor: 'pointer',
            }}
          >
            <Bell size={18} />
            <span
              style={{
                position: 'absolute',
                top: '10px',
                right: '10px',
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                backgroundColor: '#EF4444',
                border: '1.5px solid #FFFFFF',
              }}
            />
          </button>

          <button
            onClick={() => onNavigate('s35_settings')}
            aria-label="Open settings"
            style={{
              width: '48px',
              height: '48px',
              flexShrink: 0,
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#1E293B',
              cursor: 'pointer',
            }}
          >
            <SlidersHorizontal size={18} />
          </button>
        </div>
      </div>

      {rideNotice && (
        <div
          role="alert"
          style={{
            margin: '0 14px 8px',
            padding: '10px 12px',
            borderRadius: '12px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FCA5A5',
            color: '#991B1B',
            fontSize: '12px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span>{rideNotice.message}</span>
          <button
            type="button"
            aria-label="Dismiss ride alert"
            onClick={() => {
              clearActiveRideNotice();
              setRideNotice(null);
            }}
            style={{
              minWidth: '48px',
              minHeight: '48px',
              padding: '0 10px',
              backgroundColor: '#FFFFFF',
              color: '#991B1B',
              border: '1px solid #FECACA',
              borderRadius: '10px',
              fontWeight: 800,
              fontSize: '11.5px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {isApproxLocation && (
        <div
          onClick={() => onNavigate('s08_pickup')}
          style={{
            margin: '0 14px 8px',
            padding: '8px 12px',
            borderRadius: '12px',
            backgroundColor: '#FEF3C7',
            border: '1px solid #F59E0B',
            color: '#92400E',
            fontSize: '11.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            cursor: 'pointer',
          }}
        >
          <span>{gpsState.meta?.reason || 'Approximate location active. Tap to set manual pickup or enable GPS.'}</span>
          <span style={{ color: '#5427A8', fontWeight: 800, whiteSpace: 'nowrap' }}>Set →</span>
        </div>
      )}

      {/* ----------------- 2. GREETING & CITY BANNER CARD ----------------- */}
      <div
        style={{
          margin: '2px 14px 10px',
          backgroundColor: '#FFFFFF',
          background: 'linear-gradient(135deg, #FFFFFF 0%, #F5F9FF 60%, #EBF4FE 100%)',
          borderRadius: '20px',
          padding: '12px 14px',
          border: '1px solid #E2E8F0',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Left: User Avatar & Greeting */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', position: 'relative', zIndex: 2 }}>
          <div style={{ position: 'relative' }}>
            <div onClick={() => onNavigate('s29_profile')} style={{ cursor: 'pointer' }}>
              <UserAvatar user={getStoredUser()} size={46} border="2px solid #3B82F6" />
            </div>
            {/* Active green status indicator */}
            <div
              style={{
                position: 'absolute',
                bottom: '1px',
                right: '1px',
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: '#10B981',
                border: '2px solid #FFFFFF',
              }}
            />
          </div>

          <div>
            <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>{tr('Good evening,', settings.language)}</div>
            <div
              style={{
                fontSize: '17px',
                fontWeight: 800,
                color: '#0F172A',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                lineHeight: 1.2,
              }}
            >
              <span>{getStoredUser().greetingName || getStoredUser().name || 'Customer'}</span>
              <span>👋</span>
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 500, marginTop: '2px' }}>
              {tr('Where would you like to go today?', settings.language)}
            </div>
          </div>
        </div>

        {/* Right: Graphic & Script Slogan */}
        <div
          style={{
            position: 'relative',
            height: '74px',
            width: '150px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            justifyContent: 'flex-start',
            paddingTop: '2px',
          }}
        >
          {/* Faded car/city snippet */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              right: '-10px',
              width: '100%',
              height: '100%',
              opacity: 0.9,
              pointerEvents: 'none',
            }}
          >
            <img
              src="/login-city-car.jpg"
              alt="City"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: '90% 70%',
                maskImage: 'linear-gradient(to left, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%)',
                WebkitMaskImage: 'linear-gradient(to left, rgba(0,0,0,1) 50%, rgba(0,0,0,0) 98%)',
                borderRadius: '12px',
              }}
            />
          </div>

          <div style={{ position: 'relative', zIndex: 2, textAlign: 'right', marginRight: '4px' }}>
            <div
              style={{
                fontFamily: "'Caveat', cursive, sans-serif",
                fontSize: '16.5px',
                fontWeight: 700,
                color: '#1E3A8A',
                lineHeight: 1.05,
                transform: 'rotate(-4deg)',
                textShadow: '0 1px 2px rgba(255, 255, 255, 0.95)',
              }}
            >
              Same City<br />New Journeys
            </div>
            <svg width="76" height="8" viewBox="0 0 76 8" fill="none" style={{ float: 'right', marginTop: '1px' }}>
              <path d="M2 5C24 1 56 1 74 5" stroke="#F5C400" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>
      </div>

      {/* ----------------- 3. FLOATING INTERACTIVE MAP CARD ----------------- */}
      {(() => {
        const hasSelectedHomeDest = Boolean(GLOBAL_DESTINATION_COORDS && GLOBAL_DESTINATION_LOCATION);
        const homeDestName = GLOBAL_DESTINATION_LOCATION || 'Where to?';
        const homeDestCoords = GLOBAL_DESTINATION_COORDS || homePickupCoords;
        const homeDistEst = hasSelectedHomeDest
          ? (homeRouteMeta?.distanceKm || computeRoadEstimate(homePickupCoords, homeDestCoords).distanceKm)
          : null;
        const openHomeDestination = (e) => {
          if (e && e.stopPropagation) e.stopPropagation();
          if (hasSelectedHomeDest) {
            onNavigate('s10_choose_ride');
          } else {
            onNavigate('s09_destination_search');
          }
        };
        return (
          <div
            style={{
              margin: '0 14px 10px',
              height: '285px',
              borderRadius: '22px',
              border: '1.5px solid #E2E8F0',
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.06)',
              position: 'relative',
              overflow: 'hidden',
              backgroundColor: '#EAF1F8',
            }}
          >
            {/* Real Interactive Map Canvas (Google Maps / OpenStreetMap / Vector Mode) */}
            <MapCanvas
              pickup={{ name: homePickupName || (isApproxLocation ? 'Approximate Zone' : 'Current GPS Location'), lat: homePickupCoords[0], lng: homePickupCoords[1], x: 38, y: 70 }}
              destination={{ name: homeDestName, lat: homeDestCoords[0], lng: homeDestCoords[1], x: 72, y: 32 }}
              tripState="idle"
              showRoute={hasSelectedHomeDest}
              interactive={true}
              compact={true}
              onRouteMeta={(meta) => {
                setRouteEstimateMeta(meta);
                setHomeRouteMeta(meta);
              }}
              height="100%"
              onMapClick={() => onNavigate('s09_destination_search')}
            />

            {/* Floating Destination Badge (Top Left of Map) */}
            <button
              type="button"
              aria-label={`Choose ride to ${homeDestName}`}
              onClick={openHomeDestination}
              style={{
                position: 'absolute',
                top: '10px',
                left: '10px',
                zIndex: 450,
                backgroundColor: '#FFFFFF',
                borderRadius: '14px',
                padding: '5px 8px',
                border: '1px solid #E2E8F0',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                maxWidth: '170px',
                minHeight: '48px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '7px',
                  backgroundColor: '#EEF2FF',
                  color: '#4F46E5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Bus size={15} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{homeDestName}</span>
                  <ChevronRight size={12} color="#94A3B8" style={{ flexShrink: 0 }} />
                </div>
                <div style={{ fontSize: '8.5px', color: '#64748B', fontWeight: 500 }}>{hasSelectedHomeDest ? 'Quick Route' : 'Set Destination'}</div>
              </div>
            </button>

            {/* Floating Compass / Pickup Button (Bottom Left of Map) */}
            <button
              type="button"
              aria-label="Set pickup location"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate('s08_pickup');
              }}
              title="Set Pickup Location"
              style={{
                position: 'absolute',
                bottom: '10px',
                left: '10px',
                zIndex: 450,
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                backgroundColor: '#FFFFFF',
                border: '1px solid #E2E8F0',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#4F46E5',
                cursor: 'pointer',
              }}
            >
              <Navigation size={17} fill="#4F46E5" />
            </button>

            {/* Floating Distance / ETA Badge (Bottom Right of Map) */}
            {hasSelectedHomeDest && homeDistEst !== null && (
              <button
                type="button"
                aria-label={`View ride options (${homeDistEst} km away)`}
                onClick={openHomeDestination}
                style={{
                  position: 'absolute',
                  bottom: '10px',
                  right: '10px',
                  zIndex: 450,
                  backgroundColor: '#FFFFFF',
                  borderRadius: '20px',
                  padding: '6px 12px',
                  minHeight: '48px',
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#10B981', flexShrink: 0 }} />
                <div>
                  <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0F172A' }}>~ {Number(homeDistEst).toFixed(1)} km </span>
                  <span style={{ fontSize: '9px', color: '#64748B' }}>{tr('away from you', settings.language)}</span>
                </div>
                <ChevronRight size={12} color="#94A3B8" />
              </button>
            )}
          </div>
        );
      })()}

      {/* ----------------- 4. BOTTOM WHERE DO YOU WANT TO GO SHEET ----------------- */}
      <div
        style={{
          margin: '0 14px 10px',
          backgroundColor: '#FFFFFF',
          borderRadius: '22px',
          padding: '16px 14px',
          border: '1.5px solid #E2E8F0',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.05)',
        }}
      >
        {/* Title Header with Sparkle Icon */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', marginBottom: '12px' }}>
          <div style={{ color: '#6366F1', marginTop: '2px' }}>
            <Sparkles size={18} />
          </div>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', margin: 0, lineHeight: 1.2 }}>
              {tr('Where do you want to go?', settings.language)}
            </h2>
            <p style={{ fontSize: '11px', color: '#64748B', margin: '2px 0 0', fontWeight: 500 }}>
              {tr('Choose your ride and get there comfortably', settings.language)}
            </p>
          </div>
        </div>

        {/* Search Bar Input */}
        <div
          onClick={() => onNavigate('s09_destination_search')}
          style={{
            minHeight: '52px',
            backgroundColor: '#F8FAFC',
            border: '1.5px solid #E2E8F0',
            borderRadius: '14px',
            display: 'flex',
            alignItems: 'center',
            padding: '2px 6px 2px 14px',
            gap: '10px',
            marginBottom: '12px',
            cursor: 'pointer',
          }}
        >
          <Search size={17} color="#64748B" />
          <span style={{ flex: 1, fontSize: '13px', color: '#64748B', fontWeight: 500 }}>
            {tr('Search destination...', settings.language)}
          </span>
          <button
            type="button"
            aria-label="Search destination by voice"
            onClick={(e) => {
              e.stopPropagation();
              setIsVoiceOpen(true);
            }}
            title="Search destination using voice"
            style={{
              background: '#EEF2FF',
              border: '1px solid #C7D2FE',
              color: '#4F46E5',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              padding: 0,
              boxShadow: '0 2px 6px rgba(79, 70, 229, 0.15)',
              transition: 'transform 0.15s ease',
              flexShrink: 0,
            }}
          >
            <Mic size={18} />
          </button>
        </div>

        {/* 3 Quick Destination Cards - Scrollable & Clean */}
        <div
          className="no-scrollbar"
          style={{
            display: 'flex',
            gap: '8px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            WebkitOverflowScrolling: 'touch',
            paddingBottom: '2px',
            marginBottom: '12px',
          }}
        >
          {/* Work */}
          <div
            onClick={() => {
              GLOBAL_DESTINATION_LOCATION = 'Collectorate Complex (Work)';
              GLOBAL_DESTINATION_COORDS = [10.3812, 77.9480];
              GLOBAL_BARGAIN_FARE = null;
              GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
              onNavigate('s10_choose_ride');
            }}
            style={{
              flex: '0 0 auto',
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              padding: '8px 12px',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#EEF2FF',
                color: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Briefcase size={15} />
            </div>
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                Work
              </div>
              <div style={{ fontSize: '10px', color: '#64748B', whiteSpace: 'nowrap', fontWeight: 500 }}>
                22 min
              </div>
            </div>
            <ChevronRight size={13} color="#94A3B8" />
          </div>

          {/* Dindigul Bus Stand */}
          <div
            onClick={() => onNavigate('s10_choose_ride')}
            style={{
              flex: '0 0 auto',
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              padding: '8px 12px',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#EEF2FF',
                color: '#4F46E5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MapPin size={15} />
            </div>
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}>
                Dindigul Bus Stand
              </div>
              <div style={{ fontSize: '10px', color: '#64748B', whiteSpace: 'nowrap', fontWeight: 500 }}>
                12 min
              </div>
            </div>
            <ChevronRight size={13} color="#94A3B8" />
          </div>

          {/* Add Favourite */}
          <div
            onClick={() => onNavigate('s25_saved_places')}
            style={{
              flex: '0 0 auto',
              backgroundColor: '#F8FAFC',
              borderRadius: '14px',
              padding: '8px 12px',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#F1F5F9',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Plus size={15} />
            </div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>
              Add Favourite
            </div>
          </div>
        </div>

        {/* RIDE NOW Promotional Card */}
        <div
          onClick={() => onNavigate('s09_destination_search')}
          style={{
            background: 'linear-gradient(90deg, #FFFBEB 0%, #F5F3FF 50%, #EDE9FE 100%)',
            border: '1px solid rgba(139, 92, 246, 0.25)',
            borderRadius: '16px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            boxShadow: '0 2px 10px rgba(139, 92, 246, 0.08)',
          }}
        >
          {/* Left Car Thumbnail */}
          <div style={{ width: '64px', height: '36px', position: 'relative', flexShrink: 0 }}>
            <img
              src="/login-city-car.jpg"
              alt="Sedan"
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: '55% 70%',
                borderRadius: '8px',
              }}
            />
          </div>

          {/* Center Text */}
          <div style={{ flex: 1, padding: '0 12px' }}>
            <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#6D28D9', letterSpacing: '0.8px' }}>
              RIDE NOW
            </div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1E293B' }}>
              Get a ride in minutes
            </div>
          </div>

          {/* Right Action Button */}
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              backgroundColor: '#6366F1',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
              boxShadow: '0 4px 10px rgba(99, 102, 241, 0.4)',
              flexShrink: 0,
            }}
          >
            <ArrowRight size={17} strokeWidth={2.5} />
          </div>
        </div>
      </div>

      <MobileBottomNav activeTab="home" onNavigate={onNavigate} />

      <VoiceSearchModal
        isOpen={isVoiceOpen}
        onClose={() => setIsVoiceOpen(false)}
        onSelectDestination={(dest) => {
          GLOBAL_DESTINATION_LOCATION = dest;
          setIsVoiceOpen(false);
          onNavigate('s10_choose_ride');
        }}
      />
    </div>
  );
}

// -------------------------------------------------------------
// PHASE E — LOCATION SEARCH & ROUTE
// -------------------------------------------------------------

// Screen 08 — Pickup Location
export function Screen08Pickup({ onNavigate }) {
  const [pickup, setPickup] = useState(GLOBAL_PICKUP_LOCATION || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('map'); // 'map' | 'list'
  const [gpsStatusMsg, setGpsStatusMsg] = useState(() =>
    GLOBAL_GPS_META?.isFallback ? (GLOBAL_GPS_META.reason || 'Approximate location — enable GPS or choose manually') : ''
  );
  const [remoteSpots, setRemoteSpots] = useState([]);
  const [searchError, setSearchError] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isResolvingPickup, setIsResolvingPickup] = useState(false);
  const [pickupLockedToCoords, setPickupLockedToCoords] = useState(true);
  const geocodeSeqRef = useRef(0);

  const popularPickupSpots = [
    { id: 'spot-1', name: 'Dindigul Junction Railway Station', area: 'Station Road, Dindigul', tag: 'High Activity', lat: 10.3644, lng: 77.9702 },
    { id: 'spot-2', name: 'Central Bus Stand', area: 'Bus Stand Road, Dindigul', tag: 'Express Pickup', lat: 10.3686, lng: 77.9745 },
    { id: 'spot-3', name: 'Collectorate Circle', area: 'Trichy Road, Dindigul', tag: 'Fast Match', lat: 10.3812, lng: 77.9480 },
    { id: 'spot-4', name: 'Round Road Pudhur', area: 'Clock Tower Junction, Dindigul', tag: 'Near You', lat: 10.3592, lng: 77.9684 },
    { id: 'spot-5', name: 'Palani Road Bypass', area: 'NH 83, Dindigul', tag: 'Highway', lat: 10.3775, lng: 77.9462 },
  ];

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setRemoteSpots([]);
      setSearchError('');
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    setSearchError('');
    const timer = setTimeout(() => {
      const pLat = GLOBAL_PICKUP_COORDS?.[0] || 10.3673;
      const pLng = GLOBAL_PICKUP_COORDS?.[1] || 77.9803;
      searchPlacesFromApi({ query: q, lat: pLat, lng: pLng, serverBase: getServerBase() })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) {
            console.warn('[Screen08Pickup] Place search failed:', res.error);
            setRemoteSpots([]);
            setSearchError(res.error);
          } else {
            setRemoteSpots(res.places);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('[Screen08Pickup] Place search error:', err?.message || err);
          setRemoteSpots([]);
          setSearchError('Unable to search pickup locations right now.');
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 280);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [searchQuery]);

  const filteredSpots = searchQuery.trim()
    ? popularPickupSpots.filter(
      s => s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.area.toLowerCase().includes(searchQuery.toLowerCase())
    )
    : popularPickupSpots;

  const [isLocating, setIsLocating] = useState(false);

  const handleSelectSpot = (spotOrName) => {
    const spotObj = typeof spotOrName === 'object' ? spotOrName : popularPickupSpots.find((s) => s.name === spotOrName);
    const spotName = typeof spotOrName === 'object' ? (spotOrName.name || spotOrName.address) : spotOrName;
    setPickup(spotName);
    setSearchQuery('');
    GLOBAL_MANUAL_PICKUP_LOCKED = true;
    GLOBAL_PICKUP_LOCATION = spotName;
    if (spotObj && Number.isFinite(Number(spotObj.lat)) && Number.isFinite(Number(spotObj.lng))) {
      GLOBAL_PICKUP_COORDS = [Number(spotObj.lat), Number(spotObj.lng)];
      setPickupLockedToCoords(true);
    }
    GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
    setGpsStatusMsg('');
    setSearchError('');
    setViewMode('map');
  };

  const handleMapPick = async ({ lat, lng }) => {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    const seq = ++geocodeSeqRef.current;
    const pLat = Number(lat);
    const pLng = Number(lng);
    GLOBAL_MANUAL_PICKUP_LOCKED = true;
    GLOBAL_PICKUP_COORDS = [pLat, pLng];
    GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
    const coordLabel = `${pLat.toFixed(4)}, ${pLng.toFixed(4)}`;
    GLOBAL_PICKUP_LOCATION = coordLabel;
    setPickup(coordLabel);
    setPickupLockedToCoords(true);
    setGpsStatusMsg('Pinpoint updated — resolving address...');
    setSearchError('');
    try {
      const addr = await DeviceLocation.reverseGeocode(pLat, pLng);
      if (seq !== geocodeSeqRef.current) return;
      const cleanName = addr ? String(addr).split(',').slice(0, 2).join(',').trim() : coordLabel;
      GLOBAL_PICKUP_LOCATION = cleanName;
      setPickup(cleanName);
      setGpsStatusMsg('');
    } catch (err) {
      if (seq !== geocodeSeqRef.current) return;
      console.warn('[Screen08Pickup] Map pick reverse geocode error:', err?.message || err);
      setGpsStatusMsg('');
    }
  };

  const handleUseGPS = async () => {
    setIsLocating(true);
    setGpsStatusMsg('');
    try {
      const granted = await DeviceLocation.requestPermission();
      const highAcc = getAppSettings().highAccuracyGps !== false;
      const pos = await DeviceLocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout: 9000 });
      if (pos.isFallback) {
        const msg = granted
          ? `GPS signal unavailable${pos.errorMessage ? ` (${pos.errorMessage})` : ''} — showing approximate Dindigul zone. Select your spot manually.`
          : 'Location permission denied or disabled. Enable GPS in system settings or pick a spot manually.';
        setGpsStatusMsg(msg);
        applyAutoGpsFix(pos.latitude, pos.longitude, pickup || 'Approximate Zone (Dindigul)', false, {
          isFallback: true,
          permission: granted ? 'unavailable' : 'denied',
          reason: msg,
        });
      } else {
        const addr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude);
        const name = addr ? addr.split(',').slice(0, 2).join(',') : `${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)} (Live GPS)`;
        setPickup(name);
        setPickupLockedToCoords(true);
        setGpsStatusMsg('');
        applyAutoGpsFix(pos.latitude, pos.longitude, addr || name, true, { isFallback: false, permission: 'granted', accuracy: pos.accuracy });
      }
    } catch (err) {
      console.warn('[Screen08Pickup] GPS detection error:', err);
      setGpsStatusMsg('Unable to read GPS right now. Please select or type your pickup location manually.');
    } finally {
      setIsLocating(false);
      setViewMode('map');
    }
  };

  const handleGeocodeTypedPickup = async (rawQuery) => {
    const clean = String(rawQuery || '').trim();
    if (!clean || isResolvingPickup) return;
    setIsResolvingPickup(true);
    setSearchError('');
    try {
      const res = await geocodePlaceQuery({
        query: clean,
        lat: GLOBAL_PICKUP_COORDS?.[0] || 10.3673,
        lng: GLOBAL_PICKUP_COORDS?.[1] || 77.9803,
        serverBase: getServerBase(),
      });
      if (!res.ok || !res.place) {
        setSearchError(res.error || 'Please select a suggested pickup location.');
        setGpsStatusMsg(res.error || 'Please select a suggested pickup location.');
        setViewMode('list');
        return;
      }
      handleSelectSpot(res.place);
    } finally {
      setIsResolvingPickup(false);
    }
  };

  const handleConfirmPickup = async () => {
    const clean = (pickup || '').trim();
    if (clean && !pickupLockedToCoords) {
      setIsResolvingPickup(true);
      setSearchError('');
      try {
        const res = await geocodePlaceQuery({
          query: clean,
          lat: GLOBAL_PICKUP_COORDS?.[0] || 10.3673,
          lng: GLOBAL_PICKUP_COORDS?.[1] || 77.9803,
          serverBase: getServerBase(),
        });
        if (!res.ok || !res.place) {
          setSearchError(res.error || 'Please select a suggested pickup location.');
          setGpsStatusMsg(res.error || 'Please select a suggested pickup location.');
          setViewMode('list');
          return;
        }
        GLOBAL_MANUAL_PICKUP_LOCKED = true;
        GLOBAL_PICKUP_LOCATION = res.place.name || clean;
        GLOBAL_PICKUP_COORDS = [res.place.lat, res.place.lng];
        setPickupLockedToCoords(true);
      } finally {
        setIsResolvingPickup(false);
      }
    } else {
      GLOBAL_PICKUP_LOCATION = clean || 'Dindigul Junction';
    }
    GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
    onNavigate('s09_destination_search');
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      {/* Top Header */}
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            onClick={() => onNavigate('s07_home')}
            style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: 0 }}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 style={{ fontSize: '17px', fontWeight: 800, margin: 0, lineHeight: 1.2 }}>Set Pickup Location</h1>
            <span style={{ fontSize: '11px', color: '#E5DFF0' }}>Dindigul Central Area</span>
          </div>
        </div>

        {/* View Toggle (Map / List) */}
        <div style={{ display: 'flex', backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: '10px', padding: '2px' }}>
          <button
            onClick={() => setViewMode('map')}
            style={{
              padding: '4px 10px',
              borderRadius: '8px',
              fontSize: '11px',
              fontWeight: 700,
              border: 'none',
              backgroundColor: viewMode === 'map' ? '#F5C400' : 'transparent',
              color: viewMode === 'map' ? '#24153F' : '#FFFFFF',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            Map
          </button>
          <button
            onClick={() => setViewMode('list')}
            style={{
              padding: '4px 10px',
              borderRadius: '8px',
              fontSize: '11px',
              fontWeight: 700,
              border: 'none',
              backgroundColor: viewMode === 'list' ? '#F5C400' : 'transparent',
              color: viewMode === 'list' ? '#24153F' : '#FFFFFF',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            List
          </button>
        </div>
      </div>

      {/* Search Input Bar with GPS Button */}
      <div style={{ padding: '12px 16px', backgroundColor: '#F8F6FD', borderBottom: '1px solid #E5DFF0', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#FFFFFF', borderRadius: '14px', padding: '0 12px', height: '48px', border: '1.5px solid #5427A8', boxShadow: '0 2px 8px rgba(84,39,168,0.06)' }}>
          <Search size={18} color="#5427A8" />
          <input
            type="text"
            placeholder="Search pickup point in Dindigul..."
            value={searchQuery || (viewMode === 'map' ? pickup : '')}
            onFocus={() => setViewMode('list')}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPickup(e.target.value);
              setPickupLockedToCoords(false);
              setSearchError('');
              setViewMode('list');
            }}
            style={{ flex: 1, backgroundColor: 'transparent', border: 'none', outline: 'none', fontSize: '14px', color: '#24153F', fontWeight: 600 }}
          />
          <button
            onClick={handleUseGPS}
            title="Use Current GPS"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '6px 10px',
              backgroundColor: '#F6F1FF',
              color: '#5427A8',
              borderRadius: '10px',
              border: '1px solid #D8CDF3',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Crosshair size={13} />
            <span>GPS</span>
          </button>
        </div>
      </div>

      {/* Main Content: Map or Suggestions List */}
      {viewMode === 'list' ? (
        <div style={{ flex: 1, padding: '12px 16px', overflowY: 'auto' }}>
          {/* Quick GPS Action */}
          <div
            onClick={handleUseGPS}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '12px 14px',
              backgroundColor: '#F4EEFF',
              borderRadius: '14px',
              border: '1.5px solid #D8CDF3',
              marginBottom: '12px',
              cursor: 'pointer',
            }}
          >
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#5427A8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#F5C400' }}>
              <Navigation size={18} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#24153F' }}>Use Current GPS Location</div>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Accurate pickup based on your 5G location</div>
            </div>
            <ChevronRight size={16} color="#5427A8" />
          </div>

          <div style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', margin: '14px 4px 8px' }}>
            POPULAR PICKUP HUBS IN DINDIGUL
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {isSearching && (
              <div style={{ fontSize: '12px', color: '#6B5B7D', padding: '6px 4px', fontWeight: 600 }}>
                Searching pickup locations...
              </div>
            )}
            {searchError && (
              <div role="alert" style={{ fontSize: '12px', color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '10px', padding: '8px 12px', fontWeight: 700 }}>
                {searchError}
              </div>
            )}
            {searchQuery.trim().length >= 2 && (
              <div
                onClick={() => handleGeocodeTypedPickup(searchQuery.trim())}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  backgroundColor: '#FFFBEB',
                  borderRadius: '14px',
                  border: '1.5px solid #F5C400',
                  cursor: isResolvingPickup ? 'wait' : 'pointer',
                  opacity: isResolvingPickup ? 0.7 : 1,
                }}
              >
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', backgroundColor: '#F5C400', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#24153F' }}>
                  <Check size={17} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#24153F' }}>
                    {isResolvingPickup ? 'Finding coordinates...' : `Find & use “${searchQuery.trim()}”`}
                  </div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Geocodes address via map search</div>
                </div>
                <ChevronRight size={16} color="#5427A8" />
              </div>
            )}
            {remoteSpots.map((place) => (
              <div
                key={`remote-${place.id}`}
                onClick={() => handleSelectSpot(place)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  backgroundColor: '#F8F6FD',
                  borderRadius: '14px',
                  border: '1px solid #D8CDF3',
                  cursor: 'pointer',
                }}
              >
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', backgroundColor: '#FFFFFF', border: '1px solid #E5DFF0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                  <MapPin size={17} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#24153F' }}>{place.name}</div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{place.address}</div>
                </div>
                <ChevronRight size={16} color="#8A7A9E" />
              </div>
            ))}
            {filteredSpots.map((spot) => (
              <div
                key={spot.id}
                onClick={() => handleSelectSpot(spot)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  backgroundColor: '#F8F6FD',
                  borderRadius: '14px',
                  border: '1px solid #E5DFF0',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', backgroundColor: '#FFFFFF', border: '1px solid #E5DFF0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                  <MapPin size={17} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#24153F' }}>{spot.name}</div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{spot.area}</div>
                </div>
                <span style={{ fontSize: '10px', fontWeight: 800, backgroundColor: '#ECE5F8', color: '#5427A8', padding: '3px 7px', borderRadius: '6px' }}>
                  {spot.tag}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column' }}>
          {/* Interactive Map Viewport */}
          <div style={{ flex: 1, position: 'relative', minHeight: '260px' }}>
            <MapCanvas
              interactive={true}
              tripState="idle"
              showRoute={false}
              height="100%"
              pickup={{ name: pickup, lat: GLOBAL_PICKUP_COORDS[0], lng: GLOBAL_PICKUP_COORDS[1] }}
              onLocationSelect={handleMapPick}
              onMapMoveEnd={handleMapPick}
            />

            {/* Center Floating Target Pin */}
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -100%)',
                pointerEvents: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                zIndex: 15,
              }}
            >
              <div
                style={{
                  backgroundColor: '#24153F',
                  color: '#F5C400',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '8px',
                  marginBottom: '6px',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 4px 12px rgba(36, 21, 63, 0.4)',
                  border: '1px solid rgba(245, 196, 0, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#22C55E' }} />
                <span>PICKUP SPOT</span>
              </div>
              <div style={{ width: '38px', height: '38px', borderRadius: '50%', backgroundColor: '#F5C400', border: '3px solid #24153F', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 18px rgba(0,0,0,0.35)' }}>
                <MapPin size={22} color="#24153F" />
              </div>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'rgba(36,21,63,0.4)', filter: 'blur(2px)', marginTop: '2px' }} />
            </div>

            {/* Floating Recenter GPS Button */}
            <button
              onClick={handleUseGPS}
              style={{
                position: 'absolute',
                bottom: '16px',
                right: '16px',
                zIndex: 15,
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                backgroundColor: '#FFFFFF',
                border: '1.5px solid #5427A8',
                boxShadow: '0 4px 14px rgba(84,39,168,0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#5427A8',
                cursor: 'pointer',
              }}
            >
              <Crosshair size={20} />
            </button>
          </div>

          {/* Bottom Confirmation Card (Docked Sheet) */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: '22px',
              borderTopRightRadius: '22px',
              padding: '16px 18px',
              borderTop: '1.5px solid #E5DFF0',
              boxShadow: '0 -8px 24px rgba(36, 21, 63, 0.1)',
              zIndex: 20,
            }}
          >
            {/* Location Details */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '12px', backgroundColor: '#F4EEFF', border: '1.5px solid #D8CDF3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8', flexShrink: 0 }}>
                <MapPin size={22} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '11px', color: gpsStatusMsg || GLOBAL_GPS_META?.isFallback ? '#D97706' : '#16A34A', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {gpsStatusMsg || GLOBAL_GPS_META?.isFallback ? 'Approximate / Manual Pickup' : 'Confirmed GPS Pickup'}
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                  {pickup || 'Select Pickup Location'}
                </div>
                <div style={{ fontSize: '11px', color: gpsStatusMsg || GLOBAL_GPS_META?.isFallback ? '#B45309' : '#6B5B7D' }}>
                  {gpsStatusMsg || (GLOBAL_MANUAL_PICKUP_LOCKED ? 'Manual pickup selected' : (GLOBAL_GPS_META?.isFallback ? (GLOBAL_GPS_META?.reason || 'GPS unavailable — enable location or select manually') : 'Live GPS lock active'))}
                </div>
              </div>
              <button
                onClick={() => setViewMode('list')}
                style={{ fontSize: '12px', color: '#5427A8', fontWeight: 800, background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}
              >
                Change
              </button>
            </div>

            {/* Quick Location Chips */}
            <div className="no-scrollbar" style={{ display: 'flex', gap: '6px', overflowX: 'auto', scrollbarWidth: 'none', marginBottom: '14px' }}>
              {popularPickupSpots.slice(0, 4).map((s) => (
                <button
                  key={s.id}
                  onClick={() => handleSelectSpot(s)}
                  style={{
                    flexShrink: 0,
                    padding: '6px 10px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: pickup === s.name ? '#5427A8' : '#F8F6FD',
                    color: pickup === s.name ? '#F5C400' : '#5427A8',
                    border: '1px solid #E5DFF0',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {s.name.split(' ')[0]} {s.name.split(' ')[1] || ''}
                </button>
              ))}
            </div>

            {/* Primary Action Button */}
            <button
              onClick={handleConfirmPickup}
              style={{
                width: '100%',
                height: '52px',
                backgroundColor: '#F5C400',
                color: '#24153F',
                fontWeight: 800,
                fontSize: '15px',
                borderRadius: '14px',
                boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              <span>Confirm Pickup Spot</span>
              <ChevronRight size={18} strokeWidth={3} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Screen 09 — Destination Search
export function Screen09DestinationSearch({ onNavigate }) {
  const [dest, setDest] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchError, setSearchError] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isVoiceOpen, setIsVoiceOpen] = useState(false);
  const pickupLocation = GLOBAL_PICKUP_LOCATION || 'Dindigul Junction';

  const resolveAndSelectDestination = async (rawText) => {
    const clean = String(rawText || '').trim();
    if (!clean || isGeocoding) return;
    setIsGeocoding(true);
    setSearchError('');
    try {
      const pLat = GLOBAL_PICKUP_COORDS?.[0] || 10.3673;
      const pLng = GLOBAL_PICKUP_COORDS?.[1] || 77.9803;
      const res = await geocodePlaceQuery({
        query: clean,
        lat: pLat,
        lng: pLng,
        serverBase: getServerBase(),
      });
      if (!res.ok || !res.place) {
        setSearchError(res.error || 'Please pick a destination from the search suggestions.');
        return;
      }
      GLOBAL_DESTINATION_LOCATION = res.place.name;
      GLOBAL_DESTINATION_COORDS = [res.place.lat, res.place.lng];
      GLOBAL_BARGAIN_FARE = null;
      GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
      onNavigate('s10_choose_ride');
    } finally {
      setIsGeocoding(false);
    }
  };

  useEffect(() => {
    const q = dest.trim();
    if (q.length < 3) {
      setSearchResults([]);
      setSearchError('');
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    setSearchError('');
    const timer = setTimeout(() => {
      const pLat = GLOBAL_PICKUP_COORDS?.[0] || 10.3673;
      const pLng = GLOBAL_PICKUP_COORDS?.[1] || 77.9803;
      searchPlacesFromApi({ query: q, lat: pLat, lng: pLng, serverBase: getServerBase() })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) {
            console.warn('[Screen09DestinationSearch] Place search failed:', res.error);
            setSearchResults([]);
            setSearchError(res.error);
          } else {
            setSearchResults(res.places);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('[Screen09DestinationSearch] Place search error:', err?.message || err);
          setSearchResults([]);
          setSearchError('Unable to search destinations right now. Check your connection.');
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [dest]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button
          onClick={() => onNavigate('s07_home')}
          style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
        >
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>Where to?</span>
      </div>

      {/* Dual Search Fields (Pickup & Destination) */}
      <div style={{ padding: '14px 18px', backgroundColor: '#F8F6FD', borderBottom: '1.5px solid #E5DFF0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {/* Pickup Row: Clickable to navigate back to s08_pickup */}
        <div
          onClick={() => onNavigate('s08_pickup')}
          style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#FFFFFF', borderRadius: '12px', padding: '0 12px', height: '44px', border: '1px solid #E5DFF0', cursor: 'pointer' }}
        >
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
          <span style={{ fontSize: '13px', color: '#24153F', fontWeight: 600, flex: 1, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
            {pickupLocation}
          </span>
          <span style={{ fontSize: '11px', color: '#5427A8', fontWeight: 700 }}>Change</span>
        </div>

        {/* Destination Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', backgroundColor: '#FFFFFF', borderRadius: '12px', padding: '0 10px', height: '48px', border: '1.5px solid #5427A8', boxShadow: '0 2px 8px rgba(84,39,168,0.08)' }}>
          <div style={{ width: '8px', height: '8px', backgroundColor: '#5427A8', flexShrink: 0 }} />
          <input
            autoFocus
            type="text"
            value={dest}
            onChange={(e) => setDest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && dest.trim()) {
                resolveAndSelectDestination(dest.trim());
              }
            }}
            placeholder="Search destination in Dindigul..."
            style={{ flex: 1, backgroundColor: 'transparent', border: 'none', outline: 'none', fontSize: '14px', color: '#24153F', fontWeight: 600 }}
          />
          <button
            type="button"
            onClick={() => setIsVoiceOpen(true)}
            title="Search with Voice"
            style={{
              background: '#EEF2FF',
              border: 'none',
              borderRadius: '8px',
              color: '#5427A8',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Mic size={16} />
          </button>
          {dest.trim() && (
            <button
              disabled={isGeocoding}
              onClick={() => resolveAndSelectDestination(dest.trim())}
              style={{
                background: '#5427A8',
                border: 'none',
                borderRadius: '8px',
                color: '#FFFFFF',
                padding: '5px 12px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: isGeocoding ? 'wait' : 'pointer',
                opacity: isGeocoding ? 0.7 : 1,
                flexShrink: 0,
              }}
            >
              {isGeocoding ? '...' : 'Go'}
            </button>
          )}
        </div>
      </div>

      {/* Recent & Saved Locations List */}
      <div style={{ flex: 1, padding: '14px 20px', overflowY: 'auto' }}>
        {isSearching && (
          <div style={{ fontSize: '12px', color: '#6B5B7D', marginBottom: '10px', fontWeight: 600 }}>
            Searching destinations...
          </div>
        )}
        {searchError && (
          <div role="alert" style={{ fontSize: '12px', color: '#B91C1C', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '10px', padding: '8px 12px', marginBottom: '12px', fontWeight: 700 }}>
            {searchError}
          </div>
        )}
        {searchResults.length > 0 && (
          <div style={{ marginBottom: '18px' }}>
            <div style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '10px' }}>
              SEARCH RESULTS
            </div>
            {searchResults.map((place) => (
              <div
                key={place.id}
                onClick={() => {
                  GLOBAL_DESTINATION_LOCATION = place.name;
                  if (Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
                    GLOBAL_DESTINATION_COORDS = [place.lat, place.lng];
                  }
                  GLOBAL_BARGAIN_FARE = null;
                  GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
                  onNavigate('s10_choose_ride');
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 0', borderBottom: '1px solid #F0EAF8', cursor: 'pointer' }}
              >
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#FFF7D1', border: '1px solid #F5C400', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                  <MapPin size={17} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{place.name}</div>
                  <div style={{ fontSize: '12px', color: '#6B5B7D', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{place.address}</div>
                </div>
                <ChevronRight size={16} color="#8A7A9E" />
              </div>
            ))}
          </div>
        )}
        <div style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '12px' }}>
          SAVED PLACES
        </div>
        {SAVED_LOCATIONS.map((loc) => (
          <div
            key={loc.id}
            onClick={() => {
              GLOBAL_DESTINATION_LOCATION = `${loc.name} (${loc.address.split(',')[0]})`;
              if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
                GLOBAL_DESTINATION_COORDS = [loc.lat, loc.lng];
              }
              GLOBAL_BARGAIN_FARE = null;
              GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
              onNavigate('s10_choose_ride');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '12px 0', borderBottom: '1px solid #F0EAF8', cursor: 'pointer' }}
          >
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
              {loc.type === 'home' ? <Home size={18} /> : loc.type === 'work' ? <Briefcase size={18} /> : <Heart size={18} />}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{loc.name}</div>
              <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{loc.address}</div>
            </div>
            <ChevronRight size={16} color="#8A7A9E" />
          </div>
        ))}

        <div style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', margin: '20px 0 12px' }}>
          POPULAR DESTINATIONS
        </div>
        {POPULAR_DESTINATIONS.map((pop) => (
          <div
            key={pop.id}
            onClick={() => {
              GLOBAL_DESTINATION_LOCATION = pop.title;
              if (Number.isFinite(pop.lat) && Number.isFinite(pop.lng)) {
                GLOBAL_DESTINATION_COORDS = [pop.lat, pop.lng];
              }
              GLOBAL_BARGAIN_FARE = null;
              GLOBAL_ROUTE_META = { distanceKm: null, durationMin: null, summary: '', provider: '' };
              onNavigate('s10_choose_ride');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '12px 0', borderBottom: '1px solid #F0EAF8', cursor: 'pointer' }}
          >
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#FFF9E6', border: '1px solid #FFE680', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#D4A000' }}>
              <MapPin size={18} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{pop.title}</div>
              <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{pop.distance} • {pop.duration}</div>
            </div>
            <ChevronRight size={16} color="#8A7A9E" />
          </div>
        ))}
      </div>

      <VoiceSearchModal
        isOpen={isVoiceOpen}
        onClose={() => setIsVoiceOpen(false)}
        onSelectDestination={(selected) => {
          setDest(selected);
          setIsVoiceOpen(false);
          resolveAndSelectDestination(selected);
        }}
      />
    </div>
  );
}

// Screen 10 — Choose a Ride
export function Screen10ChooseRide({ onNavigate, selectedVehicle, setSelectedVehicle }) {
  const [settings] = useAppSettings();
  const currentSelected = selectedVehicle || 'sedan';
  const [routeMetrics, setRouteMetrics] = useState(() => getCurrentRouteMetrics());

  useEffect(() => {
    let cancelled = false;
    const oCoords = GLOBAL_PICKUP_COORDS || [10.3644, 77.9702];
    const dCoords = GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480];
    RideXAPI.getFareEstimates({ originCoords: oCoords, destCoords: dCoords })
      .then((res) => {
        if (cancelled || !res) return;
        const meta = {
          distanceKm: res.distanceKm,
          durationMin: res.durationMin,
          summary: res.route?.summary || 'Fastest Route',
          provider: res.route?.provider || 'api',
        };
        setRouteEstimateMeta(meta);
        setRouteMetrics(getCurrentRouteMetrics());
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, []);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <div style={{ height: '215px', position: 'relative', flexShrink: 0 }}>
        <MapCanvas
          tripState="idle"
          showRoute={true}
          interactive={false}
          safeTop={true}
          pickup={{ name: GLOBAL_PICKUP_LOCATION || 'Pickup', lat: GLOBAL_PICKUP_COORDS[0], lng: GLOBAL_PICKUP_COORDS[1] }}
          destination={{ name: GLOBAL_DESTINATION_LOCATION || 'Destination', lat: (GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480])[0], lng: (GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480])[1] }}
          onRouteMeta={(meta) => {
            setRouteEstimateMeta(meta);
            setRouteMetrics(getCurrentRouteMetrics());
          }}
        />
        <button
          onClick={() => onNavigate('s09_destination_search')}
          aria-label="Back to destination search"
          style={{ position: 'absolute', top: 'calc(12px + env(safe-area-inset-top, 0px))', left: '16px', zIndex: 460, width: '48px', height: '48px', borderRadius: '14px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(84,39,168,0.35)', border: 'none', cursor: 'pointer' }}
        >
          <ArrowLeft size={20} />
        </button>
      </div>

      {/* Vehicle Options Sheet (White 30% Canvas) */}
      <div style={{ flex: 1, backgroundColor: '#FFFFFF', borderTopLeftRadius: '24px', borderTopRightRadius: '24px', marginTop: '-16px', padding: '16px 16px 20px', display: 'flex', flexDirection: 'column', zIndex: 10, borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)' }}>
        <div style={{ width: '36px', height: '4px', backgroundColor: '#D8CDF3', borderRadius: '4px', margin: '0 auto 14px' }} />
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#24153F', marginBottom: '12px' }}>{tr('Recommended Rides', settings.language)}</h2>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {VEHICLE_CATEGORIES.map((v) => {
            const isSelected = currentSelected === v.id;
            return (
              <div
                key={v.id}
                onClick={() => setSelectedVehicle(v.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  backgroundColor: isSelected ? '#F4EEFF' : '#F8F6FD',
                  borderRadius: '16px',
                  padding: '12px 14px',
                  border: isSelected ? '2px solid #5427A8' : '1px solid #E5DFF0',
                  boxShadow: isSelected ? '0 4px 14px rgba(84,39,168,0.15)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 200ms ease',
                }}
              >
                <div
                  style={{
                    width: '76px',
                    height: '52px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    position: 'relative',
                  }}
                >
                  <img
                    src={v.imageUrl}
                    alt={v.name}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      mixBlendMode: 'multiply',
                      filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.08))',
                    }}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                    <span style={{ fontSize: '15.5px', fontWeight: 800, color: '#24153F' }}>
                      {v.shortName || v.name.replace('FG DRIVO ', '')}
                    </span>
                    <span style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 600 }}>
                      • {v.etaMinutes} min away
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#5427A8', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {v.tagline}
                  </div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D', marginTop: '2px', whiteSpace: 'nowrap' }}>
                    Seats {v.capacity} • {v.luggage} Bags
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '6px' }}>
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#24153F' }}>
                    ₹{calculateVehicleFare(v, routeMetrics.distanceKm, routeMetrics.durationMin).total}
                  </div>
                  <span style={{ fontSize: '10px', color: '#6B5B7D', whiteSpace: 'nowrap' }}>{routeMetrics.distanceKm} km · {routeMetrics.durationMin}m</span>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ paddingTop: '14px', borderTop: '1px solid #E5DFF0' }}>
          <button
            onClick={() => onNavigate('s11_route_preview')}
            style={{ width: '100%', height: '52px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)' }}
          >
            {tr('Continue with', settings.language)} {VEHICLE_CATEGORIES.find(c => c.id === currentSelected)?.name || 'Sedan'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Screen 11 — Route Preview with Interactive Sliding Bargaining System
export function Screen11RoutePreview({ onNavigate, selectedVehicle = 'sedan' }) {
  const vehicle = VEHICLE_CATEGORIES.find(v => v.id === selectedVehicle) || VEHICLE_CATEGORIES[1];
  const [routeMetrics, setRouteMetrics] = useState(() => getCurrentRouteMetrics());
  const fareCalc = calculateVehicleFare(vehicle, routeMetrics.distanceKm, routeMetrics.durationMin);
  const recommendedFare = fareCalc.total;
  const minFare = Math.max(vehicle.baseFare, Math.round(recommendedFare * 0.65));
  const maxFare = Math.round(recommendedFare * 1.7);
  const [fare, setFare] = useState(() => GLOBAL_BARGAIN_FARE || recommendedFare);
  const [mode, setMode] = useState('bargain'); // 'bargain' | 'fixed'

  useEffect(() => {
    if (mode === 'fixed' || !GLOBAL_BARGAIN_FARE) {
      setFare(recommendedFare);
      GLOBAL_BARGAIN_FARE = recommendedFare;
    }
  }, [recommendedFare, mode]);

  const handleFareChange = (newFare) => {
    const clamped = Math.max(minFare, Math.min(maxFare, Math.round(newFare)));
    setFare(clamped);
    GLOBAL_BARGAIN_FARE = clamped;
  };

  // Match likelihood based on current offered fare
  const getLikelihood = () => {
    const ratio = fare / recommendedFare;
    if (ratio < 0.85) {
      return {
        percent: 45,
        label: 'Low Match Chance (45%)',
        desc: 'Drivers may submit counter-offers',
        color: '#EAB308',
        bg: '#FEFCE8',
        border: '#FDE047',
      };
    }
    if (ratio <= 1.15) {
      return {
        percent: 85,
        label: 'Optimal Offer (85% Match)',
        desc: 'High driver acceptance • 2–3 min ETA',
        color: '#16A34A',
        bg: '#F0FDF4',
        border: '#BBF7D0',
      };
    }
    return {
      percent: 99,
      label: 'Priority Match (99%)',
      desc: 'Immediate pickup guaranteed by nearest driver',
      color: '#5427A8',
      bg: '#F6F1FF',
      border: '#D8CDF3',
    };
  };

  const likelihood = getLikelihood();
  const sliderPercentage = ((fare - minFare) / (maxFare - minFare)) * 100;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      {/* Top Floating Route Bar (Purple 25% + Yellow 25%) */}
      <div style={{ position: 'absolute', top: 'calc(12px + env(safe-area-inset-top, 0px))', left: '14px', right: '14px', zIndex: 460, backgroundColor: '#5427A8', borderRadius: '16px', padding: '11px 14px', border: '1.5px solid rgba(245, 196, 0, 0.35)', boxShadow: '0 8px 24px rgba(84, 39, 168, 0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button onClick={() => onNavigate('s10_choose_ride')} style={{ color: '#FFFFFF' }}>
            <ArrowLeft size={18} />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#F5C400', fontWeight: 700 }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
              {(GLOBAL_PICKUP_LOCATION || 'Dindigul Junction').split(',')[0]} → {(GLOBAL_DESTINATION_LOCATION || 'Palani Road').split(',')[0]}
            </div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#FFFFFF', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
              {GLOBAL_DESTINATION_LOCATION || 'Palani Road, Dindigul'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', backgroundColor: 'rgba(255,255,255,0.12)', padding: '4px 8px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.2)' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#22C55E' }} />
            <span style={{ fontSize: '10px', color: '#FFFFFF', fontWeight: 700 }}>{vehicle.name}</span>
          </div>
        </div>
      </div>

      {/* Map Viewport */}
      <div style={{ flex: 1, minHeight: '220px' }}>
        <MapCanvas
          tripState="idle"
          showRoute={true}
          safeTop={true}
          pickup={{ name: GLOBAL_PICKUP_LOCATION || 'Pickup', lat: GLOBAL_PICKUP_COORDS[0], lng: GLOBAL_PICKUP_COORDS[1] }}
          destination={{ name: GLOBAL_DESTINATION_LOCATION || 'Destination', lat: (GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480])[0], lng: (GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480])[1] }}
          onRouteMeta={(meta) => {
            setRouteEstimateMeta(meta);
            setRouteMetrics(getCurrentRouteMetrics());
          }}
        />
      </div>

      {/* Sliding Bargaining Bottom Sheet (White 30% Canvas) */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderTopLeftRadius: '26px',
          borderTopRightRadius: '26px',
          padding: '16px 20px 20px',
          borderTop: '1.5px solid #E5DFF0',
          boxShadow: '0 -8px 24px rgba(36,21,63,0.12)',
          zIndex: 20,
        }}
      >
        {/* Pull handle bar */}
        <div style={{ width: '40px', height: '4px', backgroundColor: '#D8CDF3', borderRadius: '4px', margin: '0 auto 12px' }} />

        {/* Route Quick Summary & Mode Switch */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 900, color: '#24153F' }}>{routeMetrics.distanceKm} km • {routeMetrics.durationMin} min</div>
            <div style={{ fontSize: '11px', color: '#16A34A', fontWeight: 700 }}>{routeMetrics.summary || 'Fastest route'}</div>
          </div>

          {/* Mode Pill Toggle */}
          <div style={{ display: 'flex', backgroundColor: '#F6F1FF', borderRadius: '20px', padding: '3px', border: '1px solid #E5DFF0' }}>
            <button
              onClick={() => setMode('bargain')}
              style={{
                padding: '4px 10px',
                borderRadius: '16px',
                fontSize: '11px',
                fontWeight: 800,
                backgroundColor: mode === 'bargain' ? '#5427A8' : 'transparent',
                color: mode === 'bargain' ? '#F5C400' : '#6B5B7D',
                transition: 'all 0.2s',
              }}
            >
              💛 Bargain
            </button>
            <button
              onClick={() => setMode('fixed')}
              style={{
                padding: '4px 10px',
                borderRadius: '16px',
                fontSize: '11px',
                fontWeight: 800,
                backgroundColor: mode === 'fixed' ? '#5427A8' : 'transparent',
                color: mode === 'fixed' ? '#F5C400' : '#6B5B7D',
                transition: 'all 0.2s',
              }}
            >
              ⚡ Fixed
            </button>
          </div>
        </div>

        {mode === 'bargain' ? (
          <div>
            {/* Live Bargained Price Stepper & Display */}
            <div
              style={{
                backgroundColor: '#F8F6FD',
                borderRadius: '18px',
                padding: '12px 16px',
                border: '1.5px solid #E5DFF0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <button
                onClick={() => handleFareChange(fare - 10)}
                disabled={fare <= minFare}
                aria-label="Decrease offered fare"
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  backgroundColor: fare <= minFare ? '#EDE8F5' : '#5427A8',
                  color: fare <= minFare ? '#A396BC' : '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: '18px',
                  boxShadow: fare <= minFare ? 'none' : '0 2px 8px rgba(84,39,168,0.25)',
                  cursor: fare <= minFare ? 'not-allowed' : 'pointer',
                  border: 'none',
                }}
              >
                <Minus size={18} strokeWidth={3} />
              </button>

              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '10px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px' }}>
                  {tr('YOUR OFFERED FARE')}
                </div>
                <div style={{ fontSize: '34px', fontWeight: 900, color: '#24153F', lineHeight: 1.1 }}>
                  ₹{fare}
                </div>
                <div style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 600 }}>
                  {tr('Recommended')}: ₹{recommendedFare}
                </div>
              </div>

              <button
                onClick={() => handleFareChange(fare + 10)}
                disabled={fare >= maxFare}
                aria-label="Increase offered fare"
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  backgroundColor: fare >= maxFare ? '#EDE8F5' : '#F5C400',
                  color: '#24153F',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: '18px',
                  boxShadow: fare >= maxFare ? 'none' : '0 2px 8px rgba(245,196,0,0.35)',
                  cursor: fare >= maxFare ? 'not-allowed' : 'pointer',
                  border: 'none',
                }}
              >
                <Plus size={18} strokeWidth={3} />
              </button>
            </div>

            {/* Interactive Bargain Slider */}
            <div style={{ marginBottom: '12px', padding: '0 4px' }}>
              <input
                type="range"
                className="bargain-slider"
                min={minFare}
                max={maxFare}
                step="5"
                value={fare}
                onChange={(e) => handleFareChange(Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, #5427A8 0%, #F5C400 ${sliderPercentage}%, #E5DFF0 ${sliderPercentage}%, #E5DFF0 100%)`,
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#8A7A9E', fontWeight: 700, marginTop: '6px' }}>
                <span>₹{minFare} (Saver)</span>
                <span style={{ color: '#5427A8' }}>₹{recommendedFare} (Rec)</span>
                <span>₹{maxFare} (VIP)</span>
              </div>
            </div>

            {/* Acceptance Likelihood Meter */}
            <div
              style={{
                backgroundColor: likelihood.bg,
                border: `1px solid ${likelihood.border}`,
                borderRadius: '12px',
                padding: '8px 12px',
                marginBottom: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: likelihood.color }}>
                  {likelihood.label}
                </span>
                <span style={{ fontSize: '11px', fontWeight: 700, color: likelihood.color }}>
                  {likelihood.percent}%
                </span>
              </div>
              <div style={{ height: '5px', backgroundColor: 'rgba(0,0,0,0.06)', borderRadius: '4px', overflow: 'hidden', marginBottom: '4px' }}>
                <div style={{ width: `${likelihood.percent}%`, height: '100%', backgroundColor: likelihood.color, borderRadius: '4px', transition: 'width 0.3s ease' }} />
              </div>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{likelihood.desc}</div>
            </div>

            {/* Quick Offer Preset Chips */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '14px' }}>
              {[
                { label: '-₹20', val: Math.max(minFare, recommendedFare - 20) },
                { label: `₹${recommendedFare} (Rec)`, val: recommendedFare },
                { label: '+₹20', val: Math.min(maxFare, recommendedFare + 20) },
                { label: '+₹40', val: Math.min(maxFare, recommendedFare + 40) },
              ].map((chip) => (
                <button
                  key={chip.label}
                  onClick={() => handleFareChange(chip.val)}
                  style={{
                    height: '32px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: fare === chip.val ? '#F5C400' : '#F8F6FD',
                    color: fare === chip.val ? '#24153F' : '#5427A8',
                    border: fare === chip.val ? '1.5px solid #F5C400' : '1px solid #E5DFF0',
                    transition: 'all 0.15s',
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>


            {/* Primary Action Button */}
            <button
              onClick={() => onNavigate('s12_booking_confirm')}
              style={{
                width: '100%',
                height: '52px',
                backgroundColor: '#F5C400',
                color: '#24153F',
                fontWeight: 900,
                fontSize: '16px',
                borderRadius: '14px',
                boxShadow: '0 4px 16px rgba(245, 196, 0, 0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <span>Confirm Booking • ₹{fare}</span>
              <ChevronRight size={18} strokeWidth={3} />
            </button>
          </div>
        ) : (
          <div>
            <div style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '16px', border: '1px solid #E5DFF0', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 600 }}>{vehicle.name.toUpperCase()} FIXED FARE</div>
                  <div style={{ fontSize: '26px', fontWeight: 900, color: '#5427A8' }}>₹{recommendedFare}</div>
                  <div style={{ fontSize: '11px', color: '#16A34A', fontWeight: 700 }}>Fixed meter rate • No surge pricing</div>
                </div>
                <div style={{ backgroundColor: '#F6F1FF', padding: '8px 12px', borderRadius: '10px', border: '1px solid #E5DFF0', textAlign: 'right' }}>
                  <div style={{ fontSize: '11px', color: '#6B5B7D' }}>EST. ARRIVAL</div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{vehicle.etaMinutes} min</div>
                </div>
              </div>
            </div>

            <button
              onClick={() => onNavigate('s12_booking_confirm')}
              style={{
                width: '100%',
                height: '52px',
                backgroundColor: '#F5C400',
                color: '#24153F',
                fontWeight: 800,
                fontSize: '15px',
                borderRadius: '14px',
                boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <span>Confirm Booking • ₹{recommendedFare}</span>
              <ChevronRight size={18} strokeWidth={3} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Backwards compatibility aliases
export const Screen10RoutePreview = Screen11RoutePreview;
export const Screen11ChooseRide = Screen10ChooseRide;

// -------------------------------------------------------------
// PHASE G — BOOKING CONFIRMATION & MATCHING
// -------------------------------------------------------------

// Screen 12 — Booking Confirmation
export function Screen12BookingConfirm({ onNavigate, selectedVehicle = 'sedan' }) {
  const vehicle = VEHICLE_CATEGORIES.find(v => v.id === selectedVehicle) || VEHICLE_CATEGORIES[1];
  const routeMetrics = getCurrentRouteMetrics();
  const fare = calculateVehicleFare(vehicle, routeMetrics.distanceKm, routeMetrics.durationMin, GLOBAL_BARGAIN_FARE).total;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <div style={{ height: '220px', position: 'relative' }}>
        <MapCanvas
          tripState="idle"
          showRoute={true}
          interactive={false}
          safeTop={true}
          pickupCoords={GLOBAL_PICKUP_COORDS}
          destinationCoords={GLOBAL_DESTINATION_COORDS || undefined}
          pickupName={GLOBAL_PICKUP_LOCATION || 'Pickup'}
          destName={GLOBAL_DESTINATION_LOCATION || 'Destination'}
        />
        <button
          onClick={() => onNavigate('s11_route_preview')}
          aria-label="Back to route preview"
          style={{ position: 'absolute', top: 'calc(12px + env(safe-area-inset-top, 0px))', left: '16px', zIndex: 460, width: '38px', height: '38px', borderRadius: '11px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(84,39,168,0.35)' }}
        >
          <ArrowLeft size={18} />
        </button>
      </div>

      {/* Bottom Sheet Details (White 30% Canvas) */}
      <div style={{ flex: 1, backgroundColor: '#FFFFFF', borderTopLeftRadius: '24px', borderTopRightRadius: '24px', marginTop: '-16px', padding: '18px 20px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', zIndex: 470, borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <span style={{ fontSize: '18px', fontWeight: 800, color: '#24153F' }}>Confirm Your Booking</span>
            <button onClick={() => onNavigate('s10_choose_ride')} style={{ fontSize: '12px', color: '#5427A8', fontWeight: 700 }}>
              Edit Ride
            </button>
          </div>

          {/* Vehicle & Bargain Banner */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F4EEFF', borderRadius: '14px', padding: '10px 14px', marginBottom: '12px', border: '1.5px solid #D8CDF3' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '56px', height: '42px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <img src={vehicle.imageUrl} alt={vehicle.name} style={{ width: '100%', height: '100%', objectFit: 'contain', mixBlendMode: 'multiply' }} />
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{vehicle.name}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{vehicle.tagline} • {vehicle.etaMinutes} min away</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '18px', fontWeight: 900, color: '#5427A8' }}>₹{fare}</div>
              <div style={{ fontSize: '10px', color: '#16A34A', fontWeight: 700 }}>Fare Agreed</div>
            </div>
          </div>

          {/* Route Points */}
          <div style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '14px', marginBottom: '14px', border: '1px solid #E5DFF0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#24153F' }}>{GLOBAL_PICKUP_LOCATION || 'Dindigul Junction'}</div>
            </div>
            <div style={{ width: '2px', height: '14px', backgroundColor: '#D8CDF3', marginLeft: '3px', margin: '-4px 0 -4px 3px' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '8px', height: '8px', backgroundColor: '#5427A8' }} />
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#24153F' }}>{GLOBAL_DESTINATION_LOCATION || 'Palani Road, Dindigul'}</div>
            </div>
          </div>

          {/* Trip Protection & Transparency Guarantee */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '12px 14px', border: '1px solid #E5DFF0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', backgroundColor: '#ECE5F8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                <ShieldCheck size={18} />
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#24153F' }}>Zero Hidden Charges</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Payment method selected in final step</div>
              </div>
            </div>
            <span style={{ fontSize: '11px', color: '#16A34A', fontWeight: 700, backgroundColor: '#DCFCE7', padding: '3px 8px', borderRadius: '6px' }}>Guaranteed</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '16px' }}>
          <button
            onClick={() => onNavigate('s13_fare_estimate')}
            style={{
              width: '100%',
              height: '52px',
              backgroundColor: '#F5C400',
              color: '#24153F',
              fontWeight: 800,
              fontSize: '15px',
              borderRadius: '14px',
              boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <span>Proceed to Fare & Payment • ₹{fare}</span>
            <ChevronRight size={18} strokeWidth={3} />
          </button>
        </div>
      </div>
    </div>
  );
}

// Screen 13 — Itemized Fare Breakdown & Estimate
export function Screen13FareEstimate({ onNavigate, selectedVehicle = 'sedan' }) {
  const vehicle = VEHICLE_CATEGORIES.find(v => v.id === selectedVehicle) || VEHICLE_CATEGORIES[1];
  const routeMetrics = getCurrentRouteMetrics();
  const breakdown = calculateVehicleFare(vehicle, routeMetrics.distanceKm, routeMetrics.durationMin, GLOBAL_BARGAIN_FARE);
  const distanceKm = breakdown.distanceKm;
  const timeMin = breakdown.durationMin;
  const base = breakdown.baseFare;
  const distFare = breakdown.distanceFare;
  const timeFare = breakdown.timeFare;
  const platformFee = breakdown.platformFee;
  const taxes = breakdown.taxes;
  const discount = breakdown.discount;
  const negotiatedAdjustment = breakdown.negotiatedAdjustment;
  const total = breakdown.total;
  const payment = WALLET_DATA.paymentMethods.find(m => m.id === GLOBAL_SELECTED_PAYMENT) || WALLET_DATA.paymentMethods[0];
  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const bookingLockRef = useRef(false);
  const idempotencyKeyRef = useRef(`bk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  const handleConfirmBooking = async () => {
    if (bookingLockRef.current || isBooking) return;
    bookingLockRef.current = true;
    setIsBooking(true);
    setBookingError('');
    sounds.playTick();
    try {
      const destCoords = GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480];
      const pickupCoords = GLOBAL_PICKUP_COORDS || [10.3644, 77.9702];
      const res = await RideXAPI.bookRide({
        category: selectedVehicle,
        pickup: GLOBAL_PICKUP_LOCATION || 'Current Location',
        destination: GLOBAL_DESTINATION_LOCATION || 'Destination Point',
        pickupCoords: { lat: pickupCoords[0], lng: pickupCoords[1] },
        destinationCoords: { lat: destCoords[0], lng: destCoords[1] },
        distanceKm,
        durationMin: timeMin,
        fare: total,
        paymentMethod: payment.title,
        idempotencyKey: idempotencyKeyRef.current,
      });
      if (!res || !res.ride || !res.ride.id) {
        throw new Error(res?.error || 'Booking confirmation was not received from dispatch.');
      }
      restoreCustomerActiveRide(res.ride);
      GLOBAL_BARGAIN_FARE = res.ride.fare || total;
      socketService.subscribeToRide(res.ride.id);
      idempotencyKeyRef.current = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      onNavigate('s14_finding_driver');
    } catch (err) {
      setBookingError(err?.message || 'Unable to confirm booking right now. Please check your connection and retry.');
    } finally {
      bookingLockRef.current = false;
      setIsBooking(false);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button onClick={() => onNavigate('s12_booking_confirm')} aria-label="Back to booking confirmation" style={{ color: '#FFFFFF', minWidth: '48px', minHeight: '48px', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '18px', fontWeight: 800 }}>{tr('Fare & Payment')}</span>
      </div>

      <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
        <div style={{ backgroundColor: '#F8F6FD', borderRadius: '18px', padding: '18px', border: '1.5px solid #E5DFF0', marginBottom: '14px', boxShadow: '0 4px 14px rgba(84,39,168,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <span style={{ fontSize: '16px', fontWeight: 800, color: '#24153F' }}>{vehicle.name}</span>
            <span style={{ fontSize: '13px', color: '#5427A8', fontWeight: 700 }}>{distanceKm} km • {timeMin} mins</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#6B5B7D' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Base Fare</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{base}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Distance Fare ({distanceKm} km × ₹{vehicle.perKm}/km)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{distFare}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Time Fare ({timeMin} min × ₹{vehicle.perMin}/min)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{timeFare}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Platform Fee</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{platformFee}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Taxes & Municipal Access Fees (5%)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{taxes}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A', fontWeight: 700 }}>
              <span>FG DRIVO Promo Discount (FGDRIVOFIRST)</span>
              <span>-₹{discount}</span>
            </div>
            {negotiatedAdjustment !== 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5427A8', fontWeight: 700 }}>
                <span>Fare Negotiation Adjustment</span>
                <span>{negotiatedAdjustment > 0 ? `+₹${negotiatedAdjustment}` : `-₹${Math.abs(negotiatedAdjustment)}`}</span>
              </div>
            )}

            <div style={{ height: '1px', backgroundColor: '#E5DFF0', margin: '6px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '16px', fontWeight: 800, color: '#24153F' }}>
              <span>Total Fare</span>
              <span style={{ color: '#5427A8', fontSize: '22px', fontWeight: 900 }}>₹{total}</span>
            </div>
          </div>
        </div>

        <div style={{ backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '12px', padding: '12px 14px', fontSize: '12px', color: '#6B5B7D', lineHeight: 1.5, marginBottom: '16px' }}>
          Final fare is transparent and regulated. No surge price multipliers during peak hours in Dindigul.
        </div>

        {/* Payment in Last Section */}
        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #D8CDF3', padding: '14px', boxShadow: '0 4px 16px rgba(84,39,168,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CreditCard size={15} color="#5427A8" />
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Payment Method (Final Step)
              </span>
            </div>
            <button
              onClick={() => {
                GLOBAL_PAYMENT_RETURN_SCREEN = 's13_fare_estimate';
                onNavigate('s26_payment_methods');
              }}
              style={{ minHeight: '48px', fontSize: '12px', color: '#5427A8', fontWeight: 800, background: '#F4EEFF', border: '1px solid #D8CDF3', padding: '0 14px', borderRadius: '10px', cursor: 'pointer' }}
            >
              {tr('Change')}
            </button>
          </div>

          <div
            onClick={() => {
              GLOBAL_PAYMENT_RETURN_SCREEN = 's13_fare_estimate';
              onNavigate('s26_payment_methods');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#F8F6FD',
              borderRadius: '12px',
              padding: '12px 14px',
              border: '1.5px solid #5427A8',
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(84, 39, 168, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#ECE5F8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                {payment.type === 'UPI' ? <Smartphone size={19} /> : payment.type === 'CARD' ? <CreditCard size={19} /> : payment.type === 'WALLET' ? <WalletIcon size={19} /> : <Banknote size={19} />}
              </div>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>{payment.title}</span>
                  <span style={{ fontSize: '9px', fontWeight: 800, backgroundColor: '#F5C400', color: '#24153F', padding: '1px 6px', borderRadius: '4px' }}>
                    ACTIVE
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{payment.detail}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#5427A8', fontWeight: 700, fontSize: '12px' }}>
              <span>Switch</span>
              <ChevronRight size={16} />
            </div>
          </div>
        </div>
      </div>

      <div style={{ padding: '16px 20px', borderTop: '1.5px solid #E5DFF0' }}>
        {bookingError && (
          <div role="alert" style={{ marginBottom: '10px', padding: '10px 12px', borderRadius: '12px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', fontSize: '12.5px', fontWeight: 700 }}>
            {bookingError}
          </div>
        )}
        <button
          type="button"
          disabled={isBooking}
          onClick={handleConfirmBooking}
          style={{
            width: '100%',
            height: '52px',
            backgroundColor: isBooking ? '#E2E8F0' : '#F5C400',
            color: '#24153F',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '14px',
            boxShadow: isBooking ? 'none' : '0 4px 16px rgba(245, 196, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: isBooking ? 'wait' : 'pointer',
          }}
        >
          <span>{isBooking ? 'Confirming Booking with Dispatch...' : `Book Ride • ₹${total}`}</span>
          {!isBooking && <ChevronRight size={18} strokeWidth={3} />}
        </button>
      </div>
    </div>
  );
}

// Backwards compatibility aliases
export const Screen12FareEstimate = Screen13FareEstimate;
export const Screen13BookingConfirm = Screen12BookingConfirm;

// Screen 14 — Finding Driver (Real-time Live Sockets, No Fake Timers, Unreachable State)
export function Screen14FindingDriver({ onNavigate, selectedVehicle }) {
  const vehicle = VEHICLE_CATEGORIES.find(v => v.id === selectedVehicle) || VEHICLE_CATEGORIES[1];
  const routeMetrics = getCurrentRouteMetrics();
  const [bids, setBids] = useState([]);
  const [isUnreachable, setIsUnreachable] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retrySubmitting, setRetrySubmitting] = useState(false);
  const [retryError, setRetryError] = useState('');
  const offeredFare = GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_BARGAIN_FARE || calculateVehicleFare(vehicle, routeMetrics.distanceKm, routeMetrics.durationMin).total;

  useEffect(() => {
    let active = true;
    let searchTimer = null;

    const myRide = getActiveRideSnapshot();
    const myRideId = myRide?.id;
    if (myRideId) {
      socketService.subscribeToRide(myRideId);
    }

    const handleStatus = (st, payload = {}) => {
      if (!active || !st) return;
      if (payload?.ride) {
        persistCustomerRideSnapshot(payload.ride);
      }
      const norm = String(st).toLowerCase();
      if (norm === 'cancelled') {
        if (payload?.cancelledBy === 'driver') {
          setDriverCancelledNotice(payload?.message);
        }
        clearCustomerActiveRide();
        onNavigate('s07_home');
        return;
      }
      if (norm === 'driver_assigned' || norm === 'accepted') {
        setIsUnreachable(false);
        if (searchTimer) clearTimeout(searchTimer);
        if (payload?.ride?.driver) setGlobalActiveDriver(payload.ride.driver);
        onNavigate('s15_driver_assigned');
      } else if (norm === 'driver_arriving') {
        setIsUnreachable(false);
        if (searchTimer) clearTimeout(searchTimer);
        if (payload?.ride?.driver) setGlobalActiveDriver(payload.ride.driver);
        onNavigate('s16_driver_arriving');
      } else if (norm === 'driver_arrived') {
        sounds.playDriverArrived();
        onNavigate('s17_driver_arrived');
      } else if (norm === 'trip_started' || norm === 'trip_in_progress' || norm === 'in_progress') {
        onNavigate('s19_trip_in_progress');
      } else if (norm === 'completed') {
        sounds.playTripCompleted();
        const paid = payload?.paymentStatus === 'Paid' || payload?.ride?.paymentStatus === 'Paid';
        onNavigate(paid ? 's23_receipt' : 's20_trip_completed');
      }
    };

    // Check live if any driver matching selected vehicle category is online right now
    RideXAPI.getOnlineDriversCount(selectedVehicle || 'sedan')
      .then((res) => {
        if (!active) return;
        if (res && res.count === 0) {
          // If no matching driver is online, show radar for 3 seconds, then show unreachable
          searchTimer = setTimeout(() => {
            if (active) setIsUnreachable(true);
          }, 3000);
        } else {
          // If matching drivers are online, give 18 seconds for any driver to review & accept
          searchTimer = setTimeout(() => {
            if (active) setIsUnreachable(true);
          }, 18000);
        }
      })
      .catch(() => {
        if (!active) return;
        searchTimer = setTimeout(() => {
          if (active) setIsUnreachable(true);
        }, 5000);
      });

    // Listen for backend notifying that no drivers are available
    const unsubNoDrivers = socketService.on('ride:no_drivers_available', (data) => {
      if (data && data.rideId && myRideId && data.rideId !== myRideId) return;
      console.log('[Screen14] No drivers available event received');
      setIsUnreachable(true);
    });

    // Listen for real driver bid emitted when driver taps Accept in Driver App
    const unsubBid = socketService.on('ride:driver_bid', (data) => {
      // STRICT FILTER: If data has a rideId, it MUST match this customer's active rideId
      if (!myRideId || (data && data.rideId && data.rideId !== myRideId)) {
        console.log('[Screen14] Ignored driver bid for different ride:', data?.rideId, 'myRideId:', myRideId);
        return;
      }
      console.log('[Screen14] Real driver bid received for this ride:', data);
      if (data) {
        setIsUnreachable(false);
        if (searchTimer) clearTimeout(searchTimer);
        setBids((prev) => {
          if (prev.some((b) => (b.driverId && b.driverId === data.driverId) || b.id === data.driverId)) return prev;
          return [
            ...prev,
            {
              id: data.driverId || 'bid-real',
              driverId: data.driverId,
              driverName: data.driverName || 'Driver Partner',
              rating: Number(data.rating) || 4.8,
              vehicle: data.vehicle || 'SUV (KA 01 AB 1234)',
              eta: data.eta || '2 min away',
              fare: data.fare || offeredFare,
              type: data.type || 'accepted',
              driver: data.driver,
            },
          ];
        });
      }
    });

    const unsubSocket = socketService.on('ride:status_changed', (data) => {
      if (!myRideId || (data && data.rideId && data.rideId !== myRideId)) return;
      if (data && data.status) handleStatus(data.status, data);
    });

    const unsubDriverCancel = socketService.on('ride:driver_cancelled', (data) => {
      if (myRideId && data?.rideId && data.rideId !== myRideId) return;
      setDriverCancelledNotice(data?.message);
      clearCustomerActiveRide();
      onNavigate('s07_home');
    });

    const unsubUpdated = socketService.on('ride:updated', (ride) => {
      if (!myRideId || (ride && ride.id && ride.id !== myRideId)) return;
      if (ride?.status === 'cancelled') {
        if (ride?.cancelledBy === 'driver') setDriverCancelledNotice(ride?.message);
        clearCustomerActiveRide();
        onNavigate('s07_home');
        return;
      }
      if (ride) {
        persistCustomerRideSnapshot(ride);
      }
    });

    // Also poll active ride status every 2.5s as fallback in case WebSocket reconnects during booking
    const pollRideInterval = myRideId
      ? setInterval(() => {
        if (!active) return;
        RideXAPI.getActiveRide(myRideId)
          .then((res) => {
            if (!active) return;
            const r = res && res.ride;
            if (r && r.driver && (r.status === 'driver_assigned' || r.status === 'driver_arriving' || r.status === 'driver_arrived')) {
              setIsUnreachable(false);
              if (searchTimer) clearTimeout(searchTimer);
              persistCustomerRideSnapshot(r);
              setBids((prev) => {
                const d = r.driver;
                const dId = d.id || 'bid-real';
                if (prev.some((b) => (b.driverId && b.driverId === dId) || b.id === dId)) return prev;
                return [
                  ...prev,
                  {
                    id: dId,
                    driverId: dId,
                    driverName: d.name || 'Driver Partner',
                    rating: Number(d.rating) || 4.8,
                    vehicle: `${d.vehicle?.model || 'Cab'} (${d.vehicle?.licensePlate || 'TN 57'})`,
                    eta: '2 min away',
                    fare: r.fare || offeredFare,
                    type: 'accepted',
                    driver: d,
                  },
                ];
              });
            }
          })
          .catch(() => { });
      }, 2500)
      : null;

    return () => {
      active = false;
      if (searchTimer) clearTimeout(searchTimer);
      if (pollRideInterval) clearInterval(pollRideInterval);
      unsubNoDrivers();
      unsubBid();
      unsubSocket();
      unsubDriverCancel();
      unsubUpdated();
    };
  }, [onNavigate, offeredFare, isRetrying, selectedVehicle]);

  const handleRetrySearch = async () => {
    if (retrySubmitting) return;
    setRetrySubmitting(true);
    setRetryError('');
    setIsUnreachable(false);
    setBids([]);
    sounds.playTick();
    try {
      const prevRideId = getActiveRideSnapshot()?.id;
      if (prevRideId) {
        await RideXAPI.cancelRide(prevRideId).catch(() => { });
        clearCustomerActiveRide();
      }
      const pickupCoords = GLOBAL_PICKUP_COORDS || [10.3644, 77.9702];
      const destCoords = GLOBAL_DESTINATION_COORDS || [10.3812, 77.9480];
      const payment = WALLET_DATA.paymentMethods.find(m => m.id === GLOBAL_SELECTED_PAYMENT) || WALLET_DATA.paymentMethods[0];
      const res = await RideXAPI.bookRide({
        category: selectedVehicle || 'sedan',
        pickup: GLOBAL_PICKUP_LOCATION || 'Current Location',
        destination: GLOBAL_DESTINATION_LOCATION || 'Destination Point',
        pickupCoords: { lat: pickupCoords[0], lng: pickupCoords[1] },
        destinationCoords: { lat: destCoords[0], lng: destCoords[1] },
        distanceKm: routeMetrics.distanceKm,
        durationMin: routeMetrics.durationMin,
        fare: offeredFare,
        paymentMethod: payment.title,
        idempotencyKey: `retry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      });
      if (!res || !res.ride) {
        throw new Error(res?.error || 'Unable to reach dispatch service.');
      }
      persistCustomerRideSnapshot(res.ride);
      socketService.subscribeToRide(res.ride.id);
      setIsRetrying((prev) => !prev);
    } catch (err) {
      setIsUnreachable(true);
      setRetryError(err?.message || 'Unable to retry dispatch right now.');
    } finally {
      setRetrySubmitting(false);
    }
  };

  const findingEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="finding"
          showRoute={true}
          safeTop={true}
          pickup={findingEndpoints.pickup}
          destination={findingEndpoints.destination}
        />
      </div>

      {/* Floating Offer Badge at Top of Map */}
      <div
        style={{
          position: 'absolute',
          top: 'calc(14px + env(safe-area-inset-top, 0px))',
          left: '16px',
          right: '16px',
          zIndex: 460,
          backgroundColor: '#5427A8',
          borderRadius: '16px',
          padding: '10px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          boxShadow: '0 4px 16px rgba(84,39,168,0.3)',
          border: isUnreachable && bids.length === 0 ? '1.5px solid #EF4444' : '1.5px solid #F5C400',
        }}
      >
        <div>
          <div style={{ fontSize: '10px', color: '#E8DFF5', fontWeight: 700 }}>BARGAINED OFFER</div>
          <div style={{ fontSize: '18px', fontWeight: 900, color: '#F5C400' }}>₹{offeredFare}</div>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11px',
            color: '#FFFFFF',
            backgroundColor: isUnreachable && bids.length === 0 ? 'rgba(239,68,68,0.25)' : 'rgba(255,255,255,0.15)',
            padding: '5px 12px',
            borderRadius: '10px',
            border: isUnreachable && bids.length === 0 ? '1px solid rgba(239,68,68,0.5)' : 'none',
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: isUnreachable && bids.length === 0 ? '#EF4444' : '#22C55E',
            }}
          />
          <span>{isUnreachable && bids.length === 0 ? "No drivers available" : "Broadcasting to drivers..."}</span>
        </div>
      </div>

      {/* Bottom Sheet Details & Incoming Driver Bids / Unreachable Status */}
      <div
        style={{
          position: 'absolute',
          bottom: '0',
          left: '0',
          right: '0',
          backgroundColor: '#FFFFFF',
          borderTopLeftRadius: '26px',
          borderTopRightRadius: '26px',
          padding: '20px 18px',
          borderTop: '1.5px solid #E5DFF0',
          boxShadow: '0 -8px 24px rgba(36, 21, 63, 0.12)',
          zIndex: 20,
          maxHeight: '410px',
          overflowY: 'auto',
        }}
      >
        {bids.length > 0 ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>
                Incoming Driver Bids ({bids.length})
              </span>
              <span style={{ fontSize: '11px', color: '#16A34A', fontWeight: 700 }}>
                Live Negotiation
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
              {bids.map((b) => (
                <div
                  key={b.id}
                  style={{
                    backgroundColor: '#F8F6FD',
                    borderRadius: '16px',
                    padding: '12px 14px',
                    border: b.type === 'accepted' ? '1.5px solid #16A34A' : '1.5px solid #5427A8',
                    boxShadow: '0 2px 8px rgba(36,21,63,0.06)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{b.driverName}</span>
                        <span style={{ fontSize: '11px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, padding: '1px 5px', borderRadius: '4px' }}>★ {b.rating}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{b.vehicle} • {b.eta}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '18px', fontWeight: 900, color: '#5427A8' }}>₹{b.fare}</div>
                      <div style={{ fontSize: '10px', fontWeight: 700, color: b.type === 'accepted' ? '#16A34A' : '#EAB308' }}>
                        {b.type === 'accepted' ? 'ACCEPTED OFFER' : 'COUNTER-OFFER'}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      const selDriver = b.driver || {
                        id: b.driverId || 'DRV-1234',
                        name: b.driverName || 'Driver Partner',
                        rating: b.rating || 4.8,
                        vehicle: {
                          model: (b.vehicle || 'SUV').split('(')[0].trim() || 'SUV',
                          licensePlate: (b.vehicle || '').includes('(') ? b.vehicle.split('(')[1].replace(')', '').trim() : 'KA 01 AB 1234',
                        },
                      };
                      setGlobalActiveDriver(selDriver);
                      if (GLOBAL_ACTIVE_RIDE) {
                        GLOBAL_ACTIVE_RIDE.driver = selDriver;
                        GLOBAL_ACTIVE_RIDE.status = 'driver_assigned';
                        persistCustomerRideSnapshot(GLOBAL_ACTIVE_RIDE);
                      }
                      onNavigate('s15_driver_assigned');
                    }}
                    style={{
                      width: '100%',
                      height: '38px',
                      backgroundColor: b.type === 'accepted' ? '#F5C400' : '#5427A8',
                      color: b.type === 'accepted' ? '#24153F' : '#FFFFFF',
                      fontWeight: 800,
                      fontSize: '13px',
                      borderRadius: '10px',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
                      cursor: 'pointer',
                    }}
                  >
                    Accept Driver • ₹{b.fare}
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => onNavigate('s11_route_preview')}
                style={{ flex: 1, height: '42px', backgroundColor: '#F6F1FF', color: '#5427A8', fontWeight: 700, fontSize: '13px', borderRadius: '12px', border: '1.5px solid #5427A8', cursor: 'pointer' }}
              >
                Re-bargain Fare
              </button>
              <button
                onClick={() => {
                  const rid = getActiveRideSnapshot()?.id || undefined;
                  RideXAPI.cancelRide(rid).catch(() => { });
                  clearCustomerActiveRide();
                  onNavigate('s07_home');
                }}
                style={{ flex: 1, height: '42px', backgroundColor: '#FFF0F0', color: '#EF4444', fontWeight: 700, fontSize: '13px', borderRadius: '12px', border: '1px solid #FFD0D0', cursor: 'pointer' }}
              >
                Cancel Ride
              </button>
            </div>
          </div>
        ) : isUnreachable ? (
          <div style={{ textAlign: 'center', padding: '6px 0' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                backgroundColor: '#FEF2F2',
                border: '2px solid #EF4444',
                margin: '0 auto 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(239,68,68,0.15)',
              }}
            >
              <AlertTriangle size={28} color="#EF4444" />
            </div>

            <h2 style={{ fontSize: '18px', fontWeight: 900, color: '#24153F', marginBottom: '6px' }}>
              Drivers couldn't be reached at this moment
            </h2>

            <p style={{ fontSize: '12.5px', color: '#6B5B7D', lineHeight: 1.45, marginBottom: '16px' }}>
              No drivers are currently online or available nearby in Dindigul. Please try again shortly or increase your offered fare.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={handleRetrySearch}
                style={{
                  width: '100%',
                  height: '46px',
                  backgroundColor: '#F5C400',
                  color: '#24153F',
                  fontWeight: 800,
                  fontSize: '14px',
                  borderRadius: '12px',
                  boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  border: 'none',
                }}
              >
                <RotateCcw size={16} />
                <span>Retry Search</span>
              </button>

              <button
                onClick={() => onNavigate('s11_route_preview')}
                style={{
                  width: '100%',
                  height: '44px',
                  backgroundColor: '#F6F1FF',
                  color: '#5427A8',
                  fontWeight: 800,
                  fontSize: '13.5px',
                  borderRadius: '12px',
                  border: '1.5px solid #5427A8',
                  cursor: 'pointer',
                }}
              >
                Increase Fare / Re-bargain
              </button>

              <button
                onClick={() => {
                  const rid = getActiveRideSnapshot()?.id || undefined;
                  RideXAPI.cancelRide(rid).catch(() => { });
                  clearCustomerActiveRide();
                  onNavigate('s07_home');
                }}
                style={{
                  width: '100%',
                  height: '40px',
                  backgroundColor: '#FFF0F0',
                  color: '#EF4444',
                  fontWeight: 700,
                  fontSize: '13px',
                  borderRadius: '12px',
                  border: '1px solid #FFD0D0',
                  cursor: 'pointer',
                }}
              >
                Cancel Search
              </button>
            </div>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <div style={{ width: '52px', height: '52px', borderRadius: '50%', backgroundColor: '#F6F1FF', border: '2px solid #5427A8', margin: '0 auto 12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Car size={24} color="#5427A8" />
            </div>
            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>
              Finding drivers for ₹{offeredFare}...
            </h2>
            <p style={{ fontSize: '12px', color: '#6B5B7D', marginBottom: '16px' }}>
              Nearby drivers in Dindigul are reviewing your fare. Open the Driver App to accept!
            </p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => onNavigate('s11_route_preview')}
                style={{ flex: 1, height: '42px', backgroundColor: '#F6F1FF', color: '#5427A8', fontWeight: 700, fontSize: '13px', borderRadius: '12px', border: '1.5px solid #5427A8', cursor: 'pointer' }}
              >
                Re-bargain Fare
              </button>
              <button
                onClick={() => {
                  const rid = getActiveRideSnapshot()?.id || undefined;
                  RideXAPI.cancelRide(rid).catch(() => { });
                  clearCustomerActiveRide();
                  onNavigate('s07_home');
                }}
                style={{ flex: 1, height: '42px', backgroundColor: '#FFF0F0', color: '#EF4444', fontWeight: 700, fontSize: '13px', borderRadius: '12px', border: '1px solid #FFD0D0', cursor: 'pointer' }}
              >
                Cancel Ride
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function normalizeDriverCoords(coords) {
  return normalizeDriverCoordsArray(coords);
}

function useActiveRideTracking(onNavigate, currentScreen) {
  const initialRide = getActiveRideSnapshot();
  const [driverLivePos, setDriverLivePos] = useState(() =>
    normalizeDriverCoords(initialRide?.telematics?.driverCoords)
  );
  const [gpsMeta, setGpsMeta] = useState(() => ({ ...GLOBAL_GPS_META }));
  const [retryingGps, setRetryingGps] = useState(false);

  const retryGps = async () => {
    if (retryingGps) return;
    setRetryingGps(true);
    try {
      const granted = await DeviceLocation.requestPermission();
      const highAcc = getAppSettings().highAccuracyGps !== false;
      const pos = await DeviceLocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout: 6000 });
      if (pos && !pos.isFallback) {
        const addr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude).catch(() => '');
        applyAutoGpsFix(pos.latitude, pos.longitude, addr, false, {
          isFallback: false,
          permission: 'granted',
          accuracy: pos.accuracy,
        });
      } else {
        applyAutoGpsFix(pos?.latitude, pos?.longitude, '', false, {
          isFallback: true,
          permission: granted ? 'unavailable' : 'denied',
          reason: granted ? 'GPS disabled or weak signal — turn on Location.' : 'Location permission denied — enable GPS in settings.',
        });
      }
    } catch { } finally {
      setRetryingGps(false);
    }
  };

  useEffect(() => {
    let active = true;
    const snap = getActiveRideSnapshot();
    const myRideId = snap?.id || null;
    if (myRideId) {
      socketService.subscribeToRide(myRideId);
    }

    const syncGps = (ev) => {
      if (!active) return;
      const next = ev?.detail?.gpsMeta || GLOBAL_GPS_META;
      setGpsMeta({ ...next });
    };
    window.addEventListener('fg:gps-updated', syncGps);

    const handleDriverTelemetry = (payload) => {
      if (!active) return;
      const activeId = getActiveRideSnapshot()?.id;
      if (payload?.rideId && activeId && payload.rideId !== activeId) return;
      const coords = normalizeDriverCoords(payload?.coords || payload);
      if (!coords) return;
      setDriverLivePos(coords);
      if (GLOBAL_ACTIVE_RIDE) {
        GLOBAL_ACTIVE_RIDE.telematics = {
          ...(GLOBAL_ACTIVE_RIDE.telematics || {}),
          driverCoords: {
            lat: coords[0],
            lng: coords[1],
            ...(Number.isFinite(coords[2]) ? { heading: coords[2] } : {}),
            updatedAt: payload?.ts || Date.now(),
          },
        };
        persistCustomerRideSnapshot(GLOBAL_ACTIVE_RIDE);
      }
    };

    const handleRideStatus = (st, payload = {}) => {
      if (!active || !st) return;
      if (st === 'cancelled') {
        if (payload?.cancelledBy === 'driver') {
          setDriverCancelledNotice(payload?.message);
        }
        clearCustomerActiveRide();
        onNavigate('s07_home');
        return;
      }
      if (st === 'driver_arriving' && currentScreen === 's15_driver_assigned') {
        onNavigate('s16_driver_arriving');
      } else if (st === 'driver_arrived' && currentScreen !== 's17_driver_arrived') {
        sounds.playDriverArrived();
        onNavigate('s17_driver_arrived');
      } else if ((st === 'trip_started' || st === 'trip_in_progress' || st === 'in_progress') && currentScreen !== 's19_trip_in_progress' && currentScreen !== 's18_trip_started') {
        onNavigate('s19_trip_in_progress');
      } else if (st === 'completed' && currentScreen !== 's20_trip_completed' && currentScreen !== 's21_confirm_payment' && payload?.paymentStatus !== 'Paid') {
        sounds.playTripCompleted();
        onNavigate('s20_trip_completed');
      }
    };

    const unsubStatus = socketService.on('ride:status_changed', (data) => {
      if (!active) return;
      const activeId = getActiveRideSnapshot()?.id;
      if (data?.rideId && activeId && data.rideId !== activeId) return;
      if (data?.ride) persistCustomerRideSnapshot(data.ride);
      if (data?.status) handleRideStatus(data.status, data);
    });
    const unsubUpdated = socketService.on('ride:updated', (ride) => {
      if (!active) return;
      const activeId = getActiveRideSnapshot()?.id;
      if (ride?.id && activeId && ride.id !== activeId) return;
      if (ride) persistCustomerRideSnapshot(ride);
      const tc = normalizeDriverCoords(ride?.telematics?.driverCoords);
      if (tc) setDriverLivePos(tc);
      if (ride?.status) handleRideStatus(ride.status, ride);
    });
    const unsubDriverCancelled = socketService.on('ride:driver_cancelled', (data) => {
      if (!active) return;
      const activeId = getActiveRideSnapshot()?.id;
      if (data?.rideId && activeId && data.rideId !== activeId) return;
      setDriverCancelledNotice(data?.message);
      clearCustomerActiveRide();
      onNavigate('s07_home');
    });
    const unsubCancelled = socketService.on('ride:cancelled', (data) => {
      if (!active) return;
      const activeId = getActiveRideSnapshot()?.id;
      if (data?.rideId && activeId && data.rideId !== activeId) return;
      if (data?.cancelledBy === 'driver') setDriverCancelledNotice(data?.message);
      clearCustomerActiveRide();
      onNavigate('s07_home');
    });
    const unsubTelemetry = socketService.on('driver:telematics', handleDriverTelemetry);

    const pollInterval = myRideId
      ? setInterval(() => {
        if (!active) return;
        RideXAPI.getActiveRide(myRideId).then((res) => {
          if (!active) return;
          const r = res?.ride;
          if (!r) return;
          persistCustomerRideSnapshot(r);
          const tc = normalizeDriverCoords(r.telematics?.driverCoords);
          if (tc) setDriverLivePos(tc);
          if (r.status) handleRideStatus(r.status, r);
        }).catch(() => { });
      }, 2500)
      : null;

    return () => {
      active = false;
      window.removeEventListener('fg:gps-updated', syncGps);
      unsubStatus();
      unsubUpdated();
      unsubDriverCancelled();
      unsubCancelled();
      unsubTelemetry();
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [onNavigate, currentScreen]);

  return { driverLivePos, gpsMeta, retryGps, retryingGps };
}

function ActiveGpsWarningBanner({ gpsMeta, onRetry, retrying }) {
  const [settings] = useAppSettings();
  if (!gpsMeta?.isFallback) return null;
  const fallbackText = tr('GPS turned off mid-trip. Enable Location for live accuracy.', settings.language);
  return (
    <div
      role="alert"
      style={{
        position: 'absolute',
        top: 'max(10px, calc(env(safe-area-inset-top, 0px) + 6px))',
        left: '12px',
        right: '68px',
        zIndex: 35,
        backgroundColor: '#FEF3C7',
        border: '1.5px solid #F59E0B',
        borderRadius: '12px',
        padding: '8px 10px',
        color: '#92400E',
        fontSize: '11.5px',
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
      }}
    >
      <span>{gpsMeta.reason ? tr(gpsMeta.reason, settings.language) : fallbackText}</span>
      {onRetry && (
        <button
          type="button"
          aria-label="Retry GPS lock"
          disabled={retrying}
          onClick={onRetry}
          style={{
            minWidth: '48px',
            minHeight: '48px',
            padding: '0 10px',
            borderRadius: '10px',
            backgroundColor: '#5427A8',
            color: '#FFFFFF',
            border: 'none',
            fontWeight: 800,
            fontSize: '11px',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          {retrying ? '...' : tr('Enable', settings.language)}
        </button>
      )}
    </div>
  );
}

function RideCancelControls({ onNavigate, feeNote = 'Free cancellation applies before pickup (₹0 fee).', bottomSpacing = false }) {
  const [settings] = useAppSettings();
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  if (!showCancelConfirm) {
    return (
      <button
        type="button"
        aria-label="Cancel Ride"
        onClick={() => {
          setCancelError('');
          setShowCancelConfirm(true);
        }}
        style={{
          width: '100%',
          minHeight: '48px',
          backgroundColor: '#FFF5F5',
          color: '#DC2626',
          border: '1px solid #FECACA',
          borderRadius: '12px',
          fontSize: '13.5px',
          fontWeight: 800,
          cursor: 'pointer',
          marginBottom: bottomSpacing ? '10px' : 0,
        }}
      >
        {tr('Cancel Ride', settings.language)}
      </button>
    );
  }

  return (
    <div style={{ backgroundColor: '#FEF2F2', border: '1.5px solid #FCA5A5', borderRadius: '12px', padding: '12px', marginBottom: bottomSpacing ? '10px' : 0 }}>
      <div style={{ fontSize: '13px', fontWeight: 800, color: '#991B1B', marginBottom: '4px' }}>{tr('Cancel this ride?', settings.language)}</div>
      <div style={{ fontSize: '11.5px', color: '#7F1D1D', marginBottom: '10px' }}>{feeNote}</div>
      {cancelError && (
        <div role="alert" style={{ fontSize: '11.5px', color: '#B91C1C', fontWeight: 700, marginBottom: '8px' }}>{cancelError}</div>
      )}
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          disabled={isCancelling}
          onClick={() => setShowCancelConfirm(false)}
          style={{ flex: 1, minHeight: '48px', backgroundColor: '#FFFFFF', color: '#24153F', border: '1px solid #CBD5E1', borderRadius: '10px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}
        >
          {tr('Keep Ride', settings.language)}
        </button>
        <button
          type="button"
          disabled={isCancelling}
          onClick={async () => {
            if (isCancelling) return;
            setIsCancelling(true);
            setCancelError('');
            try {
              const snap = getActiveRideSnapshot();
              await RideXAPI.cancelRide(snap?.id || undefined);
              clearCustomerActiveRide();
              sounds.playTick();
              onNavigate('s07_home');
            } catch (err) {
              setCancelError(err?.message || 'Unable to cancel ride right now.');
            } finally {
              setIsCancelling(false);
            }
          }}
          style={{ flex: 1, minHeight: '48px', backgroundColor: '#DC2626', color: '#FFFFFF', border: 'none', borderRadius: '10px', fontWeight: 800, fontSize: '13px', cursor: isCancelling ? 'wait' : 'pointer' }}
        >
          {isCancelling ? tr('Cancelling...', settings.language) : tr('Confirm Cancel', settings.language)}
        </button>
      </div>
    </div>
  );
}

// Screen 15 — Driver Assigned
export function Screen15DriverAssigned({ onNavigate }) {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);
  const [isSharing, setIsSharing] = useState(false);
  const activeDriver = getActiveDriver();
  const routeMetrics = getCurrentRouteMetrics();
  const agreedFare = GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_BARGAIN_FARE || calculateVehicleFare(VEHICLE_CATEGORIES[1], routeMetrics.distanceKm, routeMetrics.durationMin).total;
  const { driverLivePos, gpsMeta, retryGps, retryingGps } = useActiveRideTracking(onNavigate, 's15_driver_assigned');

  const handleShareTrip = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setShareFeedback(null);
    const result = await shareLiveTripLink({
      rideId: GLOBAL_ACTIVE_RIDE?.id || '',
      pickup: GLOBAL_PICKUP_LOCATION || GLOBAL_ACTIVE_RIDE?.pickup,
      destination: GLOBAL_DESTINATION_LOCATION || GLOBAL_ACTIVE_RIDE?.destination,
      driverName: activeDriver?.name,
      licensePlate: activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber,
    });
    setShareFeedback(result);
    setIsSharing(false);
  };

  const mapEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <ActiveGpsWarningBanner gpsMeta={gpsMeta} onRetry={retryGps} retrying={retryingGps} />
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="arriving"
          showRoute={true}
          progress={0.12}
          pickup={mapEndpoints.pickup}
          destination={mapEndpoints.destination}
          driverPosition={driverLivePos}
          driverName={activeDriver.name}
          driverPlate={activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber}
          carModel={activeDriver.vehicle.model}
          safeTop={true}
        />
      </div>

      <div style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: '26px', borderTopRightRadius: '26px', padding: '20px 20px 16px', borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36, 21, 63, 0.12)', zIndex: 20 }}>
        {/* Status Badge */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#16A34A', boxShadow: '0 0 8px #16A34A' }} />
            <span style={{ fontSize: '13px', fontWeight: 800, color: '#16A34A' }}>Driver Assigned</span>
          </div>
          <span style={{ fontSize: '14px', fontWeight: 800, color: '#5427A8' }}>Arriving in 3 min</span>
        </div>

        {/* Driver Card */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', backgroundColor: '#F8F6FD', borderRadius: '16px', padding: '14px', marginBottom: '14px', border: '1px solid #E5DFF0' }}>
          <UserAvatar user={activeDriver} size={50} border="2px solid #5427A8" />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#24153F' }}>{activeDriver.name}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#D4A000', fontWeight: 700 }}>
              <Star size={13} fill="#F5C400" color="#F5C400" />
              <span>{activeDriver.rating}</span>
              <span style={{ color: '#6B5B7D', fontWeight: 500 }}>({activeDriver.tripsCount} trips)</span>
            </div>
            <div style={{ fontSize: '12px', color: '#5427A8', fontWeight: 600, marginTop: '2px' }}>
              {activeDriver.vehicle.model}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ backgroundColor: '#F5C400', color: '#24153F', fontSize: '11px', fontWeight: 800, padding: '4px 8px', borderRadius: '6px' }}>
              {activeDriver.vehicle.licensePlate}
            </div>
          </div>
        </div>

        {/* Agreed Bargained Fare Card */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#F8F6FD', borderRadius: '12px', padding: '10px 14px', marginBottom: '14px', border: '1px solid #E5DFF0' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#8A7A9E', fontWeight: 800, letterSpacing: '0.5px' }}>AGREED FARE</div>
            <div style={{ fontSize: '12px', color: '#24153F', fontWeight: 600 }}>Pay via UPI or Cash</div>
          </div>
          <div style={{ fontSize: '18px', fontWeight: 900, color: '#5427A8' }}>
            ₹{agreedFare}
          </div>
        </div>

        {/* Quick Action Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '8px', marginBottom: '12px' }}>
          <button
            type="button"
            aria-label="Call Driver"
            onClick={() => setIsCallOpen(true)}
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '12px', color: '#24153F', fontWeight: 700, cursor: 'pointer' }}
          >
            <Phone size={14} color="#5427A8" /> {tr('Call')}
          </button>
          <button
            type="button"
            aria-label="Chat with Driver"
            onClick={() => setIsChatOpen(true)}
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '12px', color: '#24153F', fontWeight: 700, position: 'relative', cursor: 'pointer' }}
          >
            <MessageSquare size={14} color="#5427A8" /> {tr('Chat')}
            <span style={{ position: 'absolute', top: '7px', right: '7px', width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#16A34A' }} />
          </button>
          <button
            type="button"
            aria-label="Share Live Trip"
            disabled={isSharing}
            onClick={handleShareTrip}
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '12px', color: '#24153F', fontWeight: 700, cursor: isSharing ? 'wait' : 'pointer' }}
          >
            <Share2 size={14} color="#5427A8" /> {isSharing ? '...' : tr('Share')}
          </button>
          <button
            type="button"
            aria-label="Safety Center"
            onClick={() => onNavigate('s31_safety')}
            style={{ minHeight: '48px', backgroundColor: '#FFF0F0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '12px', color: '#EF4444', border: '1px solid #FFD0D0', fontWeight: 700, cursor: 'pointer' }}
          >
            <ShieldAlert size={14} /> {tr('Safety')}
          </button>
        </div>

        {shareFeedback && (
          <div style={{ marginBottom: '12px', padding: '9px 12px', borderRadius: '10px', fontSize: '12px', fontWeight: 700, backgroundColor: shareFeedback.ok ? '#ECFDF5' : '#FEF2F2', border: `1px solid ${shareFeedback.ok ? '#86EFAC' : '#FCA5A5'}`, color: shareFeedback.ok ? '#166534' : '#B91C1C' }}>
            <div>{shareFeedback.ok ? shareFeedback.message : shareFeedback.error}</div>
            {shareFeedback.url && (
              <div style={{ marginTop: '4px', fontSize: '11px', wordBreak: 'break-all', color: '#5427A8' }}>{shareFeedback.url}</div>
            )}
          </div>
        )}

        <button
          onClick={() => onNavigate('s16_driver_arriving')}
          style={{ width: '100%', height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}
        >
          Track Driver Live →
        </button>
      </div>

      {/* In-Ride Chat Drawer */}
      <DriverChatDrawer
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        driver={activeDriver}
        rideId={GLOBAL_ACTIVE_RIDE?.id || null}
        onOpenCall={() => { setIsChatOpen(false); setIsCallOpen(true); }}
      />

      {/* Realistic Driver Call Modal */}
      <DriverCallModal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        driver={activeDriver}
      />
    </div>
  );
}

// -------------------------------------------------------------
// PHASE H — LIVE RIDE LIFECYCLE
// -------------------------------------------------------------

// Screen 16 — Driver Arriving
export function Screen16DriverArriving({ onNavigate }) {
  const [countdown, setCountdown] = useState(165);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const activeDriver = getActiveDriver();
  const { driverLivePos, gpsMeta, retryGps, retryingGps } = useActiveRideTracking(onNavigate, 's16_driver_arriving');

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const minutes = Math.floor(countdown / 60);
  const seconds = countdown % 60;
  const formattedSecs = seconds < 10 ? `0${seconds}` : seconds;
  // Distance remaining down to pickup (from 450m down to 40m)
  const distMeters = Math.max(40, Math.round(450 * (countdown / 165)));
  // Normalized progress along the approach path (0.05 to 0.95)
  const arrivalProgress = Math.min(0.96, Math.max(0.06, 1 - (countdown / 165)));

  const mapEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <ActiveGpsWarningBanner gpsMeta={gpsMeta} onRetry={retryGps} retrying={retryingGps} />
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="arriving"
          showRoute={true}
          progress={arrivalProgress}
          pickup={mapEndpoints.pickup}
          destination={mapEndpoints.destination}
          driverPosition={driverLivePos}
          driverName={activeDriver.name}
          driverPlate={activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber}
          carModel={activeDriver.vehicle.model}
          safeTop={true}
        />
      </div>

      <div style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: '26px', borderTopRightRadius: '26px', padding: '18px 20px 16px', borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)', zIndex: 20 }}>
        {/* Dynamic Countdown Header with Pulsing Radar Tag */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#16A34A', boxShadow: '0 0 10px #16A34A', animation: 'pulse 1.5s infinite' }} />
              <span style={{ fontSize: '11px', color: '#16A34A', fontWeight: 800, letterSpacing: '0.5px' }}>LIVE GPS TRACKING</span>
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#5427A8', marginTop: '2px' }}>
              Arriving in {minutes}:{formattedSecs}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '15px', fontWeight: 900, color: '#24153F' }}>{distMeters}m away</div>
            <div style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 600 }}>Dindigul Bypass</div>
          </div>
        </div>

        {/* Live animated progress bar */}
        <div style={{ width: '100%', height: '5px', backgroundColor: '#EFEAFC', borderRadius: '4px', overflow: 'hidden', marginBottom: '14px' }}>
          <div
            style={{
              width: `${arrivalProgress * 100}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #F5C400, #16A34A)',
              borderRadius: '4px',
              transition: 'width 1s linear'
            }}
          />
        </div>

        {/* Driver Card with Quick Chat & Call Triggers */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '12px', marginBottom: '14px', border: '1px solid #E5DFF0' }}>
          <UserAvatar user={activeDriver} size={46} border="2px solid #5427A8" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeDriver.name}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#6B5B7D' }}>
              <span>{activeDriver.vehicle.model}</span>
              <span>•</span>
              <span style={{ color: '#D4A000', fontWeight: 700 }}>★ {activeDriver.rating}</span>
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ backgroundColor: '#F5C400', color: '#24153F', fontSize: '11px', fontWeight: 800, padding: '4px 8px', borderRadius: '6px' }}>
              {activeDriver.vehicle.licensePlate}
            </div>
          </div>
        </div>

        {/* In-Ride Quick Action Row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '14px' }}>
          <button
            onClick={() => setIsCallOpen(true)}
            aria-label="Call Driver"
            style={{
              minHeight: '48px',
              backgroundColor: '#F6F1FF',
              border: '1.5px solid #5427A8',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontSize: '12px',
              color: '#5427A8',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            <Phone size={15} color="#5427A8" /> {tr('Call')}
          </button>
          <button
            onClick={() => setIsChatOpen(true)}
            aria-label="Chat with Driver"
            style={{
              minHeight: '48px',
              backgroundColor: '#5427A8',
              border: 'none',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontSize: '12px',
              color: '#FFFFFF',
              fontWeight: 800,
              cursor: 'pointer',
              position: 'relative'
            }}
          >
            <MessageSquare size={15} color="#FFFFFF" /> {tr('Chat')}
            <span style={{ position: 'absolute', top: '6px', right: '8px', width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#F5C400', border: '1.5px solid #5427A8' }} />
          </button>
          <button
            onClick={() => onNavigate('s31_safety')}
            aria-label="Safety Center"
            style={{
              minHeight: '48px',
              backgroundColor: '#FFF0F0',
              border: '1px solid #FFD0D0',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              fontSize: '12px',
              color: '#EF4444',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            <ShieldAlert size={15} /> {tr('Safety')}
          </button>
        </div>

        {/* Cancel Ride Action & Confirmation */}
        <RideCancelControls onNavigate={onNavigate} bottomSpacing={Boolean(import.meta.env?.DEV)} />

        {import.meta.env?.DEV && (
          <button
            onClick={() => onNavigate('s17_driver_arrived')}
            style={{ width: '100%', height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)', cursor: 'pointer' }}
          >
            Simulate: Driver Has Arrived →
          </button>
        )}
      </div>

      {/* In-Ride Chat Drawer */}
      <DriverChatDrawer
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        driver={activeDriver}
        rideId={GLOBAL_ACTIVE_RIDE?.id || null}
        onOpenCall={() => { setIsChatOpen(false); setIsCallOpen(true); }}
      />

      {/* Realistic Driver Call Modal */}
      <DriverCallModal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        driver={activeDriver}
      />
    </div>
  );
}

// Screen 17 — Driver Arrived
export function Screen17DriverArrived({ onNavigate }) {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const activeDriver = getActiveDriver();

  const { driverLivePos, gpsMeta, retryGps, retryingGps } = useActiveRideTracking(onNavigate, 's17_driver_arrived');

  useEffect(() => {
    sounds.playDriverArrived();
  }, []);

  const mapEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <ActiveGpsWarningBanner gpsMeta={gpsMeta} onRetry={retryGps} retrying={retryingGps} />
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="arrived"
          showRoute={true}
          progress={1}
          pickup={mapEndpoints.pickup}
          destination={mapEndpoints.destination}
          driverPosition={driverLivePos}
          driverName={activeDriver.name}
          driverPlate={activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber}
          carModel={activeDriver.vehicle.model}
          safeTop={true}
        />
      </div>

      <div style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: '26px', borderTopRightRadius: '26px', padding: '22px 20px 16px', borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)', zIndex: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
          <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#16A34A', boxShadow: '0 0 10px #16A34A' }} />
          <h2 style={{ fontSize: '19px', fontWeight: 800, color: '#24153F' }}>Your driver has arrived!</h2>
        </div>
        <p style={{ fontSize: '13px', color: '#6B5B7D', marginBottom: '14px' }}>
          {activeDriver.name} is waiting at <span style={{ color: '#24153F', fontWeight: 700 }}>{(GLOBAL_PICKUP_LOCATION || 'Pickup Point').split(',')[0]}</span> with hazard lights on.
        </p>

        {/* OTP + License Plate Card */}
        <div style={{ backgroundColor: '#F8F6FD', border: '1.5px solid #5427A8', borderRadius: '12px', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <div style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 600 }}>START PIN / OTP</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#5427A8', letterSpacing: '2px' }}>{getActiveRideSnapshot()?.otp || '----'}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ backgroundColor: '#F5C400', color: '#24153F', fontSize: '11px', fontWeight: 800, padding: '4px 8px', borderRadius: '6px' }}>
              {activeDriver.vehicle.licensePlate}
            </div>
            <div style={{ fontSize: '11px', color: '#6B5B7D', marginTop: '3px' }}>White Dzire</div>
          </div>
        </div>

        {/* Quick Driver Contact */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '14px' }}>
          <button
            onClick={() => setIsCallOpen(true)}
            aria-label="Call Driver"
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px', color: '#24153F', fontWeight: 700, cursor: 'pointer' }}
          >
            <Phone size={14} color="#5427A8" /> {tr('Call')} {activeDriver.name}
          </button>
          <button
            onClick={() => setIsChatOpen(true)}
            aria-label="Chat with Driver"
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px', color: '#24153F', fontWeight: 700, cursor: 'pointer' }}
          >
            <MessageSquare size={14} color="#5427A8" /> {tr('Chat')} ("I'm coming")
          </button>
        </div>

        <button
          onClick={() => onNavigate('s18_trip_started')}
          style={{ width: '100%', height: '50px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)', cursor: 'pointer' }}
        >
          I'm in the Car • Start Trip →
        </button>
      </div>

      <DriverChatDrawer
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        driver={activeDriver}
        rideId={GLOBAL_ACTIVE_RIDE?.id || null}
        onOpenCall={() => { setIsChatOpen(false); setIsCallOpen(true); }}
      />
      <DriverCallModal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        driver={activeDriver}
      />
    </div>
  );
}

// Screen 18 — Trip Started
export function Screen18TripStarted({ onNavigate }) {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const activeDriver = getActiveDriver();
  const { driverLivePos, gpsMeta, retryGps, retryingGps } = useActiveRideTracking(onNavigate, 's18_trip_started');

  const mapEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <ActiveGpsWarningBanner gpsMeta={gpsMeta} onRetry={retryGps} retrying={retryingGps} />
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="in_progress"
          showRoute={true}
          progress={0.15}
          pickup={mapEndpoints.pickup}
          destination={mapEndpoints.destination}
          driverPosition={driverLivePos}
          driverName={activeDriver.name}
          driverPlate={activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber}
          carModel={activeDriver.vehicle.model}
          safeTop={true}
        />
      </div>

      <div style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: '26px', borderTopRightRadius: '26px', padding: '20px', borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)', zIndex: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '11px', color: '#16A34A', fontWeight: 800, letterSpacing: '0.5px' }}>TRIP IN PROGRESS</div>
            <div style={{ fontSize: '17px', fontWeight: 800, color: '#24153F' }}>Heading to {(GLOBAL_DESTINATION_LOCATION || getActiveRideSnapshot()?.destination || 'Destination').split(',')[0]}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '18px', fontWeight: 900, color: '#5427A8' }}>{getCurrentRouteMetrics().durationMin} min</div>
            <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{getCurrentRouteMetrics().distanceKm} km left</div>
          </div>
        </div>

        {/* Progress bar */}
        <div style={{ height: '6px', backgroundColor: '#E5DFF0', borderRadius: '4px', overflow: 'hidden', marginBottom: '14px' }}>
          <div style={{ width: '15%', height: '100%', backgroundColor: '#F5C400', borderRadius: '4px' }} />
        </div>

        {/* Action Row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '14px' }}>
          <button
            onClick={() => setIsChatOpen(true)}
            style={{ height: '40px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px', color: '#5427A8', fontWeight: 700, cursor: 'pointer' }}
          >
            <MessageSquare size={14} color="#5427A8" /> In-Ride Chat
          </button>
          <button
            onClick={() => setIsCallOpen(true)}
            style={{ height: '40px', backgroundColor: '#F6F1FF', border: '1px solid #E5DFF0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '12px', color: '#5427A8', fontWeight: 700, cursor: 'pointer' }}
          >
            <Phone size={14} color="#5427A8" /> Call {activeDriver.name}
          </button>
        </div>

        <button
          onClick={() => onNavigate('s19_trip_in_progress')}
          style={{ width: '100%', height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)', cursor: 'pointer' }}
        >
          View Live GPS Tracking Screen →
        </button>
      </div>

      <DriverChatDrawer
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        driver={activeDriver}
        rideId={GLOBAL_ACTIVE_RIDE?.id || null}
        onOpenCall={() => { setIsChatOpen(false); setIsCallOpen(true); }}
      />
      <DriverCallModal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        driver={activeDriver}
      />
    </div>
  );
}

// Screen 19 — Trip In Progress (Midway) with Animated GPS, Speedometer & Chat/Call
export function Screen19TripInProgress({ onNavigate }) {
  const routeMetrics = getCurrentRouteMetrics();
  const initialSecs = Math.max(60, Math.round((routeMetrics.durationMin || 15) * 60));
  const totalKm = Math.max(0.5, Number(routeMetrics.distanceKm) || 4.5);
  const [tripSeconds, setTripSeconds] = useState(initialSecs);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);
  const activeDriver = getActiveDriver();
  const { driverLivePos, gpsMeta, retryGps, retryingGps } = useActiveRideTracking(onNavigate, 's19_trip_in_progress');

  useEffect(() => {
    const timer = setInterval(() => {
      setTripSeconds((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const minutes = Math.floor(tripSeconds / 60);
  const seconds = tripSeconds % 60;
  const formattedSecs = seconds < 10 ? `0${seconds}` : seconds;
  const tripProgress = Math.min(0.96, Math.max(0.12, 1 - (tripSeconds / initialSecs)));
  const distKm = Math.max(0.2, (totalKm * (tripSeconds / initialSecs))).toFixed(1);
  const liveSpeed = 42 + Math.floor((tripSeconds % 5) * 1.2);

  const mapEndpoints = resolveRideMapEndpoints({
    ride: getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: GLOBAL_PICKUP_LOCATION,
    destinationName: GLOBAL_DESTINATION_LOCATION,
  });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      <ActiveGpsWarningBanner gpsMeta={gpsMeta} onRetry={retryGps} retrying={retryingGps} />
      <div style={{ flex: 1 }}>
        <MapCanvas
          tripState="in_progress"
          showRoute={true}
          progress={tripProgress}
          pickup={mapEndpoints.pickup}
          destination={mapEndpoints.destination}
          driverPosition={driverLivePos}
          driverName={activeDriver.name}
          driverPlate={activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber}
          carModel={activeDriver.vehicle.model}
          safeTop={true}
        />
      </div>

      <div style={{ backgroundColor: '#FFFFFF', borderTopLeftRadius: '26px', borderTopRightRadius: '26px', padding: '18px 20px 16px', borderTop: '1.5px solid #E5DFF0', boxShadow: '0 -8px 24px rgba(36,21,63,0.12)', zIndex: 20 }}>
        {/* Speedometer & Traffic Status HUD Badge */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#24153F', color: '#F5C400', padding: '4px 10px', borderRadius: '10px', fontSize: '11px', fontWeight: 800, letterSpacing: '0.3px' }}>
            <Zap size={12} fill="#F5C400" />
            <span>SPEED: {liveSpeed} KM/H</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#16A34A', fontWeight: 800 }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#16A34A' }} />
            <span>Optimal Route • Fast Traffic</span>
          </div>
        </div>

        {/* ETA & Distance Remaining */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <span style={{ fontSize: '11px', color: '#6B5B7D', fontWeight: 700 }}>ESTIMATED ARRIVAL</span>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#5427A8', marginTop: '1px' }}>
              {minutes}:{formattedSecs}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '15px', fontWeight: 900, color: '#24153F' }}>{distKm} km left</div>
            <div style={{ fontSize: '11px', color: '#5427A8', fontWeight: 700 }}>{(GLOBAL_DESTINATION_LOCATION || getActiveRideSnapshot()?.destination || 'Destination').split(',')[0]}</div>
          </div>
        </div>

        {/* Live Trip Progress Bar */}
        <div style={{ width: '100%', height: '5px', backgroundColor: '#EFEAFC', borderRadius: '4px', overflow: 'hidden', marginBottom: '14px' }}>
          <div
            style={{
              width: `${tripProgress * 100}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #5427A8, #F5C400)',
              borderRadius: '4px',
              transition: 'width 1s linear'
            }}
          />
        </div>

        {/* Quick Driver Contact & Safety Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '6px', marginBottom: '12px' }}>
          <button
            type="button"
            aria-label="Chat with Driver"
            onClick={() => setIsChatOpen(true)}
            style={{ minHeight: '48px', backgroundColor: '#5427A8', border: 'none', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '11.5px', color: '#FFFFFF', fontWeight: 800, cursor: 'pointer', position: 'relative' }}
          >
            <MessageSquare size={14} color="#FFFFFF" /> {tr('Chat')}
            <span style={{ position: 'absolute', top: '7px', right: '6px', width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
          </button>
          <button
            type="button"
            aria-label="Call Driver"
            onClick={() => setIsCallOpen(true)}
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1.5px solid #5427A8', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '11.5px', color: '#5427A8', fontWeight: 800, cursor: 'pointer' }}
          >
            <Phone size={14} color="#5427A8" /> {tr('Call')}
          </button>
          <button
            type="button"
            aria-label="Share Live Trip"
            onClick={async () => {
              const snap = getActiveRideSnapshot();
              const res = await shareLiveTripLink({
                rideId: snap?.id || '',
                pickup: GLOBAL_PICKUP_LOCATION || snap?.pickup,
                destination: GLOBAL_DESTINATION_LOCATION || snap?.destination,
                driverName: activeDriver?.name,
                licensePlate: activeDriver?.vehicle?.licensePlate,
              });
              setShareFeedback(res);
            }}
            style={{ minHeight: '48px', backgroundColor: '#F6F1FF', border: '1px solid #D8CDF3', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '11.5px', color: '#5427A8', fontWeight: 800, cursor: 'pointer' }}
          >
            <Share2 size={14} color="#5427A8" /> {tr('Share')}
          </button>
          <button
            type="button"
            aria-label="Safety Center"
            onClick={() => onNavigate('s31_safety')}
            style={{ minHeight: '48px', backgroundColor: '#FFF0F0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '11.5px', color: '#EF4444', border: '1px solid #FFD0D0', fontWeight: 700, cursor: 'pointer' }}
          >
            <ShieldAlert size={14} /> {tr('Safety')}
          </button>
        </div>

        {shareFeedback && (
          <div style={{ marginBottom: '10px', padding: '8px 10px', borderRadius: '10px', fontSize: '11.5px', fontWeight: 700, backgroundColor: shareFeedback.ok ? '#ECFDF5' : '#FEF2F2', border: `1px solid ${shareFeedback.ok ? '#86EFAC' : '#FCA5A5'}`, color: shareFeedback.ok ? '#166534' : '#B91C1C' }}>
            {shareFeedback.ok ? `${shareFeedback.message} ${shareFeedback.url || ''}` : shareFeedback.error}
          </div>
        )}

        {/* Cancel Ride Action & Confirmation */}
        <RideCancelControls
          onNavigate={onNavigate}
          feeNote="Cancellation during an active trip may include distance travelled so far."
          bottomSpacing={Boolean(import.meta.env?.DEV)}
        />

        {import.meta.env?.DEV && (
          <button
            onClick={() => onNavigate('s20_trip_completed')}
            style={{ width: '100%', height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)', cursor: 'pointer' }}
          >
            Simulate: Trip Completed →
          </button>
        )}
      </div>

      {/* In-Ride Chat Drawer */}
      <DriverChatDrawer
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        driver={activeDriver}
        rideId={GLOBAL_ACTIVE_RIDE?.id || null}
        onOpenCall={() => { setIsChatOpen(false); setIsCallOpen(true); }}
      />

      {/* Realistic Driver Call Modal */}
      <DriverCallModal
        isOpen={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        driver={activeDriver}
      />
    </div>
  );
}

// -------------------------------------------------------------
// PHASE I — COMPLETION & RATING
// -------------------------------------------------------------

// Screen 20 — Trip Completed
export function Screen20TripCompleted({ onNavigate }) {
  const activeDriver = getActiveDriver() || {};
  const routeMetrics = getCurrentRouteMetrics();
  const fare = GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_BARGAIN_FARE || calculateVehicleFare(VEHICLE_CATEGORIES[1], routeMetrics.distanceKm, routeMetrics.durationMin).total;
  const isAlreadyPaid = getActiveRideSnapshot()?.paymentStatus === 'Paid';
  const payment = (WALLET_DATA && WALLET_DATA.paymentMethods && WALLET_DATA.paymentMethods.find(m => m.id === GLOBAL_SELECTED_PAYMENT)) ||
    (WALLET_DATA && WALLET_DATA.paymentMethods && WALLET_DATA.paymentMethods[0]) ||
    { id: 'pm-upi', type: 'UPI', title: 'Google Pay UPI', detail: 'Fast & Secure UPI' };

  useEffect(() => {
    sounds.playTripCompleted();
  }, []);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', backgroundColor: '#FFFFFF', padding: 'max(28px, calc(env(safe-area-inset-top, 0px) + 14px)) 20px 24px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '12px' }}>
        {/* Animated Checkmark Badge */}
        <div style={{ width: '80px', height: '80px', borderRadius: '50%', backgroundColor: '#EAFDF0', border: '2.5px solid #16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '20px', boxShadow: '0 0 24px rgba(22, 163, 74, 0.25)' }}>
          <Check size={42} color="#16A34A" strokeWidth={3} />
        </div>

        <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#24153F', marginBottom: '6px' }}>
          You Have Arrived!
        </h1>
        <p style={{ fontSize: '13px', color: '#6B5B7D', marginBottom: '24px', textAlign: 'center' }}>
          Hope you enjoyed your ride with {activeDriver.name}.
        </p>

        {/* Fare Card */}
        <div style={{ width: '100%', backgroundColor: '#F8F6FD', borderRadius: '18px', padding: '20px', border: '1.5px solid #E5DFF0', textAlign: 'center', marginBottom: '16px', boxShadow: '0 4px 14px rgba(84,39,168,0.06)' }}>
          <div style={{ fontSize: '12px', color: '#6B5B7D', fontWeight: 600 }}>TOTAL TRIP FARE</div>
          <div style={{ fontSize: '38px', fontWeight: 900, color: '#5427A8', margin: '4px 0' }}>₹{fare}</div>
          <div style={{ fontSize: '12px', color: '#5427A8', fontWeight: 700 }}>Payment via {payment.title}</div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', borderTop: '1px solid #E5DFF0', marginTop: '16px', paddingTop: '16px' }}>
            <div>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>DISTANCE</div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>{routeMetrics.distanceKm} km</div>
            </div>
            <div>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>DURATION</div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>{routeMetrics.durationMin} mins</div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {isAlreadyPaid ? (
          <>
            <button
              onClick={() => onNavigate('s22_rating')}
              style={{ width: '100%', height: '52px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer', border: 'none' }}
            >
              <span>Payment Confirmed • Rate Driver</span>
              <ChevronRight size={18} strokeWidth={3} />
            </button>
            <button
              onClick={() => onNavigate('s23_receipt')}
              style={{ width: '100%', height: '48px', backgroundColor: '#F6F1FF', color: '#5427A8', fontWeight: 800, fontSize: '14px', borderRadius: '14px', border: '1.5px solid #5427A8', cursor: 'pointer' }}
            >
              View Itemized Receipt
            </button>
          </>
        ) : (
          <button
            onClick={() => onNavigate('s21_confirm_payment')}
            style={{ width: '100%', height: '52px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer', border: 'none' }}
          >
            <span>Confirm Payment • ₹{fare}</span>
            <ChevronRight size={18} strokeWidth={3} />
          </button>
        )}
      </div>
    </div>
  );
}

// Screen 21 — Confirm Payment
export function Screen21ConfirmPayment({ onNavigate }) {
  const activeDriver = getActiveDriver() || {};
  const routeMetrics = getCurrentRouteMetrics();
  const fare = GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_BARGAIN_FARE || calculateVehicleFare(VEHICLE_CATEGORIES[1], routeMetrics.distanceKm, routeMetrics.durationMin).total;
  const payment = (WALLET_DATA && WALLET_DATA.paymentMethods && WALLET_DATA.paymentMethods.find(m => m.id === GLOBAL_SELECTED_PAYMENT)) ||
    (WALLET_DATA && WALLET_DATA.paymentMethods && WALLET_DATA.paymentMethods[0]) ||
    { id: 'pm-upi', type: 'UPI', title: 'Google Pay UPI', detail: 'Fast & Secure UPI' };
  const [payState, setPayState] = useState(() => (GLOBAL_ACTIVE_RIDE?.paymentStatus === 'Paid' ? 'paid' : 'idle')); // idle | processing | test_checkout | pending | paid | failed | cancelled
  const [selectedTip, setSelectedTip] = useState(0);
  const [payError, setPayError] = useState('');
  const [pendingOrder, setPendingOrder] = useState(null);
  const [transactionId, setTransactionId] = useState(() => GLOBAL_ACTIVE_RIDE?.transactionId || '');

  const isPaid = payState === 'paid';
  const tips = [0, 20, 30, 50];
  const totalWithTip = fare + selectedTip;
  const activeRideId = GLOBAL_ACTIVE_RIDE?.id || '';

  const applyPaidResult = (res) => {
    const txn = res?.transactionId || '';
    const settledTip = Number.isFinite(Number(res?.tipAmount)) ? Number(res.tipAmount) : selectedTip;
    const settledFare = Number.isFinite(Number(res?.fare)) ? Number(res.fare) : fare;
    const platformFee = Number.isFinite(Number(res?.platformFee))
      ? Number(res.platformFee)
      : Number((settledFare * 0.10).toFixed(2));
    const driverEarnings = Number.isFinite(Number(res?.driverEarnings))
      ? Number(res.driverEarnings)
      : Number(((settledFare - platformFee) + settledTip).toFixed(2));
    setTransactionId(txn);
    setPayError('');
    setPendingOrder(null);
    setPayState('paid');
    if (GLOBAL_ACTIVE_RIDE) {
      GLOBAL_ACTIVE_RIDE.paymentStatus = 'Paid';
      GLOBAL_ACTIVE_RIDE.paymentMethod = res?.paymentMethod || payment.title;
      GLOBAL_ACTIVE_RIDE.tipAmount = settledTip;
      GLOBAL_ACTIVE_RIDE.platformFee = platformFee;
      GLOBAL_ACTIVE_RIDE.driverEarnings = driverEarnings;
      GLOBAL_ACTIVE_RIDE.transactionId = txn;
      try {
        const str = JSON.stringify(GLOBAL_ACTIVE_RIDE);
        localStorage.setItem('fg_active_ride', str);
        sessionStorage.setItem('fg_active_ride', str);
      } catch (e) { }
    }
    persistLastReceipt({
      rideId: activeRideId,
      distanceKm: routeMetrics.distanceKm,
      durationMin: routeMetrics.durationMin,
      fare: settledFare,
      tipAmount: settledTip,
      total: settledFare + settledTip,
      platformFee,
      driverEarnings,
      paymentMethod: res?.paymentMethod || payment.title,
      paymentStatus: 'Paid',
      transactionId: txn,
    });
  };

  useEffect(() => {
    const unsub = socketService.on('ride:payment_updated', (data) => {
      if (data?.rideId && activeRideId && data.rideId !== activeRideId) return;
      if (data?.paymentStatus === 'Paid') {
        if (Number.isFinite(Number(data?.tipAmount))) {
          setSelectedTip(Number(data.tipAmount));
        }
        applyPaidResult(data);
      }
    });
    return () => unsub();
  }, [activeRideId]);

  const settlePayment = async (extraPayload = {}) => {
    if (!activeRideId) {
      setPayState('failed');
      setPayError('No active confirmed ride found. Please book and start a ride first.');
      return;
    }
    setPayState('processing');
    setPayError('');
    try {
      const res = await RideXAPI.payRide(activeRideId, {
        method: payment.type,
        amount: fare,
        tipAmount: selectedTip,
        ...extraPayload,
      });
      if (res && res.success) {
        applyPaidResult(res);
      } else {
        setPayState('failed');
        setPayError(res?.error || 'Payment confirmation was not completed.');
      }
    } catch (err) {
      const status = err?.data?.paymentStatus || '';
      if (err?.status === 202 || status === 'Pending') {
        setPayState('pending');
        setPayError(err?.data?.message || 'Payment is pending confirmation from UPI/Bank.');
      } else if (status === 'Cancelled') {
        setPayState('cancelled');
        setPendingOrder(null);
        setPayError(err?.message || 'Payment was cancelled.');
      } else {
        setPayState('failed');
        setPayError(err?.message || 'Payment failed. Check connection or try another payment method.');
      }
    }
  };

  const handleConfirmPay = async () => {
    if (payState === 'processing' || isPaid) return;
    if (!activeRideId) {
      setPayState('failed');
      setPayError('No confirmed booking linked to this checkout. Book a ride before settling payment.');
      return;
    }

    const pType = String(payment.type || 'UPI').toUpperCase();
    if (pType === 'CASH' || pType === 'WALLET') {
      return settlePayment();
    }

    setPayState('processing');
    setPayError('');
    try {
      const order = await RideXAPI.createRidePaymentOrder(activeRideId, {
        amount: fare,
        tipAmount: selectedTip,
        method: pType,
      });
      if (order?.mode === 'razorpay' && order.keyId && order.orderId) {
        const loadRazorpay = () => new Promise((resolve, reject) => {
          if (window.Razorpay) return resolve(window.Razorpay);
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay SDK unavailable.')));
          s.onerror = () => reject(new Error('Unable to load Razorpay Checkout.'));
          document.body.appendChild(s);
        });
        const RazorpaySDK = await loadRazorpay();
        const rzp = new RazorpaySDK({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency || 'INR',
          name: 'FG DRIVO',
          description: `Ride ${activeRideId}`,
          order_id: order.orderId,
          handler: (resp) => settlePayment({
            razorpay_order_id: resp.razorpay_order_id,
            razorpay_payment_id: resp.razorpay_payment_id,
            razorpay_signature: resp.razorpay_signature,
          }),
          modal: {
            ondismiss: () => settlePayment({ outcome: 'cancelled', orderId: order.orderId }),
          },
        });
        rzp.on('payment.failed', () => settlePayment({ outcome: 'failed', orderId: order.orderId }));
        rzp.open();
        return;
      }

      if (order?.mode === 'test' && order.orderId) {
        setPendingOrder(order);
        setPayState('test_checkout');
        return;
      }
      throw new Error(order?.error || 'Unable to initialize payment gateway.');
    } catch (err) {
      setPayState('failed');
      setPayError(err?.message || 'Unable to start checkout.');
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      {/* Header */}
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => onNavigate('s20_trip_completed')} aria-label="Back to trip summary" style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: '48px', minHeight: '48px' }}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '17px', fontWeight: 800 }}>{tr('Confirm Payment')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: 'rgba(255,255,255,0.15)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600 }}>
          <Lock size={12} />
          <span>Secure</span>
        </div>
      </div>

      <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
        {/* Main Status & Amount Card */}
        <div style={{ backgroundColor: isPaid ? '#F0FDF4' : '#F8F6FD', borderRadius: '20px', padding: '22px 18px', border: isPaid ? '2px solid #16A34A' : '1.5px solid #E5DFF0', textAlign: 'center', marginBottom: '16px', boxShadow: '0 4px 16px rgba(84,39,168,0.06)', transition: 'all 0.3s ease' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: isPaid ? '#DCFCE7' : '#ECE5F8', color: isPaid ? '#16A34A' : '#5427A8', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
            {isPaid ? <CheckCircle2 size={32} /> : <CreditCard size={28} />}
          </div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: isPaid ? '#16A34A' : payState === 'pending' ? '#D97706' : (payState === 'failed' || payState === 'cancelled') ? '#DC2626' : '#6B5B7D', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
            {isPaid ? 'Payment Confirmed' : payState === 'pending' ? 'Payment Pending' : payState === 'failed' ? 'Payment Failed' : payState === 'cancelled' ? 'Payment Cancelled' : 'Total Amount Due'}
          </div>
          <div style={{ fontSize: '38px', fontWeight: 900, color: isPaid ? '#16A34A' : '#5427A8', margin: '4px 0' }}>
            ₹{totalWithTip}
          </div>
          {selectedTip > 0 && (
            <div style={{ fontSize: '12px', color: '#6B5B7D', fontWeight: 600 }}>
              (Fare ₹{fare} + Driver Tip ₹{selectedTip})
            </div>
          )}
          {isPaid && transactionId && (
            <div style={{ marginTop: '8px', fontSize: '11px', color: '#16A34A', fontWeight: 700, backgroundColor: '#DCFCE7', display: 'inline-block', padding: '3px 10px', borderRadius: '6px' }}>
              Ref: {transactionId}
            </div>
          )}
          {payError && (
            <div role="alert" style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '10px', backgroundColor: payState === 'pending' ? '#FEF3C7' : '#FEF2F2', color: payState === 'pending' ? '#92400E' : '#B91C1C', fontSize: '12px', fontWeight: 700 }}>
              {payError}
            </div>
          )}
        </div>

        {payState === 'test_checkout' && pendingOrder && (
          <div style={{ backgroundColor: '#FFFBEB', border: '1.5px solid #F5C400', borderRadius: '16px', padding: '14px', marginBottom: '16px' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>
              Test Payment Service ({pendingOrder.orderId})
            </div>
            <div style={{ fontSize: '11.5px', color: '#6B5B7D', marginBottom: '10px' }}>
              Select a gateway outcome for ₹{totalWithTip} ({payment.title}):
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button type="button" onClick={() => settlePayment({ outcome: 'success', orderId: pendingOrder.orderId })} style={{ minHeight: '48px', borderRadius: '10px', border: 'none', backgroundColor: '#16A34A', color: '#FFFFFF', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}>Approve Test Pay</button>
              <button type="button" onClick={() => settlePayment({ outcome: 'pending', orderId: pendingOrder.orderId })} style={{ minHeight: '48px', borderRadius: '10px', border: '1px solid #F59E0B', backgroundColor: '#FEF3C7', color: '#92400E', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}>Simulate Pending</button>
              <button type="button" onClick={() => settlePayment({ outcome: 'failed', orderId: pendingOrder.orderId })} style={{ minHeight: '48px', borderRadius: '10px', border: '1px solid #FCA5A5', backgroundColor: '#FEE2E2', color: '#B91C1C', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}>Simulate Failed</button>
              <button type="button" onClick={() => settlePayment({ outcome: 'cancelled', orderId: pendingOrder.orderId })} style={{ minHeight: '48px', borderRadius: '10px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', color: '#475569', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Cancel Payment</button>
            </div>
          </div>
        )}

        {/* Selected Payment Method Card */}
        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #E5DFF0', padding: '14px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#6B5B7D', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Payment Method
            </span>
            {!isPaid && (
              <button
                onClick={() => {
                  GLOBAL_PAYMENT_RETURN_SCREEN = 's21_confirm_payment';
                  onNavigate('s26_payment_methods');
                }}
                style={{ fontSize: '12px', color: '#5427A8', fontWeight: 800, background: 'none', border: 'none', cursor: 'pointer' }}
              >
                Change
              </button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', backgroundColor: '#F8F6FD', padding: '12px', borderRadius: '12px' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#ECE5F8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
              {payment.type === 'UPI' ? <Smartphone size={20} /> : payment.type === 'CARD' ? <CreditCard size={20} /> : payment.type === 'WALLET' ? <WalletIcon size={20} /> : <Banknote size={20} />}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{payment.title}</div>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{payment.detail}</div>
            </div>
            {isPaid ? (
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#16A34A', backgroundColor: '#DCFCE7', padding: '3px 8px', borderRadius: '6px' }}>PAID</span>
            ) : (
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', backgroundColor: '#F4EEFF', padding: '3px 8px', borderRadius: '6px' }}>READY</span>
            )}
          </div>
        </div>

        {/* Tip the Driver Section */}
        {!isPaid && (
          <div style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', border: '1px solid #E5DFF0', padding: '14px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#24153F' }}>Tip Your Driver {getActiveDriver().name}?</span>
              <span style={{ fontSize: '11px', color: '#6B5B7D' }}>100% goes to driver</span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {tips.map((tipAmount) => {
                const isSelected = selectedTip === tipAmount;
                return (
                  <button
                    key={tipAmount}
                    onClick={() => setSelectedTip(tipAmount)}
                    style={{
                      flex: 1,
                      height: '38px',
                      borderRadius: '10px',
                      border: isSelected ? '2px solid #5427A8' : '1px solid #D8CDF3',
                      backgroundColor: isSelected ? '#5427A8' : '#FFFFFF',
                      color: isSelected ? '#FFFFFF' : '#24153F',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {tipAmount === 0 ? 'No Tip' : `+₹${tipAmount}`}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Trip & Driver Mini Info */}
        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5DFF0', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '50%', backgroundImage: `url(${activeDriver?.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80'})`, backgroundSize: 'cover', border: '2px solid #5427A8' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#24153F' }}>{activeDriver?.name || 'Driver Partner'}</div>
            <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{(activeDriver?.vehicle?.model || activeDriver?.vehicleModel || 'SUV')} • {(activeDriver?.vehicle?.licensePlate || activeDriver?.vehicleNumber || 'KA 01 AB 1234')}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '11px', color: '#6B5B7D' }}>TRIP DISTANCE</div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#24153F' }}>{routeMetrics.distanceKm} km ({routeMetrics.durationMin}m)</div>
          </div>
        </div>
      </div>

      {/* Bottom Sticky Action Buttons */}
      <div style={{ padding: '16px 20px', borderTop: '1.5px solid #E5DFF0', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: '10px', boxShadow: '0 -4px 16px rgba(36,21,63,0.06)' }}>
        {!isPaid ? (
          <button
            type="button"
            disabled={payState === 'processing' || payState === 'test_checkout'}
            onClick={handleConfirmPay}
            style={{
              width: '100%',
              height: '52px',
              backgroundColor: payState === 'processing' || payState === 'test_checkout' ? '#E2E8F0' : '#F5C400',
              color: '#24153F',
              fontWeight: 800,
              fontSize: '15px',
              borderRadius: '14px',
              boxShadow: payState === 'processing' ? 'none' : '0 4px 16px rgba(245, 196, 0, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              border: 'none',
              cursor: payState === 'processing' ? 'wait' : 'pointer',
            }}
          >
            <span>
              {payState === 'processing'
                ? 'Processing Payment...'
                : payState === 'failed' || payState === 'cancelled' || payState === 'pending'
                  ? `Retry Payment • ₹${totalWithTip}`
                  : `Confirm & Pay ₹${totalWithTip}`}
            </span>
            {payState !== 'processing' && <ChevronRight size={18} strokeWidth={3} />}
          </button>
        ) : (
          <>
            <button
              onClick={() => onNavigate('s22_rating')}
              style={{
                width: '100%',
                height: '52px',
                backgroundColor: '#F5C400',
                color: '#24153F',
                fontWeight: 800,
                fontSize: '15px',
                borderRadius: '14px',
                boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              <span>Rate Driver & Feedback</span>
              <ChevronRight size={18} strokeWidth={3} />
            </button>
            <button
              onClick={() => onNavigate('s23_receipt')}
              style={{
                width: '100%',
                height: '46px',
                backgroundColor: '#F6F1FF',
                border: '1.5px solid #5427A8',
                color: '#5427A8',
                fontWeight: 700,
                fontSize: '14px',
                borderRadius: '14px',
                cursor: 'pointer',
              }}
            >
              View Itemized Receipt
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// Screen 22 — Rating & Feedback (Shifted from 21)
export function Screen22Rating({ onNavigate }) {
  const activeDriver = getActiveDriver();
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [selectedTags, setSelectedTags] = useState(['Clean vehicle', 'Friendly driver', 'Smooth ride']);
  const tags = ['Clean vehicle', 'Friendly driver', 'Smooth ride', 'On time', 'Safe driving', 'Great music'];

  const toggleTag = (t) => {
    if (selectedTags.includes(t)) {
      setSelectedTags(selectedTags.filter(item => item !== t));
    } else {
      setSelectedTags([...selectedTags, t]);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', backgroundColor: '#FFFFFF', padding: '24px 20px' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '16px' }}>
          <button onClick={() => onNavigate('s21_confirm_payment')} style={{ color: '#24153F', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
            <ArrowLeft size={20} />
          </button>
        </div>

        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundImage: `url(${activeDriver?.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80'})`, backgroundSize: 'cover', margin: '0 auto 12px', border: '2.5px solid #5427A8', boxShadow: '0 4px 12px rgba(84,39,168,0.2)' }} />
          <h1 style={{ fontSize: '22px', fontWeight: 900, color: '#24153F' }}>How was your ride?</h1>
          <p style={{ fontSize: '13px', color: '#6B5B7D' }}>Rate your experience with {activeDriver?.name || 'Driver Partner'}</p>
        </div>

        {/* 5-star selector */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginBottom: '28px' }}>
          {[1, 2, 3, 4, 5].map((num) => (
            <button key={num} type="button" aria-label={`Rate ${num} stars`} onClick={() => setStars(num)} style={{ cursor: 'pointer', background: 'none', border: 'none', minWidth: '48px', minHeight: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Star size={36} color="#F5C400" fill={num <= stars ? '#F5C400' : 'none'} />
            </button>
          ))}
        </div>

        {/* Quick Feedback Chips */}
        <div style={{ fontSize: '11px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '10px' }}>
          WHAT WENT WELL?
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '20px' }}>
          {tags.map((t) => {
            const active = selectedTags.includes(t);
            return (
              <button
                key={t}
                onClick={() => toggleTag(t)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '20px',
                  fontSize: '12px',
                  fontWeight: 700,
                  backgroundColor: active ? '#5427A8' : '#F8F6FD',
                  color: active ? '#FFFFFF' : '#24153F',
                  border: active ? '1.5px solid #5427A8' : '1px solid #E5DFF0',
                  cursor: 'pointer',
                  transition: 'all 150ms ease',
                }}
              >
                {t}
              </button>
            );
          })}
        </div>

        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Leave an optional feedback note for your driver..."
          rows={3}
          style={{ width: '100%', backgroundColor: '#F8F6FD', border: '1.5px solid #E5DFF0', borderRadius: '12px', padding: '12px', fontSize: '13px', color: '#24153F', outline: 'none', resize: 'none' }}
        />
        {ratingError && (
          <div role="alert" style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', fontSize: '12px', fontWeight: 700 }}>
            {ratingError}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={async () => {
            if (isSubmitting) return;
            const rideId = GLOBAL_ACTIVE_RIDE?.id || GLOBAL_LAST_RECEIPT?.rideId;
            if (!rideId) {
              onNavigate('s23_receipt');
              return;
            }
            setIsSubmitting(true);
            setRatingError('');
            try {
              await RideXAPI.rateRide(rideId, {
                stars,
                feedbackTags: selectedTags,
                comment: comment.trim(),
              });
              onNavigate('s23_receipt');
            } catch (err) {
              setRatingError(err?.message || 'Unable to submit rating right now. You can retry or view your receipt.');
            } finally {
              setIsSubmitting(false);
            }
          }}
          style={{ width: '100%', height: '52px', backgroundColor: isSubmitting ? '#E2E8F0' : '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)', border: 'none', cursor: isSubmitting ? 'wait' : 'pointer' }}
        >
          {isSubmitting ? 'Submitting Feedback...' : 'Submit Feedback'}
        </button>
        {ratingError && (
          <button type="button" onClick={() => onNavigate('s23_receipt')} style={{ width: '100%', height: '42px', backgroundColor: 'transparent', color: '#5427A8', fontWeight: 700, fontSize: '13px', border: '1px solid #D8CDF3', borderRadius: '12px', cursor: 'pointer' }}>
            Continue to Receipt
          </button>
        )}
      </div>
    </div>
  );
}

// Screen 23 — Receipt (Shifted from 22)
export function Screen23Receipt({ onNavigate }) {
  const routeMetrics = getCurrentRouteMetrics();
  const rideId = GLOBAL_LAST_RECEIPT?.rideId || GLOBAL_ACTIVE_RIDE?.id || GLOBAL_SELECTED_HISTORY_RIDE?.id || '';
  const fallbackBreakdown = calculateVehicleFare(VEHICLE_CATEGORIES[1], routeMetrics.distanceKm, routeMetrics.durationMin, GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_LAST_RECEIPT?.fare || GLOBAL_BARGAIN_FARE);
  const [receipt, setReceipt] = useState(() => ({
    rideId: rideId || 'CURRENT',
    date: GLOBAL_SELECTED_HISTORY_RIDE?.date || new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
    pickup: GLOBAL_SELECTED_HISTORY_RIDE?.pickup || GLOBAL_ACTIVE_RIDE?.pickup || GLOBAL_PICKUP_LOCATION || 'Pickup Location',
    destination: GLOBAL_SELECTED_HISTORY_RIDE?.destination || GLOBAL_ACTIVE_RIDE?.destination || GLOBAL_DESTINATION_LOCATION || 'Destination Point',
    distanceKm: fallbackBreakdown.distanceKm,
    durationMin: fallbackBreakdown.durationMin,
    breakdown: {
      ...fallbackBreakdown,
      tipAmount: GLOBAL_LAST_RECEIPT?.tipAmount || GLOBAL_ACTIVE_RIDE?.tipAmount || 0,
      total: fallbackBreakdown.total + (GLOBAL_LAST_RECEIPT?.tipAmount || GLOBAL_ACTIVE_RIDE?.tipAmount || 0),
    },
    paymentMethod: GLOBAL_LAST_RECEIPT?.paymentMethod || GLOBAL_ACTIVE_RIDE?.paymentMethod || 'UPI',
    paymentStatus: GLOBAL_LAST_RECEIPT?.paymentStatus || GLOBAL_ACTIVE_RIDE?.paymentStatus || 'Paid',
    transactionId: GLOBAL_LAST_RECEIPT?.transactionId || GLOBAL_ACTIVE_RIDE?.transactionId || '',
  }));
  const [shareMsg, setShareMsg] = useState('');

  useEffect(() => {
    if (!rideId) return;
    let cancelled = false;
    RideXAPI.getReceipt(rideId)
      .then((res) => {
        if (!cancelled && res && res.breakdown) {
          setReceipt(res);
        }
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, [rideId]);

  const handleShareReceipt = async () => {
    const summary = `FG DRIVO Receipt (${receipt.rideId}): ${receipt.pickup} -> ${receipt.destination} | ${receipt.distanceKm} km, ${receipt.durationMin} mins | Total: ₹${Number(receipt.breakdown?.total || 0).toFixed(2)} (${receipt.paymentMethod})`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `FG DRIVO Receipt ${receipt.rideId}`, text: summary });
        setShareMsg('Receipt shared successfully.');
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setShareMsg('Receipt summary copied to clipboard.');
        return;
      }
      setShareMsg('Sharing is unavailable on this browser.');
    } catch (err) {
      setShareMsg(err?.name === 'AbortError' ? 'Share cancelled.' : 'Unable to share receipt.');
    }
  };

  const handleDownloadReceipt = () => {
    try {
      const lines = [
        `FG DRIVO TRIP RECEIPT`,
        `Trip ID: ${receipt.rideId}`,
        `Date: ${receipt.date}`,
        `Pickup: ${receipt.pickup}`,
        `Destination: ${receipt.destination}`,
        `Distance: ${receipt.distanceKm} km | Duration: ${receipt.durationMin} mins`,
        `Base Fare: Rs.${receipt.breakdown.baseFare}`,
        `Distance Fare: Rs.${receipt.breakdown.distanceFare}`,
        `Time Fare: Rs.${receipt.breakdown.timeFare}`,
        `Platform Fee: Rs.${receipt.breakdown.platformFee}`,
        `Taxes (5%): Rs.${receipt.breakdown.taxes}`,
        `Discount: -Rs.${receipt.breakdown.discount}`,
        receipt.breakdown.tipAmount ? `Driver Tip: Rs.${receipt.breakdown.tipAmount}` : '',
        `Total Paid (${receipt.paymentMethod}): Rs.${receipt.breakdown.total}`,
        receipt.transactionId ? `Transaction Ref: ${receipt.transactionId}` : '',
      ].filter(Boolean).join('\n');
      const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fg-drivo-receipt-${receipt.rideId || 'trip'}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setShareMsg('Receipt downloaded cleanly.');
    } catch {
      window.print?.();
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button onClick={() => onNavigate('s07_home')} aria-label="Back to Home" style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>Trip Receipt</span>
        <button onClick={handleShareReceipt} aria-label="Share Receipt" style={{ color: '#F5C400', background: 'none', border: 'none', cursor: 'pointer' }}>
          <Share2 size={18} />
        </button>
      </div>

      <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
        {shareMsg && (
          <div style={{ marginBottom: '12px', padding: '8px 12px', borderRadius: '10px', backgroundColor: '#ECFDF5', border: '1px solid #86EFAC', color: '#166534', fontSize: '12px', fontWeight: 700 }}>
            {shareMsg}
          </div>
        )}
        {/* Receipt Container (White 30% Canvas) */}
        <div style={{ backgroundColor: '#F8F6FD', borderRadius: '18px', padding: '20px', border: '1.5px solid #E5DFF0', marginBottom: '16px', boxShadow: '0 4px 14px rgba(84,39,168,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px dashed #D8CDF3', paddingBottom: '14px', marginBottom: '14px' }}>
            <div>
              <RideXLogo size="sm" />
              <div style={{ fontSize: '11px', color: '#6B5B7D', marginTop: '4px' }}>Trip ID: {receipt.rideId}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '11px', color: '#6B5B7D' }}>DATE & TIME</div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#24153F' }}>{receipt.date}</div>
            </div>
          </div>

          {/* Route info */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: '13px' }}>
              <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
              <span style={{ color: '#24153F', fontWeight: 600 }}>{receipt.pickup}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              <div style={{ width: '6px', height: '6px', backgroundColor: '#5427A8' }} />
              <span style={{ color: '#24153F', fontWeight: 600 }}>{receipt.destination}</span>
            </div>
          </div>

          {/* Table breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: '#6B5B7D' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Base Fare</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{Number(receipt.breakdown.baseFare || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Distance Fare ({receipt.distanceKm} km)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{Number(receipt.breakdown.distanceFare || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Time Fare ({receipt.durationMin} mins)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{Number(receipt.breakdown.timeFare || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Platform Fee</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{Number(receipt.breakdown.platformFee || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>GST & Municipal Fee (5%)</span>
              <span style={{ color: '#24153F', fontWeight: 600 }}>₹{Number(receipt.breakdown.taxes || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16A34A', fontWeight: 700 }}>
              <span>Promo Discount</span>
              <span>-₹{Number(receipt.breakdown.discount || 0).toFixed(2)}</span>
            </div>
            {Number(receipt.breakdown.negotiatedAdjustment || 0) !== 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5427A8', fontWeight: 700 }}>
                <span>Negotiated Adjustment</span>
                <span>{receipt.breakdown.negotiatedAdjustment > 0 ? `+₹${Number(receipt.breakdown.negotiatedAdjustment).toFixed(2)}` : `-₹${Math.abs(Number(receipt.breakdown.negotiatedAdjustment)).toFixed(2)}`}</span>
              </div>
            )}
            {Number(receipt.breakdown.tipAmount || 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#24153F', fontWeight: 700 }}>
                <span>Driver Tip</span>
                <span>₹{Number(receipt.breakdown.tipAmount).toFixed(2)}</span>
              </div>
            )}

            <div style={{ height: '1px', backgroundColor: '#E5DFF0', margin: '8px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '17px', fontWeight: 900, color: '#24153F' }}>
              <span>Total Paid ({receipt.paymentMethod})</span>
              <span style={{ color: '#5427A8', fontSize: '20px' }}>₹{Number(receipt.breakdown.total || 0).toFixed(2)}</span>
            </div>
          </div>
        </div>
      </div>

      <div style={{ padding: '16px 20px', borderTop: '1.5px solid #E5DFF0', display: 'flex', gap: '10px' }}>
        <button
          onClick={handleDownloadReceipt}
          style={{ flex: 1, height: '48px', backgroundColor: '#F8F6FD', border: '1.5px solid #E5DFF0', color: '#24153F', fontWeight: 700, fontSize: '14px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer' }}
        >
          <Download size={16} color="#5427A8" /> Save Receipt
        </button>
        <button
          onClick={() => onNavigate('s07_home')}
          style={{ flex: 1, height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}
        >
          Back to Home
        </button>
      </div>
    </div>
  );
}

// Backwards compatibility aliases
export const Screen21Rating = Screen22Rating;
export const Screen22Receipt = Screen23Receipt;

// -------------------------------------------------------------
// PHASE J — RIDES HISTORY & DETAILS
// -------------------------------------------------------------

// Screen 23 — Ride History
export function Screen23RideHistory({ onNavigate }) {
  const [tab, setTab] = useState('completed');
  const [rides, setRides] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadHistory = () => {
    setIsLoading(true);
    setLoadError('');
    RideXAPI.getRideHistory()
      .then((data) => {
        if (data && Array.isArray(data.rides)) {
          setRides(data.rides);
        } else {
          setRides([]);
        }
      })
      .catch((err) => {
        console.warn('[FG DRIVO] Ride history fetch error:', err);
        setLoadError(err?.message || 'Unable to load your ride history.');
        setRides([]);
      })
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const completedRides = rides.filter(r => (r.status || '').toLowerCase() === 'completed');
  const cancelledRides = rides.filter(r => (r.status || '').toLowerCase() === 'cancelled');

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => onNavigate('s07_home')} aria-label="Back to Home" style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, minWidth: '48px', minHeight: '48px' }}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '18px', fontWeight: 800 }}>{tr('Your Rides')}</span>
        </div>
        <span style={{ fontSize: '12px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, padding: '3px 8px', borderRadius: '8px' }}>
          {rides.length} Total
        </span>
      </div>

      {/* Tabs (Purple / Yellow / White) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', padding: '12px 16px', gap: '8px', backgroundColor: '#F8F6FD', borderBottom: '1px solid #E5DFF0' }}>
        {['upcoming', 'completed', 'cancelled'].map((tKey) => (
          <button
            key={tKey}
            onClick={() => setTab(tKey)}
            style={{
              minHeight: '48px',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: 800,
              textTransform: 'capitalize',
              backgroundColor: tab === tKey ? '#F5C400' : '#FFFFFF',
              color: tab === tKey ? '#24153F' : '#6B5B7D',
              border: tab === tKey ? '1.5px solid #F5C400' : '1px solid #E5DFF0',
              boxShadow: tab === tKey ? '0 2px 8px rgba(245, 196, 0, 0.3)' : 'none',
              cursor: 'pointer',
            }}
          >
            {tr(tKey)}
          </button>
        ))}
      </div>

      {/* List */}
      <div style={{ flex: 1, padding: '16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {isLoading && (
          <div style={{ textAlign: 'center', padding: '32px 20px', color: '#6B5B7D', fontSize: '13px', fontWeight: 700 }}>
            Loading trip history...
          </div>
        )}
        {!isLoading && loadError && (
          <div style={{ backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '14px', padding: '14px', color: '#B91C1C', fontSize: '12.5px', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <span>{loadError}</span>
            <button type="button" onClick={loadHistory} style={{ minHeight: '48px', padding: '0 14px', borderRadius: '8px', border: 'none', backgroundColor: '#5427A8', color: '#FFFFFF', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}>Retry</button>
          </div>
        )}
        {!isLoading && tab === 'upcoming' && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#6B5B7D' }}>
            <Clock size={36} color="#5427A8" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>No Upcoming Rides</div>
            <div style={{ fontSize: '13px', marginBottom: '16px' }}>Schedule a ride up to 7 days in advance.</div>
            <button onClick={() => onNavigate('s07_home')} style={{ minHeight: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, padding: '10px 20px', borderRadius: '10px', border: 'none', cursor: 'pointer' }}>
              Book a Ride
            </button>
          </div>
        )}

        {tab === 'completed' && completedRides.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#6B5B7D' }}>
            <Car size={36} color="#5427A8" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>No Completed Rides</div>
            <div style={{ fontSize: '13px', marginBottom: '16px' }}>You haven't taken any rides yet. Book your first trip in Dindigul!</div>
            <button onClick={() => onNavigate('s07_home')} style={{ minHeight: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, padding: '10px 20px', borderRadius: '10px', border: 'none', cursor: 'pointer' }}>
              Book Your First Ride
            </button>
          </div>
        )}

        {tab === 'completed' && completedRides.map((ride) => (
          <div
            key={ride.id}
            onClick={() => {
              GLOBAL_SELECTED_HISTORY_RIDE = ride;
              onNavigate('s24_ride_details');
            }}
            style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', padding: '16px', border: '1.5px solid #E5DFF0', cursor: 'pointer', boxShadow: '0 2px 8px rgba(36,21,63,0.04)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '12px', color: '#6B5B7D', fontWeight: 600 }}>{ride.date}</span>
              <span style={{ fontSize: '16px', fontWeight: 900, color: '#5427A8' }}>₹{ride.fare}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '6px' }}>
              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
              <span style={{ fontWeight: 700, color: '#24153F' }}>{ride.pickup}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '12px' }}>
              <div style={{ width: '8px', height: '8px', backgroundColor: '#5427A8' }} />
              <span style={{ fontWeight: 700, color: '#24153F' }}>{ride.destination}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: '#6B5B7D', borderTop: '1px solid #E5DFF0', paddingTop: '10px' }}>
              <span style={{ fontWeight: 600 }}>{ride.vehicle}</span>
              <span style={{ color: '#5427A8', fontWeight: 800 }}>Details →</span>
            </div>
          </div>
        ))}

        {tab === 'cancelled' && cancelledRides.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#6B5B7D' }}>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>No Cancelled Rides</div>
            <div style={{ fontSize: '13px' }}>You have no cancelled trips.</div>
          </div>
        )}

        {tab === 'cancelled' && cancelledRides.map((ride) => (
          <div
            key={ride.id}
            style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', padding: '16px', border: '1.5px solid #E5DFF0' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', color: '#6B5B7D' }}>{ride.date}</span>
              <span style={{ fontSize: '11px', fontWeight: 800, color: '#EF4444', backgroundColor: '#FFF0F0', padding: '2px 8px', borderRadius: '4px' }}>Cancelled</span>
            </div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#24153F' }}>{ride.pickup} → {ride.destination}</div>
            <div style={{ fontSize: '12px', color: '#6B5B7D', marginTop: '4px' }}>{ride.duration}</div>
          </div>
        ))}
      </div>

      <MobileBottomNav activeTab="rides" onTabChange={(tab, s) => onNavigate(s)} />
    </div>
  );
}

// Screen 24 — Ride Details
export function Screen24RideDetails({ onNavigate }) {
  const activeDriver = getActiveDriver();
  const ride = GLOBAL_SELECTED_HISTORY_RIDE || {
    id: GLOBAL_ACTIVE_RIDE?.id || 'RX-CURRENT',
    pickup: GLOBAL_PICKUP_LOCATION || 'Pickup Location',
    destination: GLOBAL_DESTINATION_LOCATION || 'Destination Point',
    fare: GLOBAL_ACTIVE_RIDE?.fare || GLOBAL_BARGAIN_FARE || 0,
    driver: activeDriver.name,
    vehicle: activeDriver.vehicle?.model || 'FG DRIVO Sedan',
    ratingGiven: 5,
  };
  const detailEndpoints = resolveRideMapEndpoints({
    ride: ride?.pickupCoords || ride?.destinationCoords ? ride : getActiveRideSnapshot(),
    pickupCoords: GLOBAL_PICKUP_COORDS,
    destinationCoords: GLOBAL_DESTINATION_COORDS,
    pickupName: ride.pickup || GLOBAL_PICKUP_LOCATION,
    destinationName: ride.destination || GLOBAL_DESTINATION_LOCATION,
  });
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button onClick={() => onNavigate('s23_ride_history')} style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>Ride Details</span>
      </div>

      <div style={{ height: '180px', position: 'relative', overflow: 'hidden', flexShrink: 0 }}>
        <MapCanvas
          interactive={false}
          tripState="completed"
          showRoute={true}
          pickup={detailEndpoints.pickup}
          destination={detailEndpoints.destination}
        />
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <div style={{ fontSize: '11px', color: '#16A34A', fontWeight: 800 }}>{(ride.status || 'COMPLETED').toUpperCase()} TRIP</div>
            <div style={{ fontSize: '18px', fontWeight: 900, color: '#24153F' }}>Trip #{ride.id}</div>
          </div>
          <span style={{ fontSize: '22px', fontWeight: 900, color: '#5427A8' }}>₹{ride.fare}</span>
        </div>

        {/* Route Info */}
        <div style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '14px', marginBottom: '14px', border: '1.5px solid #E5DFF0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: '13px' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
            <span style={{ fontWeight: 700, color: '#24153F' }}>{ride.pickup}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
            <div style={{ width: '8px', height: '8px', backgroundColor: '#5427A8' }} />
            <span style={{ fontWeight: 700, color: '#24153F' }}>{ride.destination}</span>
          </div>
        </div>

        {/* Driver Card */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '12px', marginBottom: '16px', border: '1.5px solid #E5DFF0' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '50%', backgroundImage: `url(${activeDriver.avatar})`, backgroundSize: 'cover', border: '2px solid #5427A8' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{ride.driver || activeDriver.name}</div>
            <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{ride.vehicle || 'FG DRIVO Fleet'}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#24153F', backgroundColor: '#F5C400', padding: '3px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 800 }}>
            <Star size={12} fill="#24153F" /> {ride.ratingGiven || '5.0'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => onNavigate('s10_choose_ride')}
            style={{ flex: 1, height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}
          >
            Book Again
          </button>
          <button
            onClick={() => onNavigate('s34_help')}
            style={{ flex: 1, height: '48px', backgroundColor: '#F8F6FD', border: '1.5px solid #5427A8', color: '#5427A8', fontWeight: 800, fontSize: '14px', borderRadius: '12px' }}
          >
            Get Help
          </button>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// PHASE K — SAVED LOCATIONS
// -------------------------------------------------------------

// Screen 25 — Saved Places
export function Screen25SavedPlaces({ onNavigate }) {
  const [places, setPlaces] = useState(SAVED_LOCATIONS);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAddr, setNewAddr] = useState('');

  useEffect(() => {
    RideXAPI.getSavedPlaces()
      .then((res) => {
        if (res && res.places && res.places.length > 0) {
          setPlaces(res.places);
        }
      })
      .catch((err) => console.warn('Using local places fallback:', err));
  }, []);

  const handleAdd = () => {
    if (!newName) return;
    const newPlace = {
      id: `custom-${Date.now()}`,
      type: 'favorite',
      name: newName,
      address: newAddr || 'Bangalore Central, Karnataka',
      coords: { x: 50, y: 50 },
    };

    RideXAPI.addSavedPlace(newPlace).catch((err) => console.warn('Offline add place:', err));
    setPlaces([...places, newPlace]);
    setShowAddModal(false);
    setNewName('');
    setNewAddr('');
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => onNavigate('s29_profile')} style={{ color: '#FFFFFF' }}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '17px', fontWeight: 800 }}>Saved Places</span>
        </div>
        <button onClick={() => setShowAddModal(true)} style={{ color: '#24153F', backgroundColor: '#F5C400', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '13px', fontWeight: 800, padding: '4px 10px', borderRadius: '8px', boxShadow: '0 2px 8px rgba(245, 196, 0, 0.3)' }}>
          <Plus size={16} /> Add
        </button>
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {places.map((place) => (
          <div
            key={place.id}
            style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', padding: '14px', display: 'flex', alignItems: 'center', gap: '14px', border: '1.5px solid #E5DFF0', boxShadow: '0 2px 8px rgba(36,21,63,0.04)' }}
          >
            <div style={{ width: '42px', height: '42px', borderRadius: '12px', backgroundColor: '#F6F1FF', border: '1.5px solid #5427A8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
              {place.type === 'home' ? <Home size={20} /> : place.type === 'work' ? <Briefcase size={20} /> : <Heart size={20} />}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>{place.name}</div>
              <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{place.address}</div>
            </div>
          </div>
        ))}
      </div>

      {showAddModal && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(36,21,63,0.5)', backdropFilter: 'blur(3px)', zIndex: 50, display: 'flex', alignItems: 'flex-end' }}>
          <div style={{ width: '100%', backgroundColor: '#FFFFFF', borderTopLeftRadius: '24px', borderTopRightRadius: '24px', padding: '24px 20px', borderTop: '2px solid #5427A8', boxShadow: '0 -8px 24px rgba(36,21,63,0.2)' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#24153F', marginBottom: '14px' }}>Add New Saved Place</h3>
            <input
              type="text"
              placeholder="Place name (e.g. Gym, Parents' House)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ width: '100%', height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', marginBottom: '10px', outline: 'none', fontSize: '14px', fontWeight: 600 }}
            />
            <input
              type="text"
              placeholder="Address / Landmark"
              value={newAddr}
              onChange={(e) => setNewAddr(e.target.value)}
              style={{ width: '100%', height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', marginBottom: '16px', outline: 'none', fontSize: '14px', fontWeight: 600 }}
            />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => setShowAddModal(false)} style={{ flex: 1, height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', color: '#6B5B7D', fontWeight: 700, border: '1px solid #E5DFF0' }}>Cancel</button>
              <button onClick={handleAdd} style={{ flex: 1, height: '48px', backgroundColor: '#F5C400', color: '#24153F', borderRadius: '12px', fontWeight: 800, boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}>Save Place</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// PHASE L — PAYMENT & WALLET
// -------------------------------------------------------------

// Screen 26 — Payment Methods
export function Screen26PaymentMethods({ onNavigate }) {
  const [methods, setMethods] = useState(WALLET_DATA.paymentMethods);
  const [selected, setSelected] = useState(GLOBAL_SELECTED_PAYMENT || 'pm-upi');

  const handleSelect = (id) => {
    setSelected(id);
    GLOBAL_SELECTED_PAYMENT = id;
  };

  const handleContinue = () => {
    GLOBAL_SELECTED_PAYMENT = selected;
    onNavigate(GLOBAL_PAYMENT_RETURN_SCREEN || 's13_fare_estimate');
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button
          onClick={() => onNavigate(GLOBAL_PAYMENT_RETURN_SCREEN || 's13_fare_estimate')}
          style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
        >
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>Payment Methods</span>
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {methods.map((pm) => {
          const isSelected = selected === pm.id;
          return (
            <div
              key={pm.id}
              onClick={() => handleSelect(pm.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                backgroundColor: isSelected ? '#F6F1FF' : '#F8F6FD',
                borderRadius: '16px',
                padding: '16px',
                border: isSelected ? '2px solid #5427A8' : '1.5px solid #E5DFF0',
                boxShadow: isSelected ? '0 4px 12px rgba(84, 39, 168, 0.1)' : 'none',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <div style={{ width: '42px', height: '42px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1px solid #E5DFF0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                {pm.type === 'UPI' ? <Smartphone size={20} /> : pm.type === 'CARD' ? <CreditCard size={20} /> : pm.type === 'WALLET' ? <WalletIcon size={20} /> : <Banknote size={20} />}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>{pm.title}</span>
                  {pm.isPrimary && (
                    <span style={{ fontSize: '10px', fontWeight: 800, backgroundColor: '#F5C400', color: '#24153F', padding: '2px 6px', borderRadius: '4px' }}>
                      PRIMARY
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{pm.detail}</div>
              </div>
              <div style={{ width: '20px', height: '20px', borderRadius: '50%', border: isSelected ? '5px solid #5427A8' : '2px solid #D8CDF3', backgroundColor: isSelected ? '#FFFFFF' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {isSelected && <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#5427A8' }} />}
              </div>
            </div>
          );
        })}

        <button
          onClick={() => onNavigate('s27_add_card')}
          style={{ height: '50px', backgroundColor: '#F8F6FD', borderRadius: '14px', border: '1.5px dashed #5427A8', color: '#5427A8', fontWeight: 800, fontSize: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '4px', cursor: 'pointer' }}
        >
          <Plus size={18} /> Add New Credit / Debit Card
        </button>
      </div>

      {/* Sticky Bottom Action Bar with Continue Button */}
      <div style={{ padding: '16px 20px', borderTop: '1.5px solid #E5DFF0', backgroundColor: '#FFFFFF', boxShadow: '0 -4px 16px rgba(36, 21, 63, 0.06)' }}>
        <button
          onClick={handleContinue}
          style={{
            width: '100%',
            height: '52px',
            backgroundColor: '#F5C400',
            color: '#24153F',
            fontWeight: 800,
            fontSize: '15px',
            borderRadius: '14px',
            boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <span>Continue</span>
          <ChevronRight size={18} strokeWidth={3} />
        </button>
      </div>
    </div>
  );
}

// Screen 27 — Link Tokenized Payment Gateway / UPI (No Raw Card PAN/CVV Collection)
export function Screen27AddCard({ onNavigate }) {
  const [selectedBrand, setSelectedBrand] = useState('Visa');
  const [last4, setLast4] = useState('');
  const [expiry, setExpiry] = useState('08/29');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleLinkToken = async () => {
    setErr('');
    if (!/^\d{4}$/.test(last4.trim())) {
      setErr('Enter the last 4 digits returned by your gateway vault.');
      return;
    }
    setSaving(true);
    try {
      await RideXAPI.addCard({
        tokenId: `rzp_tok_${Date.now()}_${last4.trim()}`,
        last4: last4.trim(),
        brand: selectedBrand,
        expiry: expiry.trim(),
      });
      setSaving(false);
      onNavigate('s26_payment_methods');
    } catch (e) {
      setSaving(false);
      setErr(e?.message || 'Unable to link tokenized payment method.');
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <button onClick={() => onNavigate('s26_payment_methods')} style={{ color: '#24153F' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800, color: '#24153F' }}>Link Tokenized Card / UPI</span>
      </div>

      <div style={{ flex: 1 }}>
        <div style={{ padding: '16px', borderRadius: '16px', backgroundColor: '#F3EFF9', border: '1px solid #D8CDF3', marginBottom: '18px' }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: '#5427A8', marginBottom: '4px' }}>
            PCI-DSS Hosted Tokenization Mode
          </div>
          <div style={{ fontSize: '12px', color: '#4B3C66', lineHeight: 1.45 }}>
            For your security, full card numbers and CVV are never collected or stored in the FG DRIVO app. Pay directly via UPI or hosted Razorpay checkout during trips.
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <select
            value={selectedBrand}
            onChange={(e) => setSelectedBrand(e.target.value)}
            style={{ height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', fontWeight: 600, fontSize: '14px' }}
          >
            <option value="Visa">Visa (Tokenized)</option>
            <option value="Mastercard">Mastercard (Tokenized)</option>
            <option value="RuPay">RuPay (Tokenized)</option>
          </select>
          <input
            type="text"
            maxLength={4}
            inputMode="numeric"
            placeholder="Last 4 digits only (e.g. 4289)"
            value={last4}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
            style={{ height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', fontWeight: 600, fontSize: '14px', outline: 'none' }}
          />
          <input
            type="text"
            maxLength={5}
            placeholder="Expiry MM/YY"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            style={{ height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', fontWeight: 600, fontSize: '14px', outline: 'none' }}
          />
          {err && <div style={{ color: '#EF4444', fontSize: '12px', fontWeight: 700 }}>{err}</div>}
        </div>
      </div>

      <button
        disabled={saving}
        onClick={handleLinkToken}
        style={{ width: '100%', height: '52px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '15px', borderRadius: '14px', boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)' }}
      >
        {saving ? 'Linking Token...' : 'Link Tokenized Reference'}
      </button>
    </div>
  );
}

// Screen 28 — Wallet
export function Screen28Wallet({ onNavigate }) {
  const [balance, setBalance] = useState(() => {
    const u = getStoredUser();
    const bal = typeof u?.walletBalance === 'number' ? u.walletBalance : 0.0;
    return (bal === 250 || bal === 195) ? 0.0 : bal;
  });
  const [transactions, setTransactions] = useState([]);

  // UPI Topup Details Modal State
  const [isUpiModalOpen, setIsUpiModalOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState(500);
  const [customAmountStr, setCustomAmountStr] = useState('500');
  const [selectedUpiApp, setSelectedUpiApp] = useState('gpay'); // 'gpay' | 'phonepe' | 'paytm' | 'vpa'
  const [vpaId, setVpaId] = useState('');
  const [vpaError, setVpaError] = useState('');
  const [isProcessingUpi, setIsProcessingUpi] = useState(false);
  const [upiSuccessReceipt, setUpiSuccessReceipt] = useState(null);

  useEffect(() => {
    RideXAPI.getWallet()
      .then((w) => {
        if (w && typeof w.balance === 'number') {
          const txs = Array.isArray(w.transactions) ? w.transactions : [];
          const hasCredit = txs.some(t => t.type === 'credit');
          const finalBal = (!hasCredit && (w.balance === 250 || w.balance === 195 || txs.length === 0)) ? 0.0 : w.balance;
          setBalance(finalBal);
          setTransactions(txs);
          const u = getStoredUser();
          if (u && (u.walletBalance === 250 || u.walletBalance === 195)) {
            saveStoredUser({ ...u, walletBalance: finalBal });
          }
        }
      })
      .catch((err) => console.warn('Using local wallet data:', err));
  }, []);

  const openUpiTopup = (amt) => {
    setTopupAmount(amt);
    setCustomAmountStr(String(amt));
    setVpaError('');
    setUpiSuccessReceipt(null);
    setIsUpiModalOpen(true);
  };

  const handleProceedUpiPayment = async () => {
    const amtNum = parseFloat(customAmountStr) || topupAmount;
    if (!amtNum || amtNum <= 0) {
      setVpaError('Please enter a valid top-up amount');
      return;
    }

    let upiIdentifier = '';
    if (selectedUpiApp === 'vpa') {
      const trimmedVpa = vpaId.trim();
      if (!trimmedVpa || !trimmedVpa.includes('@')) {
        setVpaError('Please enter a valid UPI VPA ID (e.g. yourname@okaxis)');
        return;
      }
      upiIdentifier = trimmedVpa;
    } else {
      upiIdentifier = selectedUpiApp === 'gpay'
        ? 'Google Pay UPI'
        : selectedUpiApp === 'phonepe'
          ? 'PhonePe UPI'
          : 'Paytm UPI';
    }

    setVpaError('');
    setIsProcessingUpi(true);

    try {
      const order = await RideXAPI.createWalletOrder(amtNum);
      if (!order || !order.orderId || !order.keyId) {
        throw new Error('Unable to initialize verified payment order.');
      }

      const loadRazorpay = () =>
        new Promise((resolve, reject) => {
          if (typeof window !== 'undefined' && window.Razorpay) return resolve(window.Razorpay);
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay Checkout SDK unavailable.')));
          s.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK.'));
          document.body.appendChild(s);
        });

      const RazorpaySDK = await loadRazorpay();
      const currentUser = getStoredUser();

      const rzp = new RazorpaySDK({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: 'FG DRIVO',
        description: 'FG DRIVO Wallet Top-Up',
        order_id: order.orderId,
        prefill: {
          name: currentUser?.name || '',
          email: currentUser?.email || '',
          contact: currentUser?.phone || '',
        },
        handler: async (paymentResp) => {
          try {
            const verified = await RideXAPI.topupWallet({
              razorpay_order_id: paymentResp.razorpay_order_id,
              razorpay_payment_id: paymentResp.razorpay_payment_id,
              razorpay_signature: paymentResp.razorpay_signature,
              upiId: upiIdentifier,
            });
            setIsProcessingUpi(false);
            setBalance(verified.newBalance);
            if (verified.transaction) {
              setTransactions((prev) => [verified.transaction, ...prev]);
            }
            const u = getStoredUser();
            if (u) saveStoredUser({ ...u, walletBalance: verified.newBalance });
            try { sounds.play('success'); } catch (e) { }
            setUpiSuccessReceipt({
              amount: verified.transaction?.amount || amtNum,
              upiId: upiIdentifier,
              utr: verified.utr || verified.transaction?.gatewayRef || paymentResp.razorpay_payment_id,
              date: verified.transaction?.date || ('Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
            });
          } catch (verifyErr) {
            setIsProcessingUpi(false);
            setVpaError(verifyErr?.message || 'Payment verification failed — no wallet credit applied.');
          }
        },
        modal: {
          ondismiss: () => {
            setIsProcessingUpi(false);
          },
        },
      });
      rzp.on('payment.failed', (resp) => {
        setIsProcessingUpi(false);
        setVpaError(resp?.error?.description || 'Payment did not complete — no amount was added.');
      });
      rzp.open();
    } catch (err) {
      setIsProcessingUpi(false);
      setVpaError(err?.message || 'Wallet top-up requires a live verified payment gateway.');
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', position: 'relative' }}>
      {/* Top Header */}
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => onNavigate('s07_home')} aria-label="Back to Home" style={{ color: '#FFFFFF', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, minWidth: '48px', minHeight: '48px' }}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '18px', fontWeight: 800 }}>{tr('FG DRIVO Wallet')}</span>
        </div>
        <button onClick={() => onNavigate('s26_payment_methods')} style={{ minHeight: '48px', color: '#24153F', backgroundColor: '#F5C400', fontSize: '12px', fontWeight: 800, padding: '0 14px', borderRadius: '10px', border: 'none', cursor: 'pointer' }}>
          {tr('Manage')}
        </button>
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto' }}>
        {/* Balance Card (Purple + Violet Gradient with Yellow 25% Balance) */}
        <div style={{ background: 'linear-gradient(135deg, #24153F 0%, #5427A8 100%)', borderRadius: '20px', padding: '22px', border: '1.5px solid rgba(245, 196, 0, 0.3)', boxShadow: '0 8px 24px rgba(84, 39, 168, 0.25)', marginBottom: '20px', color: '#FFFFFF' }}>
          <div style={{ fontSize: '12px', color: '#E5DFF0', fontWeight: 600 }}>{tr('CURRENT BALANCE')}</div>
          <div style={{ fontSize: '36px', fontWeight: 900, color: '#F5C400', margin: '4px 0 16px' }}>₹{balance.toFixed(2)}</div>

          {/* Quick Top-up Chips with UPI Prompt */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11px', color: '#E5DFF0', fontWeight: 700 }}>ADD MONEY VIA UPI:</span>
            <span style={{ fontSize: '10px', color: '#F5C400', fontWeight: 700 }}>Instant 0% Fee</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '10px' }}>
            {[500, 1000, 2000].map((amt) => (
              <button
                key={amt}
                onClick={() => openUpiTopup(amt)}
                style={{ minHeight: '48px', backgroundColor: '#FFFFFF', borderRadius: '10px', fontSize: '13px', fontWeight: 800, color: '#5427A8', border: 'none', boxShadow: '0 2px 6px rgba(0,0,0,0.1)', cursor: 'pointer' }}
              >
                +₹{amt}
              </button>
            ))}
          </div>

          <button
            onClick={() => openUpiTopup(500)}
            style={{
              width: '100%',
              minHeight: '48px',
              backgroundColor: 'rgba(255, 255, 255, 0.15)',
              border: '1px dashed rgba(245, 196, 0, 0.5)',
              borderRadius: '10px',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              cursor: 'pointer',
            }}
          >
            <Smartphone size={15} color="#F5C400" />
            <span>Enter Custom UPI Top-Up Amount</span>
          </button>
        </div>

        {/* Transactions List */}
        <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '12px' }}>
          RECENT TRANSACTIONS
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {transactions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 16px', color: '#6B5B7D', backgroundColor: '#F8F6FD', borderRadius: '14px', border: '1px dashed #E5DFF0' }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F', marginBottom: '4px' }}>No Transactions Yet</div>
              <div style={{ fontSize: '12px' }}>Your wallet top-ups and ride payments will appear here.</div>
            </div>
          ) : (
            transactions.map((txn) => (
              <div
                key={txn.id}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '12px 14px', border: '1px solid #E5DFF0', gap: '10px' }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#24153F' }}>{txn.title}</div>
                  <div style={{ fontSize: '11px', color: '#6B5B7D', marginTop: '2px' }}>
                    {txn.date || 'Recent'}
                    {(txn.utr || txn.gatewayRef) ? ` • Ref: ${String(txn.utr || txn.gatewayRef).slice(0, 16)}` : ''}
                  </div>
                  {txn.status && (
                    <span style={{ display: 'inline-block', marginTop: '4px', fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '99px', backgroundColor: txn.type === 'credit' ? '#DCFCE7' : '#EDE9FE', color: txn.type === 'credit' ? '#15803D' : '#5427A8' }}>
                      {txn.status}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: txn.type === 'credit' ? '#16A34A' : '#24153F', whiteSpace: 'nowrap' }}>
                  {txn.type === 'credit' ? `+₹${Math.abs(Number(txn.amount) || 0)}` : `-₹${Math.abs(Number(txn.amount) || 0)}`}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <MobileBottomNav activeTab="wallet" onTabChange={(tab, s) => onNavigate(s)} />

      {/* ----------------- INTERACTIVE UPI DETAILS TOP-UP MODAL ----------------- */}
      {isUpiModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 0,
          }}
          onClick={() => {
            if (!isProcessingUpi) setIsUpiModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '440px',
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: '28px',
              borderTopRightRadius: '28px',
              padding: '24px 20px 32px',
              boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              animation: 'slideUpSheet 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            {/* Pill drag bar */}
            <div style={{ width: '40px', height: '4px', backgroundColor: '#CBD5E1', borderRadius: '999px', margin: '0 auto 16px' }} />

            {upiSuccessReceipt ? (
              /* Success View */
              <div style={{ textAlign: 'center', padding: '10px 0' }}>
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    backgroundColor: '#DCFCE7',
                    color: '#16A34A',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 14px',
                    boxShadow: '0 4px 16px rgba(22, 163, 74, 0.25)',
                  }}
                >
                  <CheckCircle2 size={36} />
                </div>
                <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', margin: '0 0 6px' }}>
                  UPI Payment Successful!
                </h3>
                <p style={{ fontSize: '13px', color: '#64748B', margin: '0 0 16px' }}>
                  ₹{upiSuccessReceipt.amount.toFixed(2)} credited instantly to your FG DRIVO Wallet.
                </p>

                <div style={{ backgroundColor: '#F8FAFC', borderRadius: '16px', padding: '14px 16px', border: '1px solid #E2E8F0', marginBottom: '20px', textAlign: 'left' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
                    <span style={{ color: '#64748B' }}>Payment Mode:</span>
                    <span style={{ fontWeight: 700, color: '#0F172A' }}>{upiSuccessReceipt.upiId}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
                    <span style={{ color: '#64748B' }}>UPI Ref / UTR:</span>
                    <span style={{ fontWeight: 700, color: '#0F172A' }}>{upiSuccessReceipt.utr}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ color: '#64748B' }}>Updated Balance:</span>
                    <span style={{ fontWeight: 800, color: '#16A34A' }}>₹{balance.toFixed(2)}</span>
                  </div>
                </div>

                <button
                  onClick={() => setIsUpiModalOpen(false)}
                  style={{
                    width: '100%',
                    height: '48px',
                    backgroundColor: '#5427A8',
                    color: '#FFFFFF',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '15px',
                    border: 'none',
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px rgba(84, 39, 168, 0.3)',
                  }}
                >
                  Done & View Wallet
                </button>
              </div>
            ) : (
              /* UPI Form View */
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <div>
                    <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                      Add Money via UPI
                    </h3>
                    <p style={{ fontSize: '12px', color: '#64748B', margin: '2px 0 0' }}>
                      Instant bank-to-wallet transfer with 0% fee
                    </p>
                  </div>
                  <button
                    disabled={isProcessingUpi}
                    onClick={() => setIsUpiModalOpen(false)}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      backgroundColor: '#F1F5F9',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#64748B',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Amount Input Box */}
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '6px', display: 'block' }}>
                    TOP-UP AMOUNT (INR)
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      backgroundColor: '#F8FAFC',
                      borderRadius: '14px',
                      border: '2px solid #5427A8',
                      padding: '0 16px',
                      height: '52px',
                      boxShadow: '0 2px 8px rgba(84, 39, 168, 0.08)',
                    }}
                  >
                    <span style={{ fontSize: '24px', fontWeight: 800, color: '#5427A8', marginRight: '6px' }}>₹</span>
                    <input
                      type="number"
                      value={customAmountStr}
                      disabled={isProcessingUpi}
                      onChange={(e) => {
                        setCustomAmountStr(e.target.value);
                        setTopupAmount(parseFloat(e.target.value) || 0);
                        setVpaError('');
                      }}
                      placeholder="Enter amount"
                      style={{
                        width: '100%',
                        fontSize: '22px',
                        fontWeight: 800,
                        color: '#0F172A',
                        backgroundColor: 'transparent',
                        border: 'none',
                        outline: 'none',
                      }}
                    />
                  </div>

                  {/* Preset Amount Chips */}
                  <div className="no-scrollbar" style={{ display: 'flex', gap: '6px', marginTop: '8px', overflowX: 'auto', paddingBottom: '2px' }}>
                    {[200, 500, 1000, 2000, 5000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={isProcessingUpi}
                        onClick={() => {
                          setTopupAmount(preset);
                          setCustomAmountStr(String(preset));
                          setVpaError('');
                        }}
                        style={{
                          backgroundColor: String(preset) === customAmountStr ? '#5427A8' : '#F1F5F9',
                          color: String(preset) === customAmountStr ? '#FFFFFF' : '#334155',
                          borderRadius: '8px',
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: 700,
                          border: 'none',
                          cursor: 'pointer',
                          flexShrink: 0,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        +₹{preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* UPI Options Selection */}
                <div style={{ marginBottom: '18px' }}>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '8px', display: 'block' }}>
                    SELECT UPI DETAILS / APP
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {/* Google Pay */}
                    <div
                      onClick={() => {
                        if (!isProcessingUpi) {
                          setSelectedUpiApp('gpay');
                          setVpaError('');
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        border: selectedUpiApp === 'gpay' ? '2px solid #5427A8' : '1px solid #E2E8F0',
                        backgroundColor: selectedUpiApp === 'gpay' ? '#F6F1FF' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#4285F4', fontSize: '16px' }}>
                          G
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>Google Pay UPI</div>
                          <div style={{ fontSize: '11px', color: '#64748B' }}>Fast one-tap UPI approval</div>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="upi_mode"
                        checked={selectedUpiApp === 'gpay'}
                        onChange={() => setSelectedUpiApp('gpay')}
                        style={{ accentColor: '#5427A8', width: '18px', height: '18px' }}
                      />
                    </div>

                    {/* PhonePe */}
                    <div
                      onClick={() => {
                        if (!isProcessingUpi) {
                          setSelectedUpiApp('phonepe');
                          setVpaError('');
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        border: selectedUpiApp === 'phonepe' ? '2px solid #5427A8' : '1px solid #E2E8F0',
                        backgroundColor: selectedUpiApp === 'phonepe' ? '#F6F1FF' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#5F259F', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '16px' }}>
                          पे
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>PhonePe UPI</div>
                          <div style={{ fontSize: '11px', color: '#64748B' }}>Pay via linked PhonePe account</div>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="upi_mode"
                        checked={selectedUpiApp === 'phonepe'}
                        onChange={() => setSelectedUpiApp('phonepe')}
                        style={{ accentColor: '#5427A8', width: '18px', height: '18px' }}
                      />
                    </div>

                    {/* Paytm UPI */}
                    <div
                      onClick={() => {
                        if (!isProcessingUpi) {
                          setSelectedUpiApp('paytm');
                          setVpaError('');
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        border: selectedUpiApp === 'paytm' ? '2px solid #5427A8' : '1px solid #E2E8F0',
                        backgroundColor: selectedUpiApp === 'paytm' ? '#F6F1FF' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#00BAF2', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '11px' }}>
                          Paytm
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>Paytm UPI</div>
                          <div style={{ fontSize: '11px', color: '#64748B' }}>Direct bank or Paytm Payments Bank</div>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="upi_mode"
                        checked={selectedUpiApp === 'paytm'}
                        onChange={() => setSelectedUpiApp('paytm')}
                        style={{ accentColor: '#5427A8', width: '18px', height: '18px' }}
                      />
                    </div>

                    {/* Enter Custom UPI ID (VPA) */}
                    <div
                      onClick={() => {
                        if (!isProcessingUpi) {
                          setSelectedUpiApp('vpa');
                          setVpaError('');
                        }
                      }}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '14px',
                        border: selectedUpiApp === 'vpa' ? '2px solid #5427A8' : '1px solid #E2E8F0',
                        backgroundColor: selectedUpiApp === 'vpa' ? '#F6F1FF' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: selectedUpiApp === 'vpa' ? '10px' : '0' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#F8FAFC', border: '1px solid #CBD5E1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5427A8' }}>
                            <Smartphone size={18} />
                          </div>
                          <div>
                            <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>Enter UPI ID / VPA</div>
                            <div style={{ fontSize: '11px', color: '#64748B' }}>BHIM, Cred, Amazon Pay or Any Bank UPI</div>
                          </div>
                        </div>
                        <input
                          type="radio"
                          name="upi_mode"
                          checked={selectedUpiApp === 'vpa'}
                          onChange={() => setSelectedUpiApp('vpa')}
                          style={{ accentColor: '#5427A8', width: '18px', height: '18px' }}
                        />
                      </div>

                      {/* VPA Input Field */}
                      {selectedUpiApp === 'vpa' && (
                        <div onClick={(e) => e.stopPropagation()} style={{ marginTop: '8px' }}>
                          <input
                            type="text"
                            value={vpaId}
                            disabled={isProcessingUpi}
                            onChange={(e) => {
                              setVpaId(e.target.value);
                              setVpaError('');
                            }}
                            placeholder="e.g. mobile@upi or yourname@okaxis"
                            style={{
                              width: '100%',
                              height: '42px',
                              backgroundColor: '#FFFFFF',
                              border: '1.5px solid #CBD5E1',
                              borderRadius: '10px',
                              padding: '0 12px',
                              fontSize: '13px',
                              fontWeight: 600,
                              color: '#0F172A',
                              outline: 'none',
                              boxSizing: 'border-box',
                            }}
                          />

                          {/* Quick Extension Chips */}
                          <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                            {['@okaxis', '@paytm', '@ybl', '@okhdfcbank', '@ibl'].map((ext) => (
                              <button
                                key={ext}
                                type="button"
                                disabled={isProcessingUpi}
                                onClick={() => {
                                  const prefix = vpaId.includes('@') ? vpaId.split('@')[0] : vpaId;
                                  setVpaId((prefix || 'rider') + ext);
                                  setVpaError('');
                                }}
                                style={{
                                  backgroundColor: '#E2E8F0',
                                  border: 'none',
                                  borderRadius: '6px',
                                  padding: '3px 8px',
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  color: '#334155',
                                  cursor: 'pointer',
                                }}
                              >
                                {ext}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {vpaError && (
                  <div style={{ padding: '8px 12px', backgroundColor: '#FEE2E2', borderRadius: '10px', color: '#DC2626', fontSize: '12px', fontWeight: 600, marginBottom: '14px', border: '1px solid #FCA5A5' }}>
                    {vpaError}
                  </div>
                )}

                {/* Trust Badge */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '11px', color: '#64748B', marginBottom: '16px' }}>
                  <ShieldCheck size={14} color="#16A34A" />
                  <span>100% Encrypted via NPCI Unified Payments Interface</span>
                </div>

                {/* Action CTA */}
                <button
                  disabled={isProcessingUpi}
                  onClick={handleProceedUpiPayment}
                  style={{
                    width: '100%',
                    height: '50px',
                    backgroundColor: isProcessingUpi ? '#A78BFA' : '#5427A8',
                    color: '#FFFFFF',
                    borderRadius: '14px',
                    fontWeight: 800,
                    fontSize: '15px',
                    border: 'none',
                    cursor: isProcessingUpi ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    boxShadow: '0 4px 16px rgba(84, 39, 168, 0.3)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isProcessingUpi ? (
                    <>
                      <span className="soundwave-bar" style={{ width: '4px', backgroundColor: '#FFFFFF' }} />
                      <span>Requesting Approval from UPI...</span>
                    </>
                  ) : (
                    <>
                      <span>Pay ₹{customAmountStr || topupAmount} via UPI</span>
                      <ArrowRight size={17} strokeWidth={2.5} />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// PHASE M — PROFILE
// -------------------------------------------------------------

// Screen 29 — Profile Hub
export function Screen29Profile({ onNavigate }) {
  const [settings] = useAppSettings();
  const currentUser = getStoredUser();
  const accountMenu = [
    { title: tr('Personal Information', settings.language), icon: User, screen: 's30_edit_profile', desc: 'Name, phone, email & preferences' },
    { title: tr('Payment Methods', settings.language), icon: CreditCard, screen: 's26_payment_methods', desc: 'Cards, UPI & Net Banking' },
    { title: tr('Saved Places', settings.language), icon: MapPin, screen: 's25_saved_places', desc: 'Home, Work & favorites' },
    { title: tr('Emergency Contacts', settings.language), icon: Shield, screen: 's32_emergency_contacts', desc: 'Trusted contacts & SOS' },
    { title: tr('Safety Center', settings.language), icon: ShieldAlert, screen: 's31_safety', desc: 'Ride insurance & safety tools' },
    { title: tr('Notifications', settings.language), icon: Bell, screen: 's33_notifications', desc: 'Alerts, updates & receipts' },
    { title: tr('App Settings', settings.language), icon: SettingsIcon, screen: 's35_settings', desc: 'Language, dark mode & permissions' },
  ];

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#F4F7FC',
        position: 'relative',
        minHeight: '100%',
        overflowX: 'hidden',
      }}
    >
      {/* ----------------- TOP HEADER ----------------- */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 16px',
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          position: 'sticky',
          top: 0,
          zIndex: 30,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => onNavigate('s07_home')}
            aria-label="Back to Home"
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#0F172A',
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={19} />
          </button>
          <div>
            <h1 style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
              {tr('Customer Profile Hub', settings.language)}
            </h1>
            <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
              Manage wallet, history & support
            </span>
          </div>
        </div>

        <button
          onClick={() => onNavigate('s30_edit_profile')}
          style={{
            minHeight: '48px',
            padding: '0 14px',
            borderRadius: '12px',
            backgroundColor: '#EEF2FF',
            border: '1px solid #C7D2FE',
            color: '#4F46E5',
            fontSize: '12.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            cursor: 'pointer',
          }}
        >
          <Edit3 size={14} />
          <span>{tr('Edit', settings.language)}</span>
        </button>
      </div>

      <div style={{ flex: 1, padding: '14px 14px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* ----------------- USER PROFILE HERO CARD ----------------- */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            padding: '16px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
          }}
        >
          <div style={{ position: 'relative' }}>
            <UserAvatar user={currentUser} size={58} border="3px solid #3B82F6" />
            <div
              style={{
                position: 'absolute',
                bottom: '2px',
                right: '2px',
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                backgroundColor: '#10B981',
                border: '2px solid #FFFFFF',
              }}
            />
          </div>

          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>
                {currentUser.name}
              </span>
              <span style={{ fontSize: '16px' }}>👋</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '1px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>
                {currentUser.phone}
              </span>
              {(currentUser.isGoogleVerified !== false || currentUser.name === 'Google User' || currentUser.email?.includes('gmail')) && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    color: '#2563EB',
                    backgroundColor: '#EFF6FF',
                    padding: '1px 6px',
                    borderRadius: '6px',
                    border: '1px solid #BFDBFE',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                  }}
                >
                  <svg width="10" height="10" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                  Google Verified
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: '#FEF3C7',
                  color: '#92400E',
                  padding: '3px 8px',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontWeight: 800,
                }}
              >
                <Star size={11} fill="#F59E0B" color="#F59E0B" />
                <span>{currentUser.rating || 5.0} Rating</span>
              </div>
              <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>• {currentUser.totalRides || 0} Safe Rides</span>
            </div>
          </div>
        </div>

        {/* ----------------- 1. WALLET BALANCE CARD (MOVED HERE) ----------------- */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            padding: '16px',
            border: '1.5px solid #DBEAFE',
            boxShadow: '0 4px 18px rgba(37, 99, 235, 0.08)',
            background: 'linear-gradient(135deg, #FFFFFF 0%, #EFF6FF 100%)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, #3B82F6 0%, #1D4ED8 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#FFFFFF',
                  boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
                }}
              >
                <WalletIcon size={22} />
              </div>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#3B82F6', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                  Wallet Balance
                </div>
                <div style={{ fontSize: '24px', fontWeight: 900, color: '#0F172A', lineHeight: 1.1 }}>
                  ₹ {(typeof currentUser.walletBalance === 'number' ? currentUser.walletBalance : 0).toFixed(2)}
                </div>
              </div>
            </div>

            <button
              onClick={() => onNavigate('s28_wallet')}
              style={{
                minHeight: '48px',
                backgroundColor: '#2563EB',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '0 14px',
                fontSize: '12.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                boxShadow: '0 3px 10px rgba(37, 99, 235, 0.3)',
              }}
            >
              <Plus size={15} strokeWidth={2.8} />
              <span>{tr('Add Money', settings.language)}</span>
            </button>
          </div>

          <div
            style={{
              paddingTop: '10px',
              borderTop: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11px',
              color: '#64748B',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <ShieldCheck size={13} color="#10B981" /> 100% Secure FG DRIVO Pay
            </span>
            <span
              onClick={() => onNavigate('s28_wallet')}
              style={{ color: '#2563EB', fontWeight: 700, cursor: 'pointer' }}
            >
              View Statement &rarr;
            </span>
          </div>
        </div>

        {/* ----------------- 2 & 3. HISTORY & SUPPORT QUICK TILES ----------------- */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          {/* History Card (Moved Here) */}
          <div
            onClick={() => onNavigate('s23_ride_history')}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              padding: '14px',
              border: '1px solid #E2E8F0',
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.03)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              transition: 'transform 0.15s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  backgroundColor: '#EEF2FF',
                  color: '#4F46E5',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Clock size={20} strokeWidth={2.2} />
              </div>
              <ChevronRight size={16} color="#94A3B8" />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>Ride History</div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500, marginTop: '2px' }}>
                Past trips & receipts
              </div>
            </div>
          </div>

          {/* Support Card (Moved Here) */}
          <div
            onClick={() => onNavigate('s34_help')}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              padding: '14px',
              border: '1px solid #E2E8F0',
              boxShadow: '0 2px 10px rgba(0, 0, 0, 0.03)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              transition: 'transform 0.15s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  backgroundColor: '#EFF6FF',
                  color: '#2563EB',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Headphones size={20} strokeWidth={2.2} />
              </div>
              <ChevronRight size={16} color="#94A3B8" />
            </div>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>{tr('Help & Support', settings.language)}</div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500, marginTop: '2px' }}>
                24/7 Live chat & FAQ
              </div>
            </div>
          </div>
        </div>

        {/* ----------------- ACCOUNT SETTINGS LIST ----------------- */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            padding: '8px 12px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.03)',
          }}
        >
          <div style={{ padding: '8px 6px 6px', fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
            Account & Preferences
          </div>
          {accountMenu.map((m, idx) => {
            const Icon = m.icon;
            return (
              <div
                key={idx}
                onClick={() => onNavigate(m.screen)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '11px 8px',
                  borderRadius: '12px',
                  cursor: 'pointer',
                  borderBottom: idx === accountMenu.length - 1 ? 'none' : '1px solid #F1F5F9',
                }}
              >
                <div
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '10px',
                    backgroundColor: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#4F46E5',
                    flexShrink: 0,
                  }}
                >
                  <Icon size={17} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#1E293B' }}>{m.title}</div>
                  <div style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 500 }}>{m.desc}</div>
                </div>
                <ChevronRight size={15} color="#94A3B8" />
              </div>
            );
          })}
        </div>
      </div>

      <MobileBottomNav activeTab="profile" onNavigate={onNavigate} />
    </div>
  );
}

// Screen 30 — Edit Profile
export function Screen30EditProfile({ onNavigate }) {
  const initialUser = getStoredUser();
  const [name, setName] = useState(initialUser.name || '');
  const [phone] = useState(initialUser.phone || '');
  const [email, setEmail] = useState(initialUser.email || '');
  const [avatar, setAvatar] = useState(initialUser.avatar || '');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showPhotoSheet, setShowPhotoSheet] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [googleEmailNoticeSent, setGoogleEmailNoticeSent] = useState(false);
  const [photoToast, setPhotoToast] = useState('');
  const [isGoogleVerified, setIsGoogleVerified] = useState(
    initialUser.isGoogleVerified !== false
  );

  const galleryInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const PRESET_AVATARS = [
    { id: 'av1', label: 'Cool Rider', color: '#2563EB', icon: '🕶️' },
    { id: 'av2', label: 'Executive', color: '#059669', icon: '👔' },
    { id: 'av3', label: 'Navigator', color: '#D97706', icon: '🧭' },
    { id: 'av4', label: 'VIP Gold', color: '#B45309', icon: '⭐' },
    { id: 'av5', label: 'Cyber Speed', color: '#7C3AED', icon: '⚡' },
    { id: 'av6', label: 'City Star', color: '#DB2777', icon: '🏙️' },
  ];

  const compressAndSetPhoto = (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Please select an image smaller than 10MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const src = ev.target?.result;
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 320;
        let w = img.width;
        let h = img.height;
        if (w > h) {
          if (w > maxDim) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          }
        } else {
          if (h > maxDim) {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.85);
        setAvatar(compressedBase64);
        setPhotoToast('Profile photo updated from Gallery!');
        setTimeout(() => setPhotoToast(''), 3000);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      compressAndSetPhoto(file);
    }
    e.target.value = '';
  };

  const selectPreset = (preset) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="${preset.color}"/><text x="100" y="125" font-size="90" text-anchor="middle" dominant-baseline="middle">${preset.icon}</text></svg>`;
    const base64 = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    setAvatar(base64);
    setShowPhotoSheet(false);
    setPhotoToast(`Selected ${preset.label} avatar!`);
    setTimeout(() => setPhotoToast(''), 3000);
  };

  const handleVerifyGoogle = () => {
    setShowGoogleModal(true);
    setGoogleEmailNoticeSent(false);
  };

  const handleSendGoogleLink = () => {
    setGoogleEmailNoticeSent(true);
    setIsGoogleVerified(true);
    const cur = getStoredUser();
    saveStoredUser({ ...cur, email, isGoogleVerified: true });
    try {
      RideXAPI.updateProfile({ ...cur, email, isGoogleVerified: true });
    } catch (e) { }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    saveStoredUser({ name, phone, email, avatar, isGoogleVerified });
    try {
      await RideXAPI.updateProfile({ name, phone, email, avatar, isGoogleVerified });
    } catch (err) {
      console.warn('Profile sync fallback:', err.message);
    }
    setIsSaving(false);
    setSaveSuccess(true);
    setTimeout(() => {
      onNavigate('s29_profile');
    }, 500);
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', padding: '20px', position: 'relative' }}>
      {/* Hidden Gallery Input */}
      <input
        type="file"
        ref={galleryInputRef}
        onChange={handlePhotoUpload}
        accept="image/*"
        style={{ display: 'none' }}
      />

      {/* Hidden Camera Input */}
      <input
        type="file"
        ref={cameraInputRef}
        onChange={handlePhotoUpload}
        accept="image/*"
        capture="user"
        style={{ display: 'none' }}
      />

      {/* Top Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <button
          type="button"
          onClick={() => onNavigate('s29_profile')}
          style={{ background: 'none', border: 'none', color: '#24153F', cursor: 'pointer', padding: 0 }}
        >
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800, color: '#24153F' }}>Personal Information</span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingBottom: '16px' }}>
        {/* Avatar Section with Gallery Quick Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '22px' }}>
          <div
            style={{ position: 'relative', cursor: 'pointer' }}
            onClick={() => setShowPhotoSheet(true)}
            title="Tap to change photo"
          >
            <UserAvatar user={{ name, avatar }} size={80} border="3px solid #5427A8" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowPhotoSheet(true);
              }}
              title="Change Profile Photo"
              style={{
                position: 'absolute',
                bottom: 0,
                right: 0,
                width: '30px',
                height: '30px',
                borderRadius: '50%',
                backgroundColor: '#F5C400',
                color: '#24153F',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2.5px solid #FFFFFF',
                boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                cursor: 'pointer',
              }}
            >
              <Edit3 size={15} />
            </button>
          </div>

          <span style={{ fontSize: '11px', color: '#6B5B7D', marginTop: '8px', fontWeight: 600 }}>
            Tap photo or pencil to change
          </span>

          {/* Quick One-Tap Gallery & Camera Pills */}
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              style={{
                padding: '6px 14px',
                borderRadius: '20px',
                backgroundColor: '#EEF2FF',
                border: '1.5px solid #C7D2FE',
                color: '#4338CA',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              <ImageIcon size={14} color="#4F46E5" />
              <span>Choose from Gallery</span>
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              style={{
                padding: '6px 14px',
                borderRadius: '20px',
                backgroundColor: '#FEF3C7',
                border: '1.5px solid #FDE68A',
                color: '#92400E',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              <Camera size={14} color="#D97706" />
              <span>Camera</span>
            </button>
          </div>

          {photoToast && (
            <div
              style={{
                marginTop: '10px',
                padding: '6px 14px',
                borderRadius: '12px',
                backgroundColor: '#DCFCE7',
                color: '#166534',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
              }}
            >
              <CheckCircle2 size={14} /> {photoToast}
            </div>
          )}
        </div>

        {/* Input Fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Full Name */}
          <div>
            <label style={{ fontSize: '11px', color: '#5427A8', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
              FULL NAME
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your Full Name"
              style={{
                width: '100%',
                height: '48px',
                backgroundColor: '#F8F6FD',
                borderRadius: '12px',
                border: '1.5px solid #E5DFF0',
                padding: '0 14px',
                color: '#24153F',
                fontWeight: 600,
                fontSize: '14px',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Phone Number (Verified) */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label style={{ fontSize: '11px', color: '#5427A8', fontWeight: 700 }}>PHONE NUMBER</label>
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#16A34A', display: 'flex', alignItems: 'center', gap: '3px' }}>
                <CheckCircle2 size={13} /> Verified
              </span>
            </div>
            <input
              type="text"
              value={phone}
              disabled
              style={{
                width: '100%',
                height: '48px',
                backgroundColor: '#F1EDF9',
                borderRadius: '12px',
                border: '1.5px solid #DDD6FE',
                padding: '0 14px',
                color: '#4B5563',
                fontWeight: 600,
                fontSize: '14px',
                outline: 'none',
                cursor: 'not-allowed',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Email Address with Google Verification Status */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label style={{ fontSize: '11px', color: '#5427A8', fontWeight: 700 }}>EMAIL ADDRESS</label>
              {isGoogleVerified ? (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#2563EB',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    backgroundColor: '#EFF6FF',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    border: '1px solid #BFDBFE',
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                  Google Verified ✓
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleVerifyGoogle}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#4F46E5',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: 0,
                  }}
                >
                  <ShieldCheck size={13} color="#4F46E5" /> Verify with Google
                </button>
              )}
            </div>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@fgdrivo.com"
              style={{
                width: '100%',
                height: '48px',
                backgroundColor: '#F8F6FD',
                borderRadius: '12px',
                border: '1.5px solid #E5DFF0',
                padding: '0 14px',
                color: '#24153F',
                fontWeight: 600,
                fontSize: '14px',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />

            {/* Google Verification Interactive Card */}
            <div
              style={{
                marginTop: '10px',
                padding: '12px 14px',
                borderRadius: '12px',
                backgroundColor: isGoogleVerified ? '#EFF6FF' : '#F8FAFC',
                border: isGoogleVerified ? '1.5px solid #BFDBFE' : '1.5px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '10px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                    flexShrink: 0,
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#1E293B' }}>
                    Google Account Verification
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>
                    {isGoogleVerified ? 'Verified & Link active' : 'Click to send link to email'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleVerifyGoogle}
                style={{
                  padding: '6px 12px',
                  borderRadius: '10px',
                  backgroundColor: isGoogleVerified ? '#DBEAFE' : '#4F46E5',
                  border: isGoogleVerified ? '1px solid #93C5FD' : 'none',
                  color: isGoogleVerified ? '#1D4ED8' : '#FFFFFF',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                {isGoogleVerified ? (
                  <>
                    <CheckCircle2 size={13} color="#1D4ED8" />
                    <span>View Status</span>
                  </>
                ) : (
                  <span>Verify Now</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {saveSuccess && (
          <div style={{ marginTop: '16px', padding: '10px 14px', borderRadius: '12px', backgroundColor: '#DCFCE7', color: '#166534', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CheckCircle2 size={16} /> Profile updated successfully!
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={isSaving}
        onClick={handleSave}
        style={{
          width: '100%',
          height: '52px',
          backgroundColor: '#F5C400',
          color: '#24153F',
          fontWeight: 800,
          fontSize: '15px',
          borderRadius: '14px',
          boxShadow: '0 4px 16px rgba(245, 196, 0, 0.4)',
          border: 'none',
          cursor: isSaving ? 'not-allowed' : 'pointer',
          opacity: isSaving ? 0.7 : 1,
          marginTop: 'auto',
        }}
      >
        {isSaving ? 'Saving...' : saveSuccess ? '✓ Saved!' : 'Save Changes'}
      </button>

      {/* ----------------- CHANGE PROFILE PHOTO BOTTOM SHEET ----------------- */}
      {showPhotoSheet && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            zIndex: 9999,
          }}
          onClick={() => setShowPhotoSheet(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '430px',
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '20px 20px 28px',
              boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.2)',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ width: '38px', height: '4px', backgroundColor: '#CBD5E1', borderRadius: '2px', margin: '0 auto 16px' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                  Profile Photo
                </h3>
                <p style={{ fontSize: '11.5px', color: '#64748B', margin: '2px 0 0' }}>
                  Choose a picture from your gallery or presets
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPhotoSheet(false)}
                style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* Choose from Gallery */}
              <button
                type="button"
                onClick={() => {
                  setShowPhotoSheet(false);
                  galleryInputRef.current?.click();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: '14px',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #E2E8F0',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#EEF2FF', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#4F46E5' }}>
                  <ImageIcon size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1E293B' }}>
                    Choose from Gallery
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>
                    Select a photo from your phone's photo library
                  </div>
                </div>
                <ChevronRight size={18} color="#94A3B8" />
              </button>

              {/* Take Photo with Camera */}
              <button
                type="button"
                onClick={() => {
                  setShowPhotoSheet(false);
                  cameraInputRef.current?.click();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: '14px',
                  backgroundColor: '#F8FAFC',
                  border: '1.5px solid #E2E8F0',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#D97706' }}>
                  <Camera size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1E293B' }}>
                    Take Photo with Camera
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>
                    Snap a quick selfie using your device camera
                  </div>
                </div>
                <ChevronRight size={18} color="#94A3B8" />
              </button>

              {/* Preset Avatars Header */}
              <div style={{ marginTop: '8px', marginBottom: '2px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  Or Pick a Stylized Avatar
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}>
                {PRESET_AVATARS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectPreset(p)}
                    style={{
                      height: '52px',
                      borderRadius: '12px',
                      backgroundColor: p.color,
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '22px',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                    }}
                    title={p.label}
                  >
                    {p.icon}
                  </button>
                ))}
              </div>

              {/* Remove Photo Option */}
              {avatar && (
                <button
                  type="button"
                  onClick={() => {
                    setAvatar('');
                    setShowPhotoSheet(false);
                    setPhotoToast('Reset to default initials avatar');
                    setTimeout(() => setPhotoToast(''), 3000);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '14px',
                    backgroundColor: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#DC2626',
                    cursor: 'pointer',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    justifyContent: 'center',
                    marginTop: '6px',
                  }}
                >
                  <Trash2 size={15} />
                  <span>Remove Current Photo</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ----------------- GOOGLE VERIFICATION MODAL ----------------- */}
      {showGoogleModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
          }}
          onClick={() => setShowGoogleModal(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '380px',
              backgroundColor: '#FFFFFF',
              borderRadius: '24px',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
              position: 'relative',
              textAlign: 'center',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setShowGoogleModal(false)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                background: 'none',
                border: 'none',
                color: '#64748B',
                cursor: 'pointer',
                padding: '4px',
              }}
            >
              <X size={18} />
            </button>

            {/* Google Icon Badge */}
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '16px',
                backgroundColor: '#F8FAFC',
                border: '1.5px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 14px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.06)',
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
              </svg>
            </div>

            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', marginBottom: '6px' }}>
              Google Account Verification
            </h3>
            <p style={{ fontSize: '12px', color: '#64748B', lineHeight: 1.45, marginBottom: '16px' }}>
              Your Google identity is linked to your rider profile for security, invoice delivery, and verified trip status.
            </p>

            {/* Email Box */}
            <div
              style={{
                backgroundColor: '#EFF6FF',
                border: '1.5px solid #BFDBFE',
                borderRadius: '12px',
                padding: '12px',
                marginBottom: '16px',
                textAlign: 'left',
                display: 'flex',
                gap: '10px',
                alignItems: 'center',
              }}
            >
              <Mail size={20} color="#2563EB" style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#1E40AF', textTransform: 'uppercase' }}>
                  Verified Google Email
                </div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#1E293B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {email || 'passenger.google@gmail.com'}
                </div>
              </div>
              <CheckCircle2 size={18} color="#16A34A" style={{ flexShrink: 0 }} />
            </div>

            {googleEmailNoticeSent ? (
              <div
                style={{
                  backgroundColor: '#DCFCE7',
                  border: '1px solid #BBF7D0',
                  borderRadius: '12px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  color: '#166534',
                  fontWeight: 600,
                  marginBottom: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  textAlign: 'left',
                }}
              >
                <CheckCircle2 size={16} color="#16A34A" style={{ flexShrink: 0 }} />
                <span>Verification confirmation link sent to {email || 'your email'}!</span>
              </div>
            ) : (
              <p style={{ fontSize: '11px', color: '#475569', marginBottom: '16px' }}>
                A confirmation link was dispatched to your mail. Need a new link sent?
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={handleSendGoogleLink}
                style={{
                  width: '100%',
                  height: '46px',
                  backgroundColor: '#4F46E5',
                  color: '#FFFFFF',
                  borderRadius: '12px',
                  border: 'none',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Mail size={15} />
                <span>Resend Verification Link to Mail</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGoogleModal(false)}
                style={{
                  width: '100%',
                  height: '42px',
                  backgroundColor: '#F1F5F9',
                  color: '#475569',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// PHASE N — SAFETY CENTER & EMERGENCY
// -------------------------------------------------------------

// Screen 31 — Safety Center
export function Screen31Safety({ onNavigate }) {
  const [settings] = useAppSettings();
  const [sosConfirming, setSosConfirming] = useState(false);
  const [sosState, setSosState] = useState('idle'); // idle | sending | sent | error
  const [sosNotice, setSosNotice] = useState('');
  const [sosAlertId, setSosAlertId] = useState('');
  const [shareFeedback, setShareFeedback] = useState(null);
  const [contactsCount, setContactsCount] = useState(0);

  useEffect(() => {
    RideXAPI.getEmergencyContacts()
      .then((res) => {
        if (res && Array.isArray(res.contacts) && res.contacts.length > 0) {
          setContactsCount(res.contacts.length);
        } else {
          setContactsCount(Array.isArray(EMERGENCY_CONTACTS) ? EMERGENCY_CONTACTS.length : 0);
        }
      })
      .catch(() => {
        setContactsCount(Array.isArray(EMERGENCY_CONTACTS) ? EMERGENCY_CONTACTS.length : 0);
      });
  }, []);

  const handleDispatchSos = async () => {
    if (sosState === 'sending') return;
    setSosState('sending');
    setSosNotice('');
    try {
      const coords = GLOBAL_USER_GPS_COORDS || GLOBAL_PICKUP_COORDS || [10.3673, 77.9803];
      const res = await RideXAPI.triggerSOS({
        lat: coords[0],
        lng: coords[1],
        rideId: GLOBAL_ACTIVE_RIDE?.id || null,
        isApproximate: Boolean(GLOBAL_GPS_META?.isFallback || !GLOBAL_USER_GPS_COORDS),
      });
      if (!res || !res.success) {
        throw new Error(res?.error || 'Safety Dispatch did not confirm SOS alert.');
      }
      setSosState('sent');
      setSosAlertId(res.alertId || res.log?.id || '');
      setSosNotice(res.message || 'SOS alert confirmed by FG DRIVO Safety Desk.');
      setSosConfirming(false);
    } catch (err) {
      setSosState('error');
      setSosNotice(err?.message || 'Network unavailable — SOS alert could not be delivered. Please dial 112 directly.');
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', padding: 'max(20px, calc(env(safe-area-inset-top, 0px) + 12px)) 20px 20px', overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <button onClick={() => onNavigate('s07_home')} aria-label="Back to Home" style={{ color: '#24153F', background: 'none', border: 'none', cursor: 'pointer', minWidth: '44px', minHeight: '44px', display: 'flex', alignItems: 'center' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800, color: '#24153F' }}>{tr('Safety Center', settings.language)}</span>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Emergency SOS High-Alert Action with Confirmed Delivery */}
        <div style={{ backgroundColor: '#FFF5F5', border: '1.5px solid #FCA5A5', borderRadius: '18px', padding: '20px', textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: '#EF4444', color: '#FFFFFF', margin: '0 auto 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 20px rgba(239, 68, 68, 0.4)' }}>
            <AlertTriangle size={28} />
          </div>
          <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>Emergency Assistance</h2>
          <p style={{ fontSize: '12px', color: '#6B5B7D', marginBottom: '14px' }}>
            Logs your live coordinates with FG DRIVO 24x7 Safety Desk and alerts your emergency contacts.
          </p>

          {sosState === 'sent' && (
            <div role="status" style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '12px', backgroundColor: '#ECFDF5', border: '1px solid #86EFAC', color: '#166534', fontSize: '12.5px', fontWeight: 700, textAlign: 'left' }}>
              {sosNotice} {sosAlertId ? `(Alert ID: ${sosAlertId})` : ''}
            </div>
          )}
          {sosState === 'error' && (
            <div role="alert" style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '12px', backgroundColor: '#FEE2E2', border: '1px solid #F87171', color: '#991B1B', fontSize: '12.5px', fontWeight: 700, textAlign: 'left' }}>
              {sosNotice}
            </div>
          )}

          {!sosConfirming ? (
            <button
              type="button"
              onClick={() => setSosConfirming(true)}
              style={{ width: '100%', height: '48px', backgroundColor: '#EF4444', color: '#FFFFFF', fontWeight: 800, fontSize: '14px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(239, 68, 68, 0.3)', border: 'none', cursor: 'pointer', marginBottom: '10px' }}
            >
              {sosState === 'sent' ? 'Send Follow-up SOS Alert' : tr('Trigger Emergency SOS (112)', settings.language)}
            </button>
          ) : (
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <button
                type="button"
                disabled={sosState === 'sending'}
                onClick={() => setSosConfirming(false)}
                style={{ flex: 1, height: '44px', backgroundColor: '#F8F6FD', borderRadius: '10px', color: '#6B5B7D', fontSize: '12px', fontWeight: 700, border: '1px solid #E5DFF0', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sosState === 'sending'}
                onClick={handleDispatchSos}
                style={{ flex: 1.5, height: '44px', backgroundColor: sosState === 'sending' ? '#991B1B' : '#DC2626', borderRadius: '10px', color: '#FFFFFF', fontSize: '12px', fontWeight: 800, border: 'none', cursor: sosState === 'sending' ? 'wait' : 'pointer' }}
              >
                {sosState === 'sending' ? 'DISPATCHING SOS...' : 'CONFIRM SOS NOW'}
              </button>
            </div>
          )}

          <a
            href="tel:112"
            style={{ width: '100%', height: '44px', backgroundColor: '#24153F', color: '#F5C400', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 800, textDecoration: 'none' }}
          >
            <Phone size={16} /> {tr('Call 112 Directly', settings.language)}
          </a>
        </div>

        {/* Safety Tools Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div
            onClick={() => onNavigate('s32_emergency_contacts')}
            style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '16px', border: '1.5px solid #E5DFF0', cursor: 'pointer' }}
          >
            <Shield size={22} color="#5427A8" style={{ marginBottom: '8px' }} />
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>Trusted Contacts</div>
            <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{contactsCount} Contact{contactsCount === 1 ? '' : 's'} Linked</div>
          </div>
          <div
            onClick={async () => {
              const res = await shareLiveTripLink({
                rideId: GLOBAL_ACTIVE_RIDE?.id || '',
                pickup: GLOBAL_PICKUP_LOCATION || GLOBAL_ACTIVE_RIDE?.pickup,
                destination: GLOBAL_DESTINATION_LOCATION || GLOBAL_ACTIVE_RIDE?.destination,
              });
              setShareFeedback(res);
            }}
            style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '16px', border: '1.5px solid #E5DFF0', cursor: 'pointer' }}
          >
            <Share2 size={22} color="#F5C400" style={{ marginBottom: '8px' }} />
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F' }}>{tr('Share Live Trip', settings.language)}</div>
            <div style={{ fontSize: '11px', color: '#6B5B7D' }}>{GLOBAL_ACTIVE_RIDE?.id ? 'Instant Link' : 'Book Ride First'}</div>
          </div>
        </div>

        {shareFeedback && (
          <div style={{ padding: '10px 12px', borderRadius: '12px', fontSize: '12px', fontWeight: 700, backgroundColor: shareFeedback.ok ? '#ECFDF5' : '#FEF2F2', border: `1px solid ${shareFeedback.ok ? '#86EFAC' : '#FCA5A5'}`, color: shareFeedback.ok ? '#166534' : '#B91C1C' }}>
            {shareFeedback.ok ? `${shareFeedback.message} ${shareFeedback.url || ''}` : shareFeedback.error}
          </div>
        )}

        {/* FG DRIVO Safety Standards Card */}
        <div style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '16px', border: '1.5px solid #E5DFF0' }}>
          <div style={{ fontSize: '14px', fontWeight: 800, color: '#5427A8', marginBottom: '6px' }}>FG DRIVO Safety Guarantee</div>
          <div style={{ fontSize: '12px', color: '#24153F', lineHeight: 1.6, fontWeight: 500 }}>
            • 100% background-verified commercial drivers<br />
            • 24/7 dedicated safety response team<br />
            • Real-time off-route GPS deviation monitoring<br />
            • Anonymized phone number dialing
          </div>
        </div>
      </div>
    </div>
  );
}

// Screen 32 — Emergency Contacts
export function Screen32EmergencyContacts({ onNavigate }) {
  const [contacts, setContacts] = useState(EMERGENCY_CONTACTS);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState('Parent');

  const addContact = () => {
    if (!name || !phone) return;
    setContacts([...contacts, { id: `ec-${Date.now()}`, name, phone, relation, shareLive: true }]);
    setShowAdd(false);
    setName('');
    setPhone('');
  };

  const deleteContact = (id) => {
    setContacts(contacts.filter(c => c.id !== id));
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => onNavigate('s31_safety')} style={{ color: '#24153F' }}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '17px', fontWeight: 800, color: '#24153F' }}>Trusted Contacts</span>
        </div>
        <button onClick={() => setShowAdd(true)} style={{ color: '#24153F', backgroundColor: '#F5C400', fontSize: '13px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 10px', borderRadius: '8px' }}>
          <Plus size={16} /> Add
        </button>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <p style={{ fontSize: '13px', color: '#6B5B7D', lineHeight: 1.5 }}>
          Your trusted contacts will automatically receive your trip route link and emergency notifications when activated.
        </p>

        {contacts.map((c) => (
          <div
            key={c.id}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '14px', border: '1.5px solid #E5DFF0' }}
          >
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#24153F' }}>{c.name} ({c.relation})</div>
              <div style={{ fontSize: '12px', color: '#6B5B7D' }}>{c.phone}</div>
            </div>
            <button onClick={() => deleteContact(c.id)} style={{ color: '#EF4444' }}>
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>

      {showAdd && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(36,21,63,0.5)', backdropFilter: 'blur(3px)', zIndex: 50, display: 'flex', alignItems: 'flex-end' }}>
          <div style={{ width: '100%', backgroundColor: '#FFFFFF', borderTopLeftRadius: '24px', borderTopRightRadius: '24px', padding: '24px 20px', borderTop: '2px solid #5427A8', boxShadow: '0 -8px 24px rgba(36,21,63,0.2)' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#24153F', marginBottom: '14px' }}>Add Trusted Contact</h3>
            <input
              type="text"
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: '100%', height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', fontWeight: 600, marginBottom: '10px', outline: 'none' }}
            />
            <input
              type="tel"
              placeholder="Mobile Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              style={{ width: '100%', height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', border: '1.5px solid #E5DFF0', padding: '0 14px', color: '#24153F', fontWeight: 600, marginBottom: '16px', outline: 'none' }}
            />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => setShowAdd(false)} style={{ flex: 1, height: '48px', backgroundColor: '#F8F6FD', borderRadius: '12px', color: '#6B5B7D', fontWeight: 700, border: '1px solid #E5DFF0' }}>Cancel</button>
              <button onClick={addContact} style={{ flex: 1, height: '48px', backgroundColor: '#F5C400', color: '#24153F', borderRadius: '12px', fontWeight: 800, boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}>Save Contact</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// PHASE O — NOTIFICATIONS
// -------------------------------------------------------------

// Screen 33 — Notifications
export function Screen33Notifications({ onNavigate }) {
  const [filter, setFilter] = useState('all');

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button onClick={() => onNavigate('s07_home')} style={{ color: '#FFFFFF' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>Notifications</span>
      </div>

      {/* Filter tabs */}
      <div className="no-scrollbar" style={{ display: 'flex', gap: '8px', padding: '12px 16px', overflowX: 'auto', backgroundColor: '#F8F6FD', borderBottom: '1px solid #E5DFF0' }}>
        {['all', 'ride', 'payment', 'promo', 'safety'].map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            style={{
              padding: '6px 14px',
              borderRadius: '20px',
              fontSize: '12px',
              fontWeight: 800,
              textTransform: 'capitalize',
              backgroundColor: filter === cat ? '#F5C400' : '#FFFFFF',
              color: filter === cat ? '#24153F' : '#6B5B7D',
              border: filter === cat ? '1px solid #F5C400' : '1px solid #E5DFF0',
              boxShadow: filter === cat ? '0 2px 6px rgba(245, 196, 0, 0.3)' : 'none',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, padding: '16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {NOTIFICATIONS_DATA.filter(n => filter === 'all' || n.category === filter).map((notif) => (
          <div
            key={notif.id}
            style={{
              backgroundColor: '#F8F6FD',
              borderRadius: '14px',
              padding: '14px',
              border: notif.unread ? '1.5px solid #5427A8' : '1px solid #E5DFF0',
              position: 'relative',
              boxShadow: '0 2px 6px rgba(36,21,63,0.03)',
            }}
          >
            {notif.unread && (
              <span style={{ position: 'absolute', top: '14px', right: '14px', width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#F5C400' }} />
            )}
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#24153F', marginBottom: '4px' }}>{notif.title}</div>
            <div style={{ fontSize: '12px', color: '#6B5B7D', lineHeight: 1.4, marginBottom: '6px' }}>{notif.desc}</div>
            <div style={{ fontSize: '10px', color: '#8A7A9E', fontWeight: 600 }}>{notif.time}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// PHASE P — HELP & SUPPORT
// -------------------------------------------------------------

// Screen 34 — Help & Support
export function Screen34Help({ onNavigate }) {
  const [search, setSearch] = useState('');
  const [expandedFaq, setExpandedFaq] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('Ride issues');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketRideId, setTicketRideId] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [ticketsError, setTicketsError] = useState('');
  const [showTicketForm, setShowTicketForm] = useState(false);

  const categories = [
    { title: 'Ride issues', icon: Car },
    { title: 'Payment', icon: CreditCard },
    { title: 'Driver behavior', icon: User },
    { title: 'Lost item', icon: HelpCircle },
    { title: 'Account', icon: SettingsIcon },
    { title: 'Safety incident', icon: ShieldAlert },
  ];

  useEffect(() => {
    RideXAPI.getSupportTickets()
      .then((res) => {
        if (res && Array.isArray(res.tickets)) setTickets(res.tickets);
      })
      .catch(() => {
        setTicketsError('Log in to view your saved support ticket history.');
      });
  }, []);

  const filteredFaqs = FAQ_ITEMS.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
  });

  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    const msg = ticketMessage.trim();
    if (msg.length < 5) {
      setTicketFeedback({ ok: false, text: 'Please describe your issue (at least 5 characters).' });
      return;
    }
    setSubmittingTicket(true);
    setTicketFeedback(null);
    try {
      const res = await RideXAPI.createSupportTicket({
        category: selectedCategory,
        message: msg,
        rideId: ticketRideId.trim(),
      });
      if (res && res.ticket) {
        setTickets((prev) => [res.ticket, ...prev]);
        setTicketMessage('');
        setTicketRideId('');
        setTicketFeedback({
          ok: true,
          text: `Ticket ${res.ticket.id} created (status: ${res.ticket.status}). Our team responds via callback at +91 451 242 8800.`,
        });
      }
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err?.message || 'Unable to log support ticket right now. Please call +91 451 242 8800 directly.',
      });
    } finally {
      setSubmittingTicket(false);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button onClick={() => onNavigate('s29_profile')} aria-label="Back to Profile" style={{ color: '#FFFFFF', minWidth: '48px', minHeight: '48px', background: 'none', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>{tr('Help & Support')}</span>
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto' }}>
        {/* Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#F8F6FD', borderRadius: '12px', padding: '0 14px', height: '48px', marginBottom: '20px', border: '1.5px solid #E5DFF0' }}>
          <Search size={18} color="#5427A8" />
          <input
            type="text"
            placeholder="Search help topics or FAQs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, backgroundColor: 'transparent', border: 'none', color: '#24153F', outline: 'none', fontSize: '14px', fontWeight: 600 }}
          />
        </div>

        {/* Categories */}
        <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '10px' }}>
          ISSUE CATEGORIES
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '18px' }}>
          {categories.map((c, i) => {
            const Icon = c.icon;
            const active = selectedCategory === c.title && showTicketForm;
            return (
              <button
                type="button"
                key={i}
                onClick={() => {
                  setSelectedCategory(c.title);
                  setShowTicketForm(true);
                  setTicketFeedback(null);
                }}
                style={{
                  backgroundColor: active ? '#EDE9FE' : '#F8F6FD',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  cursor: 'pointer',
                  border: active ? '1.5px solid #5427A8' : '1.5px solid #E5DFF0',
                  textAlign: 'left',
                }}
              >
                <Icon size={18} color="#5427A8" />
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#24153F' }}>{c.title}</span>
              </button>
            );
          })}
        </div>

        {/* Support Request Composer */}
        {showTicketForm && (
          <form onSubmit={handleSubmitTicket} style={{ backgroundColor: '#F8F6FD', borderRadius: '14px', padding: '14px', border: '1.5px solid #5427A8', marginBottom: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: '#5427A8' }}>New Support Request: {selectedCategory}</span>
              <button type="button" onClick={() => setShowTicketForm(false)} style={{ fontSize: '12px', fontWeight: 700, color: '#6B5B7D', background: 'none', border: 'none', cursor: 'pointer' }}>Close</button>
            </div>
            <input
              type="text"
              placeholder="Ride ID (optional, e.g. RX-12345)"
              value={ticketRideId}
              onChange={(e) => setTicketRideId(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #D8CEF0', marginBottom: '8px', fontSize: '13px', boxSizing: 'border-box' }}
            />
            <textarea
              rows={3}
              placeholder="Describe what happened so our team can follow up..."
              value={ticketMessage}
              onChange={(e) => setTicketMessage(e.target.value)}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #D8CEF0', marginBottom: '10px', fontSize: '13px', fontFamily: 'inherit', boxSizing: 'border-box' }}
            />
            {ticketFeedback && (
              <div style={{ padding: '8px 10px', borderRadius: '8px', marginBottom: '10px', fontSize: '12px', fontWeight: 700, backgroundColor: ticketFeedback.ok ? '#DCFCE7' : '#FEE2E2', color: ticketFeedback.ok ? '#15803D' : '#DC2626' }}>
                {ticketFeedback.text}
              </div>
            )}
            <button
              type="submit"
              disabled={submittingTicket}
              style={{ width: '100%', height: '44px', backgroundColor: '#5427A8', color: '#FFFFFF', fontWeight: 800, fontSize: '13.5px', borderRadius: '10px', border: 'none', cursor: submittingTicket ? 'not-allowed' : 'pointer' }}
            >
              {submittingTicket ? 'Submitting Request...' : 'Submit Support Ticket'}
            </button>
          </form>
        )}

        {/* Recent Tickets */}
        {(tickets.length > 0 || ticketsError) && (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '8px' }}>
              MY SUPPORT TICKETS
            </div>
            {ticketsError && tickets.length === 0 ? (
              <div style={{ fontSize: '12px', color: '#6B5B7D', padding: '10px', backgroundColor: '#F8F6FD', borderRadius: '10px' }}>{ticketsError}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {tickets.slice(0, 5).map((t) => (
                  <div key={t.id} style={{ backgroundColor: '#F8F6FD', borderRadius: '12px', padding: '10px 12px', border: '1px solid #E5DFF0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: '#24153F' }}>{t.id} • {t.category}</span>
                      <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', padding: '2px 8px', borderRadius: '99px', backgroundColor: t.status === 'resolved' ? '#DCFCE7' : '#FEF3C7', color: t.status === 'resolved' ? '#15803D' : '#92400E' }}>{t.status}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>{t.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* FAQ Accordion */}
        <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '10px' }}>
          FREQUENTLY ASKED QUESTIONS
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
          {filteredFaqs.map((item, idx) => (
            <div
              key={idx}
              onClick={() => setExpandedFaq(expandedFaq === idx ? null : idx)}
              style={{ backgroundColor: '#F8F6FD', borderRadius: '12px', padding: '14px', cursor: 'pointer', border: '1.5px solid #E5DFF0' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', fontWeight: 700, color: '#24153F' }}>
                <span>{item.q}</span>
                <span style={{ color: '#5427A8', fontWeight: 800, fontSize: '16px' }}>{expandedFaq === idx ? '−' : '+'}</span>
              </div>
              {expandedFaq === idx && (
                <div style={{ fontSize: '12px', color: '#6B5B7D', marginTop: '10px', lineHeight: 1.5, borderTop: '1px solid #E5DFF0', paddingTop: '10px' }}>
                  {item.a}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              setShowTicketForm(true);
              setTicketFeedback(null);
            }}
            style={{ height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '13px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', border: 'none', cursor: 'pointer', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.35)' }}
          >
            <MessageSquare size={16} /> Raise Ticket
          </button>
          <a
            href="tel:+914512428800"
            style={{ height: '48px', backgroundColor: '#5427A8', color: '#FFFFFF', fontWeight: 800, fontSize: '13px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', textDecoration: 'none' }}
          >
            <Phone size={15} /> +91 451 242 8800
          </a>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// PHASE Q — SETTINGS
// -------------------------------------------------------------

// Screen 35 — Settings
export function Screen35Settings({ onNavigate }) {
  const [settings, saveSettings] = useAppSettings();
  const pushNotifs = settings.pushNotifications;
  const locationHighAccuracy = settings.highAccuracyGps;
  const soundEnabled = settings.soundEnabled;
  const biometrics = settings.biometrics;
  const language = settings.language;
  const [legalDoc, setLegalDoc] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [settingSavedMsg, setSettingSavedMsg] = useState('');

  const handleToggleSetting = (patch, notice = 'Preferences saved.') => {
    saveSettings(patch);
    setSettingSavedMsg(notice);
    setTimeout(() => setSettingSavedMsg(''), 2200);
  };

  const clearCustomerLocalState = () => {
    try {
      clearCustomerActiveRide();
      GLOBAL_LAST_RECEIPT = null;
      GLOBAL_ACTIVE_DRIVER = null;
      GLOBAL_BARGAIN_FARE = null;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('fg_auth_token');
        sessionStorage.removeItem('fg_target_screen');
        sessionStorage.removeItem('fg_last_receipt');
        sessionStorage.removeItem('fg_booking_draft');
        sessionStorage.removeItem('fg_active_ride');
      }
      localStorage.removeItem('fg_auth_token');
      localStorage.removeItem('fg_user');
      localStorage.removeItem('fgdrivo_user');
      localStorage.removeItem('fg_active_screen');
      localStorage.removeItem('fg_active_driver');
      localStorage.removeItem('fg_active_ride');
      localStorage.removeItem('fg_booking_draft');
      localStorage.removeItem('fg_last_receipt');
      localStorage.removeItem('fg_selected_vehicle');
      localStorage.removeItem('fg_cust_push_token');
      if (typeof window !== 'undefined' && window.location) {
        window.location.hash = '';
      }
    } catch (e) { }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setDeleteError('');
    try {
      await RideXAPI.deleteAccount();
      socketService.disconnect();
      clearCustomerLocalState();
      onNavigate('s03_login');
    } catch (err) {
      setDeleteError(err?.message || 'Unable to delete account right now.');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      <div style={{ padding: 'max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) 20px 16px', backgroundColor: '#5427A8', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '12px', boxShadow: '0 4px 12px rgba(84, 39, 168, 0.2)' }}>
        <button onClick={() => onNavigate('s29_profile')} aria-label="Back to Profile" style={{ color: '#FFFFFF', minWidth: '48px', minHeight: '48px', background: 'none', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <ArrowLeft size={20} />
        </button>
        <span style={{ fontSize: '17px', fontWeight: 800 }}>{tr('Settings', language)}</span>
      </div>

      <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {settingSavedMsg && (
          <div role="status" style={{ padding: '8px 12px', borderRadius: '10px', backgroundColor: '#ECFDF5', border: '1px solid #86EFAC', color: '#166534', fontSize: '12px', fontWeight: 700 }}>
            {settingSavedMsg}
          </div>
        )}
        <div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '8px' }}>
            PREFERENCES
          </div>
          <div style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', overflow: 'hidden', border: '1.5px solid #E5DFF0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid #E5DFF0' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{tr('Push Notifications', language)}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Trip updates & safety alerts</div>
              </div>
              <input aria-label="Toggle push notifications" type="checkbox" checked={pushNotifs} onChange={() => handleToggleSetting({ pushNotifications: !pushNotifs }, !pushNotifs ? 'Push banners enabled.' : 'Push banners muted.')} style={{ width: '20px', height: '20px', accentColor: '#5427A8' }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid #E5DFF0' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{tr('High Accuracy GPS', language)}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Pinpoint pickup spots</div>
              </div>
              <input
                aria-label="Toggle high accuracy GPS"
                type="checkbox"
                checked={locationHighAccuracy}
                onChange={() => {
                  const nextAcc = !locationHighAccuracy;
                  handleToggleSetting({ highAccuracyGps: nextAcc }, nextAcc ? 'High Accuracy GPS enabled.' : 'Battery-saving GPS mode enabled.');
                  DeviceLocation.getCurrentPosition({ enableHighAccuracy: nextAcc, timeout: 8000 }).then(async (pos) => {
                    if (pos && !pos.isFallback) {
                      const addr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude).catch(() => '');
                      applyAutoGpsFix(pos.latitude, pos.longitude, addr, false, { isFallback: false, permission: 'granted', accuracy: pos.accuracy });
                    }
                  }).catch(() => { });
                }}
                style={{ width: '20px', height: '20px', accentColor: '#5427A8' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid #E5DFF0' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{tr('Sound & Chimes', language)}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Driver arrival & completion alerts</div>
              </div>
              <input
                aria-label="Toggle sound effects"
                type="checkbox"
                checked={soundEnabled}
                onChange={() => {
                  const nextSound = !soundEnabled;
                  handleToggleSetting({ soundEnabled: nextSound }, nextSound ? 'Sound alerts enabled.' : 'Sound alerts muted.');
                  if (nextSound) setTimeout(() => sounds.playTick(), 40);
                }}
                style={{ width: '20px', height: '20px', accentColor: '#5427A8' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid #E5DFF0' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{tr('App Language', language)}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>English / தமிழ்</div>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                {['en', 'ta'].map((langCode) => (
                  <button
                    key={langCode}
                    type="button"
                    onClick={() => handleToggleSetting({ language: langCode }, langCode === 'ta' ? 'தமிழ் மொழி மாற்றப்பட்டது.' : 'Language switched to English.')}
                    style={{
                      minWidth: '48px',
                      minHeight: '48px',
                      padding: '4px 12px',
                      borderRadius: '10px',
                      border: '1px solid #D8CDF3',
                      backgroundColor: language === langCode ? '#5427A8' : '#FFFFFF',
                      color: language === langCode ? '#F5C400' : '#24153F',
                      fontWeight: 800,
                      fontSize: '12.5px',
                      cursor: 'pointer',
                    }}
                  >
                    {langCode === 'en' ? 'EN' : 'தமிழ்'}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#24153F' }}>{tr('FaceID / Biometric Login', language)}</div>
                <div style={{ fontSize: '11px', color: '#6B5B7D' }}>Quick device authentication</div>
              </div>
              <input aria-label="Toggle biometric login" type="checkbox" checked={biometrics} onChange={() => handleToggleSetting({ biometrics: !biometrics })} style={{ width: '20px', height: '20px', accentColor: '#5427A8' }} />
            </div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#5427A8', letterSpacing: '0.8px', marginBottom: '8px' }}>
            LEGAL & SYSTEM
          </div>
          <div style={{ backgroundColor: '#F8F6FD', borderRadius: '16px', overflow: 'hidden', border: '1.5px solid #E5DFF0' }}>
            <div
              onClick={() => onNavigate('s01_splash')}
              style={{ padding: '14px 16px', borderBottom: '1px solid #E5DFF0', fontSize: '14px', fontWeight: 700, color: '#5427A8', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Sparkles size={16} color="#5427A8" />
                <span>Replay Animated Splash Screen</span>
              </div>
              <ChevronRight size={16} color="#5427A8" />
            </div>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              style={{ width: '100%', minHeight: '48px', padding: '14px 16px', border: 'none', borderBottom: '1px solid #E5DFF0', fontSize: '14px', fontWeight: 600, color: '#24153F', backgroundColor: 'transparent', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', textAlign: 'left' }}
            >
              <span>Terms of Service</span>
              <ChevronRight size={16} color="#6B5B7D" />
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              style={{ width: '100%', minHeight: '48px', padding: '14px 16px', border: 'none', borderBottom: '1px solid #E5DFF0', fontSize: '14px', fontWeight: 600, color: '#24153F', backgroundColor: 'transparent', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', textAlign: 'left' }}
            >
              <span>Privacy & Data Policy</span>
              <ChevronRight size={16} color="#6B5B7D" />
            </button>
            <div style={{ padding: '14px 16px', fontSize: '14px', fontWeight: 600, color: '#6B5B7D' }}>App Version: {BRAND.version} • Support: +91 451 242 8800</div>
          </div>
        </div>

        <button
          onClick={() => {
            RideXAPI.logout().catch(() => { });
            socketService.disconnect();
            clearCustomerLocalState();
            onNavigate('s03_login');
          }}
          style={{ minHeight: '48px', backgroundColor: '#FFF0F0', color: '#EF4444', borderRadius: '12px', fontWeight: 800, fontSize: '14px', border: '1px solid #FCA5A5', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }}
        >
          <LogOut size={16} /> {tr('Sign Out of FG DRIVO', language)}
        </button>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => {
              setDeleteError('');
              setShowDeleteConfirm(true);
            }}
            style={{ minHeight: '48px', backgroundColor: '#FFFFFF', color: '#B91C1C', borderRadius: '12px', fontWeight: 700, fontSize: '13px', border: '1px dashed #F87171', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }}
          >
            <Trash2 size={15} /> {tr('Delete Account & Personal Data', language)}
          </button>
        ) : (
          <div style={{ backgroundColor: '#FEF2F2', borderRadius: '14px', padding: '14px', border: '1.5px solid #FCA5A5' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#991B1B', fontWeight: 800, fontSize: '13.5px', marginBottom: '6px' }}>
              <AlertTriangle size={16} /> Confirm Permanent Account Deletion
            </div>
            <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#7F1D1D', lineHeight: 1.45 }}>
              This deletes your profile, wallet balance record, saved places, emergency contacts, and revokes active sessions. Completed ride audit records remain anonymized as required.
            </p>
            {deleteError && (
              <div style={{ padding: '6px 10px', borderRadius: '8px', backgroundColor: '#FEE2E2', color: '#DC2626', fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>
                {deleteError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteConfirm(false)}
                style={{ height: '40px', borderRadius: '10px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={handleDeleteAccount}
                style={{ height: '40px', borderRadius: '10px', border: 'none', backgroundColor: '#DC2626', color: '#FFFFFF', fontWeight: 800, fontSize: '12.5px', cursor: deletingAccount ? 'not-allowed' : 'pointer' }}
              >
                {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}

        {legalDoc && (
          <div
            onClick={() => setLegalDoc(null)}
            style={{ position: 'fixed', inset: 0, zIndex: 9999, backgroundColor: 'rgba(15,23,42,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', padding: '20px', maxWidth: '400px', width: '100%' }}>
              <h3 style={{ margin: '0 0 8px', color: '#5427A8', fontSize: '16px', fontWeight: 800 }}>
                {legalDoc === 'terms' ? 'FG DRIVO Terms of Service' : 'FG DRIVO Privacy & Data Policy'}
              </h3>
              <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: '#475569', lineHeight: 1.55 }}>
                {legalDoc === 'terms'
                  ? 'Rides booked in FG DRIVO follow Dindigul (TN 57) local fare schedules, require verified passenger PIN start confirmation, and are supported 24/7 at +91 451 242 8800.'
                  : 'Phone numbers, trip coordinates, and support tickets are encrypted in transit and stored strictly for ride dispatch, safety SOS response, and statutory records. You may permanently delete your account from Settings.'}
              </p>
              <button
                type="button"
                onClick={() => setLegalDoc(null)}
                style={{ width: '100%', height: '40px', borderRadius: '10px', border: 'none', backgroundColor: '#5427A8', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Master Screens List Metadata for quick switcher
export const ALL_MOBILE_SCREENS = [
  { id: 's01_splash', title: '01 Splash Screen (FG DRIVO)', phase: 'Phase A — Entry' },
  { id: 's02_onboarding', title: '02 Onboarding (3 Slides)', phase: 'Phase A — Entry' },
  { id: 's03_login', title: '03 Login Screen', phase: 'Phase B — Auth' },
  { id: 's04_otp', title: '04 OTP Verification', phase: 'Phase B — Auth' },
  { id: 's05_location_permission', title: '05 Location Permission', phase: 'Phase C — Permissions' },
  { id: 's06_notification_permission', title: '06 Notification Permission', phase: 'Phase C — Permissions' },
  { id: 's07_home', title: '07 Customer Home (Map & Search)', phase: 'Phase D — Home' },
  { id: 's08_pickup', title: '08 Pickup Location Selector', phase: 'Phase E — Location Search' },
  { id: 's09_destination_search', title: '09 Destination Search', phase: 'Phase E — Location Search' },
  { id: 's10_choose_ride', title: '10 Choose a Ride (Mini/Sedan/SUV)', phase: 'Phase F — Ride Selection' },
  { id: 's11_route_preview', title: '11 Route Preview (Fare Bargain)', phase: 'Phase F — Ride Selection' },
  { id: 's12_booking_confirm', title: '12 Booking Confirmation', phase: 'Phase G — Booking' },
  { id: 's13_fare_estimate', title: '13 Fare Breakdown & Estimate', phase: 'Phase G — Booking' },
  { id: 's14_finding_driver', title: '14 Finding Driver (Radar Animation)', phase: 'Phase G — Booking' },
  { id: 's15_driver_assigned', title: '15 Driver Assigned', phase: 'Phase G — Booking' },
  { id: 's16_driver_arriving', title: '16 Driver Arriving (3 min ETA)', phase: 'Phase H — Live Ride' },
  { id: 's17_driver_arrived', title: '17 Driver Arrived ("I\'m Ready")', phase: 'Phase H — Live Ride' },
  { id: 's18_trip_started', title: '18 Trip Started (Live GPS)', phase: 'Phase H — Live Ride' },
  { id: 's19_trip_in_progress', title: '19 Trip In Progress (12 min ETA)', phase: 'Phase H — Live Ride' },
  { id: 's20_trip_completed', title: '20 Trip Completed & Total Fare', phase: 'Phase I — Completion' },
  { id: 's21_confirm_payment', title: '21 Confirm Payment (UPI/Cash)', phase: 'Phase I — Completion' },
  { id: 's22_rating', title: '22 Driver Rating & Feedback', phase: 'Phase I — Completion' },
  { id: 's23_receipt', title: '23 Detailed Itemized Receipt', phase: 'Phase I — Completion' },
  { id: 's23_ride_history', title: '24 Ride History (Upcoming/Done)', phase: 'Phase J — Rides' },
  { id: 's24_ride_details', title: '25 Ride Details & Rebook', phase: 'Phase J — Rides' },
  { id: 's25_saved_places', title: '26 Saved Places (Home/Work)', phase: 'Phase K — Saved Locations' },
  { id: 's26_payment_methods', title: '27 Payment Methods (UPI/Cards)', phase: 'Phase L — Payment' },
  { id: 's27_add_card', title: '28 Add Credit / Debit Card', phase: 'Phase L — Payment' },
  { id: 's28_wallet', title: '29 FG DRIVO Wallet & Top-up', phase: 'Phase L — Payment' },
  { id: 's29_profile', title: '30 Customer Profile Hub', phase: 'Phase M — Profile' },
  { id: 's30_edit_profile', title: '31 Edit Profile Information', phase: 'Phase M — Profile' },
  { id: 's31_safety', title: '32 Dedicated Safety Center', phase: 'Phase N — Safety' },
  { id: 's32_emergency_contacts', title: '33 Emergency Trusted Contacts', phase: 'Phase N — Safety' },
  { id: 's33_notifications', title: '34 Notification Center', phase: 'Phase O — Notifications' },
  { id: 's34_help', title: '35 Help & Support (FAQ & Chat)', phase: 'Phase P — Help' },
  { id: 's35_settings', title: '36 App Settings & Privacy', phase: 'Phase Q — Settings' },
];
