import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map<string, number>();

export const SESSION_COOKIE = "reelforge_session";

export function validateAuthPassword(
  password: string | undefined
): asserts password is string {
  if (!password || password.length < 11) {
    throw new Error(
      "AUTH_PASSWORD is required and must be at least 11 characters."
    );
  }
}

export function verifyPassword(candidate: string, expected: string): boolean {
  const candidateHash = createHash("sha256").update(candidate).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(candidateHash, expectedHash);
}

export function createSession(): string {
  const now = Date.now();
  for (const [id, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(id);
  }

  const id = randomBytes(32).toString("base64url");
  sessions.set(id, now + SESSION_TTL_MS);
  return id;
}

export function revokeSession(id: string | undefined): void {
  if (id) sessions.delete(id);
}

function getSessionId(req: Request): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;

  const cookie = cookieHeader
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${SESSION_COOKIE}=`));

  return cookie?.slice(SESSION_COOKIE.length + 1);
}

export function hasValidSession(req: Request): boolean {
  const sessionId = getSessionId(req);
  const expiresAt = sessionId ? sessions.get(sessionId) : undefined;
  if (!expiresAt || expiresAt <= Date.now()) {
    if (sessionId) sessions.delete(sessionId);
    return false;
  }
  return true;
}

export function requireSession(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!hasValidSession(req)) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  next();
}

export function requireSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const origin = req.get("origin");
  if (!origin) {
    next();
    return;
  }

  try {
    if (new URL(origin).host.toLowerCase() === req.get("host")?.toLowerCase()) {
      next();
      return;
    }
  } catch {
    // Invalid Origin values are rejected below.
  }

  res.status(403).json({ error: "Cross-origin requests are not allowed." });
}

export function setSessionCookie(
  req: Request,
  res: Response,
  sessionId: string
): void {
  const secure = process.env.NODE_ENV === "production" || req.secure;
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_MS / 1000}${secure ? "; Secure" : ""}`
  );
}

export function clearSessionCookie(
  req: Request,
  res: Response
): void {
  const secure = process.env.NODE_ENV === "production" || req.secure;
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`
  );
}

export function getRequestSessionId(req: Request): string | undefined {
  return getSessionId(req);
}
