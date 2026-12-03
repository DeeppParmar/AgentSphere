import crypto from 'node:crypto';

function fallbackSecret(seed: string): string {
  return crypto.createHash('sha256').update(`agentsphere-dev-${seed}`).digest('hex');
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isVercel: Boolean(process.env.VERCEL),
  port: Number(process.env.API_PORT ?? process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? '',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET && process.env.JWT_ACCESS_SECRET.length >= 32
      ? process.env.JWT_ACCESS_SECRET
      : fallbackSecret('access'),
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET && process.env.JWT_REFRESH_SECRET.length >= 32
      ? process.env.JWT_REFRESH_SECRET
      : fallbackSecret('refresh'),
  encryptionMasterKey:
    process.env.ENCRYPTION_MASTER_KEY && /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_MASTER_KEY)
      ? process.env.ENCRYPTION_MASTER_KEY
      : fallbackSecret('aes-master-key'),
  webhookSigningSecret:
    process.env.WEBHOOK_SIGNING_SECRET && process.env.WEBHOOK_SIGNING_SECRET.length >= 16
      ? process.env.WEBHOOK_SIGNING_SECRET
      : fallbackSecret('webhook'),
  pyServiceUrl:
    process.env.PY_SERVICE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}/api/py` : 'http://127.0.0.1:8000'),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
};
