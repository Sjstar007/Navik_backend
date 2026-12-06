import crypto from 'node:crypto';
import type { UserRole } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

export interface AdminSessionPayload {
  sub: string;
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface AuthenticatedAdminRequest extends Request {
  adminUser?: AdminSessionPayload;
}

/**
 * Generates a salted scrypt hash suitable for ADMIN_PASSWORD_HASH.
 */
export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt:<salt>:<hex>` hash.
 */
export function verifyAdminPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (derivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

function getSigningSecret(): string {
  if (env.ADMIN_JWT_SECRET) {
    return env.ADMIN_JWT_SECRET;
  }
  if (env.NODE_ENV === 'test') {
    return 'navik-test-only-admin-jwt-secret-key';
  }
  throw new AppError(
    503,
    'ADMIN_NOT_CONFIGURED',
    'Admin signing secret is not configured in environment.',
  );
}

/**
 * Signs a compact HMAC-SHA256 bearer token for admin authentication.
 */
export function signAdminToken(
  user: { sub: string; email: string; role: UserRole },
  ttlSeconds = 60 * 60 * 12,
): string {
  const secret = getSigningSecret();
  const now = Math.floor(Date.now() / 1000);
  const payload: AdminSessionPayload = {
    sub: user.sub,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 admin token and returns its decoded payload if valid and unexpired.
 */
export function verifyAdminToken(token: string): AdminSessionPayload | null {
  try {
    const secret = getSigningSecret();
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    if (!headerB64 || !payloadB64 || !sigB64) return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const receivedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== receivedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, receivedSig)) return null;

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as AdminSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.email || !payload.exp || payload.exp <= now) {
      return null;
    }
    if (!['ADMIN', 'SUPER_ADMIN', 'EDITOR', 'REVIEWER'].includes(payload.role)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function requireAdminAuth(
  req: AuthenticatedAdminRequest,
  _res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHORIZED', 'Admin authentication required'));
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyAdminToken(token);
  if (!payload) {
    next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired admin session'));
    return;
  }
  req.adminUser = payload;
  next();
}

export const adminLoginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many login attempts. Please wait 15 minutes before retrying.',
    },
  },
});
