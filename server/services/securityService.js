// FG DRIVO Security Core Service: Token Signing/Verification, AES-256-GCM Encryption, PII Masking & Boot Checks
import crypto from 'crypto';

const EPHEMERAL_RUNTIME_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_ENC_KEY = crypto.randomBytes(32);

const WEAK_SECRET_LITERALS = new Set([
  'fg_drivo_secure_hmac_secret_2026',
  'drivo2026',
  'fgdrivo2026',
  'secret',
  'changeme',
  'password',
]);

export function normalizePhone10(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-10);
}

export function getJwtSecret() {
  const configured = (process.env.JWT_SECRET || process.env.AUTH_SECRET || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
  }
  return EPHEMERAL_RUNTIME_SECRET;
}

export function getAdminTokenSecret() {
  const configured = (process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_PASSCODE || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: ADMIN_TOKEN_SECRET / ADMIN_PASSCODE environment variable must be set in production.');
  }
  return EPHEMERAL_RUNTIME_SECRET;
}

export function getAdminPasscode() {
  const configured = (process.env.ADMIN_PASSCODE || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    return '';
  }
  return (process.env.DEV_ADMIN_PASSCODE || 'DRIVO-DEV-ADMIN').trim();
}

export function isDemoAuthAllowed() {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  const hasLiveSms =
    Boolean((process.env.SMS_API_KEY || '').trim()) &&
    (process.env.SMS_GATEWAY_PROVIDER || 'mock').toLowerCase() !== 'mock';
  return !hasLiveSms || process.env.ALLOW_DEMO_OTP === 'true';
}

export function assertProductionSecurityReady(env = process.env) {
  if (env.NODE_ENV !== 'production') return { ok: true, warnings: [] };

  const failures = [];
  const jwt = (env.JWT_SECRET || env.AUTH_SECRET || '').trim();
  if (jwt.length < 16 || WEAK_SECRET_LITERALS.has(jwt.toLowerCase())) {
    failures.push('JWT_SECRET (>= 16 random chars, non-default)');
  }

  const adminPass = (env.ADMIN_PASSCODE || '').trim();
  if (adminPass.length < 10 || WEAK_SECRET_LITERALS.has(adminPass.toLowerCase())) {
    failures.push('ADMIN_PASSCODE (>= 10 strong chars)');
  }

  const adminSecret = (env.ADMIN_TOKEN_SECRET || '').trim();
  if (adminSecret.length < 16 || WEAK_SECRET_LITERALS.has(adminSecret.toLowerCase())) {
    failures.push('ADMIN_TOKEN_SECRET (>= 16 random chars)');
  }

  const encKey = (env.DATA_ENCRYPTION_KEY || '').trim();
  if (encKey.length < 16) {
    failures.push('DATA_ENCRYPTION_KEY (>= 16 chars for AES-256-GCM KYC encryption)');
  }

  if (env.ALLOW_DEMO_OTP === 'true') {
    failures.push('ALLOW_DEMO_OTP must not be enabled in production');
  }

  const smsProvider = (env.SMS_GATEWAY_PROVIDER || 'mock').toLowerCase();
  if (smsProvider === 'mock' || !(env.SMS_API_KEY || '').trim()) {
    failures.push('SMS_GATEWAY_PROVIDER (non-mock) and SMS_API_KEY must be configured for live OTP verification');
  }

  if (failures.length > 0) {
    throw new Error(`Production startup aborted due to missing/insecure security configuration:\n - ${failures.join('\n - ')}`);
  }

  return { ok: true };
}

/* ---------- Signed Token Engine ---------- */
const ISSUER = 'fg-drivo-api';
const AUDIENCE = 'fg-drivo-clients';

export function issueToken({
  role = 'passenger',
  sub = '',
  phone = '',
  operatorName = '',
  ttlMs = 24 * 60 * 60 * 1000,
}) {
  const now = Date.now();
  const payloadObj = {
    typ: 'access',
    role,
    sub: String(sub || ''),
    phone: normalizePhone10(phone) || String(phone || ''),
    operatorName: operatorName || undefined,
    jti: crypto.randomUUID(),
    iss: ISSUER,
    aud: AUDIENCE,
    iat: now,
    exp: now + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const secret = role === 'admin' ? getAdminTokenSecret() : getJwtSecret();
  const sig = crypto.createHmac('sha256', secret).update(`v1.${payloadB64}`).digest('base64url');
  return `fgv1.${payloadB64}.${sig}`;
}

export function verifyToken(token, { expectedRoles = null, isRevoked = null } = {}) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'fgv1') return null;
  const [, payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  let claims;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }

  if (!claims || typeof claims !== 'object') return null;
  if (claims.iss !== ISSUER || claims.aud !== AUDIENCE || claims.typ !== 'access') return null;
  if (!claims.exp || Date.now() > Number(claims.exp)) return null;
  if (expectedRoles && !expectedRoles.includes(claims.role)) return null;

  let secret;
  try {
    secret = claims.role === 'admin' ? getAdminTokenSecret() : getJwtSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto.createHmac('sha256', secret).update(`v1.${payloadB64}`).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;

  if (typeof isRevoked === 'function' && claims.jti && isRevoked(claims.jti)) {
    return null;
  }

  return claims;
}

/* ---------- AES-256-GCM Authenticated Encryption for PII ---------- */
function deriveKey32(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey).trim(), 'utf8').digest();
}

function getEncryptionKey32() {
  const raw = (process.env.DATA_ENCRYPTION_KEY || '').trim();
  if (raw) {
    return deriveKey32(raw);
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: DATA_ENCRYPTION_KEY environment variable must be set in production.');
  }
  return EPHEMERAL_ENC_KEY;
}

function getDecryptionKeys32() {
  const keys = [getEncryptionKey32()];
  const prevRaw = [
    process.env.DATA_ENCRYPTION_PREVIOUS_KEYS || '',
    process.env.DATA_ENCRYPTION_PREVIOUS_KEY || '',
  ]
    .filter(Boolean)
    .join(',');
  prevRaw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .forEach((k) => keys.push(deriveKey32(k)));
  return keys;
}

export function isEncryptedValue(val) {
  return typeof val === 'string' && val.startsWith('enc:v1:');
}

export function encryptSensitive(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return plaintext;
  const str = String(plaintext);
  if (isEncryptedValue(str)) return str;
  const key = getEncryptionKey32();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptWithKey(parts, key) {
  const [, , ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptSensitive(ciphertext) {
  if (!isEncryptedValue(ciphertext)) return ciphertext || '';
  const parts = ciphertext.split(':');
  if (parts.length !== 5) return '';
  for (const key of getDecryptionKeys32()) {
    try {
      return decryptWithKey(parts, key);
    } catch {
      // Try next key in rotation chain
    }
  }
  return '';
}

export function reencryptSensitive(ciphertext) {
  if (!ciphertext) return { value: ciphertext, rotated: false };
  if (!isEncryptedValue(ciphertext)) {
    return { value: encryptSensitive(ciphertext), rotated: true };
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 5) return { value: ciphertext, rotated: false };
  const primary = getEncryptionKey32();
  try {
    decryptWithKey(parts, primary);
    return { value: ciphertext, rotated: false };
  } catch {
    const plain = decryptSensitive(ciphertext);
    if (!plain) return { value: ciphertext, rotated: false };
    return { value: encryptSensitive(plain), rotated: true };
  }
}

/* ---------- PII Masking Helpers ---------- */
export function maskAadhaar(val) {
  const plain = decryptSensitive(val);
  const digits = String(plain || '').replace(/\D/g, '');
  if (digits.length < 4) return digits ? 'XXXX' : '';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(val) {
  const plain = String(decryptSensitive(val) || '').trim();
  if (plain.length < 4) return plain ? 'XXXXX' : '';
  return `${plain.slice(0, 2)}XXXXX${plain.slice(-3)}`;
}

export function maskDl(val) {
  const plain = String(decryptSensitive(val) || '').trim();
  if (plain.length < 4) return plain ? 'XXXX' : '';
  return `${plain.slice(0, 4)}••••${plain.slice(-4)}`;
}

export function maskBankAccount(val) {
  const plain = String(decryptSensitive(val) || '').replace(/\s+/g, '');
  if (plain.length < 4) return plain ? 'XXXX' : '';
  return `••••${plain.slice(-4)}`;
}

export function maskUpi(val) {
  const plain = String(decryptSensitive(val) || '').trim();
  const at = plain.indexOf('@');
  if (at <= 1) return plain;
  return `${plain.slice(0, 2)}***${plain.slice(at)}`;
}

export function maskPhone(val) {
  const digits = normalizePhone10(val);
  if (digits.length < 4) return val || '';
  return `+91 ${digits.slice(0, 2)}••••${digits.slice(-4)}`;
}

/* ---------- Strict Image Data-URI & Magic Byte Validation ---------- */
const ALLOWED_IMAGE_DATA_URI_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

export function validateImageDataUri(value, maxBytes = 750 * 1024) {
  if (value === '' || value === null || value === undefined) return { valid: true, value: '' };
  if (typeof value !== 'string') return { valid: false, error: 'Image must be a base64 data URI string.' };

  const trimmed = value.trim();
  if (/svg|html|javascript:/i.test(trimmed.slice(0, 80))) {
    return { valid: false, error: 'Disallowed SVG/HTML/script image format rejected.' };
  }
  const match = ALLOWED_IMAGE_DATA_URI_RE.exec(trimmed);
  if (!match) {
    return { valid: false, error: 'Only JPEG, PNG, or WebP base64 images are accepted.' };
  }

  const declaredType = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');
  let buf;
  try {
    buf = Buffer.from(base64Body, 'base64');
  } catch {
    return { valid: false, error: 'Malformed base64 image payload.' };
  }

  if (!buf || buf.length < 8) {
    return { valid: false, error: 'Image payload is empty or corrupted.' };
  }
  if (buf.length > maxBytes) {
    return { valid: false, error: `Image exceeds ${Math.round(maxBytes / 1024)} KB limit.` };
  }

  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp = buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';

  if (declaredType === 'jpeg' && !isJpeg) return { valid: false, error: 'Decoded bytes do not match JPEG header.' };
  if (declaredType === 'png' && !isPng) return { valid: false, error: 'Decoded bytes do not match PNG header.' };
  if (declaredType === 'webp' && !isWebp) return { valid: false, error: 'Decoded bytes do not match WebP header.' };

  return { valid: true, value: `data:image/${declaredType};base64,${base64Body}` };
}

/* ---------- Social / Firebase ID Token Verification ---------- */
let cachedGoogleCerts = { certs: null, expiresAt: 0 };

async function fetchGoogleCerts(url) {
  if (cachedGoogleCerts.certs && cachedGoogleCerts.url === url && Date.now() < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Failed to fetch public certificates (HTTP ${res.status})`);
  const certs = await res.json();
  cachedGoogleCerts = { url, certs, expiresAt: Date.now() + 60 * 60 * 1000 };
  return certs;
}

export async function verifySocialIdToken({ idToken, provider = 'google' }) {
  if (!idToken || typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    return { valid: false, error: 'A valid signed Firebase or OAuth idToken is required.' };
  }

  const [headerB64, payloadB64, sigB64] = idToken.split('.');
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, error: 'Malformed identity token encoding.' };
  }

  if (!payload || !payload.exp || Date.now() / 1000 > Number(payload.exp)) {
    return { valid: false, error: 'Identity token has expired.' };
  }

  const firebaseProjectId = (process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim();
  const isFirebaseIss =
    firebaseProjectId &&
    payload.iss === `https://securetoken.google.com/${firebaseProjectId}` &&
    payload.aud === firebaseProjectId;

  const certUrl = isFirebaseIss
    ? 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    : 'https://www.googleapis.com/oauth2/v1/certs';

  try {
    const certs = await fetchGoogleCerts(certUrl);
    const certPem = certs[header.kid];
    if (!certPem) {
      return { valid: false, error: 'Identity token key ID (kid) is unrecognized.' };
    }
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    const sigOk = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!sigOk) {
      return { valid: false, error: 'Identity token cryptographic signature is invalid.' };
    }
  } catch (err) {
    return { valid: false, error: `Identity verification failed: ${err.message}` };
  }

  if (!isFirebaseIss) {
    const allowedClientIds = [process.env.GOOGLE_CLIENT_ID, process.env.VITE_GOOGLE_CLIENT_ID].filter(Boolean);
    if (allowedClientIds.length > 0 && !allowedClientIds.includes(payload.aud)) {
      return { valid: false, error: 'Identity token audience does not match application.' };
    }
  }

  const email = (payload.email || '').trim().toLowerCase();
  if (!email || payload.email_verified === false) {
    return { valid: false, error: 'Verified email claim missing in identity token.' };
  }

  return {
    valid: true,
    email,
    name: payload.name || '',
    avatar: payload.picture || '',
    sub: payload.sub || payload.user_id || '',
    provider,
  };
}
