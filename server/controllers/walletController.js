// FG DRIVO Wallet & Payment Gateway Controller (User-Scoped + Audited)
import crypto from 'crypto';
import { db } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';

export class WalletController {
  static async getWallet(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const userId = currentUser.id;
    const localWallet = db.getUserWallet(userId);
    let balance = parseFloat(localWallet.balance || 0);
    let transactions = localWallet.transactions || [];

    if (db.isPostgresConnected && db.pgPool) {
      try {
        const userRes = await db.pgPool.query('SELECT wallet_balance FROM users WHERE id = $1', [userId]);
        if (userRes.rows.length > 0) {
          balance = parseFloat(userRes.rows[0].wallet_balance) || 0;
        }
        const txRes = await db.pgPool.query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
        transactions = txRes.rows.map(row => ({
          id: row.id,
          title: row.title || row.description || 'Transaction',
          date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          amount: parseFloat(row.amount),
          type: row.type,
          status: row.status || 'Successful',
          gatewayRef: row.gateway_ref,
          utr: row.gateway_ref,
        }));
      } catch (err) {
        console.warn('PostgreSQL wallet fetch error:', err.message);
      }
    }

    return res.json({
      balance,
      currency: '₹',
      cashbackEarned: 0,
      paymentMethods: localWallet.paymentMethods || [],
      transactions,
    });
  }

  static async topup(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const userId = currentUser.id;
    const amount = parseFloat(req.body.amount);
    const upiId = String(req.body.upiId || req.body.method || 'UPI').slice(0, 64);
    const wallet = db.getUserWallet(userId);

    wallet.balance = parseFloat(((wallet.balance || 0) + amount).toFixed(2));
    const utrNumber = `UPI/${crypto.randomInt(100000000000, 999999999999)}`;
    const newTxn = {
      id: `TXN-${crypto.randomInt(100000, 999999)}`,
      title: `Wallet Top-up (UPI: ${upiId})`,
      date: 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      amount,
      type: 'credit',
      status: 'Successful',
      upiId,
      utr: utrNumber,
    };

    wallet.transactions = [newTxn, ...(wallet.transactions || [])];
    db.saveUserWallet(userId, wallet);
    currentUser.walletBalance = wallet.balance;

    if (db.isPostgresConnected && db.pgPool) {
      await db.pgPool.query('UPDATE users SET wallet_balance = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [wallet.balance, userId]).catch(() => {});
      await db.pgPool.query(
        `INSERT INTO transactions (id, user_id, amount, type, gateway_ref, status, title, description)
         VALUES ($1, $2, $3, 'credit', $4, 'completed', $5, $6) ON CONFLICT (id) DO NOTHING`,
        [newTxn.id, userId, amount, utrNumber, newTxn.title, 'UPI Wallet Load']
      ).catch(() => {});
    }

    await db.addAuditLog({
      actorRole: 'passenger',
      actorId: userId,
      action: 'WALLET_TOPUP',
      target: newTxn.id,
      correlationId: req.correlationId || '',
      metadata: { amount, method: 'UPI' },
    });

    return res.json({
      success: true,
      message: `Successfully loaded ₹${amount.toFixed(2)} to FG DRIVO Money via UPI`,
      newBalance: wallet.balance,
      transaction: newTxn,
      utr: utrNumber,
    });
  }

  static addCard(req, res) {
    const currentUser = req.authUser;
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { tokenId, gatewayToken, last4, expiry = '08/29', brand = 'Card' } = req.body || {};
    const wallet = db.getUserWallet(currentUser.id);
    const newCard = {
      id: 'pm-card-' + Date.now(),
      type: 'CARD',
      tokenId: tokenId || gatewayToken,
      title: `${brand} (••${last4})`,
      detail: `•••• ${last4} (Expires ${expiry})`,
      isPrimary: false,
      icon: 'credit-card',
    };

    wallet.paymentMethods = [...(wallet.paymentMethods || []), newCard];
    db.saveUserWallet(currentUser.id, wallet);

    return res.status(201).json({
      success: true,
      message: 'Tokenized payment instrument linked.',
      paymentMethod: newCard,
    });
  }
}
