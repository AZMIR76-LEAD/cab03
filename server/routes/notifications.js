import { Router } from 'express';
import { NotificationsController } from '../controllers/notificationsController.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requireAdmin, requireAnyAuthenticated } from '../middleware/auth.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.get('/', requireAnyAuthenticated, asyncHandler(NotificationsController.getNotifications));
router.post('/mark-read', requireAnyAuthenticated, asyncHandler(NotificationsController.markAllAsRead));
router.post('/register-device', requireAnyAuthenticated, sensitiveActionLimiter, asyncHandler(NotificationsController.registerDevice));
router.post('/unregister-device', requireAnyAuthenticated, asyncHandler(NotificationsController.unregisterDevice));
router.get('/status', requireAdmin, asyncHandler(NotificationsController.getPushStatus));
router.post('/test', requireAdmin, sensitiveActionLimiter, asyncHandler(NotificationsController.sendTestPush));

export default router;
