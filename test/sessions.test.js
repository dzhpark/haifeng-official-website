const assert = require('node:assert/strict');
const test = require('node:test');

const {
  COOKIE_NAME,
  sessionCookie,
  signSession,
  verifySession,
} = require('../src/sessions');

const SECRET = 'test-session-secret-at-least-32-characters';

test('signSession and verifySession return a valid payload with userId', () => {
  const token = signSession('usr_123', SECRET);
  const payload = verifySession(token, SECRET);

  assert.equal(payload.userId, 'usr_123');
  assert.equal(typeof payload.createdAt, 'string');
});

test('verifySession returns null for tampered signatures', () => {
  const token = signSession('usr_123', SECRET);
  const [payload] = token.split('.');

  assert.equal(verifySession(`${payload}.tampered`, SECRET), null);
});

test('verifySession returns null for malformed tokens', () => {
  assert.equal(verifySession('not-a-session-token', SECRET), null);
  assert.equal(verifySession('', SECRET), null);
});

test('verifySession handles signature length mismatch without throwing', () => {
  const token = signSession('usr_123', SECRET);
  const [payload] = token.split('.');

  assert.doesNotThrow(() => verifySession(`${payload}.a`, SECRET));
  assert.equal(verifySession(`${payload}.a`, SECRET), null);
});

test('sessionCookie includes secure HTTP attributes', () => {
  const cookie = sessionCookie('payload.signature');

  assert.match(cookie, new RegExp(`^${COOKIE_NAME}=payload\\.signature`));
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
});

test('sessionCookie includes optional Max-Age', () => {
  assert.match(sessionCookie('payload.signature', { maxAge: 3600 }), /Max-Age=3600/);
});
