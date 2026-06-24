const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../src/app');
const { initializeSchema } = require('../src/schema');
const { sessionCookie, signSession } = require('../src/sessions');
const { createUser } = require('../src/services/users');
const { createTestContext } = require('./helpers/test-app');

const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

function loadAssetService() {
  try {
    return require('../src/services/assets');
  } catch {
    return {};
  }
}

async function withContext(run, options = {}) {
  const ctx = createTestContext();
  ctx.config.adminPath = '/manage-test';
  ctx.config.sessionSecret = 'test-session-secret-32-characters-long';
  ctx.config.maxUploadBytes = options.maxUploadBytes || 1024 * 1024;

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
    const body = options.body ? JSON.stringify(options.body) : null;
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method || 'GET',
      agent: false,
      headers: {
        Connection: 'close',
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(body ? {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: raw ? JSON.parse(raw) : null,
        });
      });
    });

    req.on('error', reject);
    req.end(body || undefined);
  });
}

function requestRaw(port, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const body = options.body || Buffer.alloc(0);
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method || 'POST',
      agent: false,
      headers: {
        Connection: 'close',
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        'Content-Type': options.contentType || 'application/octet-stream',
        'Content-Length': body.length,
        ...(options.filename ? { 'X-File-Name': encodeURIComponent(options.filename) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: raw ? JSON.parse(raw) : null,
        });
      });
    });

    req.on('error', reject);
    req.end(body);
  });
}

function signedCookieFor(ctx, userId) {
  return sessionCookie(signSession(userId, ctx.config.sessionSecret));
}

test('saveBase64Asset saves allowed image upload from data URL', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');

    const asset = saveBase64Asset(ctx.db, ctx.config, {
      filename: '../avatar.png',
      mimeType: 'image/png',
      data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
    }, user.id);

    assert.match(asset.url, /^\/uploads\//);
    assert.equal(asset.mime_type, 'image/png');
    assert.equal(asset.original_name, 'avatar.png');
    assert.ok(fs.existsSync(path.join(ctx.config.uploadDir, asset.stored_name)));
  });
});

test('saveBase64Asset rejects unsupported upload type', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');

    assert.throws(
      () => saveBase64Asset(ctx.db, ctx.config, {
        filename: 'payload.txt',
        mimeType: 'text/plain',
        data: Buffer.from('hello').toString('base64'),
      }, user.id),
      /unsupported_file_type/,
    );
  });
});

test('saveBase64Asset rejects malformed base64 payloads', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');

    for (const data of ['Zm9v!!', 'data:image/png;base64,Zm9v!!']) {
      assert.throws(
        () => saveBase64Asset(ctx.db, ctx.config, {
          filename: 'bad.png',
          mimeType: 'image/png',
          data,
        }, user.id),
        /invalid_base64/,
      );
    }
  });
});

test('saveBase64Asset rejects empty data and uploads over max size', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');

    assert.throws(
      () => saveBase64Asset(ctx.db, ctx.config, {
        filename: 'empty.png',
        mimeType: 'image/png',
        data: '',
      }, user.id),
      /file_too_large/,
    );
  });

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');

    assert.throws(
      () => saveBase64Asset(ctx.db, ctx.config, {
        filename: 'large.png',
        mimeType: 'image/png',
        data: Buffer.alloc(ctx.config.maxUploadBytes + 1).toString('base64'),
      }, user.id),
      /file_too_large/,
    );
  });
});

test('authenticated admin can upload an asset through API and creates audit log', async () => {
  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const cookie = signedCookieFor(ctx, user.id);

    await withServer(ctx, async (port) => {
      const response = await requestJson(port, '/manage-test/api/upload', {
        method: 'POST',
        cookie,
        body: {
          filename: 'pixel.png',
          mimeType: 'image/png',
          data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
        },
      });

      assert.equal(response.status, 201);
      assert.match(response.body.url, /^\/uploads\//);
      assert.equal(response.body.asset.mime_type, 'image/png');

      const audit = ctx.db.prepare('SELECT * FROM audit_logs WHERE action = ?').get('asset.upload');
      assert.equal(audit.actor_user_id, user.id);
      assert.equal(audit.target_type, 'assets');
      assert.equal(audit.target_id, response.body.asset.id);
    });
  });
});

test('authenticated admin can upload a raw video without base64 JSON', async () => {
  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const cookie = signedCookieFor(ctx, user.id);
    const video = Buffer.concat([Buffer.from('video-data-'), Buffer.alloc(1024, 1)]);

    await withServer(ctx, async (port) => {
      const response = await requestRaw(port, '/manage-test/api/upload/raw', {
        cookie,
        filename: 'lesson.mp4',
        contentType: 'video/mp4',
        body: video,
      });

      assert.equal(response.status, 201, JSON.stringify(response.body));
      assert.equal(response.body.asset.mime_type, 'video/mp4');
      assert.equal(response.body.asset.original_name, 'lesson.mp4');
      assert.equal(response.body.asset.size, video.length);
      assert.match(response.body.url, /^\/uploads\//);
      assert.ok(fs.existsSync(path.join(ctx.config.uploadDir, response.body.asset.stored_name)));
    });
  });
});

test('raw upload reports file_too_large without creating an asset', async () => {
  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const cookie = signedCookieFor(ctx, user.id);

    await withServer(ctx, async (port) => {
      const response = await requestRaw(port, '/manage-test/api/upload/raw', {
        cookie,
        filename: 'too-large.mp4',
        contentType: 'video/mp4',
        body: Buffer.alloc(ctx.config.maxUploadBytes + 1),
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'file_too_large');
      assert.deepEqual(fs.readdirSync(ctx.config.uploadDir), []);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM assets').get().count, 0);
    });
  }, { maxUploadBytes: 128 });
});

test('ordinary admin can rename uploaded assets with Chinese names and delete them', async () => {
  const { saveBase64Asset } = loadAssetService();

  await withContext(async (ctx) => {
    const superAdmin = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const admin = createUser(ctx.db, {
      phone: '13900000001',
      nickname: '素材管理员',
      password: 'strong-password',
      role: 'admin',
      status: 'active',
    });
    const cookie = signedCookieFor(ctx, admin.id);
    const asset = saveBase64Asset(ctx.db, ctx.config, {
      filename: 'old.png',
      mimeType: 'image/png',
      data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
    }, superAdmin.id);
    const filePath = path.join(ctx.config.uploadDir, asset.stored_name);

    await withServer(ctx, async (port) => {
      const renamed = await requestJson(port, `/manage-test/api/assets/${encodeURIComponent(asset.id)}`, {
        method: 'PATCH',
        cookie,
        body: { originalName: '../课程 宣传 图.png' },
      });

      assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
      assert.equal(renamed.body.asset.original_name, '课程_宣传_图.png');
      assert.ok(fs.existsSync(filePath));

      const deleted = await requestJson(port, `/manage-test/api/assets/${encodeURIComponent(asset.id)}`, {
        method: 'DELETE',
        cookie,
      });

      assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
      assert.equal(deleted.body.deleted, 1);
      assert.equal(fs.existsSync(filePath), false);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM assets WHERE id = ?').get(asset.id).count, 0);
    });
  });
});

test('default assets cannot be renamed or deleted', async () => {
  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const cookie = signedCookieFor(ctx, user.id);

    await withServer(ctx, async (port) => {
      const renamed = await requestJson(port, '/manage-test/api/assets/asset_default_logo', {
        method: 'PATCH',
        cookie,
        body: { originalName: 'logo-new.png' },
      });
      const deleted = await requestJson(port, '/manage-test/api/assets/asset_default_logo', {
        method: 'DELETE',
        cookie,
      });

      assert.equal(renamed.status, 404);
      assert.equal(deleted.status, 404);
    });
  });
});

test('saveBase64Asset removes temporary files when database insert fails', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    assert.throws(
      () => saveBase64Asset(ctx.db, ctx.config, {
        filename: 'pixel.png',
        mimeType: 'image/png',
        data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
      }, 'missing_user'),
      /FOREIGN KEY/,
    );

    assert.deepEqual(fs.readdirSync(ctx.config.uploadDir), []);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM assets').get().count, 0);
  });
});

test('upload API leaves no asset or file when audit logging fails', async () => {
  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const cookie = signedCookieFor(ctx, user.id);
    ctx.db.exec('DROP TABLE audit_logs');

    await withServer(ctx, async (port) => {
      const response = await requestJson(port, '/manage-test/api/upload', {
        method: 'POST',
        cookie,
        body: {
          filename: 'pixel.png',
          mimeType: 'image/png',
          data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
        },
      });

      assert.equal(response.status, 400);
      assert.deepEqual(fs.readdirSync(ctx.config.uploadDir), []);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM assets').get().count, 0);
    });
  });
});

test('saveBase64Asset rolls back asset row when final rename fails', async () => {
  const { saveBase64Asset } = loadAssetService();
  assert.equal(typeof saveBase64Asset, 'function');

  await withContext(async (ctx) => {
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const originalRenameSync = fs.renameSync;
    fs.renameSync = () => {
      throw new Error('rename_failed');
    };

    try {
      assert.throws(
        () => saveBase64Asset(ctx.db, ctx.config, {
          filename: 'pixel.png',
          mimeType: 'image/png',
          data: `data:image/png;base64,${ONE_PIXEL_PNG}`,
        }, user.id),
        /rename_failed/,
      );
    } finally {
      fs.renameSync = originalRenameSync;
    }

    assert.deepEqual(fs.readdirSync(ctx.config.uploadDir), []);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM assets').get().count, 0);
  });
});
