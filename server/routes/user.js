import { Router } from 'express';
import { UserController } from '../controllers/userController.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requirePassenger } from '../middleware/auth.js';
import { validateProfilePayload } from '../middleware/validator.js';

const router = Router();

router.use(requirePassenger);
router.get('/profile', asyncHandler(UserController.getProfile));
router.put('/profile', validateProfilePayload, asyncHandler(UserController.updateProfile));

export default router;
