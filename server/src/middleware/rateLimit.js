/**
 * Zero-dependency in-memory sliding-window rate limiter
 * Protects login, registration, password recovery, and face-login routes from abuse
 */
export function createRateLimiter({ windowMs = 60_000, max = 30, message = 'Too many requests. Please try again shortly.' } = {}) {
  const hits = new Map();

  // Periodically prune expired IP buckets so memory never grows unbounded
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, Math.max(windowMs, 30_000));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: message });
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}
