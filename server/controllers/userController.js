// FG DRIVO User Profile Controller
import { db } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';

export class UserController {
  static async getProfile(req, res) {
    const user = req.authUser || (await db.getUserFromReq(req));
    if (!user) {
      throw new ApiError('Authentication required.', 401);
    }
    return res.json(user);
  }

  static async updateProfile(req, res) {
    const { name, phone, email, avatar } = req.body || {};
    const user = req.authUser || (await db.getUserFromReq(req));
    if (!user) {
      throw new ApiError('Authentication required.', 401);
    }

    if (name) {
      user.name = name.trim();
      user.greetingName = name.trim().split(' ')[0];
    }
    if (phone) {
      user.phone = phone.trim();
    }
    if (email) {
      user.email = email.trim().toLowerCase();
    }
    if (avatar !== undefined) {
      user.avatar = avatar;
    }

    if (db.isPostgresConnected && db.pgPool && user.id) {
      try {
        await db.pgPool.query(
          'UPDATE users SET name = $1, greeting_name = $2, phone = $3, email = $4, avatar = COALESCE($5, avatar), updated_at = CURRENT_TIMESTAMP WHERE id = $6',
          [user.name, user.greetingName, user.phone, user.email, user.avatar || null, user.id]
        );
      } catch (e) {
        console.warn('Failed to update user in PostgreSQL:', e.message);
      }
    }

    if (!db.data.users) db.data.users = {};
    db.data.users[user.id] = user;
    const tenDigits = db.normalizePhone10(user.phone);
    if (tenDigits) db.data.users[tenDigits] = user;
    db.save();

    return res.json({
      success: true,
      message: 'Profile information updated successfully.',
      user,
    });
  }

  static async deleteAccount(req, res) {
    const user = req.authUser || (await db.getUserFromReq(req));
    if (!user || !user.id) {
      throw new ApiError('Authentication required.', 401);
    }

    const activeRide = db.getAllActiveRides().find(
      (r) => r && r.userId === user.id && !['completed', 'cancelled'].includes(r.status)
    );
    if (activeRide) {
      throw new ApiError('Please complete or cancel your ongoing ride before deleting your account.', 409);
    }

    if (req.auth?.jti) {
      await db.revokeToken(req.auth.jti, req.auth.exp);
    }
    await db.deleteCustomerAccount(user.id);
    await db.addAuditLog({
      actorRole: 'passenger',
      actorId: user.id,
      action: 'USER_ACCOUNT_DELETED',
      target: user.id,
      correlationId: req.correlationId || '',
    });

    return res.json({
      success: true,
      message: 'Account and personal data deleted. Anonymized trip records remain only where required for receipts/audit.',
    });
  }
}
