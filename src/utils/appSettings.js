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
    'Where do you want to go?': 'எங்கு செல்ல விரும்புகிறீர்கள்?',
    'Choose your ride and get there comfortably': 'உங்கள் பயணத்தைத் தேர்ந்தெடுத்து வசதியாகச் செல்லுங்கள்',
    'Search destination...': 'சேரும் இடத்தைத் தேடுங்கள்...',
    'Get a ride in minutes': 'சில நிமிடங்களில் சவாரி பெறுங்கள்',
    'Settings': 'அமைப்புகள்',
    'Safety Center': 'பாதுகாப்பு மையம்',
    'Push Notifications': 'அறிவிப்புகள்',
    'High Accuracy GPS': 'துல்லியமான GPS',
    'Sound & Chimes': 'ஒலி & அறிவிப்பு ஓசை',
    'App Language': 'பயன்பாட்டு மொழி',
    'FaceID / Biometric Login': 'கைரேகை / பயோமெட்ரிக் உள்நுழைவு',
    'Trigger Emergency SOS (112)': 'அவசர SOS அழைப்பு (112)',
    'Call 112 Directly': 'நேரடியாக 112 அழைக்கவும்',
    'Share Live Trip': 'நேரலை பயணத்தைப் பகிர்',
    'Confirm & Pay': 'உறுதிசெய்து பணம் செலுத்து',
    'Book Ride': 'சவாரி முன்பதிவு செய்',
    'Recommended Rides': 'பரிந்துரைக்கப்பட்ட சவாரிகள்',
    'Fare & Payment': 'கட்டணம் & செலுத்துதல்',
    'Set Pickup Location': 'ஏறும் இடத்தைத் தேர்வுசெய்',
    'Confirm Booking': 'முன்பதிவை உறுதிசெய்',
    'Home': 'முகப்பு',
    'Rides': 'பயணங்கள்',
    'Wallet': 'வாலட்',
    'Profile': 'சுயவிவரம்',
  },
};

export function tr(key, lang = getAppSettings().language) {
  if (lang === 'ta' && CUSTOMER_TRANSLATIONS.ta[key]) {
    return CUSTOMER_TRANSLATIONS.ta[key];
  }
  return key;
}
