import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function encryptSecret(plaintext: string): string {
  const key = Buffer.from(env.encryptionMasterKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  });
}

export function decryptSecret(payload: string): string {
  const parsed = JSON.parse(payload) as { iv: string; tag: string; ct: string };
  const key = Buffer.from(env.encryptionMasterKey, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  const pt = Buffer.concat([decipher.update(Buffer.from(parsed.ct, 'base64')), decipher.final()]);
  return pt.toString('utf8');
}

export function maskSecret(secret: string): string {
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

export function signWebhookPayload(body: string, timestamp: string): string {
  return crypto.createHmac('sha256', env.webhookSigningSecret).update(`${timestamp}.${body}`).digest('hex');
}

export function verifyWebhookSignature(body: string, timestamp: string, signatureHex: string): boolean {
  const expected = signWebhookPayload(body, timestamp);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signatureHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
