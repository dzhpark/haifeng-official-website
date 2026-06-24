const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../src/app');
const { initializeSchema } = require('../src/schema');
const { sessionCookie, signSession } = require('../src/sessions');
const {
  createUser,
  findUserById,
  listUsersForAdmin,
  updateUserStatus,
  verifyUserPassword,
} = require('../src/services/users');
const { createTestContext } = require('./helpers/test-app');

async function withContext(run) {
  const ctx = createTestContext();
  ctx.config.adminPath = '/manage-test';
  ctx.config.sessionSecret = 'test-session-secret-32-characters-long';

  try {
    initializeSchema(ctx.db, ctx.config);
    return await run(ctx);
  } finally {
    ctx.cleanup();
  }
}

async function withServer(ctx, run) {
  const server = http.createServer(createApp(ctx));

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function requestJson(port, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const serializedBody = options.body ? JSON.stringify(options.body) : '';
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method || 'GET',
      agent: false,
      headers: {
        Connection: 'close',
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.body ? { 'Content-Length': Buffer.byteLength(serializedBody) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: body ? JSON.parse(body) : null,
        });
      });
    });

    req.on('error', reject);
    if (options.body) {
      req.end(serializedBody);
    } else {
      req.end();
    }
  });
}

function requestText(port, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method || 'GET',
      agent: false,
      headers: {
        Connection: 'close',
        ...(options.cookie ? { Cookie: options.cookie } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });

    req.on('error', reject);
    req.end();
  });
}

function signedCookieFor(ctx, userId) {
  return sessionCookie(signSession(userId, ctx.config.sessionSecret));
}

test('super admin service functions can create and disable admin users without exposing password hashes in admin list', () => {
  return withContext(({ db }) => {
    const admin = createUser(db, {
      phone: '13900000011',
      nickname: 'Managed Admin',
      password: 'original-password',
      role: 'admin',
      status: 'active',
    });

    const disabled = updateUserStatus(db, admin.id, 'disabled');
    const users = listUsersForAdmin(db);
    const listed = users.find((user) => user.id === admin.id);

    assert.equal(disabled.status, 'disabled');
    assert.equal(listed.status, 'disabled');
    assert.equal(Object.hasOwn(listed, 'password_hash'), false);
    assert.ok(users.every((user) => !Object.hasOwn(user, 'password_hash')));
  });
});

test('ordinary admin does not pass account management guard', () => {
  const { requireSuperAdmin } = require('../src/routes/admin');

  assert.throws(
    () => requireSuperAdmin({ role: 'admin' }),
    /forbidden/,
  );
});

test('ordinary admin cannot get admin users API', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000012',
      nickname: 'Regular Admin',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });

    await withServer(ctx, async (port) => {
      const response = await requestJson(port, '/manage-test/api/users', {
        cookie: signedCookieFor(ctx, admin.id),
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, 'forbidden');
    });
  });
});

test('super admin can get admin users API', async () => {
  await withContext(async (ctx) => {
    const superAdmin = ctx.db
      .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
      .get('super_admin');

    await withServer(ctx, async (port) => {
      const response = await requestJson(port, '/manage-test/api/users', {
        cookie: signedCookieFor(ctx, superAdmin.id),
      });

      assert.equal(response.status, 200);
      assert.ok(Array.isArray(response.body.users));
      assert.ok(response.body.users.some((user) => user.id === superAdmin.id));
      assert.ok(response.body.users.every((user) => !Object.hasOwn(user, 'password_hash')));
    });
  });
});

test('configured admin path serves admin shell', async () => {
  await withContext(async (ctx) => {
    const publicDir = path.join(ctx.config.rootDir, 'public');
    fs.mkdirSync(publicDir, { recursive: true });
    fs.writeFileSync(path.join(publicDir, 'admin.html'), '<main>admin shell</main>', 'utf8');

    await withServer(ctx, async (port) => {
      const response = await requestText(port, '/manage-test');

      assert.equal(response.status, 200);
      assert.equal(response.body, '<main>admin shell</main>');
    });
  });
});

test('super admin can create, disable, and reset admin users through API', async () => {
  await withContext(async (ctx) => {
    const superAdmin = ctx.db
      .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
      .get('super_admin');
    const cookie = signedCookieFor(ctx, superAdmin.id);

    await withServer(ctx, async (port) => {
      const createResponse = await requestJson(port, '/manage-test/api/users', {
        method: 'POST',
        cookie,
        body: {
          phone: '13900000013',
          nickname: 'API Admin',
          password: 'first-password',
        },
      });

      assert.equal(createResponse.status, 201);
      assert.equal(createResponse.body.user.phone, '13900000013');

      const createdId = createResponse.body.user.id;
      const disableResponse = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(createdId)}`, {
        method: 'PATCH',
        cookie,
        body: { status: 'disabled' },
      });

      assert.equal(disableResponse.status, 200);
      assert.equal(disableResponse.body.user.status, 'disabled');

      const resetResponse = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(createdId)}/reset-password`, {
        method: 'POST',
        cookie,
        body: { password: 'second-password' },
      });

      assert.equal(resetResponse.status, 200);
      assert.equal(verifyUserPassword(findUserById(ctx.db, createdId), 'second-password'), true);
      assert.equal(verifyUserPassword(findUserById(ctx.db, createdId), 'first-password'), false);
    });
  });
});

test('admin user creation and password reset reject invalid passwords', async () => {
  await withContext(async (ctx) => {
    const superAdmin = ctx.db
      .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
      .get('super_admin');
    const cookie = signedCookieFor(ctx, superAdmin.id);

    await withServer(ctx, async (port) => {
      const invalidCreate = await requestJson(port, '/manage-test/api/users', {
        method: 'POST',
        cookie,
        body: {
          phone: '13900000014',
          nickname: 'Invalid Admin',
          password: '   ',
        },
      });

      assert.equal(invalidCreate.status, 400);

      const createResponse = await requestJson(port, '/manage-test/api/users', {
        method: 'POST',
        cookie,
        body: {
          phone: '13900000015',
          nickname: 'Valid Admin',
          password: 'valid-password',
        },
      });
      const createdId = createResponse.body.user.id;

      for (const password of [undefined, '', '   ', {}]) {
        const resetResponse = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(createdId)}/reset-password`, {
          method: 'POST',
          cookie,
          body: { password },
        });

        assert.equal(resetResponse.status, 400);
      }
    });
  });
});

test('changing own password requires the old password', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000016',
      nickname: 'Password Admin',
      password: 'old-password',
      role: 'admin',
      status: 'active',
    });
    const cookie = signedCookieFor(ctx, admin.id);

    await withServer(ctx, async (port) => {
      const rejected = await requestJson(port, '/manage-test/api/me/password', {
        method: 'POST',
        cookie,
        body: { oldPassword: 'wrong-password', password: 'new-password' },
      });

      assert.equal(rejected.status, 400);
      assert.equal(rejected.body.error, 'invalid_old_password');
      assert.equal(verifyUserPassword(findUserById(ctx.db, admin.id), 'old-password'), true);

      const accepted = await requestJson(port, '/manage-test/api/me/password', {
        method: 'POST',
        cookie,
        body: { oldPassword: 'old-password', password: 'new-password' },
      });

      assert.equal(accepted.status, 200);
      assert.equal(verifyUserPassword(findUserById(ctx.db, admin.id), 'new-password'), true);
      assert.equal(verifyUserPassword(findUserById(ctx.db, admin.id), 'old-password'), false);
    });
  });
});

test('only super admin can delete ordinary admin accounts', async () => {
  await withContext(async (ctx) => {
    const regularAdmin = createUser(ctx.db, {
      phone: '13900000017',
      nickname: 'Regular Deleter',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const targetAdmin = createUser(ctx.db, {
      phone: '13900000018',
      nickname: 'Delete Target',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const superAdmin = ctx.db
      .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
      .get('super_admin');

    await withServer(ctx, async (port) => {
      const forbidden = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(targetAdmin.id)}`, {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, regularAdmin.id),
      });

      assert.equal(forbidden.status, 403);
      assert.equal(findUserById(ctx.db, targetAdmin.id).id, targetAdmin.id);

      const cannotDeleteSuper = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(superAdmin.id)}`, {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, superAdmin.id),
      });

      assert.equal(cannotDeleteSuper.status, 400);
      assert.equal(cannotDeleteSuper.body.error, 'cannot_delete_user');

      const deleted = await requestJson(port, `/manage-test/api/users/${encodeURIComponent(targetAdmin.id)}`, {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, superAdmin.id),
      });

      assert.equal(deleted.status, 200);
      assert.equal(findUserById(ctx.db, targetAdmin.id), undefined);
    });
  });
});
