// FG DRIVO Push & In-App Notifications Controller
import { db } from '../db.js';
import { PushService } from '../services/pushService.js';

export class NotificationsController {
  static getNotifications(req, res) {
    const role = req.query.role ? String(req.query.role).toLowerCase() : '';
    const cleanPhone = req.query.phone ? db.normalizePhone10(req.query.phone) : '';
    let notifications = db.get('notifications') || [];

    if (role || cleanPhone) {
      notifications = notifications.filter((n) => {
        const matchRole = !role || !n.targetRole || n.targetRole === role || n.targetRole === 'all';
        const matchPhone = !cleanPhone || !n.targetPhone || n.targetPhone === cleanPhone;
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
    const notifications = db.get('notifications') || [];
    const updated = notifications.map((n) => ({ ...n, unread: false }));
    db.set('notifications', updated);

    return res.json({
      success: true,
      message: 'All notifications marked as read.',
      unreadCount: 0,
      notifications: updated,
    });
  }

  static async registerDevice(req, res) {
    const { role = 'passenger', targetId = '', phone = '', token, platform = 'web', deviceName = '' } = req.body || {};
    if (!token) {
      return res.status(400).json({ success: false, error: 'Push token is required' });
    }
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
