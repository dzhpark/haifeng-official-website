const assert = require('node:assert/strict');
const test = require('node:test');

const { initializeSchema } = require('../src/schema');
const { loginWithPassword } = require('../src/services/auth');
const { createUser } = require('../src/services/users');
const { createTestContext } = require('./helpers/test-app');

function withContext(run) {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);
    return run(ctx);
  } finally {
    ctx.cleanup();
  }
}

test('logs in active user with correct password and returns sanitized user with phone', () => {
  withContext(({ db }) => {
    const user = createUser(db, {
      phone: '13900000001',
      nickname: 'Admin One',
      password: 'correct-password',
      role: 'admin',
      status: 'active',
    });

    const result = loginWithPassword(db, '13900000001', 'correct-password');

    assert.deepEqual(result, {
      user: {
        id: user.id,
        phone: '13900000001',
        nickname: 'Admin One',
        role: 'admin',
        status: 'active',
      },
    });
    assert.equal(Object.hasOwn(result.user, 'password_hash'), false);
  });
});

test('rejects wrong password with invalid_credentials', () => {
  withContext(({ db }) => {
    createUser(db, {
      phone: '13900000002',
      nickname: 'Admin Two',
      password: 'correct-password',
      role: 'admin',
      status: 'active',
    });

    assert.throws(
      () => loginWithPassword(db, '13900000002', 'wrong-password'),
      /invalid_credentials/,
    );
  });
});

test('rejects disabled account with account_disabled', () => {
  withContext(({ db }) => {
    createUser(db, {
      phone: '13900000003',
      nickname: 'Disabled Admin',
      password: 'correct-password',
      role: 'admin',
      status: 'disabled',
    });

    assert.throws(
      () => loginWithPassword(db, '13900000003', 'correct-password'),
      /account_disabled/,
    );
  });
});
