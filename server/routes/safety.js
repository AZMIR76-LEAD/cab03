import { Router } from 'express';
import { SafetyController } from '../controllers/safetyController.js';
import { validateEmergencyContact } from '../middleware/validator.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requirePassenger } from '../middleware/auth.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.use(requirePassenger);
router.get('/contacts', asyncHandler(SafetyController.getEmergencyContacts));
router.post('/contacts', sensitiveActionLimiter, validateEmergencyContact, asyncHandler(SafetyController.addEmergencyContact));
router.delete('/contacts/:id', asyncHandler(SafetyController.deleteEmergencyContact));
router.post('/sos', sensitiveActionLimiter, asyncHandler(SafetyController.triggerSos));

export default router;
