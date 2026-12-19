import { Router } from 'express';
import { RidesController } from '../controllers/ridesController.js';
import { validateBooking } from '../middleware/validator.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requirePassenger } from '../middleware/auth.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.get('/estimate', asyncHandler(RidesController.getFareEstimates));
router.post('/book', requirePassenger, sensitiveActionLimiter, validateBooking, asyncHandler(RidesController.bookRide));
router.get('/active', requirePassenger, asyncHandler(RidesController.getActiveRide));
router.post('/advance-simulation', requirePassenger, asyncHandler(RidesController.advanceSimulation));
router.post('/cancel', requirePassenger, sensitiveActionLimiter, asyncHandler(RidesController.cancelRide));
router.post('/:id/rate', requirePassenger, asyncHandler(RidesController.rateRide));
router.post('/:id/share', requirePassenger, asyncHandler(RidesController.createShareLink));
router.get('/history', requirePassenger, asyncHandler(RidesController.getRideHistory));
router.get('/algorithm-diagnostics', requirePassenger, asyncHandler(RidesController.getAlgorithmDiagnostics));
router.get('/:id/receipt', requirePassenger, asyncHandler(RidesController.getReceipt));

export default router;
