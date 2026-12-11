import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSigningSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

interface SessionPayload {
  userId: number;
  uid: string;
  exp: number;
}

export function signSessionToken(userId: number, uid: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload: SessionPayload = {
    userId,
    uid,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `kith.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('kith.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  currentUser?: DbUser;
}

function slugifyUsername(base: string): string {
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  return cleaned || 'member';
}

export async function generateUniqueUsername(seed: string): Promise<string> {
  const base = slugifyUsername(seed);
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.username, base));
  if (existing.length === 0) return base;
  for (let i = 0; i < 6; i++) {
    const candidate = `${base}${crypto.randomInt(100, 9999)}`;
    const check = await db.select({ id: users.id }).from(users).where(eq(users.username, candidate));
    if (check.length === 0) return candidate;
  }
  return `${base}_${crypto.randomBytes(3).toString('hex')}`;
}

export async function upsertFirebaseUser(params: {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  emailVerified?: boolean;
}): Promise<DbUser> {
  const existingByUid = await db.select().from(users).where(eq(users.uid, params.uid));
  if (existingByUid.length > 0) {
    const current = existingByUid[0];
    const [updated] = await db
      .update(users)
      .set({
        email: params.email || current.email,
        emailVerified: params.emailVerified ?? current.emailVerified,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();
    return updated;
  }

  const existingByEmail = params.email
    ? await db.select().from(users).where(eq(users.email, params.email.toLowerCase()))
    : [];

  if (existingByEmail.length > 0) {
    const current = existingByEmail[0];
    const [updated] = await db
      .update(users)
      .set({
        uid: params.uid,
        emailVerified: params.emailVerified ?? current.emailVerified,
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();
    return updated;
  }

  const allExisting = await db.select({ id: users.id }).from(users).limit(1);
  const isInitialAdmin =
    allExisting.length === 0 || params.email.toLowerCase() === 'jackasteargas@gmail.com';

  const nameParts = (params.name || params.email.split('@')[0] || 'Kith Member').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Kith';
  const lastName = nameParts.slice(1).join(' ') || '';
  const username = await generateUniqueUsername(params.email.split('@')[0] || firstName);

  const [created] = await db
    .insert(users)
    .values({
      uid: params.uid,
      username,
      email: params.email.toLowerCase(),
      firstName,
      lastName,
      avatarUrl: params.picture || '',
      emailVerified: Boolean(params.emailVerified),
      role: isInitialAdmin ? 'admin' : 'user',
      status: 'active',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: params.email.toLowerCase(),
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      },
    })
    .returning();

  return created;
}

export async function verifyTokenAndLoadUser(token: string): Promise<DbUser | null> {
  if (!token) return null;

  const localPayload = verifySessionToken(token);
  if (localPayload) {
    const rows = await db.select().from(users).where(eq(users.id, localPayload.userId));
    if (rows.length === 0) return null;
    return rows[0];
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid) return null;
    return await upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email || `${decoded.uid}@users.kith.local`,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      emailVerified: Boolean(decoded.email_verified),
    });
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.slice(7).trim();
  const user = await verifyTokenAndLoadUser(token);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Account has been suspended by an administrator' });
  }
  if (user.status === 'deleted') {
    return res.status(403).json({ error: 'Account is no longer active' });
  }
  req.currentUser = user;
  next();
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = await verifyTokenAndLoadUser(token);
    if (user && user.status === 'active') {
      req.currentUser = user;
    }
  }
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.currentUser.role !== 'admin' && req.currentUser.role !== 'moderator') {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  next();
}

// Sliding window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}
