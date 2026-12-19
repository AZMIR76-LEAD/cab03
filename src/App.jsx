// FG DRIVO Android Native App Entrypoint
// Pure Full-Screen Android Application (No Desktop Frames / No Web Bezels)

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RideXAPI } from './services/api';
import { DeviceLocation } from './services/deviceLocation';
import { applyAutoGpsFix } from './screens/mobile/ScreenRegistry';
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

      // Optional dev bypass: ?nosplash=true
      if (params.get('nosplash') === 'true') {
        if (hash && ALL_MOBILE_SCREENS.some((s) => s.id === hash)) return hash;
        const saved = localStorage.getItem('fg_active_screen');
        if (saved && ALL_MOBILE_SCREENS.some((s) => s.id === saved)) return saved;
        return 's07_home';
      }

      // If user opened with a specific hash (e.g. #s28_wallet), preserve it for post-splash navigation
      if (hash && hash !== 's01_splash' && ALL_MOBILE_SCREENS.some((s) => s.id === hash)) {
        sessionStorage.setItem('fg_target_screen', hash);
      }
    }
  } catch (e) { }
  // Always start on the animated starting splash screen (Screen01Splash) on app launch!
  return 's01_splash';
}

export default function App() {
  const initialScreen = getInitialScreen();
  const [currentMobileScreen, setCurrentMobileScreen] = useState(initialScreen);
  const [selectedVehicle, setSelectedVehicle] = useState('sedan');
  const [historyStack, setHistoryStack] = useState([initialScreen]);
  const [pushBanner, setPushBanner] = useState(null);
  const historyStackRef = useRef([initialScreen]);

  historyStackRef.current = historyStack;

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
    setCurrentMobileScreen(screenId);
    setHistoryStack((prev) => [...prev, screenId]);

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

  // Android Native Hardware Back Button & Popstate Hook
  useEffect(() => {
    // 1. Hook Capacitor Native Android Hardware Back Button
    let backListener;
    try {
      import('@capacitor/app').then(({ App: CapApp }) => {
        CapApp.addListener('backButton', () => {
          if (historyStackRef.current.length > 1) {
            handleBack();
          } else if (currentMobileScreen !== 's07_home' && currentMobileScreen !== 's01_splash') {
            handleNavigate('s07_home');
          } else {
            CapApp.exitApp();
          }
        }).then((l) => { backListener = l; });
      }).catch(() => { });
    } catch {
      // Running outside Capacitor
    }

    // 2. Hook Browser Popstate for Web / PWA back navigation
    const handlePopState = (e) => {
      const targetScreen = e.state?.screen || (window.location.hash ? window.location.hash.replace('#', '') : null);
      if (targetScreen && ALL_MOBILE_SCREENS.some((s) => s.id === targetScreen)) {
        setCurrentMobileScreen(targetScreen);
        try {
          localStorage.setItem('fg_active_screen', targetScreen);
        } catch (err) { }
      } else {
        handleBack();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (backListener && backListener.remove) backListener.remove();
    };
  }, [handleBack, handleNavigate, currentMobileScreen]);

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

    return () => {
      unbindPush();
    };
  }, [currentMobileScreen]);

  // Automatic GPS permission & live fix every time app opens or resumes
  useEffect(() => {
    let active = true;
    let stopWatch = null;

    const runAutoGps = async () => {
      try {
        const granted = await DeviceLocation.requestPermission();
        const highAcc = getAppSettings().highAccuracyGps !== false;
        const pos = await DeviceLocation.getCurrentPosition({ enableHighAccuracy: highAcc, timeout: 10000 });
        if (!active || !pos) return;
        if (pos.isFallback) {
          applyAutoGpsFix(pos.latitude, pos.longitude, '', false, {
            isFallback: true,
            permission: granted ? 'unavailable' : 'denied',
            reason: granted
              ? 'GPS unavailable — using approximate zone'
              : 'Location permission denied — tap to set manually',
          });
          return;
        }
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
      } catch { /* GPS may still be initializing; watchPosition will pick up */ }
    };

    runAutoGps();
    stopWatch = DeviceLocation.watchPosition(async (pos) => {
      if (!active || !pos || pos.isFallback) return;
      applyAutoGpsFix(pos.latitude, pos.longitude, '');
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runAutoGps();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      if (typeof stopWatch === 'function') stopWatch();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Native Android Status Bar Coloring
  useEffect(() => {
    try {
      import('@capacitor/status-bar').then(({ StatusBar, Style }) => {
        const darkScreens = ['s01_splash', 's14_finding_driver'];
        if (darkScreens.includes(currentMobileScreen)) {
          StatusBar.setStyle({ style: Style.Dark }).catch(() => { });
          StatusBar.setBackgroundColor({ color: '#1E1236' }).catch(() => { });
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
        <ErrorBoundary onReset={() => handleNavigate('s07_home')}>
          {renderMobileScreen()}
        </ErrorBoundary>
      </div>
    </div>
  );
}
