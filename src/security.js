const crypto = require('node:crypto');

const SCRYPT_SALT_HEX_LENGTH = 32;
const SCRYPT_HASH_HEX_LENGTH = 128;
const HEX_PATTERN = /^[0-9a-f]+$/i;

function createId(prefix) {
  return `${prefix}_${crypto.randomBytes(16).toString('hex')}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');

  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, hash] = parts;

  if (
    salt.length !== SCRYPT_SALT_HEX_LENGTH
    || hash.length !== SCRYPT_HASH_HEX_LENGTH
    || !HEX_PATTERN.test(salt)
    || !HEX_PATTERN.test(hash)
  ) {
    return false;
  }

  try {
    const expected = Buffer.from(hash, 'hex');
    const actual = crypto.scryptSync(String(password), salt, 64);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

module.exports = {
  createId,
  hashPassword,
  verifyPassword,
};
