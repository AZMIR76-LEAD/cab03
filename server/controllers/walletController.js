// FG DRIVO Wallet & Payment Gateway Controller (Verified Settlement + Atomic DB Ledger)
import crypto from 'crypto';
import { db } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';

const pendingOrders = new Map(); // orderId -> { userId, amountInr, createdAt }

export function getRazorpayCredentials() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  return { keyId, keySecret, configured: Boolean(keyId && keySecret) };
}

export function verifyRazorpaySignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const sigBuf = Buffer.from(String(signature).trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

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
      const userRes = await db.pgPool.query('SELECT wallet_balance FROM users WHERE id = $1', [userId]);
      if (userRes.rows.length > 0) {
        balance = parseFloat(userRes.rows[0].wallet_balance) || 0;
      }
      const txRes = await db.pgPool.query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      transactions = txRes.rows.map((row) => ({
        id: row.id,
        title: row.title || row.description || 'Transaction',
        date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        amount: parseFloat(row.amount),
        type: row.type,
        status: row.status || 'Successful',
        gatewayRef: row.gateway_ref,
        utr: row.gateway_ref,
      }));
    }

    const { configured } = getRazorpayCredentials();
    return res.json({
      balance,
      currency: '₹',
      cashbackEarned: 0,
      paymentGatewayConfigured: configured,
      paymentMethods: localWallet.paymentMethods || [],
      transactions,
    });
  }

  static async createOrder(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { keyId, keySecret, configured } = getRazorpayCredentials();
    if (!configured) {
      throw new ApiError(
        'Live payment gateway is not configured. Wallet top-ups require verified Razorpay settlement.',
        503
      );
    }

    const amountInr = parseFloat(req.body?.amount);
    const amountPaise = Math.round(amountInr * 100);
    const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: `fgw_${currentUser.id.slice(-8)}_${Date.now()}`,
        notes: { userId: currentUser.id },
      }),
    });

    const orderData = await orderRes.json().catch(() => ({}));
    if (!orderRes.ok || !orderData?.id) {
      throw new ApiError(orderData?.error?.description || 'Failed to initialize payment order with Razorpay.', 502);
    }

    pendingOrders.set(orderData.id, {
      userId: currentUser.id,
      amountInr,
      createdAt: Date.now(),
    });

    return res.json({
      success: true,
      orderId: orderData.id,
      amount: orderData.amount,
      amountInr,
      currency: orderData.currency || 'INR',
      keyId,
    });
  }

  static async topup(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { keyId, keySecret, configured } = getRazorpayCredentials();
    if (!configured) {
      throw new ApiError(
        'Live payment gateway is not configured. Unverified wallet top-ups are disabled.',
        503
      );
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, cardNumber, cvv, cardCvv } = req.body || {};
    if (cardNumber || cvv || cardCvv) {
      throw new ApiError('Raw payment card numbers and CVV are prohibited.', 400);
    }
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw new ApiError(
        'Verified payment settlement confirmation (razorpay_order_id, razorpay_payment_id, razorpay_signature) is required.',
        400
      );
    }

    const validSig = verifyRazorpaySignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      secret: keySecret,
    });
    if (!validSig) {
      throw new ApiError('Invalid Razorpay payment signature. No wallet credit applied.', 401);
    }

    // Verify order ownership if tracked in memory and prevent replay
    const trackedOrder = pendingOrders.get(razorpay_order_id);
    if (trackedOrder && trackedOrder.userId !== currentUser.id) {
      throw new ApiError('Payment order does not belong to the authenticated account.', 403);
    }

    // Fetch authoritative payment status & settled amount directly from Razorpay API
    const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      headers: { Authorization: authHeader },
    });
    const payData = await payRes.json().catch(() => ({}));
    if (!payRes.ok || !payData?.id) {
      throw new ApiError('Unable to verify payment settlement with Razorpay.', 502);
    }
    if (payData.order_id !== razorpay_order_id) {
      throw new ApiError('Payment order mismatch detected during settlement verification.', 400);
    }
    if (!['captured', 'authorized'].includes(payData.status)) {
      throw new ApiError(`Payment is not settled (status: ${payData.status || 'unknown'}).`, 400);
    }
    if (payData.notes?.userId && payData.notes.userId !== currentUser.id) {
      throw new ApiError('Payment ownership mismatch detected.', 403);
    }

    const settledAmount = Number(payData.amount) / 100;
    if (!Number.isFinite(settledAmount) || settledAmount <= 0 || settledAmount > 50000) {
      throw new ApiError('Invalid settled payment amount.', 400);
    }

    const userId = currentUser.id;
    const settlementRef = payData.acquirer_data?.upi_transaction_id || razorpay_payment_id;
    const methodLabel = String(payData.method || 'UPI').toUpperCase();
    const txnId = `TXN-${crypto.randomInt(100000, 999999)}`;
    const newTxn = {
      id: txnId,
      title: `Wallet Top-up (${methodLabel}: ${settlementRef})`,
      date: 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      amount: settledAmount,
      type: 'credit',
      status: 'Successful',
      gatewayRef: razorpay_payment_id,
      utr: settlementRef,
    };

    const wallet = db.getUserWallet(userId);
    const alreadyCreditedLocal = (wallet.transactions || []).some(
      (t) => t.gatewayRef === razorpay_payment_id || t.utr === settlementRef
    );
    if (alreadyCreditedLocal) {
      throw new ApiError('This verified payment has already been credited to your wallet.', 409);
    }

    let nextBalance = parseFloat(((wallet.balance || 0) + settledAmount).toFixed(2));
    if (db.isPostgresConnected && db.pgPool) {
      const client = await db.pgPool.connect();
      try {
        await client.query('BEGIN');
        const dupRes = await client.query('SELECT id FROM transactions WHERE gateway_ref = $1 LIMIT 1', [razorpay_payment_id]);
        if (dupRes.rows.length > 0) {
          throw new ApiError('This verified payment has already been credited.', 409);
        }
        const updRes = await client.query(
          'UPDATE users SET wallet_balance = COALESCE(wallet_balance, 0) + $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING wallet_balance',
          [settledAmount, userId]
        );
        if (updRes.rows.length > 0) {
          nextBalance = parseFloat(updRes.rows[0].wallet_balance) || nextBalance;
        }
        await client.query(
          `INSERT INTO transactions (id, user_id, amount, type, gateway_ref, status, title, description)
           VALUES ($1, $2, $3, 'credit', $4, 'completed', $5, $6)`,
          [txnId, userId, settledAmount, razorpay_payment_id, newTxn.title, `Verified Razorpay ${methodLabel} settlement`]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    pendingOrders.delete(razorpay_order_id);
    wallet.balance = nextBalance;
    wallet.transactions = [newTxn, ...(wallet.transactions || [])];
    db.saveUserWallet(userId, wallet);
    currentUser.walletBalance = wallet.balance;

    await db.addAuditLog({
      actorRole: 'passenger',
      actorId: userId,
      action: 'WALLET_TOPUP',
      target: txnId,
      correlationId: req.correlationId || '',
      metadata: { amount: settledAmount, method: methodLabel, paymentId: razorpay_payment_id },
    });

    return res.json({
      success: true,
      message: `Successfully credited ₹${settledAmount.toFixed(2)} after payment confirmation.`,
      newBalance: wallet.balance,
      transaction: newTxn,
      utr: settlementRef,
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
