const { createId, hashPassword, verifyPassword } = require('../security');

const PHONE_PATTERN = /^1\d{10}$/;
const ROLES = new Set(['super_admin', 'admin']);
const STATUSES = new Set(['active', 'disabled']);

function normalizeUserInput(input) {
  const phone = String(input.phone || '').trim();
  const nickname = String(input.nickname || '').trim();
  const role = input.role || 'admin';
  const status = input.status || 'active';

  if (!PHONE_PATTERN.test(phone)) {
    throw new Error('phone must match /^1\\d{10}$/');
  }

  if (!nickname || nickname.length > 40) {
    throw new Error('nickname must be non-empty and at most 40 characters');
  }

  if (!ROLES.has(role)) {
    throw new Error('role must be super_admin or admin');
  }

  if (!STATUSES.has(status)) {
    throw new Error('status must be active or disabled');
  }

  return {
    phone,
    nickname,
    role,
    status,
    passwordHash: hashPassword(normalizePassword(input.password)),
  };
}

function normalizePassword(password) {
  if (typeof password !== 'string' || !password.trim()) {
    throw new Error('invalid_password');
  }

  return password;
}

function createUser(db, input) {
  const user = normalizeUserInput(input);
  const now = new Date().toISOString();
  const id = input.id || createId('usr');

  db.prepare(`
    INSERT INTO users (
      id,
      phone,
      nickname,
      password_hash,
      role,
      status,
      created_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, user.phone, user.nickname, user.passwordHash, user.role, user.status, now, now);

  return findUserById(db, id);
}

function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function findUserByPhone(db, phone) {
  return db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
}

function verifyUserPassword(user, password) {
  if (!user || !user.password_hash) {
    return false;
  }

  return verifyPassword(password, user.password_hash);
}

function listUsersForAdmin(db) {
  return db.prepare(`
    SELECT
      id,
      phone,
      nickname,
      role,
      status,
      created_at,
      updated_at
    FROM users
    ORDER BY created_at DESC
  `).all();
}

function updateUserStatus(db, id, status) {
  if (!STATUSES.has(status)) {
    throw new Error('invalid_status');
  }

  const existing = findUserById(db, id);

  if (!existing) {
    throw new Error('user_not_found');
  }

  db.prepare(`
    UPDATE users
    SET status = ?,
        updated_at = ?
    WHERE id = ?
  `).run(status, new Date().toISOString(), id);

  return findUserById(db, id);
}

function resetUserPassword(db, id, password) {
  const existing = findUserById(db, id);

  if (!existing) {
    throw new Error('user_not_found');
  }

  db.prepare(`
    UPDATE users
    SET password_hash = ?,
        updated_at = ?
    WHERE id = ?
  `).run(hashPassword(normalizePassword(password)), new Date().toISOString(), id);

  return findUserById(db, id);
}

function updateOwnPassword(db, id, oldPassword, password) {
  const existing = findUserById(db, id);

  if (!existing) {
    throw new Error('user_not_found');
  }

  if (!verifyUserPassword(existing, oldPassword)) {
    throw new Error('invalid_old_password');
  }

  return resetUserPassword(db, id, password);
}

function deleteUser(db, id, actorId) {
  const existing = findUserById(db, id);

  if (!existing) {
    throw new Error('user_not_found');
  }

  if (existing.id === actorId || existing.role === 'super_admin') {
    throw new Error('cannot_delete_user');
  }

  const result = db.prepare('DELETE FROM users WHERE id = ? AND role = ?').run(id, 'admin');
  return result.changes;
}

module.exports = {
  createUser,
  deleteUser,
  findUserById,
  findUserByPhone,
  listUsersForAdmin,
  resetUserPassword,
  updateOwnPassword,
  updateUserStatus,
  verifyUserPassword,
};
