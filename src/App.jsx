// FG DRIVO Android Native App Entrypoint
// Pure Full-Screen Android Application (No Desktop Frames / No Web Bezels)

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RideXAPI } from './services/api';
import { DeviceLocation } from './services/deviceLocation';
import {
  applyAutoGpsFix,
  clearCustomerActiveRide,
  getActiveRideSnapshot,
  persistBookingDraft,
  restoreCustomerActiveRide,
  setDriverCancelledNotice,
} from './screens/mobile/ScreenRegistry';
import { getAppSettings } from './utils/appSettings';
import { socketService } from './services/socket';
import {
  ALL_MOBILE_SCREENS,
  Screen01Splash,
  Screen02Onboarding,
  Screen03Login,
  Screen04OTP,
  Screen05LocationPermission,
  Screen06NotificationPermission,
  Screen07Home,
  Screen08Pickup,
  Screen09DestinationSearch,
  Screen10ChooseRide,
  Screen11RoutePreview,
  Screen12BookingConfirm,
  Screen13FareEstimate,
  Screen14FindingDriver,
  Screen15DriverAssigned,
  Screen16DriverArriving,
  Screen17DriverArrived,
  Screen18TripStarted,
  Screen19TripInProgress,
  Screen20TripCompleted,
  Screen21ConfirmPayment,
  Screen22Rating,
  Screen23Receipt,
  Screen23RideHistory,
  Screen24RideDetails,
  Screen25SavedPlaces,
  Screen26PaymentMethods,
  Screen27AddCard,
  Screen28Wallet,
  Screen29Profile,
  Screen30EditProfile,
  Screen31Safety,
  Screen32EmergencyContacts,
  Screen33Notifications,
  Screen34Help,
  Screen35Settings,
} from './screens/mobile/ScreenRegistry';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[FG DRIVO Screen Error]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', padding: '32px 24px', textAlign: 'center', minHeight: '100%' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: '#FEF2F2', border: '2px solid #EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px' }}>
            <span style={{ fontSize: '32px' }}>⚠️</span>
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: 900, color: '#24153F', marginBottom: '8px' }}>
            Screen Notice
          </h2>
          <p style={{ fontSize: '13px', color: '#6B5B7D', marginBottom: '24px', lineHeight: 1.5 }}>
            An unexpected issue occurred while rendering this screen.
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              if (this.props.onReset) this.props.onReset();
              else window.location.hash = '#s07_home';
            }}
            style={{ width: '100%', height: '48px', backgroundColor: '#F5C400', color: '#24153F', fontWeight: 800, fontSize: '14px', borderRadius: '12px', border: 'none', cursor: 'pointer', boxShadow: '0 4px 14px rgba(245, 196, 0, 0.4)' }}
          >
            Return to Home
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function getInitialScreen() {
  try {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '').trim();
      const params = new URLSearchParams(window.location.search);

      if (params.get('replay') === 'splash') return 's01_splash';

      // Fast-path warm/deep-link navigation when hash is a valid mobile screen
      if (hash && hash !== 's01_splash' && ALL_MOBILE_SCREENS.some((s) => s.id === hash)) {
        return hash;
      }

      // Returning authenticated user or explicit nosplash bypass skips blocking splash delay
      const hasAuth = Boolean(localStorage.getItem('fg_auth_token') || sessionStorage.getItem('fg_auth_token'));
      const saved = localStorage.getItem('fg_active_screen');
      if (params.get('nosplash') === 'true' || hasAuth) {
        if (saved && saved !== 's01_splash' && saved !== 's02_onboarding' && ALL_MOBILE_SCREENS.some((s) => s.id === saved)) {
          return saved;
        }
        return hasAuth ? 's07_home' : 's03_login';
      }
    }
  } catch (e) { }
  return 's01_splash';
}

export default function App() {
  const initialScreen = getInitialScreen();
  const [currentMobileScreen, setCurrentMobileScreen] = useState(initialScreen);
  const [selectedVehicle, setSelectedVehicle] = useState(() => {
    try {
      return localStorage.getItem('fg_selected_vehicle') || 'sedan';
    } catch {
      return 'sedan';
    }
  });
  const [historyStack, setHistoryStack] = useState([initialScreen]);
  const [pushBanner, setPushBanner] = useState(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const [offlineRecovery, setOfflineRecovery] = useState(null);
  const [activeTripBackPrompt, setActiveTripBackPrompt] = useState(false);
  const historyStackRef = useRef([initialScreen]);
  const currentScreenRef = useRef(initialScreen);
  const inFlightSyncRef = useRef(null);
  const lastBackAtRef = useRef(0);
  const backPromptRef = useRef(false);

  historyStackRef.current = historyStack;
  currentScreenRef.current = currentMobileScreen;
  backPromptRef.current = activeTripBackPrompt;

  useEffect(() => {
    try {
      localStorage.setItem('fg_selected_vehicle', selectedVehicle);
    } catch { }
  }, [selectedVehicle]);

  // Dismiss native Capacitor splash immediately once React mounts
  useEffect(() => {
    import('@capacitor/splash-screen')
      .then(({ SplashScreen }) => SplashScreen?.hide?.())
      .catch(() => { });
  }, []);

  // Track network online/offline status globally across all screens
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Ensure focused mobile inputs scroll cleanly into view above the keyboard
  useEffect(() => {
    const onFocusIn = (e) => {
      const el = e.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
        setTimeout(() => {
          try {
            el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          } catch (err) { }
        }, 250);
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  // Sync active screen to localStorage and URL hash
  useEffect(() => {
    if (typeof window !== 'undefined' && currentMobileScreen) {
      try {
        if (currentMobileScreen !== 's01_splash') {
          localStorage.setItem('fg_active_screen', currentMobileScreen);
        }
        if (window.location.hash !== `#${currentMobileScreen}`) {
          window.history.replaceState({ screen: currentMobileScreen }, '', `#${currentMobileScreen}`);
        }
      } catch (e) { }
    }
  }, [currentMobileScreen]);

  // Screen Navigation with History Support
  const handleNavigate = useCallback((screenId) => {
    persistBookingDraft();
    setActiveTripBackPrompt(false);
    setCurrentMobileScreen(screenId);
    setHistoryStack((prev) => (prev[prev.length - 1] === screenId ? prev : [...prev, screenId]));

    // Push browser history state for back button sync and refresh preservation
    try {
      if (typeof localStorage !== 'undefined' && screenId !== 's01_splash') {
        localStorage.setItem('fg_active_screen', screenId);
      }
      if (typeof window !== 'undefined' && window.history) {
        window.history.pushState({ screen: screenId }, '', `#${screenId}`);
      }
    } catch (e) { }
  }, []);

  const handleBack = useCallback(() => {
    if (historyStackRef.current.length > 1) {
      const nextStack = [...historyStackRef.current];
      nextStack.pop();
      const prevScreen = nextStack[nextStack.length - 1];
      setHistoryStack(nextStack);
      setCurrentMobileScreen(prevScreen);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('fg_active_screen', prevScreen);
        }
        if (typeof window !== 'undefined' && window.history) {
          window.history.replaceState({ screen: prevScreen }, '', `#${prevScreen}`);
        }
      } catch (e) { }
    } else if (currentMobileScreen !== 's07_home' && currentMobileScreen !== 's01_splash') {
      setCurrentMobileScreen('s07_home');
      setHistoryStack(['s07_home']);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('fg_active_screen', 's07_home');
        }
        if (typeof window !== 'undefined' && window.history) {
          window.history.replaceState({ screen: 's07_home' }, '', '#s07_home');
        }
      } catch (e) { }
    }
  }, [currentMobileScreen]);

  const handleBackRef = useRef(handleBack);
  const handleNavigateRef = useRef(handleNavigate);
  handleBackRef.current = handleBack;
  handleNavigateRef.current = handleNavigate;

  // Android Native Hardware Back Button & Popstate Hook (registered once with refs)
  useEffect(() => {
    const ACTIVE_RIDE_GUARD_SCREENS = new Set([
      's14_finding_driver',
      's15_driver_assigned',
      's16_driver_arriving',
      's17_driver_arrived',
      's18_trip_started',
      's19_trip_in_progress',
      's20_trip_completed',
    ]);
    let backListener;
    try {
      import('@capacitor/app').then(({ App: CapApp }) => {
        CapApp.addListener('backButton', () => {
          const now = Date.now();
          if (now - lastBackAtRef.current < 300) return;
          lastBackAtRef.current = now;

          const cur = currentScreenRef.current;
          if (backPromptRef.current) {
            setActiveTripBackPrompt(false);
            return;
          }
          if (cur === 's21_confirm_payment') {
            handleNavigateRef.current('s20_trip_completed');
            return;
          }
          if (ACTIVE_RIDE_GUARD_SCREENS.has(cur)) {
            setActiveTripBackPrompt(true);
            return;
          }
          if (historyStackRef.current.length > 1) {
            handleBackRef.current();
          } else if (cur !== 's07_home' && cur !== 's01_splash') {
            handleNavigateRef.current('s07_home');
          } else {
            CapApp.exitApp();
          }
        }).then((l) => { backListener = l; });
      }).catch(() => { });
    } catch {
      // Running outside Capacitor
    }

    // Hook Browser Popstate for Web / PWA back navigation
    const handlePopState = (e) => {
      const targetScreen = e.state?.screen || (window.location.hash ? window.location.hash.replace('#', '') : null);
      if (targetScreen && ALL_MOBILE_SCREENS.some((s) => s.id === targetScreen)) {
        setCurrentMobileScreen(targetScreen);
        try {
          localStorage.setItem('fg_active_screen', targetScreen);
        } catch (err) { }
      } else {
        handleBackRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (backListener && backListener.remove) backListener.remove();
    };
  }, []);

  // Real-time Push Notification Relay & Device Registration (only when authenticated)
  useEffect(() => {
    const token =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_auth_token')) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('fg_auth_token') : null);
    if (!token) return undefined;

    socketService.connect();

    const registerCustomerPush = () => {
      try {
        const stored = localStorage.getItem('fgdrivo_user');
        const user = stored ? JSON.parse(stored) : {};
        const phone = user?.phone || '';
        if (phone) socketService.subscribeUser(phone);

        let pushTok = localStorage.getItem('fg_cust_push_token');
        if (!pushTok) {
          pushTok = `web_usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          localStorage.setItem('fg_cust_push_token', pushTok);
        }
        RideXAPI.registerPushDevice({
          token: pushTok,
          platform: window.Capacitor?.isNativePlatform?.() ? 'android' : 'web',
          deviceName: navigator.userAgent?.includes('Android') ? 'Android Passenger App' : 'Web Passenger Client',
        }).catch(() => { });
      } catch { }
    };

    registerCustomerPush();
    const unbindPush = socketService.on('push:notification', (payload) => {
      if (!payload || (payload.role && payload.role !== 'passenger' && payload.role !== 'all')) return;
      if (getAppSettings().pushNotifications === false) return;
      setPushBanner(payload);
      setTimeout(() => setPushBanner(null), 5200);
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(payload.title || 'FG DRIVO', { body: payload.body || '' });
        }
      } catch { }
    });

    const preStartScreens = ['s14_finding_driver', 's15_driver_assigned', 's16_driver_arriving', 's17_driver_arrived'];
    if (preStartScreens.includes(currentMobileScreen)) {
      const snap = getActiveRideSnapshot();
      if (snap?.id) {
        DeviceLocation.getCurrentPosition({ enableHighAccuracy: getAppSettings().highAccuracyGps !== false, timeout: 6000 })
          .then((pos) => {
            if (pos && !pos.isFallback) {
              socketService.emitPassengerTelemetry(snap.id, { lat: pos.latitude, lng: pos.longitude, accuracy: pos.accuracy });
            }
          })
          .catch(() => { });
      }
    }

    return () => {
      unbindPush();
    };
  }, [currentMobileScreen]);

  // Automatic GPS permission & live fix every time app opens or resumes
  useEffect(() => {
    let active = true;
    let stopWatchFn = null;
    let gpsPollTimer = null;

    let lastCustTelemetryAt = 0;
    const shareLiveCustomerGps = (lat, lng, accuracy) => {
      const now = Date.now();
      if (now - lastCustTelemetryAt < 3500) return;
      const snap = getActiveRideSnapshot();
      const st = String(snap?.status || '').toLowerCase();
      if (snap?.id && ['finding_driver', 'offered', 'driver_assigned', 'accepted', 'driver_arriving', 'driver_arrived'].includes(st)) {
        lastCustTelemetryAt = now;
        socketService.emitPassengerTelemetry(snap.id, { lat, lng, accuracy });
      }
    };

    const reportGpsUnavailable = (denied = false) => {
      if (!active) return;
      applyAutoGpsFix(null, null, '', false, {
        isFallback: true,
        permission: denied ? 'denied' : 'unavailable',
        reason: denied
          ? 'Location permission denied — set pickup manually'
          : 'GPS disabled or signal lost — turn on Location to keep tracking live',
      });
    };

    const runAutoGps = async () => {
      try {
        const granted = await DeviceLocation.requestPermission();
        const highAcc = getAppSettings().highAccuracyGps !== false;
        const pos = await DeviceLocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout: 6000, maximumAge: 3000 });
        if (!active || !pos) return;
        const CACHE_STALE_MS = 30000;
        const fixAgeMs = pos.timestamp ? Date.now() - Number(pos.timestamp) : Infinity;
        if (pos.isFallback || (pos.isCached && fixAgeMs > CACHE_STALE_MS)) {
          reportGpsUnavailable(!granted);
          return;
        }
        if (pos.isCached) {
          shareLiveCustomerGps(pos.latitude, pos.longitude, pos.accuracy);
          return;
        }
        shareLiveCustomerGps(pos.latitude, pos.longitude, pos.accuracy);
        let shortAddr = '';
        try {
          shortAddr = await DeviceLocation.reverseGeocode(pos.latitude, pos.longitude);
        } catch { /* ignore geocode timeout */ }
        if (active) {
          applyAutoGpsFix(pos.latitude, pos.longitude, shortAddr, false, {
            isFallback: false,
            permission: 'granted',
            accuracy: pos.accuracy,
          });
        }
      } catch {
        reportGpsUnavailable(false);
      }
    };

    runAutoGps();
    DeviceLocation.watchPosition(
      async (pos) => {
        if (!active || !pos || pos.isFallback) return;
        applyAutoGpsFix(pos.latitude, pos.longitude, '', false, {
          isFallback: false,
          permission: 'granted',
          accuracy: pos.accuracy,
        });
        shareLiveCustomerGps(pos.latitude, pos.longitude, pos.accuracy);
      },
      (err) => {
        const denied = err && (err.code === 1 || /denied/i.test(String(err.message || '')));
        reportGpsUnavailable(denied);
      }
    ).then((fn) => {
      if (!active && typeof fn === 'function') fn();
      else stopWatchFn = fn;
    }).catch(() => { });

    // Poll GPS health every 4s during an active trip so toggling Location OFF mid-trip warns quickly
    gpsPollTimer = setInterval(() => {
      const snap = getActiveRideSnapshot();
      const st = String(snap?.status || '').toLowerCase();
      if (snap?.id && ['driver_assigned', 'accepted', 'driver_arriving', 'driver_arrived', 'trip_started', 'trip_in_progress', 'in_progress'].includes(st)) {
        runAutoGps();
      }
    }, 4000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runAutoGps();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      if (typeof stopWatchFn === 'function') stopWatchFn();
      if (gpsPollTimer) clearInterval(gpsPollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Hydrate and sync active ride across cold restarts, resume from Home/Recent Apps, phone calls & reconnects
  const syncActiveRide = useCallback(async () => {
    const token =
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_auth_token')) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('fg_auth_token') : null);
    if (!token) return null;
    if (inFlightSyncRef.current) return inFlightSyncRef.current;

    const localSnap = getActiveRideSnapshot();
    const run = (async () => {
      try {
        socketService.connect();
        if (localSnap?.id) socketService.subscribeToRide(localSnap.id);

        const res = await RideXAPI.getActiveRide(localSnap?.id || undefined);
        setOfflineRecovery(null);
        const cur = currentScreenRef.current;

        if (res?.terminalStatus === 'cancelled') {
          const reason = res?.ride?.cancelReason ? ` (${res.ride.cancelReason})` : '';
          setDriverCancelledNotice(
            res?.ride?.cancelledBy === 'driver'
              ? `Driver cancelled this ride${reason}. Please book another ride.`
              : `Your ride was cancelled${reason}.`
          );
          clearCustomerActiveRide();
          setCurrentMobileScreen('s07_home');
          return 's07_home';
        }

        if (res?.terminalStatus === 'completed' && res?.ride?.paymentStatus === 'Paid') {
          const receiptScreen = restoreCustomerActiveRide(res.ride);
          clearCustomerActiveRide();
          const tripScreens = ['s01_splash', 's07_home', 's14_finding_driver', 's15_driver_assigned', 's16_driver_arriving', 's17_driver_arrived', 's18_trip_started', 's19_trip_in_progress', 's20_trip_completed', 's21_confirm_payment'];
          if (receiptScreen && tripScreens.includes(cur)) {
            setCurrentMobileScreen(receiptScreen);
          }
          return receiptScreen;
        }

        if (res?.active && res?.ride) {
          const targetScreen = restoreCustomerActiveRide(res.ride);
          if (targetScreen) {
            try {
              if (cur === 's01_splash') {
                sessionStorage.setItem('fg_target_screen', targetScreen);
              }
              localStorage.setItem('fg_active_screen', targetScreen);
            } catch (e) { }
            const liveStatuses = ['finding_driver', 'driver_assigned', 'driver_arrived', 'trip_started', 'trip_in_progress', 'completed'];
            const liveScreens = ['s14_finding_driver', 's15_driver_assigned', 's16_driver_arriving', 's17_driver_arrived', 's18_trip_started', 's19_trip_in_progress', 's20_trip_completed', 's21_confirm_payment'];
            const keepSubScreen =
              (cur === 's21_confirm_payment' && targetScreen === 's20_trip_completed') ||
              (cur === 's16_driver_arriving' && targetScreen === 's15_driver_assigned') ||
              cur === 's31_safety' ||
              cur === 's32_emergency_contacts';
            if (cur !== 's01_splash' && !keepSubScreen && (liveScreens.includes(cur) || liveStatuses.includes(String(res.ride.status || '').toLowerCase()))) {
              setCurrentMobileScreen(targetScreen);
            }
          }
          return targetScreen;
        }

        // No active ride on server: clear stale local active lock if we were sitting on an active-trip screen
        if (localSnap?.id) {
          clearCustomerActiveRide();
          if (['s14_finding_driver', 's15_driver_assigned', 's16_driver_arriving', 's17_driver_arrived', 's18_trip_started', 's19_trip_in_progress', 's20_trip_completed'].includes(cur)) {
            setCurrentMobileScreen('s07_home');
          }
        }
        return null;
      } catch {
        if (localSnap?.id) {
          setOfflineRecovery({
            rideId: localSnap.id,
            status: localSnap.status || 'active',
            pickup: localSnap.pickup || 'Pickup',
            destination: localSnap.destination || 'Destination',
          });
        }
        return null;
      } finally {
        inFlightSyncRef.current = null;
      }
    })();

    inFlightSyncRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    syncActiveRide();
    let appStateListener;
    try {
      import('@capacitor/app').then(({ App: CapApp }) => {
        CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            syncActiveRide();
          }
        }).then((l) => { appStateListener = l; });
      }).catch(() => { });
    } catch { }

    const onResumeOnline = () => { syncActiveRide(); };
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncActiveRide();
    };
    const onSocketAuthError = () => {
      try {
        sessionStorage.removeItem('fg_auth_token');
        localStorage.removeItem('fg_auth_token');
        localStorage.removeItem('fgdrivo_user');
        localStorage.removeItem('fg_user');
      } catch { }
      socketService.disconnect();
      setCurrentMobileScreen('s03_login');
    };
    window.addEventListener('online', onResumeOnline);
    window.addEventListener('fg:socket-auth-error', onSocketAuthError);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.removeEventListener('online', onResumeOnline);
      window.removeEventListener('fg:socket-auth-error', onSocketAuthError);
      document.removeEventListener('visibilitychange', onVisible);
      if (appStateListener && appStateListener.remove) appStateListener.remove();
    };
  }, [syncActiveRide]);

  // Native Android Status Bar Coloring
  useEffect(() => {
    try {
      import('@capacitor/status-bar').then(({ StatusBar, Style }) => {
        const darkHeaderScreens = [
          's01_splash', 's02_onboarding', 's08_pickup', 's09_destination_search',
          's11_route_preview', 's13_fare_estimate', 's14_finding_driver',
          's20_trip_completed', 's21_confirm_payment', 's22_rating', 's23_receipt',
          's23_ride_history', 's24_ride_details', 's25_saved_places', 's26_payment_methods',
          's27_add_card', 's28_wallet', 's30_edit_profile', 's33_notifications',
          's34_help', 's35_settings',
        ];
        if (darkHeaderScreens.includes(currentMobileScreen)) {
          StatusBar.setStyle({ style: Style.Dark }).catch(() => { });
          StatusBar.setBackgroundColor({ color: currentMobileScreen === 's01_splash' || currentMobileScreen === 's02_onboarding' ? '#1E1236' : '#5427A8' }).catch(() => { });
        } else {
          StatusBar.setStyle({ style: Style.Light }).catch(() => { });
          StatusBar.setBackgroundColor({ color: '#FFFFFF' }).catch(() => { });
        }
      }).catch(() => { });
    } catch {
      // Running outside Capacitor
    }
  }, [currentMobileScreen]);

  // Render the current mobile screen component
  const renderMobileScreen = () => {
    const props = {
      onNavigate: handleNavigate,
      onBack: handleBack,
      selectedVehicle,
      setSelectedVehicle,
    };

    switch (currentMobileScreen) {
      case 's01_splash': return <Screen01Splash {...props} />;
      case 's02_onboarding': return <Screen02Onboarding {...props} />;
      case 's03_login': return <Screen03Login {...props} />;
      case 's04_otp': return <Screen04OTP {...props} />;
      case 's05_location_permission': return <Screen05LocationPermission {...props} />;
      case 's06_notification_permission': return <Screen06NotificationPermission {...props} />;
      case 's07_home': return <Screen07Home {...props} />;
      case 's08_pickup': return <Screen08Pickup {...props} />;
      case 's09_destination_search': return <Screen09DestinationSearch {...props} />;
      case 's10_choose_ride': return <Screen10ChooseRide {...props} />;
      case 's11_route_preview': return <Screen11RoutePreview {...props} />;
      case 's12_booking_confirm':
      case 's13_booking_confirm': return <Screen12BookingConfirm {...props} />;
      case 's13_fare_estimate':
      case 's12_fare_estimate': return <Screen13FareEstimate {...props} />;
      case 's14_finding_driver': return <Screen14FindingDriver {...props} />;
      case 's15_driver_assigned': return <Screen15DriverAssigned {...props} />;
      case 's16_driver_arriving': return <Screen16DriverArriving {...props} />;
      case 's17_driver_arrived': return <Screen17DriverArrived {...props} />;
      case 's18_trip_started': return <Screen18TripStarted {...props} />;
      case 's19_trip_in_progress': return <Screen19TripInProgress {...props} />;
      case 's20_trip_completed': return <Screen20TripCompleted {...props} />;
      case 's21_confirm_payment': return <Screen21ConfirmPayment {...props} />;
      case 's22_rating':
      case 's21_rating': return <Screen22Rating {...props} />;
      case 's23_receipt':
      case 's22_receipt': return <Screen23Receipt {...props} />;
      case 's24_ride_history':
      case 's23_ride_history': return <Screen23RideHistory {...props} />;
      case 's25_ride_details':
      case 's24_ride_details': return <Screen24RideDetails {...props} />;
      case 's25_saved_places': return <Screen25SavedPlaces {...props} />;
      case 's26_payment_methods': return <Screen26PaymentMethods {...props} />;
      case 's27_add_card': return <Screen27AddCard {...props} />;
      case 's28_wallet': return <Screen28Wallet {...props} />;
      case 's29_profile': return <Screen29Profile {...props} />;
      case 's30_edit_profile': return <Screen30EditProfile {...props} />;
      case 's31_safety': return <Screen31Safety {...props} />;
      case 's32_emergency_contacts': return <Screen32EmergencyContacts {...props} />;
      case 's33_notifications': return <Screen33Notifications {...props} />;
      case 's34_help': return <Screen34Help {...props} />;
      case 's35_settings': return <Screen35Settings {...props} />;
      default: return <Screen07Home {...props} />;
    }
  };

  return (
    <div className="fg-drivo-app-wrapper">
      {/* Native Edge-to-Edge Android Screen Container */}
      <div className="fg-drivo-android-viewport">
        {pushBanner && (
          <div
            onClick={() => setPushBanner(null)}
            style={{
              position: 'absolute',
              top: 'calc(10px + env(safe-area-inset-top, 0px))',
              left: '12px',
              right: '12px',
              zIndex: 9999,
              backgroundColor: '#241052',
              color: '#FFFFFF',
              borderRadius: '16px',
              padding: '12px 14px',
              border: '1.5px solid #F5C400',
              boxShadow: '0 14px 30px rgba(24,9,59,0.35)',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#FFD83B' }}>{pushBanner.title}</div>
            <div style={{ fontSize: '12px', opacity: 0.92, marginTop: '2px' }}>{pushBanner.body}</div>
          </div>
        )}
        {(!isOnline || offlineRecovery) && (
          <div
            role="alert"
            style={{
              position: 'relative',
              zIndex: 9998,
              backgroundColor: '#991B1B',
              color: '#FFFFFF',
              padding: 'calc(6px + env(safe-area-inset-top, 0px)) 14px 8px',
              fontSize: '12px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              borderBottom: '2px solid #F5C400',
            }}
          >
            <span style={{ flex: 1 }}>
              {offlineRecovery
                ? `Offline — Last synced trip ${offlineRecovery.rideId} (${String(offlineRecovery.status).replace(/_/g, ' ')}).`
                : 'You are offline — Internet connection lost. Active trip state will sync automatically when online.'}
            </span>
            <button
              type="button"
              onClick={() => syncActiveRide()}
              style={{
                minHeight: '36px',
                padding: '4px 10px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#F5C400',
                color: '#24153F',
                fontWeight: 900,
                fontSize: '11px',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Retry Sync
            </button>
          </div>
        )}
        {activeTripBackPrompt && (
          <div
            role="dialog"
            aria-modal="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 9999,
              backgroundColor: 'rgba(18, 9, 42, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
          >
            <div style={{ width: '100%', maxWidth: '340px', backgroundColor: '#FFFFFF', borderRadius: '20px', padding: '20px', boxShadow: '0 18px 40px rgba(0,0,0,0.35)' }}>
              <div style={{ fontSize: '17px', fontWeight: 900, color: '#24153F', marginBottom: '6px' }}>
                Ride in Progress
              </div>
              <div style={{ fontSize: '13px', color: '#4B5563', lineHeight: 1.45, marginBottom: '16px' }}>
                Your active trip stays live and will NOT be cancelled if you leave this screen.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setActiveTripBackPrompt(false)}
                  style={{ width: '100%', minHeight: '48px', borderRadius: '12px', border: 'none', backgroundColor: '#5427A8', color: '#FFFFFF', fontWeight: 800, fontSize: '14px', cursor: 'pointer' }}
                >
                  Stay on Trip Screen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTripBackPrompt(false);
                    handleNavigate('s07_home');
                  }}
                  style={{ width: '100%', minHeight: '48px', borderRadius: '12px', border: '1.5px solid #D8CDF3', backgroundColor: '#F8F6FD', color: '#24153F', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}
                >
                  Go to Home (Keep Ride Active)
                </button>
              </div>
            </div>
          </div>
        )}
        <ErrorBoundary onReset={() => handleNavigate('s07_home')}>
          {renderMobileScreen()}
        </ErrorBoundary>
      </div>
    </div>
  );
}
