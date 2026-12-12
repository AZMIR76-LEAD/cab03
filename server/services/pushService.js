// FG DRIVO Push Notification Engine (FCM HTTP v1 + Legacy FCM + Real-time Socket Relay)
import fs from 'fs';
import crypto from 'crypto';
import { db } from '../db.js';
import { getIO } from './socketService.js';

let cachedAccessToken = null;
let cachedTokenExpiry = 0;

function loadServiceAccount() {
  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (inlineJson) {
    try {
      return JSON.parse(inlineJson);
    } catch (err) {
      console.warn('[PushService] Invalid FIREBASE_SERVICE_ACCOUNT_JSON:', err.message);
    }
  }
  const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (filePath && fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch (err) {
      console.warn('[PushService] Failed reading FIREBASE_SERVICE_ACCOUNT_PATH:', err.message);
    }
  }
  return null;
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFcmV1AccessToken(sa) {
  if (!sa?.client_email || !sa?.private_key) return null;
  if (cachedAccessToken && Date.now() < cachedTokenExpiry - 60_000) {
    return cachedAccessToken;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(5000),
  });

  if (!resp.ok) {
    throw new Error(`Google OAuth token error: HTTP ${resp.status}`);
  }
  const json = await resp.json();
  cachedAccessToken = json.access_token;
  cachedTokenExpiry = Date.now() + (Number(json.expires_in) || 3600) * 1000;
  return cachedAccessToken;
}

export class PushService {
  static getStatus() {
    const sa = loadServiceAccount();
    const legacyKey = Boolean(process.env.FCM_SERVER_KEY);
    const tokens = db.getDeviceTokens();
    return {
      fcmV1Configured: Boolean(sa?.project_id && sa?.client_email && sa?.private_key),
      fcmProjectId: sa?.project_id || process.env.VITE_FIREBASE_PROJECT_ID || 'fg-drivo',
      legacyFcmConfigured: legacyKey,
      realtimeSocketRelay: true,
      registeredDevices: tokens.length,
      driverDevices: tokens.filter((t) => t.role === 'driver').length,
      passengerDevices: tokens.filter((t) => t.role === 'passenger').length,
    };
  }

  static async sendToFcmTokens(tokens, { title, body, data = {} }) {
    if (!Array.isArray(tokens) || tokens.length === 0) return { fcmSent: 0, mode: 'none' };

    const realTokens = tokens.filter((t) => t && !String(t).startsWith('web_') && !String(t).startsWith('local_'));
    if (realTokens.length === 0) {
      return { fcmSent: 0, mode: 'socket_only' };
    }

    const sa = loadServiceAccount();
    if (sa?.project_id && sa?.client_email && sa?.private_key) {
      try {
        const accessToken = await getFcmV1AccessToken(sa);
        let sentCount = 0;
        const stringData = Object.fromEntries(
          Object.entries(data || {}).map(([k, v]) => [k, String(v ?? '')])
        );
        for (const fcmToken of realTokens) {
          const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: fcmToken,
                notification: { title, body },
                data: stringData,
                android: {
                  priority: 'high',
                  notification: {
                    sound: 'default',
                    channel_id: 'fg_drivo_high_priority',
                  },
                },
              },
            }),
            signal: AbortSignal.timeout(5000),
          });
          if (res.ok) {
            sentCount++;
          } else {
            const errTxt = await res.text().catch(() => '');
            if (errTxt.includes('UNREGISTERED') || res.status === 404) {
              await db.removeDeviceToken(fcmToken);
            }
          }
        }
        return { fcmSent: sentCount, mode: 'fcm_v1' };
      } catch (err) {
        console.warn('[PushService] FCM v1 dispatch warning:', err.message);
      }
    }

    if (process.env.FCM_SERVER_KEY) {
      try {
        const res = await fetch('https://fcm.googleapis.com/fcm/send', {
          method: 'POST',
          headers: {
            Authorization: `key=${process.env.FCM_SERVER_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            registration_ids: realTokens,
            priority: 'high',
            notification: { title, body, sound: 'default' },
            data,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          return { fcmSent: realTokens.length, mode: 'fcm_legacy' };
        }
      } catch (err) {
        console.warn('[PushService] Legacy FCM dispatch warning:', err.message);
      }
    }

    return { fcmSent: 0, mode: 'socket_only' };
  }

  static async send({
    role = 'passenger',
    phone = '',
    targetId = '',
    category = 'system',
    title,
    body,
    data = {},
    persistInbox = true,
  }) {
    const cleanPhone = db.normalizePhone10(phone);
    const payload = {
      id: `PUSH-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      phone: cleanPhone || '',
      targetId: targetId || '',
      category,
      title,
      body,
      data,
      timestamp: new Date().toISOString(),
    };

    if (persistInbox) {
      db.addNotification({
        category,
        title,
        desc: body,
        targetRole: role,
        targetPhone: cleanPhone,
        unread: true,
      });
    }

    const io = getIO();
    if (io) {
      if (role === 'driver') {
        if (cleanPhone) io.to(`driver:${cleanPhone}`).emit('push:notification', payload);
        else io.to('drivers').emit('push:notification', payload);
      } else if (role === 'passenger') {
        if (cleanPhone) io.to(`user:${cleanPhone}`).emit('push:notification', payload);
        if (data?.rideId) io.to(`ride:${data.rideId}`).emit('push:notification', payload);
        if (!cleanPhone && !data?.rideId) io.emit('push:notification', payload);
      } else if (role === 'admin') {
        io.to('admins').emit('push:notification', payload);
      }
    }

    const matchingTokens = db.getDeviceTokens({
      role: role === 'all' ? undefined : role,
      phone: cleanPhone || undefined,
      targetId: targetId || undefined,
    });

    const fcmRes = await this.sendToFcmTokens(
      matchingTokens.map((t) => t.token),
      { title, body, data: { ...data, category } }
    );

    return {
      success: true,
      payload,
      matchedTokens: matchingTokens.length,
      ...fcmRes,
    };
  }
}
