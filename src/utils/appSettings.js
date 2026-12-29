// FG DRIVO Persistent App Settings & Bilingual i18n Store
import { useState, useEffect } from 'react';

const SETTINGS_STORAGE_KEY = 'fg_app_settings';

export const DEFAULT_APP_SETTINGS = {
  pushNotifications: true,
  highAccuracyGps: true,
  soundEnabled: true,
  biometrics: true,
  language: 'en',
};

const LISTENERS = new Set();

export function getAppSettings() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_APP_SETTINGS };
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_APP_SETTINGS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      language: parsed?.language === 'ta' ? 'ta' : 'en',
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function updateAppSettings(patch) {
  const next = {
    ...getAppSettings(),
    ...(patch && typeof patch === 'object' ? patch : {}),
  };
  next.language = next.language === 'ta' ? 'ta' : 'en';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch { /* ignore storage quota errors */ }
  LISTENERS.forEach((fn) => {
    try { fn(next); } catch { /* ignore listener error */ }
  });
  return next;
}

export function useAppSettings() {
  const [settings, setSettings] = useState(() => getAppSettings());
  useEffect(() => {
    const onUpdate = (next) => setSettings(next);
    LISTENERS.add(onUpdate);
    return () => LISTENERS.delete(onUpdate);
  }, []);
  return [settings, updateAppSettings];
}

export const CUSTOMER_TRANSLATIONS = {
  ta: {
    'Home': 'முகப்பு',
    'Rides': 'பயணங்கள்',
    'Wallet': 'வாலட்',
    'Profile': 'சுயவிவரம்',
    'Where do you want to go?': 'எங்கு செல்ல விரும்புகிறீர்கள்?',
    'Where would you like to go today?': 'இன்று எங்கு செல்ல விரும்புகிறீர்கள்?',
    'Choose your ride and get there comfortably': 'உங்கள் பயணத்தைத் தேர்ந்தெடுத்து வசதியாகச் செல்லுங்கள்',
    'Search destination...': 'சேரும் இடத்தைத் தேடுங்கள்...',
    'Get a ride in minutes': 'சில நிமிடங்களில் சவாரி பெறுங்கள்',
    'Good evening,': 'வணக்கம்,',
    'RIDE NOW': 'இப்போது பயணம்',
    'away from you': 'உங்களிடமிருந்து தொலைவு',
    'Detecting GPS...': 'GPS இடத்தைக் கண்டறிகிறது...',
    'Set →': 'அமை →',
    'Dismiss': 'மூடு',
    'Set Pickup Location': 'ஏறும் இடத்தைத் தேர்வுசெய்',
    'Use Current GPS Location': 'தற்போதைய GPS இடத்தைப் பயன்படுத்து',
    'POPULAR PICKUP HUBS IN DINDIGUL': 'திண்டுக்கல்லில் முக்கிய ஏறும் இடங்கள்',
    'Recommended Rides': 'பரிந்துரைக்கப்பட்ட சவாரிகள்',
    'Continue with': 'தொடரவும்:',
    'Bargain': 'பேரம்',
    'Fixed': 'நிலையானது',
    'YOUR OFFERED FARE': 'நீங்கள் வழங்கும் கட்டணம்',
    'Recommended': 'பரிந்துரை',
    'Fare & Payment': 'கட்டணம் & செலுத்துதல்',
    'Base Fare': 'அடிப்படைக் கட்டணம்',
    'Platform Fee': 'தளக் கட்டணம்',
    'Total Fare': 'மொத்தக் கட்டணம்',
    'Payment Method': 'பணம் செலுத்தும் முறை',
    'Payment Method (Final Step)': 'பணம் செலுத்தும் முறை (இறுதி படி)',
    'Change': 'மாற்று',
    'Switch': 'மாற்று',
    'Confirm Booking': 'முன்பதிவை உறுதிசெய்',
    'Driver Assigned': 'ஓட்டுநர் நியமிக்கப்பட்டார்',
    'LIVE GPS TRACKING': 'நேரலை GPS கண்காணிப்பு',
    'Track Driver Live →': 'ஓட்டுநரை நேரலையில் காண்க →',
    'Your driver has arrived!': 'உங்கள் ஓட்டுநர் வந்துவிட்டார்!',
    'TRIP IN PROGRESS': 'பயணம் நடைபெறுகிறது',
    'Call': 'அழை',
    'Chat': 'உரையாடு',
    'Share': 'பகிர்',
    'Safety': 'பாதுகாப்பு',
    'Cancel Ride': 'பயணத்தை ரத்து செய்',
    'Cancel this ride?': 'இந்தப் பயணத்தை ரத்து செய்யவா?',
    'Keep Ride': 'தொடரவும்',
    'Confirm Cancel': 'ரத்தை உறுதிசெய்',
    'Cancelling...': 'ரத்து செய்கிறது...',
    'GPS turned off mid-trip. Enable Location for live accuracy.': 'பயணத்தின் நடுவே GPS அணைக்கப்பட்டுள்ளது. துல்லியத்திற்கு Location-ஐ இயக்கவும்.',
    'Enable': 'இயக்கு',
    'TOTAL TRIP FARE': 'மொத்த பயணக் கட்டணம்',
    'Confirm Payment': 'கட்டணத்தை உறுதிசெய்',
    'Payment Confirmed': 'கட்டணம் உறுதிசெய்யப்பட்டது',
    'Payment Pending': 'கட்டணம் நிலுவையில் உள்ளது',
    'Payment Failed': 'கட்டணம் தோல்வியடைந்தது',
    'Payment Cancelled': 'கட்டணம் ரத்து செய்யப்பட்டது',
    'Total Amount Due': 'செலுத்த வேண்டிய மொத்த தொகை',
    'How was your ride?': 'உங்கள் பயணம் எப்படி இருந்தது?',
    'Your Rides': 'உங்கள் பயணங்கள்',
    'upcoming': 'வரவிருக்கும்',
    'completed': 'முடிந்தவை',
    'cancelled': 'ரத்தானவை',
    'FG DRIVO Wallet': 'FG DRIVO வாலட்',
    'CURRENT BALANCE': 'தற்போதைய இருப்பு',
    'Add Money': 'பணம் சேர்க்கவும்',
    'Manage': 'நிர்வகி',
    'Customer Profile Hub': 'பயனர் சுயவிவர மையம்',
    'Edit': 'திருத்து',
    'Personal Information': 'தனிப்பட்ட விவரங்கள்',
    'Payment Methods': 'பணம் செலுத்தும் முறைகள்',
    'Saved Places': 'சேமித்த இடங்கள்',
    'Emergency Contacts': 'அவசர தொடர்புகள்',
    'Safety Center': 'பாதுகாப்பு மையம்',
    'Notifications': 'அறிவிப்புகள்',
    'App Settings': 'பயன்பாட்டு அமைப்புகள்',
    'Help & Support': 'உதவி & ஆதரவு',
    'Settings': 'அமைப்புகள்',
    'PREFERENCES': 'விருப்பத்தேர்வுகள்',
    'Push Notifications': 'அறிவிப்புகள்',
    'High Accuracy GPS': 'துல்லியமான GPS',
    'Sound & Chimes': 'ஒலி & அறிவிப்பு ஓசை',
    'App Language': 'பயன்பாட்டு மொழி',
    'FaceID / Biometric Login': 'கைரேகை / பயோமெட்ரிக் உள்நுழைவு',
    'LEGAL & SYSTEM': 'சட்டம் & அமைப்பு',
    'Sign Out of FG DRIVO': 'FG DRIVO-லிருந்து வெளியேறு',
    'Delete Account & Personal Data': 'கணக்கு & தனிப்பட்ட தரவை நீக்கு',
    'Trigger Emergency SOS (112)': 'அவசர SOS அழைப்பு (112)',
    'Call 112 Directly': 'நேரடியாக 112 அழைக்கவும்',
    'Share Live Trip': 'நேரலை பயணத்தைப் பகிர்',
    'Confirm & Pay': 'உறுதிசெய்து பணம் செலுத்து',
    'Book Ride': 'சவாரி முன்பதிவு செய்',
    'Mobile Number': 'மொபைல் எண்',
    'Email Address': 'மின்னஞ்சல் முகவரி',
    'Verify OTP': 'OTP சரிபார்',
  },
};

export function tr(key, lang = getAppSettings().language) {
  if (lang === 'ta' && CUSTOMER_TRANSLATIONS.ta[key]) {
    return CUSTOMER_TRANSLATIONS.ta[key];
  }
  return key;
}
