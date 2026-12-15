import { Router } from 'express';
import { WalletController } from '../controllers/walletController.js';
import { validateTopup, validateTokenizedCard } from '../middleware/validator.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requirePassenger } from '../middleware/auth.js';
import { sensitiveActionLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.use(requirePassenger);
router.get('/', asyncHandler(WalletController.getWallet));
router.post('/create-order', sensitiveActionLimiter, validateTopup, asyncHandler(WalletController.createOrder));
router.post('/topup', sensitiveActionLimiter, asyncHandler(WalletController.topup));
router.post('/add-card', sensitiveActionLimiter, validateTokenizedCard, asyncHandler(WalletController.addCard));

export default router;
