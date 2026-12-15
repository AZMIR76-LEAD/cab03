import { Router } from 'express';
import { db } from '../db.js';
import { SUPPORT_INFO } from '../config/constants.js';
import { requirePassengerOrDriver } from '../middleware/auth.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const router = Router();

router.get('/info', (req, res) => {
  res.json({
    success: true,
    hotline: SUPPORT_INFO.hotline,
    tel: SUPPORT_INFO.tel,
    hours: SUPPORT_INFO.hours,
  });
});

router.get(
  '/tickets',
  requirePassengerOrDriver,
  asyncHandler(async (req, res) => {
    const actorRole = req.auth?.role || 'passenger';
    const actorId = req.auth?.sub || '';
    const actorPhone = req.auth?.phone || req.authUser?.phone || '';
    const tickets = await db.getSupportTicketsForActor({ actorRole, actorId, actorPhone });
    res.json({
      success: true,
      hotline: SUPPORT_INFO.hotline,
      tel: SUPPORT_INFO.tel,
      tickets,
    });
  })
);

router.post(
  '/tickets',
  requirePassengerOrDriver,
  sensitiveActionLimiter,
  asyncHandler(async (req, res) => {
    const { category, message, rideId } = req.body || {};
    const cleanCategory = String(category || '').trim();
    const cleanMessage = String(message || '').trim();
    if (!cleanCategory || cleanCategory.length > 80) {
      return res.status(400).json({ success: false, error: 'Valid support category is required.' });
    }
    if (cleanMessage.length < 5 || cleanMessage.length > 1000) {
      return res.status(400).json({ success: false, error: 'Message must be between 5 and 1000 characters.' });
    }

    const actorRole = req.auth?.role || 'passenger';
    const actorId = req.auth?.sub || req.authUser?.id || '';
    const actorPhone = req.auth?.phone || req.authUser?.phone || '';

    const ticket = await db.addSupportTicket({
      actorRole,
      actorId,
      actorPhone,
      category: cleanCategory,
      message: cleanMessage,
      rideId: String(rideId || '').trim().slice(0, 64),
    });

    await db.addAuditLog({
      actorRole,
      actorId: actorId || actorPhone || 'unknown',
      action: 'SUPPORT_TICKET_CREATED',
      target: ticket.id,
      correlationId: req.correlationId || '',
      metadata: { category: ticket.category },
    });

    res.status(201).json({
      success: true,
      ticket,
      hotline: SUPPORT_INFO.hotline,
      tel: SUPPORT_INFO.tel,
      message: `Support request ${ticket.id} logged (${ticket.status}). Call ${SUPPORT_INFO.hotline} for urgent help.`,
    });
  })
);

export default router;
