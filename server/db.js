// FG DRIVO Enterprise Atomic Persistence & State Engine
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import {
  encryptSensitive,
  decryptSensitive,
  reencryptSensitive,
  maskAadhaar,
  maskPan,
  maskDl,
  maskBankAccount,
  maskUpi,
  verifyToken,
} from './services/securityService.js';
const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

// Pristine Seed Dataset customized for Dindigul, Tamil Nadu (TN 57)
export const initialSeedData = {
  user: {
    id: "USR-0001",
    name: "Passenger",
    greetingName: "Passenger",
    phone: "",
    email: "passenger@fgdrivo.com",
    rating: 5.0,
    memberSince: "October 2026",
    totalRides: 0,
    avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80",
    goldTier: false,
  },
  activeRide: null,
  activeRides: {},
  drivers: [
    {
      id: "DRV-8821",
      name: "Arjun Verma",
      rating: 4.92,
      tripsCount: 2420,
      phone: "+91 98112 34567",
      avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80",
      vehicle: {
        model: "Honda City • Midnight Black",
        category: "sedan",
        licensePlate: "TN 57 CE 4819",
        color: "Midnight Black",
      },
      coords: { x: 48, y: 62 },
      heading: 135,
      status: "available",
    },
    {
      id: "DRV-5104",
      name: "Vikram Rathore",
      rating: 4.96,
      tripsCount: 3180,
      phone: "+91 98220 99112",
      avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&q=80",
      vehicle: {
        model: "Hyundai Verna • Polar White",
        category: "sedan",
        licensePlate: "TN 57 MJ 3321",
        color: "Polar White",
      },
      coords: { x: 34, y: 64 },
      heading: 45,
      status: "available",
    },
    {
      id: "DRV-3310",
      name: "Suresh Pandian",
      rating: 4.88,
      tripsCount: 1420,
      phone: "+91 97410 44556",
      avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=150&q=80",
      vehicle: {
        model: "Maruti Swift • Silky Silver",
        category: "mini",
        licensePlate: "TN 57 AB 8912",
        color: "Silky Silver",
      },
      coords: { x: 44, y: 76 },
      heading: 120,
      status: "available",
    },
    {
      id: "DRV-9012",
      name: "Mohammed Farooq",
      rating: 4.94,
      tripsCount: 4210,
      phone: "+91 98860 12345",
      avatar: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=150&q=80",
      vehicle: {
        model: "Toyota Innova Crysta • Bronze",
        category: "suv",
        licensePlate: "TN 57 EQ 7780",
        color: "Bronze Mica",
      },
      coords: { x: 52, y: 55 },
      heading: -30,
      status: "available",
    },
  ],
  rides: [],
  wallet: {
    balance: 0.0,
    currency: "₹",
    cashbackEarned: 0.0,
    paymentMethods: [
      {
        id: "pm-upi",
        type: "UPI",
        title: "Google Pay / PhonePe UPI",
        detail: "Instant UPI Transfer",
        isPrimary: true,
        icon: "smartphone",
      },
      {
        id: "pm-card",
        type: "CARD",
        title: "Credit or Debit Card",
        detail: "Visa, Mastercard, RuPay",
        isPrimary: false,
        icon: "credit-card",
      },
      {
        id: "pm-wallet",
        type: "WALLET",
        title: "FG DRIVO Money",
        detail: "Balance: ₹0.00",
        isPrimary: false,
        icon: "wallet",
      },
      {
        id: "pm-cash",
        type: "CASH",
        title: "Cash on Arrival",
        detail: "Pay driver directly via cash or QR",
        isPrimary: false,
        icon: "banknote",
      },
    ],
    transactions: [],
  },
  savedPlaces: [
    {
      id: "home",
      type: "home",
      name: "Home",
      address: "No. 42, GTN Salai, Near St. Joseph College, Dindigul",
      coords: { x: 38, y: 72 },
    },
    {
      id: "work",
      type: "work",
      name: "Work",
      address: "Technology Park, Palani Road Bypass, Dindigul",
      coords: { x: 74, y: 32 },
    },
    {
      id: "fav-1",
      type: "favorite",
      name: "Dindigul Railway Station",
      address: "Station Road, Railway Colony, Dindigul 624001",
      coords: { x: 55, y: 48 },
    },
  ],
  emergencyContacts: [
    {
      id: "em-1",
      name: "Zoya Khan",
      relation: "Sister",
      phone: "+91 98450 11223",
      shareLive: true,
    },
    {
      id: "em-2",
      name: "Tariq Mahmood",
      relation: "Brother",
      phone: "+91 97412 88990",
      shareLive: true,
    },
  ],
  notifications: [
    {
      id: "notif-1",
      category: "ride",
      title: "Driver is 2 minutes away",
      desc: "Arjun Verma in Honda City (TN 57 CE 4819) has reached your pickup corner.",
      time: "2m ago",
      unread: true,
    },
    {
      id: "notif-2",
      category: "payment",
      title: "Payment of ₹284 Successful",
      desc: "Receipt for trip #RX-99410 has been sent to ashfar.khan@fgdrivo.com.",
      time: "3h ago",
      unread: true,
    },
    {
      id: "notif-3",
      category: "promo",
      title: "30% OFF Weekend Getaways",
      desc: "Use coupon code DRIVO30 on your next Sirumalai or Palani trip.",
      time: "1d ago",
      unread: false,
    },
  ],
  driverRegistrations: {
    "9876543210": {
      status: "approved",
      created: 1704067200000,
      D: {
        prof: { name: "Murugan K" },
        city: { c: "Dindigul", vt: "Sedan", vn: "TN 57 AZ 4821", vd: "FG DRIVO fleet" },
        photo: { p: "" }
      }
    },
    "8765432109": {
      status: "approved",
      created: 1711929600000,
      D: {
        prof: { name: "Karthik R" },
        city: { c: "Madurai", vt: "Premium", vn: "TN 58 BC 7712", vd: "Independent driver" },
        photo: { p: "" }
      }
    },
    "7896541230": {
      status: "approved",
      created: 1719792000000,
      D: {
        prof: { name: "Selvam P" },
        city: { c: "Palani", vt: "SUV", vn: "TN 57 CD 3390", vd: "FG DRIVO fleet" },
        photo: { p: "" }
      }
    },
    "6789012345": {
      status: "approved",
      created: 1725148800000,
      D: {
        prof: { name: "Anand S" },
        city: { c: "Kodaikanal", vt: "Mini", vn: "TN 57 EF 1208", vd: "Other vendor" },
        photo: { p: "" }
      }
    }
  },
  deviceTokens: [],
  rideMessages: {},
  sosAlerts: [],
  revokedTokens: {},
  auditLogs: [],
  userWallets: {},
  userPlaces: {},
  userContacts: {},
};

class DatabaseManager {
  constructor() {
    this.data = initialSeedData;
    this.pgPool = null;
    this.isPostgresConnected = false;
    this.lastPostgresError = null;
    this.init();
    this.initPostgres().catch(() => {});
  }

  async initPostgres() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      this.lastPostgresError = 'DATABASE_URL environment variable is not set for PostgreSQL.';
      console.log('\x1b[36m[DB Engine]\x1b[0m Running on local persistent atomic JSON store (DATABASE_URL not set).');
      return;
    }

    try {
      const isLocalPg = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
      if (process.env.NODE_ENV === 'production' && !isLocalPg && /sslmode=disable/i.test(connectionString)) {
        throw new Error('FATAL: Refusing insecure PostgreSQL sslmode=disable connection in production.');
      }
      const sslConfig = isLocalPg
        ? false
        : process.env.PG_SSL_CA
          ? { ca: process.env.PG_SSL_CA, rejectUnauthorized: true }
          : { rejectUnauthorized: process.env.PG_STRICT_SSL === 'true' };

      this.pgPool = new Pool({
        connectionString,
        ssl: sslConfig,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
        statement_timeout: 8000,
      });

      const client = await this.pgPool.connect();
      this.isPostgresConnected = true;
      console.log('\x1b[32m[PostgreSQL Engine]\x1b[0m Successfully connected to cloud PostgreSQL database.');

      // 1. Create Core Production Tables according to Phase 2 specification
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id VARCHAR(64) PRIMARY KEY,
          phone VARCHAR(32) UNIQUE NOT NULL,
          name VARCHAR(128),
          greeting_name VARCHAR(64),
          email VARCHAR(128),
          rating NUMERIC(3,2) DEFAULT 5.0,
          wallet_balance NUMERIC(10,2) DEFAULT 0.00,
          total_rides INT DEFAULT 0,
          avatar TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS drivers (
          id VARCHAR(64) PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          phone VARCHAR(32),
          vehicle_model VARCHAR(128),
          license_plate VARCHAR(32),
          lat NUMERIC(10,6),
          lng NUMERIC(10,6),
          is_online BOOLEAN DEFAULT true,
          rating NUMERIC(3,2) DEFAULT 5.0,
          trips_count INT DEFAULT 0,
          avatar TEXT,
          vehicle_category VARCHAR(32),
          vehicle_color VARCHAR(64),
          heading INT DEFAULT 0,
          status VARCHAR(32) DEFAULT 'available',
          coords JSONB,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS rides (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(64),
          driver_id VARCHAR(64),
          pickup_name TEXT NOT NULL,
          pickup_coords JSONB,
          drop_name TEXT NOT NULL,
          drop_coords JSONB,
          fare NUMERIC(10,2) NOT NULL,
          status VARCHAR(32) DEFAULT 'requested',
          payment_method VARCHAR(64) DEFAULT 'Cash',
          otp VARCHAR(16),
          distance VARCHAR(32),
          duration VARCHAR(32),
          category VARCHAR(64),
          driver_name VARCHAR(128),
          vehicle_info VARCHAR(128),
          rating_given INT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS transactions (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(64),
          ride_id VARCHAR(64),
          amount NUMERIC(10,2) NOT NULL,
          type VARCHAR(32) NOT NULL,
          gateway_ref VARCHAR(128),
          status VARCHAR(32) DEFAULT 'completed',
          title TEXT,
          description TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS driver_registrations (
          phone VARCHAR(32) PRIMARY KEY,
          status VARCHAR(32) DEFAULT 'draft',
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          review_note TEXT,
          reviewed_at TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE driver_registrations ADD COLUMN IF NOT EXISTS review_note TEXT;
        ALTER TABLE driver_registrations ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP WITH TIME ZONE;

        CREATE TABLE IF NOT EXISTS device_tokens (
          id VARCHAR(64) PRIMARY KEY,
          role VARCHAR(24) NOT NULL,
          target_id VARCHAR(64),
          phone VARCHAR(32),
          token TEXT UNIQUE NOT NULL,
          platform VARCHAR(32) DEFAULT 'web',
          device_name VARCHAR(128),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ride_messages (
          id VARCHAR(64) PRIMARY KEY,
          ride_id VARCHAR(64) NOT NULL,
          sender VARCHAR(24) NOT NULL,
          sender_name VARCHAR(128),
          text TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sos_alerts (
          id VARCHAR(64) PRIMARY KEY,
          actor_type VARCHAR(24) NOT NULL,
          actor_phone VARCHAR(32),
          actor_name VARCHAR(128),
          ride_id VARCHAR(64),
          lat NUMERIC(10,6),
          lng NUMERIC(10,6),
          status VARCHAR(24) DEFAULT 'open',
          note TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          resolved_at TIMESTAMP WITH TIME ZONE
        );

        CREATE TABLE IF NOT EXISTS revoked_tokens (
          jti VARCHAR(96) PRIMARY KEY,
          expires_at BIGINT NOT NULL,
          revoked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id VARCHAR(64) PRIMARY KEY,
          actor_role VARCHAR(32) NOT NULL,
          actor_id VARCHAR(128) NOT NULL,
          action VARCHAR(80) NOT NULL,
          target VARCHAR(128),
          status VARCHAR(32) DEFAULT 'success',
          correlation_id VARCHAR(64),
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS support_tickets (
          id VARCHAR(64) PRIMARY KEY,
          actor_role VARCHAR(24) NOT NULL,
          actor_id VARCHAR(128) NOT NULL,
          actor_phone VARCHAR(32),
          category VARCHAR(80) NOT NULL,
          message TEXT NOT NULL,
          ride_id VARCHAR(64),
          status VARCHAR(24) DEFAULT 'open',
          resolution_note TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS saved_places (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(64) NOT NULL,
          type VARCHAR(32) DEFAULT 'favorite',
          name VARCHAR(120) NOT NULL,
          address TEXT NOT NULL,
          coords JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS emergency_contacts (
          id VARCHAR(64) PRIMARY KEY,
          user_id VARCHAR(64) NOT NULL,
          name VARCHAR(120) NOT NULL,
          phone VARCHAR(32) NOT NULL,
          relation VARCHAR(64) DEFAULT 'Family',
          share_live BOOLEAN DEFAULT true,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE users ALTER COLUMN wallet_balance SET DEFAULT 0.00;
        ALTER TABLE rides ADD COLUMN IF NOT EXISTS payload JSONB DEFAULT '{}'::jsonb;
        UPDATE users SET wallet_balance = 0.00 WHERE (wallet_balance = 250.00 OR wallet_balance = 195.00) AND NOT EXISTS (SELECT 1 FROM transactions WHERE transactions.user_id = users.id AND transactions.type = 'credit');

        CREATE INDEX IF NOT EXISTS idx_rides_user_id ON rides(user_id);
        CREATE INDEX IF NOT EXISTS idx_rides_status ON rides(status);
        CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
        CREATE INDEX IF NOT EXISTS idx_drivers_online ON drivers(is_online);
        CREATE INDEX IF NOT EXISTS idx_saved_places_user_id ON saved_places(user_id);
        CREATE INDEX IF NOT EXISTS idx_emergency_contacts_user_id ON emergency_contacts(user_id);
      `);

      // 2. Automatically purge demo mock user and mock history from Supabase
      await client.query(`
        DELETE FROM users 
        WHERE id = 'USR-1001' 
           OR phone = '+91 98765 43210' 
           OR name = 'Ashfar Khan';

        DELETE FROM rides 
        WHERE user_id = 'USR-1001' 
           OR user_id IS NULL;

        DELETE FROM transactions 
        WHERE user_id = 'USR-1001' 
           OR user_id IS NULL;
      `);

      client.release();

      // 3. Synchronize PostgreSQL state with in-memory cache
      await this.syncFromPostgres();
    } catch (err) {
      this.isPostgresConnected = false;
      this.lastPostgresError = err.message;
      console.warn('\x1b[33m[PostgreSQL Engine]\x1b[0m Connection notice (falling back to atomic JSON store):', err.message);
    }
  }

  async getUserFromReq(req) {
    try {
      const authHeader = req?.headers?.authorization || '';
      if (!authHeader.startsWith('Bearer ')) return null;
      const token = authHeader.slice(7).trim();
      const claims = verifyToken(token, {
        expectedRoles: ['passenger'],
        isRevoked: (jti) => this.isTokenRevoked(jti),
      });
      if (!claims) return null;
      return await this.findUserByIdOrPhone(claims.sub, claims.phone);
    } catch {
      return null;
    }
  }

  async findUserByIdOrPhone(id, phone) {
    if (id && this.data.users && this.data.users[id]) {
      return this.data.users[id];
    }
    if (phone) {
      const found = await this.findUserByPhone(phone);
      if (found) return found;
    }
    if (id && this.pgPool && this.isPostgresConnected) {
      try {
        const res = await this.pgPool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            id: row.id,
            phone: row.phone,
            name: row.name || 'Passenger',
            greetingName: row.greeting_name || row.name?.split(' ')[0] || 'Passenger',
            email: row.email,
            rating: parseFloat(row.rating) || 5.0,
            walletBalance: parseFloat(row.wallet_balance) || 0.0,
            totalRides: row.total_rides || 0,
            avatar: row.avatar,
          };
        }
      } catch (err) {
        console.warn('[PostgreSQL Engine] findUserByIdOrPhone error:', err.message);
      }
    }
    return null;
  }

  async findUserByPhone(phone) {
    if (!phone) return null;
    const cleanPhone = phone.trim();
    const rawDigits = cleanPhone.replace(/[^0-9]/g, '');
    const tenDigits = rawDigits.slice(-10);

    if (this.pgPool && this.isPostgresConnected) {
      try {
        const res = await this.pgPool.query(
          `SELECT * FROM users WHERE phone = $1 OR RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2 LIMIT 1`,
          [cleanPhone, tenDigits]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            id: row.id,
            phone: row.phone,
            name: row.name || 'Passenger',
            greetingName: row.greeting_name || row.name?.split(' ')[0] || 'Passenger',
            email: row.email,
            rating: parseFloat(row.rating) || 5.0,
            walletBalance: parseFloat(row.wallet_balance) || 0.0,
            totalRides: row.total_rides || 0,
            avatar: row.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
          };
        }
        return null;
      } catch (err) {
        console.warn('[PostgreSQL Engine] findUserByPhone error:', err.message);
      }
    }

    if (this.data.users && tenDigits) {
      if (this.data.users[tenDigits]) return this.data.users[tenDigits];
      for (const key of Object.keys(this.data.users)) {
        const u = this.data.users[key];
        if (u && u.phone) {
          const d = String(u.phone).replace(/[^0-9]/g, '').slice(-10);
          if (d && d === tenDigits) return u;
        }
      }
    }

    const localUser = this.data.user;
    if (localUser && localUser.phone) {
      const localDigits = localUser.phone.replace(/[^0-9]/g, '').slice(-10);
      if (localDigits === tenDigits && localUser.name && localUser.name !== 'Passenger') {
        return localUser;
      }
    }
    return null;
  }

  async findUserByEmail(email) {
    if (!email) return null;
    const cleanEmail = email.trim().toLowerCase();

    if (this.pgPool && this.isPostgresConnected) {
      try {
        const res = await this.pgPool.query(
          `SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1`,
          [cleanEmail]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          return {
            id: row.id,
            phone: row.phone,
            name: row.name || 'Passenger',
            greetingName: row.greeting_name || row.name?.split(' ')[0] || 'Passenger',
            email: row.email,
            rating: parseFloat(row.rating) || 5.0,
            walletBalance: parseFloat(row.wallet_balance) || 0.0,
            totalRides: row.total_rides || 0,
            avatar: row.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
          };
        }
        return null;
      } catch (err) {
        console.warn('[PostgreSQL Engine] findUserByEmail error:', err.message);
      }
    }

    if (this.data.users) {
      if (this.data.users[cleanEmail]) return this.data.users[cleanEmail];
      for (const key of Object.keys(this.data.users)) {
        const u = this.data.users[key];
        if (u && u.email && u.email.toLowerCase() === cleanEmail) return u;
      }
    }

    const localUser = this.data.user;
    if (localUser && localUser.email && localUser.email.toLowerCase() === cleanEmail) {
      return localUser;
    }
    return null;
  }

  async createUser({ phone, name, email }) {
    const cleanPhone = (phone || '').trim();
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const newId = `USR-${Math.floor(1000 + Math.random() * 9000)}`;
    const userName = cleanName || 'Customer';
    const greetingName = userName.split(' ')[0];
    const userEmail = cleanEmail || `${userName.toLowerCase().replace(/[^a-z0-9]/g, '')}@fgdrivo.com`;

    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO users (id, phone, name, greeting_name, email, rating, wallet_balance, total_rides, avatar)
           VALUES ($1, $2, $3, $4, $5, 5.0, 0.00, 0, $6)`,
          [newId, cleanPhone, userName, greetingName, userEmail, 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80']
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] createUser error:', err.message);
      }
    }

    const newUser = {
      id: newId,
      phone: cleanPhone,
      name: userName,
      greetingName,
      email: userEmail,
      rating: 5.0,
      walletBalance: 0.0,
      totalRides: 0,
      avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
    };
    if (!this.data.users) this.data.users = {};
    const tenDigitsClean = cleanPhone.replace(/[^0-9]/g, '').slice(-10);
    this.data.users[newId] = newUser;
    if (tenDigitsClean) this.data.users[tenDigitsClean] = newUser;
    if (userEmail) this.data.users[userEmail.toLowerCase()] = newUser;
    this.set('user', newUser);
    this.set('rides', []);
    if (this.data.wallet) {
      this.data.wallet.balance = 0.0;
      this.data.wallet.transactions = [];
    }
    return newUser;
  }

  async findOrCreateUser({ phone, name, email }) {
    if (!phone) return this.data.user;
    const cleanPhone = phone.trim();
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim();
    const rawDigits = cleanPhone.replace(/[^0-9]/g, '');
    const tenDigits = rawDigits.slice(-10);

    if (this.pgPool && this.isPostgresConnected) {
      try {
        const res = await this.pgPool.query(
          `SELECT * FROM users WHERE phone = $1 OR RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $2 LIMIT 1`,
          [cleanPhone, tenDigits]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          let updatedName = row.name;
          let updatedGreeting = row.greeting_name;
          if (cleanName && (!row.name || row.name === 'Passenger' || row.name === 'Ashfar Khan' || row.name === 'User')) {
            updatedName = cleanName;
            updatedGreeting = cleanName.split(' ')[0];
            await this.pgPool.query(
              'UPDATE users SET name = $1, greeting_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3',
              [updatedName, updatedGreeting, row.id]
            );
          }
          const userObj = {
            id: row.id,
            phone: row.phone,
            name: updatedName || 'Passenger',
            greetingName: updatedGreeting || 'Passenger',
            email: row.email || (cleanEmail || `${(updatedName || 'user').toLowerCase().replace(/[^a-z0-9]/g, '')}@fgdrivo.com`),
            rating: parseFloat(row.rating) || 5.0,
            walletBalance: parseFloat(row.wallet_balance) || 0.0,
            totalRides: row.total_rides || 0,
            avatar: row.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
          };
          if (!this.data.users) this.data.users = {};
          this.data.users[row.id] = userObj;
          if (tenDigits) this.data.users[tenDigits] = userObj;
          this.set('user', userObj);
          return userObj;
        } else {
          // Create real user in Supabase with 0.00 balance
          const newId = `USR-${Math.floor(1000 + Math.random() * 9000)}`;
          const userName = cleanName || 'Passenger';
          const greetingName = userName.split(' ')[0];
          const userEmail = cleanEmail || `${userName.toLowerCase().replace(/[^a-z0-9]/g, '')}@fgdrivo.com`;

          await this.pgPool.query(
            `INSERT INTO users (id, phone, name, greeting_name, email, rating, wallet_balance, total_rides, avatar)
             VALUES ($1, $2, $3, $4, $5, 5.0, 0.00, 0, $6)`,
            [newId, cleanPhone, userName, greetingName, userEmail, 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80']
          );

          const newUser = {
            id: newId,
            phone: cleanPhone,
            name: userName,
            greetingName,
            email: userEmail,
            rating: 5.0,
            walletBalance: 0.0,
            totalRides: 0,
            avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
          };
          if (!this.data.users) this.data.users = {};
          this.data.users[newId] = newUser;
          if (tenDigits) this.data.users[tenDigits] = newUser;
          this.set('user', newUser);
          return newUser;
        }
      } catch (err) {
        console.warn('[PostgreSQL Engine] findOrCreateUser error:', err.message);
      }
    }

    // Local in-memory / JSON fallback
    const newId = `USR-${Math.floor(1000 + Math.random() * 9000)}`;
    const userName = cleanName || 'Passenger';
    const fallbackUser = {
      id: newId,
      phone: cleanPhone,
      name: userName,
      greetingName: userName.split(' ')[0],
      email: cleanEmail || `${userName.toLowerCase().replace(/[^a-z0-9]/g, '')}@fgdrivo.com`,
      rating: 5.0,
      walletBalance: 0.0,
      totalRides: 0,
      avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
    };
    if (!this.data.users) this.data.users = {};
    this.data.users[newId] = fallbackUser;
    if (tenDigits) this.data.users[tenDigits] = fallbackUser;
    this.set('user', fallbackUser);
    return fallbackUser;
  }

  async syncFromPostgres() {
    if (!this.pgPool || !this.isPostgresConnected) return;
    try {
      // Load real user (excluding demo mock user)
      const userRes = await this.pgPool.query(
        `SELECT * FROM users 
         WHERE phone != '+91 98765 43210' 
           AND name != 'Ashfar Khan' 
         ORDER BY updated_at DESC LIMIT 1`
      );

      if (userRes.rows.length > 0) {
        const userRow = userRes.rows[0];
        this.data.user = {
          id: userRow.id,
          phone: userRow.phone,
          name: userRow.name || 'Passenger',
          greetingName: userRow.greeting_name || userRow.name?.split(' ')[0] || 'Passenger',
          email: userRow.email || 'passenger@fgdrivo.com',
          rating: parseFloat(userRow.rating) || 5.0,
          walletBalance: parseFloat(userRow.wallet_balance) || 0.0,
          totalRides: userRow.total_rides || 0,
          avatar: userRow.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
        };
        if (this.data.wallet) {
          this.data.wallet.balance = typeof userRow.wallet_balance !== 'undefined' ? (parseFloat(userRow.wallet_balance) || 0.0) : 0.0;
        }
      }

      // Load drivers
      const driversRes = await this.pgPool.query('SELECT * FROM drivers');
      if (driversRes.rows.length > 0) {
        this.data.drivers = driversRes.rows.map(row => ({
          id: row.id,
          name: row.name,
          phone: row.phone,
          rating: parseFloat(row.rating) || 5.0,
          tripsCount: row.trips_count || 0,
          avatar: row.avatar,
          vehicle: {
            model: row.vehicle_model,
            category: row.vehicle_category || 'sedan',
            licensePlate: row.license_plate,
            color: row.vehicle_color || 'White',
          },
          coords: row.coords || { x: parseFloat(row.lng) || 50, y: parseFloat(row.lat) || 50 },
          heading: row.heading || 0,
          status: row.status || 'available',
          isOnline: row.is_online,
        }));
      }

      // Load rides & hydrate non-terminal active rides into memory
      const ridesRes = await this.pgPool.query('SELECT * FROM rides ORDER BY created_at DESC LIMIT 50');
      if (ridesRes.rows.length > 0) {
        this.data.rides = ridesRes.rows.map(row => ({
          id: row.id,
          userId: row.user_id,
          date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
          status: row.status,
          category: row.category || 'FG DRIVO Sedan',
          pickup: row.pickup_name,
          pickupCoords: row.pickup_coords,
          destination: row.drop_name,
          destinationCoords: row.drop_coords,
          fare: parseFloat(row.fare),
          distance: row.distance || '5.0 km',
          duration: row.duration || '15 mins',
          driver: row.driver_name,
          vehicle: row.vehicle_info,
          ratingGiven: row.rating_given,
          paymentMethod: row.payment_method,
        }));
      }

      const activePgRes = await this.pgPool.query(
        `SELECT * FROM rides WHERE LOWER(COALESCE(status, '')) NOT IN ('cancelled') ORDER BY updated_at DESC LIMIT 100`
      );
      if (!this.data.activeRides) this.data.activeRides = {};
      if (activePgRes.rows.length > 0) {
        activePgRes.rows.forEach((row) => {
          const mapped = this.mapPgRowToActiveRide(row);
          if (!mapped) return;
          const st = String(mapped.status || '').toLowerCase();
          if (st === 'cancelled') return;
          if (st === 'completed' && mapped.paymentStatus === 'Paid') return;
          this.data.activeRides[mapped.id] = mapped;
        });
      }

      // Load transactions
      const txRes = await this.pgPool.query('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 50');
      if (txRes.rows.length > 0 && this.data.wallet) {
        this.data.wallet.transactions = txRes.rows.map(row => ({
          id: row.id,
          title: row.title || row.description || 'Transaction',
          date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          amount: parseFloat(row.amount),
          type: row.type,
          status: row.status,
          gatewayRef: row.gateway_ref,
        }));
      }

      // Load persistent driver KYC registrations (seed defaults if table is empty)
      const kycRes = await this.pgPool.query('SELECT * FROM driver_registrations');
      if (!this.data.driverRegistrations) {
        this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
      }
      if (kycRes.rows.length > 0) {
        kycRes.rows.forEach((row) => {
          const cleanPh = this.normalizePhone10(row.phone);
          if (!cleanPh) return;
          this.data.driverRegistrations[cleanPh] = {
            status: row.status || 'draft',
            reviewNote: row.review_note || null,
            reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).getTime() : null,
            created: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
            D: row.details || {},
          };
        });
      } else {
        for (const [ph, rec] of Object.entries(this.data.driverRegistrations)) {
          await this.syncDriverRegistrationToPostgres(ph, rec);
        }
      }

      // Load device push tokens
      const tokenRes = await this.pgPool.query('SELECT * FROM device_tokens ORDER BY updated_at DESC LIMIT 200');
      this.data.deviceTokens = tokenRes.rows.map((row) => ({
        id: row.id,
        role: row.role,
        targetId: row.target_id,
        phone: row.phone,
        token: row.token,
        platform: row.platform,
        deviceName: row.device_name,
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
      }));

      // Load recent ride chat messages
      const msgRes = await this.pgPool.query('SELECT * FROM ride_messages ORDER BY created_at ASC LIMIT 500');
      const groupedMsgs = {};
      msgRes.rows.forEach((row) => {
        if (!groupedMsgs[row.ride_id]) groupedMsgs[row.ride_id] = [];
        groupedMsgs[row.ride_id].push({
          id: row.id,
          rideId: row.ride_id,
          sender: row.sender,
          senderName: row.sender_name || (row.sender === 'driver' ? 'Driver Partner' : 'Passenger'),
          text: row.text,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        });
      });
      this.data.rideMessages = { ...(this.data.rideMessages || {}), ...groupedMsgs };

      // Load SOS alerts
      const sosRes = await this.pgPool.query('SELECT * FROM sos_alerts ORDER BY created_at DESC LIMIT 100');
      this.data.sosAlerts = sosRes.rows.map((row) => ({
        id: row.id,
        actorType: row.actor_type,
        actorPhone: row.actor_phone,
        actorName: row.actor_name,
        rideId: row.ride_id,
        lat: row.lat ? parseFloat(row.lat) : null,
        lng: row.lng ? parseFloat(row.lng) : null,
        status: row.status || 'open',
        note: row.note || '',
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
      }));

      // Load revoked tokens (not yet expired)
      const revRes = await this.pgPool.query('SELECT jti, expires_at FROM revoked_tokens WHERE expires_at > $1', [Date.now()]);
      this.data.revokedTokens = {};
      revRes.rows.forEach((r) => { this.data.revokedTokens[r.jti] = Number(r.expires_at); });

      // Load recent audit logs
      const audRes = await this.pgPool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200');
      this.data.auditLogs = audRes.rows.map((r) => ({
        id: r.id,
        actorRole: r.actor_role,
        actorId: r.actor_id,
        action: r.action,
        target: r.target,
        status: r.status,
        correlationId: r.correlation_id,
        metadata: r.metadata || {},
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));

      // Load support tickets
      const supRes = await this.pgPool.query('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 200');
      this.data.supportTickets = supRes.rows.map((r) => ({
        id: r.id,
        actorRole: r.actor_role,
        actorId: r.actor_id,
        actorPhone: r.actor_phone || '',
        category: r.category,
        message: r.message,
        rideId: r.ride_id || '',
        status: r.status || 'open',
        resolutionNote: r.resolution_note || '',
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));

      // Load user saved places & emergency contacts
      const placesRes = await this.pgPool.query('SELECT * FROM saved_places ORDER BY created_at ASC');
      const placesByUser = {};
      placesRes.rows.forEach((p) => {
        if (!placesByUser[p.user_id]) placesByUser[p.user_id] = [];
        placesByUser[p.user_id].push({
          id: p.id,
          type: p.type || 'favorite',
          name: p.name,
          address: p.address,
          coords: p.coords || { x: 50, y: 50 },
        });
      });
      this.data.userPlaces = placesByUser;

      const contactsRes = await this.pgPool.query('SELECT * FROM emergency_contacts ORDER BY created_at ASC');
      const contactsByUser = {};
      contactsRes.rows.forEach((c) => {
        if (!contactsByUser[c.user_id]) contactsByUser[c.user_id] = [];
        contactsByUser[c.user_id].push({
          id: c.id,
          name: c.name,
          phone: c.phone,
          relation: c.relation || 'Family',
          shareLive: c.share_live !== false,
        });
      });
      this.data.userContacts = contactsByUser;

      console.log('\x1b[32m[PostgreSQL Engine]\x1b[0m State synchronized from cloud database.');
    } catch (err) {
      console.warn('\x1b[33m[PostgreSQL Engine]\x1b[0m Sync warning:', err.message);
    }
  }

  async seedPostgresFromLocal() {
    if (!this.pgPool || !this.isPostgresConnected) return;
    try {
      const u = this.data.user || initialSeedData.user;
      await this.pgPool.query(
        `INSERT INTO users (id, phone, name, greeting_name, email, rating, wallet_balance, total_rides, avatar)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           phone = EXCLUDED.phone,
           greeting_name = EXCLUDED.greeting_name,
           email = EXCLUDED.email,
           wallet_balance = EXCLUDED.wallet_balance`,
        [u.id, u.phone || '+91 98765 43210', u.name, u.greetingName || u.name, u.email, u.rating || 5.0, (this.data.wallet && typeof this.data.wallet.balance === 'number') ? this.data.wallet.balance : 0.0, u.totalRides || 0, u.avatar]
      );

      // Seed drivers
      const drivers = this.data.drivers || initialSeedData.drivers || [];
      for (const d of drivers) {
        await this.pgPool.query(
          `INSERT INTO drivers (id, name, phone, vehicle_model, license_plate, lat, lng, is_online, rating, trips_count, avatar, vehicle_category, vehicle_color, coords, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (id) DO NOTHING`,
          [
            d.id,
            d.name,
            d.phone,
            d.vehicle?.model || 'Sedan',
            d.vehicle?.licensePlate || 'TN 57 AA 0001',
            d.coords?.y || 10.3644,
            d.coords?.x || 77.9702,
            true,
            d.rating || 5.0,
            d.tripsCount || 0,
            d.avatar,
            d.vehicle?.category || 'sedan',
            d.vehicle?.color || 'White',
            JSON.stringify(d.coords || {}),
            d.status || 'available'
          ]
        );
      }

      // Seed rides
      const rides = this.data.rides || initialSeedData.rides || [];
      for (const r of rides) {
        await this.pgPool.query(
          `INSERT INTO rides (id, user_id, driver_id, pickup_name, pickup_coords, drop_name, drop_coords, fare, status, payment_method, distance, duration, driver_name, vehicle_info, rating_given)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            u.id,
            r.driverId || null,
            r.pickup || 'Pickup Location',
            JSON.stringify(r.pickupCoords || { x: 38, y: 72 }),
            r.destination || 'Destination Location',
            JSON.stringify(r.destinationCoords || { x: 74, y: 32 }),
            r.fare || 0,
            r.status || 'Completed',
            r.paymentMethod || 'UPI',
            r.distance || '5.0 km',
            r.duration || '15 mins',
            r.driver || 'Driver',
            r.vehicle || 'Vehicle',
            r.ratingGiven || null
          ]
        );
      }

      // Seed transactions
      const txns = (this.data.wallet && this.data.wallet.transactions) || [];
      for (const tx of txns) {
        await this.pgPool.query(
          `INSERT INTO transactions (id, user_id, amount, type, gateway_ref, status, title)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [tx.id, u.id, tx.amount, tx.type || 'credit', tx.gatewayRef || 'REF-INIT', tx.status || 'Successful', tx.title || 'Transaction']
        );
      }

      console.log(`\x1b[32m[PostgreSQL Engine]\x1b[0m Seed migration completed (${drivers.length} drivers, ${rides.length} rides, ${txns.length} txns).`);
    } catch (err) {
      console.error('[PostgreSQL Engine] Seed error:', err.message);
    }
  }

  // Non-blocking write-through helpers
  async syncUserToPostgres(user) {
    if (!this.pgPool || !this.isPostgresConnected || !user) return;
    try {
      const balance = typeof user.walletBalance === 'number' ? user.walletBalance : (typeof this.data.wallet?.balance === 'number' ? this.data.wallet.balance : 0.0);
      await this.pgPool.query(
        `INSERT INTO users (id, phone, name, greeting_name, email, rating, wallet_balance, total_rides, avatar, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           phone = EXCLUDED.phone,
           name = EXCLUDED.name,
           greeting_name = EXCLUDED.greeting_name,
           email = EXCLUDED.email,
           rating = EXCLUDED.rating,
           wallet_balance = EXCLUDED.wallet_balance,
           total_rides = EXCLUDED.total_rides,
           avatar = EXCLUDED.avatar,
           updated_at = CURRENT_TIMESTAMP`,
        [user.id, user.phone, user.name, user.greetingName || user.name, user.email, user.rating || 5.0, balance, user.totalRides || 0, user.avatar]
      );
    } catch (err) {
      console.warn('[PostgreSQL Engine] User sync warning:', err.message);
    }
  }

  mapPgRowToActiveRide(row) {
    if (!row || !row.id) return null;
    const base = row.payload && typeof row.payload === 'object' ? { ...row.payload } : {};
    return {
      ...base,
      id: row.id,
      userId: base.userId || row.user_id || null,
      status: row.status || base.status || 'finding_driver',
      pickup: base.pickup || row.pickup_name || 'Pickup',
      pickupCoords: base.pickupCoords || row.pickup_coords || { lat: 10.3673, lng: 77.9803 },
      destination: base.destination || row.drop_name || 'Destination',
      destinationCoords: base.destinationCoords || row.drop_coords || { lat: 10.3812, lng: 77.9480 },
      fare: Number.isFinite(Number(row.fare)) ? Number(row.fare) : (Number(base.fare) || 0),
      paymentMethod: base.paymentMethod || row.payment_method || 'Cash',
      otp: base.otp || row.otp || null,
      distance: base.distance || row.distance || undefined,
      duration: base.duration || row.duration || undefined,
      category: base.category || row.category || 'FG DRIVO Sedan',
      driver: base.driver || (row.driver_id || row.driver_name ? {
        id: row.driver_id || null,
        name: row.driver_name || 'Driver Partner',
        vehicle: { model: row.vehicle_info || 'Sedan' },
      } : null),
      ratingGiven: row.rating_given ?? base.ratingGiven ?? null,
    };
  }

  async hydrateActiveRide(rideId) {
    if (!rideId) return null;
    const existing = this.data.activeRides?.[rideId];
    if (existing) return existing;
    if (!this.pgPool || !this.isPostgresConnected) return null;
    try {
      const res = await this.pgPool.query('SELECT * FROM rides WHERE id = $1 LIMIT 1', [rideId]);
      if (!res.rows || res.rows.length === 0) return null;
      const mapped = this.mapPgRowToActiveRide(res.rows[0]);
      if (!mapped) return null;
      if (!this.data.activeRides) this.data.activeRides = {};
      const st = String(mapped.status || '').toLowerCase();
      if (st !== 'cancelled' && !(st === 'completed' && mapped.paymentStatus === 'Paid')) {
        this.data.activeRides[mapped.id] = mapped;
      }
      return mapped;
    } catch (err) {
      console.warn('[PostgreSQL Engine] hydrateActiveRide warning:', err.message);
      return null;
    }
  }

  async syncRideToPostgres(ride) {
    if (!this.pgPool || !this.isPostgresConnected || !ride) return;
    try {
      await this.pgPool.query(
        `INSERT INTO rides (id, user_id, driver_id, pickup_name, pickup_coords, drop_name, drop_coords, fare, status, payment_method, otp, distance, duration, category, driver_name, vehicle_info, rating_given, payload, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           user_id = COALESCE(EXCLUDED.user_id, rides.user_id),
           driver_id = COALESCE(EXCLUDED.driver_id, rides.driver_id),
           status = EXCLUDED.status,
           fare = EXCLUDED.fare,
           payment_method = EXCLUDED.payment_method,
           otp = COALESCE(EXCLUDED.otp, rides.otp),
           driver_name = EXCLUDED.driver_name,
           vehicle_info = EXCLUDED.vehicle_info,
           rating_given = EXCLUDED.rating_given,
           payload = EXCLUDED.payload,
           updated_at = CURRENT_TIMESTAMP`,
        [
          ride.id,
          ride.userId || this.data.user?.id || null,
          ride.driver?.id || ride.driverId || null,
          ride.pickup || 'Pickup',
          JSON.stringify(ride.pickupCoords || {}),
          ride.destination || 'Destination',
          JSON.stringify(ride.destinationCoords || {}),
          ride.fare || 0,
          ride.status || 'requested',
          ride.paymentMethod || 'Cash',
          ride.otp || null,
          ride.distance || `${ride.distanceKm || 0} km`,
          ride.duration || `${ride.durationMin || 0} mins`,
          ride.category || 'FG DRIVO Sedan',
          (typeof ride.driver === 'object' ? ride.driver?.name : ride.driver) || null,
          (typeof ride.driver === 'object' ? ride.driver?.vehicle?.model : ride.vehicle) || null,
          ride.ratingGiven || null,
          JSON.stringify(ride)
        ]
      );
    } catch (err) {
      console.warn('[PostgreSQL Engine] Ride sync warning:', err.message);
    }
  }

  async syncTransactionToPostgres(tx) {
    if (!this.pgPool || !this.isPostgresConnected || !tx) return;
    try {
      await this.pgPool.query(
        `INSERT INTO transactions (id, user_id, amount, type, gateway_ref, status, title, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           amount = EXCLUDED.amount`,
        [
          tx.id,
          this.data.user?.id || 'USR-1001',
          tx.amount,
          tx.type || 'credit',
          tx.gatewayRef || null,
          tx.status || 'completed',
          tx.title || 'Wallet Transaction',
          tx.description || null
        ]
      );
    } catch (err) {
      console.warn('[PostgreSQL Engine] Transaction sync warning:', err.message);
    }
  }

  init() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DB_FILE)) {
        const fileContent = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(fileContent);
        this.data = { ...initialSeedData, ...parsed };
      } else {
        this.save();
      }
      if (!this.data.activeRides) {
        this.data.activeRides = {};
      }
      if (!this.data.users) {
        this.data.users = {};
      }
      if (this.data.user && this.data.user.id) {
        this.data.users[this.data.user.id] = this.data.user;
        const tenDigits = (this.data.user.phone || '').replace(/[^0-9]/g, '').slice(-10);
        if (tenDigits) this.data.users[tenDigits] = this.data.user;
      }
      // Populate activeRides from legacy activeRide if present
      if (this.data.activeRide && this.data.activeRide.id) {
        this.data.activeRides[this.data.activeRide.id] = this.data.activeRide;
      }
      if (!this.data.driverRegistrations) {
        this.data.driverRegistrations = JSON.parse(JSON.stringify(initialSeedData.driverRegistrations));
      } else {
        for (const [k, v] of Object.entries(initialSeedData.driverRegistrations)) {
          if (!this.data.driverRegistrations[k]) {
            this.data.driverRegistrations[k] = v;
          }
        }
      }
      if (!Array.isArray(this.data.deviceTokens)) this.data.deviceTokens = [];
      if (!this.data.rideMessages) this.data.rideMessages = {};
      if (!Array.isArray(this.data.sosAlerts)) this.data.sosAlerts = [];
      if (!this.data.revokedTokens) this.data.revokedTokens = {};
      if (!Array.isArray(this.data.auditLogs)) this.data.auditLogs = [];
      if (!this.data.userWallets) this.data.userWallets = {};
      if (!this.data.userPlaces) this.data.userPlaces = {};
      if (!this.data.userContacts) this.data.userContacts = {};
    } catch (err) {
      console.warn('[DB Engine] Using fallback in-memory store:', err.message);
      this.data = { ...initialSeedData };
      if (!this.data.activeRides) this.data.activeRides = {};
      if (!this.data.users) this.data.users = {};
      if (!this.data.driverRegistrations) this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
      if (!Array.isArray(this.data.deviceTokens)) this.data.deviceTokens = [];
      if (!this.data.rideMessages) this.data.rideMessages = {};
      if (!Array.isArray(this.data.sosAlerts)) this.data.sosAlerts = [];
      if (!this.data.revokedTokens) this.data.revokedTokens = {};
      if (!Array.isArray(this.data.auditLogs)) this.data.auditLogs = [];
      if (!this.data.userWallets) this.data.userWallets = {};
      if (!this.data.userPlaces) this.data.userPlaces = {};
      if (!this.data.userContacts) this.data.userContacts = {};
    }
  }

  normalizePhone10(phone) {
    return String(phone || '').replace(/\D/g, '').slice(-10);
  }

  async syncDriverRegistrationToPostgres(phone, record) {
    if (!this.pgPool || !this.isPostgresConnected || !phone || !record) return;
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return;
    try {
      await this.pgPool.query(
        `INSERT INTO driver_registrations (phone, status, details, review_note, reviewed_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), CURRENT_TIMESTAMP)
         ON CONFLICT (phone) DO UPDATE SET
           status = EXCLUDED.status,
           details = EXCLUDED.details,
           review_note = EXCLUDED.review_note,
           reviewed_at = EXCLUDED.reviewed_at,
           updated_at = CURRENT_TIMESTAMP`,
        [
          cleanPhone,
          record.status || 'draft',
          JSON.stringify(record.D || {}),
          record.reviewNote || null,
          record.reviewedAt ? new Date(record.reviewedAt) : null,
          record.created || Date.now(),
        ]
      );
    } catch (err) {
      console.warn('[PostgreSQL Engine] Driver KYC sync warning:', err.message);
    }
  }

  async syncDriverProfileToPostgres(phone, record) {
    if (!this.pgPool || !this.isPostgresConnected || !phone || !record?.D) return;
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return;
    const driverId = `DRV-${cleanPhone.slice(-4)}`;
    const prof = record.D.prof || {};
    const city = record.D.city || {};
    const name = prof.name || `Driver ${cleanPhone.slice(-4)}`;
    const category = String(city.vt || 'sedan').toLowerCase();
    const licensePlate = city.vn || `TN 57 FG ${cleanPhone.slice(-4)}`;
    const model = city.model || city.vt || 'Sedan';
    try {
      await this.pgPool.query(
        `INSERT INTO drivers (id, name, phone, vehicle_model, license_plate, vehicle_category, status, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'available', CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           phone = EXCLUDED.phone,
           vehicle_model = EXCLUDED.vehicle_model,
           license_plate = EXCLUDED.license_plate,
           vehicle_category = EXCLUDED.vehicle_category,
           updated_at = CURRENT_TIMESTAMP`,
        [driverId, name, `+91 ${cleanPhone}`, model, licensePlate, category]
      );
    } catch (err) {
      console.warn('[PostgreSQL Engine] Driver table sync warning:', err.message);
    }
  }

  async getDriverRegistration(phone) {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return null;
    if (!this.data.driverRegistrations) {
      this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
    }
    if (this.data.driverRegistrations[cleanPhone]) {
      return this.data.driverRegistrations[cleanPhone];
    }
    if (this.pgPool && this.isPostgresConnected) {
      try {
        const res = await this.pgPool.query(
          'SELECT * FROM driver_registrations WHERE phone = $1 LIMIT 1',
          [cleanPhone]
        );
        if (res.rows.length > 0) {
          const row = res.rows[0];
          const rec = {
            status: row.status || 'draft',
            created: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
            D: row.details || {},
          };
          this.data.driverRegistrations[cleanPhone] = rec;
          return rec;
        }
      } catch (err) {
        console.warn('[PostgreSQL Engine] getDriverRegistration error:', err.message);
      }
    }
    return null;
  }

  async saveDriverSection(phone, sectionId, sectionData) {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone || !sectionId) return null;
    if (!this.data.driverRegistrations) {
      this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
    }
    let driver = this.data.driverRegistrations[cleanPhone];
    if (!driver) {
      driver = { status: 'draft', created: Date.now(), D: {} };
      this.data.driverRegistrations[cleanPhone] = driver;
    }
    if (!driver.D) driver.D = {};

    // Encrypt highly sensitive KYC & bank identifiers at rest using AES-256-GCM
    const securedData = { ...(sectionData || {}) };
    if (sectionId === 'id') {
      if (securedData.aad) securedData.aad = encryptSensitive(securedData.aad);
      if (securedData.pan) securedData.pan = encryptSensitive(securedData.pan);
    } else if (sectionId === 'aad') {
      if (securedData.no) securedData.no = encryptSensitive(securedData.no);
    } else if (sectionId === 'dl') {
      if (securedData.num) securedData.num = encryptSensitive(securedData.num);
      if (securedData.no) securedData.no = encryptSensitive(securedData.no);
    } else if (sectionId === 'bank') {
      if (securedData.acc) securedData.acc = encryptSensitive(securedData.acc);
      if (securedData.upi) securedData.upi = encryptSensitive(securedData.upi);
    }

    driver.D[sectionId] = securedData;
    this.save();
    await this.syncDriverRegistrationToPostgres(cleanPhone, driver);
    if (sectionId === 'prof' || sectionId === 'city') {
      await this.syncDriverProfileToPostgres(cleanPhone, driver);
    }
    return this.maskDriverRegistration(driver);
  }

  maskDriverRegistration(record) {
    if (!record) return null;
    const d = record.D || {};
    const outD = { ...d };
    if (d.id) {
      outD.id = {
        ...d.id,
        ...(d.id.aad ? { aad: maskAadhaar(d.id.aad) } : {}),
        ...(d.id.pan ? { pan: maskPan(d.id.pan) } : {}),
      };
    }
    if (d.aad) {
      outD.aad = {
        ...d.aad,
        ...(d.aad.no ? { no: maskAadhaar(d.aad.no) } : {}),
      };
    }
    if (d.dl) {
      outD.dl = {
        ...d.dl,
        ...(d.dl.num ? { num: maskDl(d.dl.num) } : {}),
        ...(d.dl.no ? { no: maskDl(d.dl.no) } : {}),
      };
    }
    if (d.bank) {
      outD.bank = {
        ...d.bank,
        ...(d.bank.acc ? { acc: maskBankAccount(d.bank.acc) } : {}),
        ...(d.bank.upi ? { upi: maskUpi(d.bank.upi) } : {}),
      };
    }
    return { ...record, D: outD };
  }

  decryptDriverRegistration(record) {
    if (!record) return null;
    const d = record.D || {};
    const outD = { ...d };
    if (d.id) {
      outD.id = {
        ...d.id,
        ...(d.id.aad ? { aad: decryptSensitive(d.id.aad) } : {}),
        ...(d.id.pan ? { pan: decryptSensitive(d.id.pan) } : {}),
      };
    }
    if (d.aad) {
      outD.aad = {
        ...d.aad,
        ...(d.aad.no ? { no: decryptSensitive(d.aad.no) } : {}),
      };
    }
    if (d.dl) {
      outD.dl = {
        ...d.dl,
        ...(d.dl.num ? { num: decryptSensitive(d.dl.num) } : {}),
        ...(d.dl.no ? { no: decryptSensitive(d.dl.no) } : {}),
      };
    }
    if (d.bank) {
      outD.bank = {
        ...d.bank,
        ...(d.bank.acc ? { acc: decryptSensitive(d.bank.acc) } : {}),
        ...(d.bank.upi ? { upi: decryptSensitive(d.bank.upi) } : {}),
      };
    }
    return { ...record, D: outD };
  }

  async rotateAllDriverEncryptionKeys() {
    const regs = this.getAllDriverRegistrations();
    let updatedRecords = 0;
    let rotatedFields = 0;
    const rotateField = (obj, key) => {
      if (!obj || !obj[key]) return;
      const res = reencryptSensitive(obj[key]);
      if (res.rotated) {
        obj[key] = res.value;
        rotatedFields += 1;
        return true;
      }
      return false;
    };
    for (const [phone, rec] of Object.entries(regs)) {
      if (!rec || !rec.D) continue;
      let dirty = false;
      dirty = rotateField(rec.D.id, 'aad') || dirty;
      dirty = rotateField(rec.D.id, 'pan') || dirty;
      dirty = rotateField(rec.D.aad, 'no') || dirty;
      dirty = rotateField(rec.D.dl, 'num') || dirty;
      dirty = rotateField(rec.D.dl, 'no') || dirty;
      dirty = rotateField(rec.D.bank, 'acc') || dirty;
      dirty = rotateField(rec.D.bank, 'upi') || dirty;
      if (dirty) {
        updatedRecords += 1;
        await this.syncDriverRegistrationToPostgres(phone, rec);
      }
    }
    if (updatedRecords > 0) this.save();
    return { updatedRecords, rotatedFields };
  }

  isTokenRevoked(jti) {
    if (!jti || !this.data.revokedTokens) return false;
    const exp = this.data.revokedTokens[jti];
    if (!exp) return false;
    if (Date.now() > Number(exp)) {
      delete this.data.revokedTokens[jti];
      return false;
    }
    return true;
  }

  async revokeToken(jti, exp = Date.now() + 24 * 60 * 60 * 1000) {
    if (!jti) return;
    if (!this.data.revokedTokens) this.data.revokedTokens = {};
    this.data.revokedTokens[jti] = Number(exp);
    // Prune expired entries opportunistically
    const now = Date.now();
    for (const [k, v] of Object.entries(this.data.revokedTokens)) {
      if (now > Number(v)) delete this.data.revokedTokens[k];
    }
    this.save();
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING`,
          [jti, Number(exp)]
        );
        await this.pgPool.query('DELETE FROM revoked_tokens WHERE expires_at < $1', [now]);
      } catch (err) {
        console.warn('[PostgreSQL Engine] revokeToken warning:', err.message);
      }
    }
  }

  async addAuditLog({ actorRole = 'system', actorId = 'unknown', action, target = '', status = 'success', correlationId = '', metadata = {} }) {
    if (!action) return null;
    if (!Array.isArray(this.data.auditLogs)) this.data.auditLogs = [];
    const entry = {
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actorRole,
      actorId: String(actorId),
      action,
      target: String(target || ''),
      status,
      correlationId: String(correlationId || ''),
      metadata: metadata || {},
      createdAt: new Date().toISOString(),
    };
    this.data.auditLogs.unshift(entry);
    if (this.data.auditLogs.length > 500) this.data.auditLogs.length = 500;
    this.save();
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO audit_logs (id, actor_role, actor_id, action, target, status, correlation_id, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [entry.id, entry.actorRole, entry.actorId, entry.action, entry.target, entry.status, entry.correlationId, JSON.stringify(entry.metadata)]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] addAuditLog warning:', err.message);
      }
    }
    return entry;
  }

  getAuditLogs(limit = 100) {
    return (this.data.auditLogs || []).slice(0, limit);
  }

  async addSupportTicket({ actorRole = 'passenger', actorId = '', actorPhone = '', category, message, rideId = '' }) {
    if (!Array.isArray(this.data.supportTickets)) this.data.supportTickets = [];
    const now = new Date().toISOString();
    const ticket = {
      id: `TKT-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      actorRole,
      actorId: String(actorId),
      actorPhone: this.normalizePhone10(actorPhone) || String(actorPhone || ''),
      category: String(category).trim().slice(0, 80),
      message: String(message).trim().slice(0, 1000),
      rideId: String(rideId || '').trim().slice(0, 64),
      status: 'open',
      resolutionNote: '',
      createdAt: now,
      updatedAt: now,
    };

    if (this.pgPool && this.isPostgresConnected) {
      await this.pgPool.query(
        `INSERT INTO support_tickets (id, actor_role, actor_id, actor_phone, category, message, ride_id, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [ticket.id, ticket.actorRole, ticket.actorId, ticket.actorPhone, ticket.category, ticket.message, ticket.rideId || null, ticket.status]
      );
    }

    this.data.supportTickets.unshift(ticket);
    if (this.data.supportTickets.length > 500) this.data.supportTickets.length = 500;
    this.save();
    return ticket;
  }

  async getSupportTicketsForActor({ actorRole, actorId, actorPhone }) {
    const tenPhone = this.normalizePhone10(actorPhone);
    if (this.pgPool && this.isPostgresConnected) {
      const res = await this.pgPool.query(
        `SELECT * FROM support_tickets
         WHERE actor_role = $1 AND (actor_id = $2 OR ($3 <> '' AND actor_phone = $3))
         ORDER BY created_at DESC LIMIT 100`,
        [actorRole || 'passenger', String(actorId || ''), tenPhone || '']
      );
      return res.rows.map((r) => ({
        id: r.id,
        actorRole: r.actor_role,
        actorId: r.actor_id,
        actorPhone: r.actor_phone || '',
        category: r.category,
        message: r.message,
        rideId: r.ride_id || '',
        status: r.status || 'open',
        resolutionNote: r.resolution_note || '',
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));
    }

    const list = this.data.supportTickets || [];
    return list.filter((t) => {
      if (actorRole && t.actorRole !== actorRole) return false;
      if (actorId && t.actorId === String(actorId)) return true;
      if (tenPhone && this.normalizePhone10(t.actorPhone) === tenPhone) return true;
      return false;
    });
  }

  async deleteCustomerAccount(userId, { tokenJti = '', tokenExp = 0, correlationId = '' } = {}) {
    if (!userId) return false;
    const existing = this.data.users ? this.data.users[userId] : null;
    const tenPhone = existing ? this.normalizePhone10(existing.phone) : '';
    const emailKey = existing?.email ? String(existing.email).trim().toLowerCase() : '';
    const auditId = `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (this.pgPool && this.isPostgresConnected) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        await client.query('UPDATE rides SET user_id = NULL WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM saved_places WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM emergency_contacts WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM support_tickets WHERE actor_role = $1 AND (actor_id = $2 OR ($3 <> \'\' AND actor_phone = $3))', ['passenger', userId, tenPhone || '']);
        await client.query('DELETE FROM device_tokens WHERE role = $1 AND (target_id = $2 OR ($3 <> \'\' AND phone = $3))', ['passenger', userId, tenPhone || '']);
        await client.query('DELETE FROM users WHERE id = $1', [userId]);
        if (tokenJti) {
          await client.query(
            `INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING`,
            [tokenJti, Number(tokenExp || Date.now() + 86400000)]
          );
        }
        await client.query(
          `INSERT INTO audit_logs (id, actor_role, actor_id, action, target, status, correlation_id, metadata)
           VALUES ($1, 'passenger', $2, 'USER_ACCOUNT_DELETED', $2, 'success', $3, '{}'::jsonb)`,
          [auditId, String(userId), String(correlationId || '')]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    if (this.data.users) {
      delete this.data.users[userId];
      if (tenPhone) delete this.data.users[tenPhone];
      if (emailKey) delete this.data.users[emailKey];
    }
    if (this.data.userWallets) delete this.data.userWallets[userId];
    if (this.data.userPlaces) delete this.data.userPlaces[userId];
    if (this.data.userContacts) delete this.data.userContacts[userId];
    if (Array.isArray(this.data.supportTickets)) {
      this.data.supportTickets = this.data.supportTickets.filter(
        (t) => !(t.actorRole === 'passenger' && (t.actorId === userId || (tenPhone && this.normalizePhone10(t.actorPhone) === tenPhone)))
      );
    }
    if (Array.isArray(this.data.deviceTokens)) {
      this.data.deviceTokens = this.data.deviceTokens.filter(
        (d) => !(d.role === 'passenger' && (d.targetId === userId || (tenPhone && this.normalizePhone10(d.phone) === tenPhone)))
      );
    }
    if (Array.isArray(this.data.rides)) {
      this.data.rides.forEach((r) => {
        if (r && r.userId === userId) {
          r.userId = 'DELETED_USER';
          r.riderName = 'Deleted Account';
          r.riderPhone = '';
        }
      });
    }
    if (this.data.activeRides) {
      Object.values(this.data.activeRides).forEach((r) => {
        if (r && r.userId === userId && ['completed', 'cancelled'].includes(r.status)) {
          r.userId = 'DELETED_USER';
          r.riderName = 'Deleted Account';
          r.riderPhone = '';
        }
      });
    }
    if (tokenJti) {
      if (!this.data.revokedTokens) this.data.revokedTokens = {};
      this.data.revokedTokens[tokenJti] = Number(tokenExp || Date.now() + 86400000);
    }
    if (!Array.isArray(this.data.auditLogs)) this.data.auditLogs = [];
    this.data.auditLogs.unshift({
      id: auditId,
      actorRole: 'passenger',
      actorId: String(userId),
      action: 'USER_ACCOUNT_DELETED',
      target: String(userId),
      status: 'success',
      correlationId: String(correlationId || ''),
      metadata: {},
      createdAt: new Date().toISOString(),
    });
    this.save();
    return true;
  }

  async deleteDriverAccount(phone, { tokenJti = '', tokenExp = 0, correlationId = '' } = {}) {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return false;
    const auditId = `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (this.pgPool && this.isPostgresConnected) {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM driver_registrations WHERE phone = $1', [cleanPhone]);
        await client.query("DELETE FROM drivers WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1", [cleanPhone]);
        await client.query("DELETE FROM device_tokens WHERE role = 'driver' AND RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1", [cleanPhone]);
        await client.query('DELETE FROM support_tickets WHERE actor_role = $1 AND actor_phone = $2', ['driver', cleanPhone]);
        if (tokenJti) {
          await client.query(
            `INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING`,
            [tokenJti, Number(tokenExp || Date.now() + 86400000)]
          );
        }
        await client.query(
          `INSERT INTO audit_logs (id, actor_role, actor_id, action, target, status, correlation_id, metadata)
           VALUES ($1, 'driver', $2, 'DRIVER_ACCOUNT_DELETED', $2, 'success', $3, '{}'::jsonb)`,
          [auditId, cleanPhone, String(correlationId || '')]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    if (this.data.driverRegistrations) {
      delete this.data.driverRegistrations[cleanPhone];
    }
    if (Array.isArray(this.data.drivers)) {
      this.data.drivers = this.data.drivers.filter((d) => this.normalizePhone10(d.phone) !== cleanPhone);
    }
    if (Array.isArray(this.data.supportTickets)) {
      this.data.supportTickets = this.data.supportTickets.filter(
        (t) => !(t.actorRole === 'driver' && this.normalizePhone10(t.actorPhone) === cleanPhone)
      );
    }
    if (Array.isArray(this.data.deviceTokens)) {
      this.data.deviceTokens = this.data.deviceTokens.filter(
        (d) => !(d.role === 'driver' && this.normalizePhone10(d.phone) === cleanPhone)
      );
    }
    if (tokenJti) {
      if (!this.data.revokedTokens) this.data.revokedTokens = {};
      this.data.revokedTokens[tokenJti] = Number(tokenExp || Date.now() + 86400000);
    }
    if (!Array.isArray(this.data.auditLogs)) this.data.auditLogs = [];
    this.data.auditLogs.unshift({
      id: auditId,
      actorRole: 'driver',
      actorId: cleanPhone,
      action: 'DRIVER_ACCOUNT_DELETED',
      target: cleanPhone,
      status: 'success',
      correlationId: String(correlationId || ''),
      metadata: {},
      createdAt: new Date().toISOString(),
    });
    this.save();
    return true;
  }

  getUserWallet(userId) {
    if (!userId) return { balance: 0, paymentMethods: [], transactions: [] };
    if (!this.data.userWallets) this.data.userWallets = {};
    if (!this.data.userWallets[userId]) {
      this.data.userWallets[userId] = {
        balance: 0,
        cashbackEarned: 0,
        paymentMethods: JSON.parse(JSON.stringify(initialSeedData.wallet.paymentMethods || [])),
        transactions: [],
      };
      this.save();
    }
    return this.data.userWallets[userId];
  }

  saveUserWallet(userId, walletObj) {
    if (!userId || !walletObj) return;
    if (!this.data.userWallets) this.data.userWallets = {};
    this.data.userWallets[userId] = walletObj;
    this.save();
  }

  getUserPlaces(userId) {
    if (!userId) return [];
    if (!this.data.userPlaces) this.data.userPlaces = {};
    if (!this.data.userPlaces[userId]) {
      this.data.userPlaces[userId] = [];
    }
    return this.data.userPlaces[userId];
  }

  saveUserPlaces(userId, places) {
    if (!userId) return;
    if (!this.data.userPlaces) this.data.userPlaces = {};
    this.data.userPlaces[userId] = places;
    this.save();
  }

  async addSavedPlaceForUser(userId, place) {
    const places = this.getUserPlaces(userId);
    places.push(place);
    this.saveUserPlaces(userId, places);
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO saved_places (id, user_id, type, name, address, coords)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, name = EXCLUDED.name, address = EXCLUDED.address, coords = EXCLUDED.coords`,
          [place.id, userId, place.type || 'favorite', place.name, place.address, JSON.stringify(place.coords || { x: 50, y: 50 })]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] addSavedPlaceForUser warning:', err.message);
      }
    }
    return place;
  }

  async deleteSavedPlaceForUser(userId, placeId) {
    const places = this.getUserPlaces(userId);
    const exists = places.some((p) => p.id === placeId);
    if (!exists) return false;
    this.saveUserPlaces(userId, places.filter((p) => p.id !== placeId));
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query('DELETE FROM saved_places WHERE id = $1 AND user_id = $2', [placeId, userId]);
      } catch (err) {
        console.warn('[PostgreSQL Engine] deleteSavedPlaceForUser warning:', err.message);
      }
    }
    return true;
  }

  getUserContacts(userId) {
    if (!userId) return [];
    if (!this.data.userContacts) this.data.userContacts = {};
    if (!this.data.userContacts[userId]) {
      this.data.userContacts[userId] = [];
    }
    return this.data.userContacts[userId];
  }

  saveUserContacts(userId, contacts) {
    if (!userId) return;
    if (!this.data.userContacts) this.data.userContacts = {};
    this.data.userContacts[userId] = contacts;
    this.save();
  }

  async addEmergencyContactForUser(userId, contact) {
    const contacts = this.getUserContacts(userId);
    contacts.push(contact);
    this.saveUserContacts(userId, contacts);
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO emergency_contacts (id, user_id, name, phone, relation, share_live)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, relation = EXCLUDED.relation, share_live = EXCLUDED.share_live`,
          [contact.id, userId, contact.name, contact.phone, contact.relation || 'Family', contact.shareLive !== false]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] addEmergencyContactForUser warning:', err.message);
      }
    }
    return contact;
  }

  async deleteEmergencyContactForUser(userId, contactId) {
    const contacts = this.getUserContacts(userId);
    const exists = contacts.some((c) => c.id === contactId);
    if (!exists) return false;
    this.saveUserContacts(userId, contacts.filter((c) => c.id !== contactId));
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query('DELETE FROM emergency_contacts WHERE id = $1 AND user_id = $2', [contactId, userId]);
      } catch (err) {
        console.warn('[PostgreSQL Engine] deleteEmergencyContactForUser warning:', err.message);
      }
    }
    return true;
  }

  async submitDriverRegistration(phone) {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return null;
    if (!this.data.driverRegistrations) {
      this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
    }
    const targetStatus = process.env.REQUIRE_ADMIN_KYC_APPROVAL === 'true' ? 'submitted' : 'approved';
    let driver = this.data.driverRegistrations[cleanPhone];
    if (!driver) {
      driver = { status: 'submitted', created: Date.now(), D: {} };
      this.data.driverRegistrations[cleanPhone] = driver;
    } else {
      driver.status = targetStatus;
    }
    driver.submittedAt = Date.now();
    this.save();
    await this.syncDriverRegistrationToPostgres(cleanPhone, driver);
    await this.syncDriverProfileToPostgres(cleanPhone, driver);
    return driver;
  }

  getAllDriverRegistrations() {
    if (!this.data.driverRegistrations) {
      this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
    }
    return this.data.driverRegistrations;
  }

  async updateDriverKycStatus(phone, status, reviewNote = '') {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return null;
    if (!this.data.driverRegistrations) {
      this.data.driverRegistrations = { ...initialSeedData.driverRegistrations };
    }
    let rec = this.data.driverRegistrations[cleanPhone];
    if (!rec) {
      rec = { status: status || 'submitted', created: Date.now(), D: {} };
      this.data.driverRegistrations[cleanPhone] = rec;
    }
    rec.status = status;
    rec.reviewNote = reviewNote || '';
    rec.reviewedAt = Date.now();

    const drivers = this.data.drivers || [];
    const driverId = `DRV-${cleanPhone.slice(-4)}`;
    const dIdx = drivers.findIndex(
      (d) => this.normalizePhone10(d.phone) === cleanPhone || d.id === driverId
    );
    if (dIdx >= 0) {
      drivers[dIdx].kycStatus = status;
      drivers[dIdx].status = status === 'approved' ? 'available' : status;
      if (status !== 'approved') {
        drivers[dIdx].isOnline = false;
      }
      this.data.drivers = drivers;
    } else if (status === 'approved') {
      const prof = rec.D?.prof || {};
      const city = rec.D?.city || {};
      drivers.push({
        id: driverId,
        name: prof.name || `Driver ${cleanPhone.slice(-4)}`,
        phone: `+91 ${cleanPhone}`,
        rating: 4.88,
        tripsCount: 0,
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
        vehicle: {
          model: city.model || city.vt || 'Sedan',
          category: String(city.vt || 'sedan').toLowerCase(),
          licensePlate: city.vn || `TN 57 FG ${cleanPhone.slice(-4)}`,
          color: 'White',
        },
        coords: { lat: 10.3673, lng: 77.9803 },
        kycStatus: 'approved',
        status: 'available',
        isOnline: false,
      });
      this.data.drivers = drivers;
    }

    this.save();
    await this.syncDriverRegistrationToPostgres(cleanPhone, rec);
    await this.syncDriverProfileToPostgres(cleanPhone, rec);
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          'UPDATE drivers SET status = $1, is_online = COALESCE(is_online, false) AND $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3',
          [status === 'approved' ? 'available' : status, status === 'approved', driverId]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] Driver status sync warning:', err.message);
      }
    }
    return { phone: cleanPhone, registration: rec };
  }

  async saveDeviceToken({ role = 'passenger', targetId = '', phone = '', token, platform = 'web', deviceName = '' }) {
    if (!token) return null;
    if (!Array.isArray(this.data.deviceTokens)) this.data.deviceTokens = [];
    const cleanPhone = this.normalizePhone10(phone);
    const id = `TOK-${Math.random().toString(36).slice(2, 10)}`;
    const nowIso = new Date().toISOString();
    const record = {
      id,
      role,
      targetId: targetId || (cleanPhone ? (role === 'driver' ? `DRV-${cleanPhone.slice(-4)}` : cleanPhone) : 'guest'),
      phone: cleanPhone || phone || '',
      token: String(token),
      platform: platform || 'web',
      deviceName: deviceName || 'FG Drivo Client',
      updatedAt: nowIso,
    };

    const idx = this.data.deviceTokens.findIndex((t) => t.token === record.token);
    if (idx >= 0) {
      record.id = this.data.deviceTokens[idx].id;
      this.data.deviceTokens[idx] = { ...this.data.deviceTokens[idx], ...record };
    } else {
      this.data.deviceTokens.unshift(record);
      if (this.data.deviceTokens.length > 500) this.data.deviceTokens.length = 500;
    }
    this.save();

    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO device_tokens (id, role, target_id, phone, token, platform, device_name, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
           ON CONFLICT (token) DO UPDATE SET
             role = EXCLUDED.role,
             target_id = EXCLUDED.target_id,
             phone = EXCLUDED.phone,
             platform = EXCLUDED.platform,
             device_name = EXCLUDED.device_name,
             updated_at = CURRENT_TIMESTAMP`,
          [record.id, record.role, record.targetId, record.phone, record.token, record.platform, record.deviceName]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] saveDeviceToken warning:', err.message);
      }
    }
    return record;
  }

  async removeDeviceToken(token) {
    if (!token) return;
    if (Array.isArray(this.data.deviceTokens)) {
      this.data.deviceTokens = this.data.deviceTokens.filter((t) => t.token !== token);
      this.save();
    }
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query('DELETE FROM device_tokens WHERE token = $1', [token]);
      } catch (err) {}
    }
  }

  getDeviceTokens({ role, phone, targetId } = {}) {
    const list = Array.isArray(this.data.deviceTokens) ? this.data.deviceTokens : [];
    const cleanPhone = phone ? this.normalizePhone10(phone) : '';
    return list.filter((item) => {
      if (role && item.role !== role) return false;
      if (cleanPhone && this.normalizePhone10(item.phone) !== cleanPhone) return false;
      if (targetId && item.targetId !== targetId) return false;
      return true;
    });
  }

  async addRideMessage({ rideId, sender = 'passenger', senderName = '', text }) {
    if (!rideId || !text) return null;
    if (!this.data.rideMessages) this.data.rideMessages = {};
    if (!Array.isArray(this.data.rideMessages[rideId])) this.data.rideMessages[rideId] = [];
    const msg = {
      id: `MSG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      rideId,
      sender,
      senderName: senderName || (sender === 'driver' ? 'Driver Partner' : 'Passenger'),
      text: String(text).trim().slice(0, 600),
      createdAt: new Date().toISOString(),
    };
    this.data.rideMessages[rideId].push(msg);
    if (this.data.rideMessages[rideId].length > 100) {
      this.data.rideMessages[rideId] = this.data.rideMessages[rideId].slice(-100);
    }
    this.save();

    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO ride_messages (id, ride_id, sender, sender_name, text, created_at)
           VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
          [msg.id, msg.rideId, msg.sender, msg.senderName, msg.text]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] addRideMessage warning:', err.message);
      }
    }
    return msg;
  }

  getRideMessages(rideId) {
    if (!rideId || !this.data.rideMessages) return [];
    return this.data.rideMessages[rideId] || [];
  }

  async addSosAlert({ actorType = 'driver', actorPhone = '', actorName = '', rideId = null, lat = null, lng = null, note = '' }) {
    if (!Array.isArray(this.data.sosAlerts)) this.data.sosAlerts = [];
    const alert = {
      id: `SOS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      actorType,
      actorPhone: actorPhone || '',
      actorName: actorName || (actorType === 'driver' ? 'Driver Partner' : 'Passenger'),
      rideId: rideId || null,
      lat: lat !== null && lat !== undefined ? Number(lat) : null,
      lng: lng !== null && lng !== undefined ? Number(lng) : null,
      status: 'open',
      note: note || 'Emergency 112 trigger',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.data.sosAlerts.unshift(alert);
    if (this.data.sosAlerts.length > 200) this.data.sosAlerts.length = 200;
    this.save();

    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          `INSERT INTO sos_alerts (id, actor_type, actor_phone, actor_name, ride_id, lat, lng, status, note)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [alert.id, alert.actorType, alert.actorPhone, alert.actorName, alert.rideId, alert.lat, alert.lng, alert.status, alert.note]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] addSosAlert warning:', err.message);
      }
    }
    return alert;
  }

  getSosAlerts() {
    return Array.isArray(this.data.sosAlerts) ? this.data.sosAlerts : [];
  }

  async resolveSosAlert(id, note = 'Resolved by Fleet Operations') {
    if (!Array.isArray(this.data.sosAlerts)) return null;
    const alert = this.data.sosAlerts.find((a) => a.id === id);
    if (!alert) return null;
    alert.status = 'resolved';
    alert.note = note || alert.note;
    alert.resolvedAt = new Date().toISOString();
    this.save();

    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query(
          'UPDATE sos_alerts SET status = $1, note = $2, resolved_at = CURRENT_TIMESTAMP WHERE id = $3',
          ['resolved', alert.note, id]
        );
      } catch (err) {
        console.warn('[PostgreSQL Engine] resolveSosAlert warning:', err.message);
      }
    }
    return alert;
  }

  addNotification({ category = 'system', title, desc, targetRole = 'passenger', targetPhone = '', unread = true }) {
    if (!Array.isArray(this.data.notifications)) this.data.notifications = [];
    const item = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category,
      title,
      desc,
      targetRole,
      targetPhone: this.normalizePhone10(targetPhone) || '',
      time: 'Just now',
      createdAt: new Date().toISOString(),
      unread,
    };
    this.data.notifications.unshift(item);
    if (this.data.notifications.length > 100) this.data.notifications.length = 100;
    this.save();
    return item;
  }

  async resetDriverRegistration(phone) {
    const cleanPhone = this.normalizePhone10(phone);
    if (!cleanPhone) return;
    if (this.data.driverRegistrations) {
      delete this.data.driverRegistrations[cleanPhone];
    }
    this.save();
    if (this.pgPool && this.isPostgresConnected) {
      try {
        await this.pgPool.query('DELETE FROM driver_registrations WHERE phone = $1', [cleanPhone]);
      } catch (err) {
        console.warn('[PostgreSQL Engine] resetDriverRegistration error:', err.message);
      }
    }
  }

  getActiveRide(rideId) {
    if (!this.data.activeRides) this.data.activeRides = {};
    if (rideId && this.data.activeRides[rideId]) {
      return this.data.activeRides[rideId];
    }
    if (rideId && this.data.activeRide && this.data.activeRide.id === rideId) {
      return this.data.activeRide;
    }
    if (!rideId) {
      if (this.data.activeRide) return this.data.activeRide;
      const all = Object.values(this.data.activeRides);
      return all.length > 0 ? all[0] : null;
    }
    if (this.pgPool && this.isPostgresConnected) {
      // Warm memory asynchronously for subsequent sync callers; async endpoints await hydrateActiveRide()
      this.hydrateActiveRide(rideId).catch(() => {});
    }
    return null;
  }

  getAllActiveRides() {
    if (!this.data.activeRides) this.data.activeRides = {};
    const rides = Object.values(this.data.activeRides);
    if (rides.length === 0 && this.data.activeRide) {
      return [this.data.activeRide];
    }
    return rides;
  }

  saveActiveRide(ride) {
    if (!ride || !ride.id) return;
    if (!this.data.activeRides) this.data.activeRides = {};
    this.data.activeRides[ride.id] = ride;
    this.data.activeRide = ride;
    this.save();

    if (this.isPostgresConnected) {
      this.syncRideToPostgres(ride);
    }
    return ride;
  }

  removeActiveRide(rideId) {
    if (!rideId) return;
    if (this.data.activeRides && this.data.activeRides[rideId]) {
      delete this.data.activeRides[rideId];
    }
    if (this.data.activeRide && this.data.activeRide.id === rideId) {
      const remaining = Object.values(this.data.activeRides || {});
      this.data.activeRide = remaining.length > 0 ? remaining[0] : null;
    }
    this.save();
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      this._saveSeq = (this._saveSeq || 0) + 1;
      const tempPath = `${DB_FILE}.tmp.${process.pid}.${Date.now()}.${this._saveSeq}`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tempPath, DB_FILE);
    } catch (err) {
      console.error('[DB Engine] Failed atomic save:', err.message);
    }
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    if (key === 'activeRide' && value && value.id) {
      if (!this.data.activeRides) this.data.activeRides = {};
      this.data.activeRides[value.id] = value;
    }
    this.save();

    // Asynchronous write-through to PostgreSQL when connected
    if (this.isPostgresConnected) {
      if (key === 'user') {
        this.syncUserToPostgres(value);
      } else if (key === 'activeRide' && value) {
        this.syncRideToPostgres(value);
      } else if (key === 'wallet' && value) {
        if (this.data.user) {
          this.syncUserToPostgres({ ...this.data.user, walletBalance: value.balance });
        }
        if (Array.isArray(value.transactions) && value.transactions.length > 0) {
          this.syncTransactionToPostgres(value.transactions[0]);
        }
      }
    }

    return value;
  }

  update(key, updaterFn) {
    this.data[key] = updaterFn(this.data[key]);
    this.save();

    if (this.isPostgresConnected) {
      if (key === 'user') {
        this.syncUserToPostgres(this.data[key]);
      } else if (key === 'rides' && Array.isArray(this.data[key])) {
        const latestRide = this.data[key][0];
        if (latestRide) this.syncRideToPostgres(latestRide);
      }
    }

    return this.data[key];
  }

  async query(text, params) {
    if (this.pgPool && this.isPostgresConnected) {
      return this.pgPool.query(text, params);
    }
    return null;
  }

  reset() {
    this.data = JSON.parse(JSON.stringify(initialSeedData));
    this.save();
    return this.data;
  }
}

export const db = new DatabaseManager();
