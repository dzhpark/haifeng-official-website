const crypto = require('node:crypto');

const COOKIE_NAME = 'hf_site_session';

function toBase64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function signPayload(payload, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
}

function signSession(userId, secret) {
  const payload = toBase64Url(JSON.stringify({
    userId,
    createdAt: new Date().toISOString(),
  }));
  const signature = signPayload(payload, secret);

  return `${payload}.${signature}`;
}

function verifySession(value, secret) {
  try {
    const parts = String(value || '').split('.');

    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return null;
    }

    const [payload, signature] = parts;
    const expected = signPayload(payload, secret);
    const actualBuffer = Buffer.from(signature, 'base64url');
    const expectedBuffer = Buffer.from(expected, 'base64url');

    if (
      actualBuffer.length !== expectedBuffer.length
      || !crypto.timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      return null;
    }

    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function sessionCookie(value, options = {}) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${Number(options.maxAge)}`);
  }

  return parts.join('; ');
}

module.exports = {
  COOKIE_NAME,
  signSession,
  verifySession,
  sessionCookie,
};
