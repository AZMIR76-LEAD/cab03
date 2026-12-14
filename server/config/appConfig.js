// FG DRIVO Enterprise Server Configuration

export function getAllowedCorsOrigins() {
  const configured = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const defaults = [
    'https://fg-drivo-api-production.up.railway.app',
    'capacitor://localhost',
    'ionic://localhost',
    'http://localhost',
    'https://localhost',
    'http://localhost:3000',
    'http://localhost:5000',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:5000',
  ];
  return Array.from(new Set([...defaults, ...configured]));
}

export const appConfig = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),
  host: process.env.HOST || '0.0.0.0',
  cors: {
    origin(origin, callback) {
      // Allow native mobile / non-browser clients (no Origin header) or explicitly allowlisted origins
      if (!origin) return callback(null, true);
      const allowed = getAllowedCorsOrigins();
      if (allowed.includes(origin) || (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Correlation-Id'],
  },
  simulation: {
    enabled: process.env.NODE_ENV !== 'production',
    stepIntervalMs: 4000,
    jitterRate: 0.25,
  },
  auth: {
    otpExpiryMinutes: 5,
    tokenPrefix: 'fgv1.',
  },
};
