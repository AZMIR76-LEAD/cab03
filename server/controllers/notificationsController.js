// FG DRIVO Push & In-App Notifications Controller
import { db } from '../db.js';
import { PushService } from '../services/pushService.js';

export class NotificationsController {
  static getNotifications(req, res) {
    const actorRole = req.auth?.role;
    const role = actorRole && actorRole !== 'admin' ? actorRole : (req.query.role ? String(req.query.role).toLowerCase() : '');
    const actorPhone = db.normalizePhone10(req.auth?.phone || req.auth?.sub);
    const cleanPhone = actorRole === 'admin' && req.query.phone ? db.normalizePhone10(req.query.phone) : actorPhone;
    let notifications = db.get('notifications') || [];

    if (role || cleanPhone) {
      notifications = notifications.filter((n) => {
        const matchRole = !role || !n.targetRole || n.targetRole === role || n.targetRole === 'all';
        const matchPhone = !n.targetPhone || (cleanPhone && n.targetPhone === cleanPhone);
        return matchRole && matchPhone;
      });
    }

    const unreadCount = notifications.filter((n) => n.unread).length;
    return res.json({
      success: true,
      unreadCount,
      notifications,
    });
  }

  static markAllAsRead(req, res) {
    const actorPhone = db.normalizePhone10(req.auth?.phone);
    const notifications = db.get('notifications') || [];
    const updated = notifications.map((n) => {
      if (req.auth?.role === 'admin' || !n.targetPhone || n.targetPhone === actorPhone) {
        return { ...n, unread: false };
      }
      return n;
    });
    db.set('notifications', updated);

    return res.json({
      success: true,
      message: 'Notifications marked as read.',
      unreadCount: 0,
    });
  }

  static async registerDevice(req, res) {
    const { token, platform = 'web', deviceName = '' } = req.body || {};
    if (!token || typeof token !== 'string' || token.length > 512) {
      return res.status(400).json({ success: false, error: 'Valid push token is required' });
    }
    const role = req.auth?.role || 'passenger';
    const phone = db.normalizePhone10(req.auth?.phone);
    const targetId = role === 'driver' ? `DRV-${(phone || '0000').slice(-4)}` : (req.auth?.sub || phone || 'user');
    const saved = await db.saveDeviceToken({ role, targetId, phone, token, platform, deviceName });
    return res.json({
      success: true,
      device: saved,
      pushStatus: PushService.getStatus(),
    });
  }

  static async unregisterDevice(req, res) {
    const { token } = req.body || {};
    if (token) await db.removeDeviceToken(token);
    return res.json({ success: true });
  }

  static getPushStatus(req, res) {
    return res.json({
      success: true,
      push: PushService.getStatus(),
    });
  }

  static async sendTestPush(req, res) {
    const { role = 'driver', phone = '', title = 'FG DRIVO Test Alert', body = 'Push notifications are active and connected.' } = req.body || {};
    const result = await PushService.send({
      role,
      phone,
      category: 'test',
      title,
      body,
      data: { test: true },
    });
    return res.json(result);
  }
}
