import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAge, isAdult, formatSeconds } from '../src/utils/helpers.js';
import { getIceServers, hasTurnRelay } from '../src/config.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';

test('calculateAge & isAdult enforce 18+ strictly', () => {
  assert.equal(isAdult('2015-01-01'), false);
  assert.equal(isAdult('1996-05-14'), true);
  assert.equal(calculateAge('not-a-date'), -1);
  assert.equal(isAdult('1900-01-01'), false);
});

test('formatSeconds formats HH:MM:SS reliably', () => {
  assert.equal(formatSeconds(0), '00:00:00');
  assert.equal(formatSeconds(-5), '00:00:00');
  assert.equal(formatSeconds(65), '00:01:05');
  assert.equal(formatSeconds(3661), '01:01:01');
});

test('getIceServers returns configured STUN servers and optional TURN flag', () => {
  const servers = getIceServers();
  assert.ok(Array.isArray(servers) && servers.length >= 2);
  assert.equal(typeof hasTurnRelay(), 'boolean');
});

test('createRateLimiter blocks requests exceeding threshold and returns 429', () => {
  const limiter = createRateLimiter({ windowMs: 10_000, max: 2, message: 'Rate limited' });
  const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' }, path: '/login' };
  let statusCode = 200;
  let body = null;
  let nextCount = 0;
  const res = {
    setHeader() {},
    status(code) { statusCode = code; return this; },
    json(obj) { body = obj; return this; },
  };
  const next = () => { nextCount++; };

  limiter(req, res, next);
  limiter(req, res, next);
  limiter(req, res, next);

  assert.equal(nextCount, 2);
  assert.equal(statusCode, 429);
  assert.equal(body?.error, 'Rate limited');
});
