const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');

const { hashPassword, verifyPassword } = require('../src/security');
const { initializeSchema } = require('../src/schema');
const { verifyUserPassword } = require('../src/services/users');
const { createTestContext } = require('./helpers/test-app');

function columnNames(db, tableName) {
  return db.prepare(`PRAGMA table_info(${tableName})`).all().map((column) => column.name);
}

function foreignKeys(db, tableName) {
  return db.prepare(`PRAGMA foreign_key_list(${tableName})`).all();
}

function hasUserSetNullForeignKey(db, tableName, columnName) {
  return foreignKeys(db, tableName).some((foreignKey) => (
    foreignKey.table === 'users'
    && foreignKey.from === columnName
    && foreignKey.to === 'id'
    && foreignKey.on_delete === 'SET NULL'
  ));
}

test('creates super admin from config when no super admin exists', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);

    const user = ctx.db.prepare('SELECT * FROM users WHERE phone = ?').get('13800000000');

    assert.ok(user);
    assert.equal(user.phone, '13800000000');
    assert.equal(user.nickname, 'SuperAdmin');
    assert.equal(user.role, 'super_admin');
    assert.equal(user.status, 'active');
    assert.equal(verifyUserPassword(user, 'initial-password'), true);
    assert.notEqual(user.password_hash, 'initial-password');
  } finally {
    ctx.cleanup();
  }
});

test('rejects malformed password hashes', () => {
  const password = 'initial-password';
  const [, validSalt, validHash] = hashPassword(password).split('$');
  const shortSalt = 'abcd';
  const nonHexSalt = 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';
  const shortSaltHash = crypto.scryptSync(password, shortSalt, 64).toString('hex');
  const nonHexSaltHash = crypto.scryptSync(password, nonHexSalt, 64).toString('hex');

  assert.equal(verifyPassword(password, `scrypt$${validSalt}$${validHash.slice(0, 2)}`), false);
  assert.equal(verifyPassword(password, `scrypt$${validSalt}$${validHash.slice(0, 3)}`), false);
  assert.equal(verifyPassword(password, `scrypt$${validSalt}$${validHash.slice(0, 2)}zz`), false);
  assert.equal(verifyPassword(password, `scrypt$${shortSalt}$${shortSaltHash}`), false);
  assert.equal(verifyPassword(password, `scrypt$${nonHexSalt}$${nonHexSaltHash}`), false);
});

test('creates tables with the approved schema columns', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);

    assert.deepEqual(columnNames(ctx.db, 'users'), [
      'id',
      'phone',
      'nickname',
      'password_hash',
      'role',
      'status',
      'created_at',
      'updated_at',
    ]);
    assert.deepEqual(columnNames(ctx.db, 'site_content'), [
      'id',
      'content_json',
      'updated_by',
      'created_at',
      'updated_at',
    ]);
    assert.deepEqual(columnNames(ctx.db, 'assets'), [
      'id',
      'original_name',
      'stored_name',
      'url',
      'mime_type',
      'size',
      'uploaded_by',
      'created_at',
    ]);
    assert.deepEqual(columnNames(ctx.db, 'feedback_tickets'), [
      'id',
      'type',
      'contact',
      'description',
      'ip',
      'status',
      'handled_by',
      'handled_at',
      'created_at',
    ]);
    assert.deepEqual(columnNames(ctx.db, 'chat_logs'), [
      'id',
      'ip',
      'question',
      'answer',
      'dify_conversation_id',
      'status',
      'error_message',
      'created_at',
    ]);
    assert.deepEqual(columnNames(ctx.db, 'audit_logs'), [
      'id',
      'actor_user_id',
      'action',
      'target_type',
      'target_id',
      'metadata_json',
      'created_at',
    ]);
  } finally {
    ctx.cleanup();
  }
});

test('creates user reference foreign keys with set null deletes', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);

    assert.equal(hasUserSetNullForeignKey(ctx.db, 'site_content', 'updated_by'), true);
    assert.equal(hasUserSetNullForeignKey(ctx.db, 'assets', 'uploaded_by'), true);
    assert.equal(hasUserSetNullForeignKey(ctx.db, 'feedback_tickets', 'handled_by'), true);
    assert.equal(hasUserSetNullForeignKey(ctx.db, 'audit_logs', 'actor_user_id'), true);
  } finally {
    ctx.cleanup();
  }
});

test('does not overwrite existing super admin when initialized again', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);
    const existing = ctx.db.prepare('SELECT * FROM users WHERE role = ?').get('super_admin');

    initializeSchema(ctx.db, {
      ...ctx.config,
      superAdmin: {
        phone: '13900000000',
        nickname: 'Changed Admin',
        password: 'changed-password',
      },
    });

    const users = ctx.db.prepare('SELECT * FROM users WHERE role = ? ORDER BY created_at').all('super_admin');

    assert.equal(users.length, 1);
    assert.equal(users[0].id, existing.id);
    assert.equal(users[0].phone, '13800000000');
    assert.equal(users[0].nickname, 'SuperAdmin');
    assert.equal(verifyUserPassword(users[0], 'initial-password'), true);
    assert.equal(verifyUserPassword(users[0], 'changed-password'), false);
  } finally {
    ctx.cleanup();
  }
});
