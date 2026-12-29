// FG DRIVO Real-time WebSocket Client Engine
// Connects React Client with Express/Socket.IO Backend Engine

import { io } from 'socket.io-client';
import { Capacitor } from '@capacitor/core';

const getSocketUrl = () => {
  const isDev = Boolean(import.meta.env?.DEV);
  if (isDev && typeof localStorage !== 'undefined') {
    const custom = localStorage.getItem('fg_backend_url');
    if (custom) return custom.replace(/\/+$/, '');
  }
  if (Capacitor.isNativePlatform()) {
    if (import.meta.env.VITE_API_URL) {
      return import.meta.env.VITE_API_URL.replace(/\/+$/, '');
    }
    return isDev ? 'http://10.0.2.2:5000' : 'https://fg-drivo-api-production.up.railway.app';
  }
  return isDev && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://127.0.0.1:5000'
    : window.location.origin;
};

function getAuthToken() {
  try {
    return (
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('fg_auth_token')) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('fg_auth_token') : null) ||
      ''
    );
  } catch {
    return '';
  }
}

class SocketClient {
  constructor() {
    this.socket = null;
    this.socketUrl = '';
    this.currentRideId = null;
    this.listeners = new Map();
    this.isConnected = false;
  }

  connect() {
    const token = getAuthToken();
    if (!token) return null;
    const nextUrl = getSocketUrl();

    if (this.socket && this.socketUrl !== nextUrl) {
      this.socket.disconnect();
      this.socket = null;
    }

    if (this.socket && this.socket.connected) return this.socket;

    if (this.socket) {
      this.socket.auth = { token };
      this.socket.connect();
      return this.socket;
    }

    this.socketUrl = nextUrl;
    this.socket = io(nextUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      timeout: 10000,
    });

    this.socket.on('connect', () => {
      this.isConnected = true;
      console.log(`%c[FG DRIVO Socket]%c Connected to real-time engine: ${this.socket.id}`, 'color: #10B981; font-weight: bold;', 'color: inherit;');

      if (this.currentRideId) {
        this.subscribeToRide(this.currentRideId);
      }
      try {
        const storedUser = localStorage.getItem('fgdrivo_user');
        if (storedUser) {
          const parsed = JSON.parse(storedUser);
          if (parsed?.phone) this.socket.emit('user:subscribe', { phone: parsed.phone });
        }
      } catch { }
    });

    this.socket.on('disconnect', (reason) => {
      this.isConnected = false;
      console.log(`%c[FG DRIVO Socket]%c Disconnected: ${reason}`, 'color: #F59E0B; font-weight: bold;', 'color: inherit;');
    });

    this.socket.on('connect_error', (error) => {
      const msg = String(error?.message || '');
      console.warn('[FG DRIVO Socket] Connection warning:', msg);
      if (/unauthorized|invalid|expired|revoked/i.test(msg)) {
        this.isConnected = false;
        try { this.socket.disconnect(); } catch { }
        this.notifyListeners('socket:auth_error', { message: msg });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('fg:socket-auth-error', { detail: { message: msg } }));
        }
      }
    });

    // Wire global handlers
    const coreEvents = [
      'ride:status_changed',
      'ride:driver_bid',
      'ride:updated',
      'driver:telematics',
      'safety:sos_alert',
      'ride:cancelled',
      'ride:driver_cancelled',
      'ride:completed',
      'ride:payment_updated',
      'ride:no_drivers_available',
      'ride:chat_message',
      'push:notification'
    ];
    coreEvents.forEach((evt) => {
      this.socket.on(evt, (payload) => {
        this.notifyListeners(evt, payload);
      });
    });

    return this.socket;
  }

  subscribeToRide(rideId) {
    if (!rideId) return;
    this.currentRideId = rideId;
    if (this.socket && this.socket.connected) {
      this.socket.emit('ride:subscribe', rideId);
      console.log(`[FG DRIVO Socket] Subscribed to room ride:${rideId}`);
    }
  }

  unsubscribeFromRide(rideId) {
    const id = rideId || this.currentRideId;
    if (id && this.socket && this.socket.connected) {
      this.socket.emit('ride:unsubscribe', id);
    }
    if (this.currentRideId === id) {
      this.currentRideId = null;
    }
  }

  subscribeUser(phone) {
    if (phone && this.socket && this.socket.connected) {
      this.socket.emit('user:subscribe', { phone });
    }
  }

  emitChatMessage(rideId, text, senderName = 'Passenger') {
    if (rideId && text && this.socket && this.socket.connected) {
      this.socket.emit('ride:chat_send', { rideId, sender: 'passenger', senderName, text });
    }
  }

  emitPassengerTelemetry(rideId, coords) {
    if (rideId && coords && this.socket && this.socket.connected) {
      this.socket.emit('passenger:telemetry', { rideId, coords });
    }
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);

    // Auto-connect if listener registered
    if (!this.socket) {
      this.connect();
    }

    // Return unbind function
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(callback);
    }
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentRideId = null;
    this.isConnected = false;
  }

  notifyListeners(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach((cb) => {
        try {
          cb(data);
        } catch (err) {
          console.error(`[FG DRIVO Socket] Listener error for ${event}:`, err);
        }
      });
    }
  }
}

export const socketService = new SocketClient();
