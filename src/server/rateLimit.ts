import type { NextFunction, Request, Response } from "express";

type RateLimitOptions = {
  maxRequests: number;
  windowMs: number;
  eventName: string;
};

type Bucket = {
  count: number;
  resetAt: number;
};

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.socket.remoteAddress || "unknown";
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > options.maxRequests) {
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "rate_limit_exceeded",
          scope: options.eventName,
          remoteAddress: key,
        })
      );
      res.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)))
      );
      res.status(429).json({ error: "Too many requests. Please retry later." });
      return;
    }

    if (buckets.size > 10_000) {
      for (const [bucketKey, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(bucketKey);
      }
    }

    next();
  };
}
