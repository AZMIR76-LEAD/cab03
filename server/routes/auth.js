import { Router } from 'express';
import { AuthController } from '../controllers/authController.js';
import { validateSendOtp, validateVerifyOtp } from '../middleware/validator.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requireAnyAuthenticated } from '../middleware/auth.js';
import { otpSendLimiter, authVerifyLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.post('/check-phone', authVerifyLimiter, asyncHandler(AuthController.checkPhone));
router.post('/check-email', authVerifyLimiter, asyncHandler(AuthController.checkEmail));
router.post('/social-login', authVerifyLimiter, asyncHandler(AuthController.socialLogin));
router.post('/send-otp', otpSendLimiter, validateSendOtp, asyncHandler(AuthController.sendOtp));
router.post('/verify-otp', authVerifyLimiter, validateVerifyOtp, asyncHandler(AuthController.verifyOtp));
router.post('/logout', requireAnyAuthenticated, asyncHandler(AuthController.logout));

export default router;

