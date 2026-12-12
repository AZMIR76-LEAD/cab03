import { Router } from 'express';
import { NotificationsController } from '../controllers/notificationsController.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const router = Router();

router.get('/', asyncHandler(NotificationsController.getNotifications));
router.post('/mark-read', asyncHandler(NotificationsController.markAllAsRead));
router.post('/register-device', asyncHandler(NotificationsController.registerDevice));
router.post('/unregister-device', asyncHandler(NotificationsController.unregisterDevice));
router.get('/status', asyncHandler(NotificationsController.getPushStatus));
router.post('/test', asyncHandler(NotificationsController.sendTestPush));

export default router;
