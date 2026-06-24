const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../src/app');
const { initializeSchema } = require('../src/schema');
const { createTestContext } = require('./helpers/test-app');

test('admin path is configurable and /admin is not automatically exposed', async () => {
  const ctx = createTestContext();
  ctx.config.adminPath = '/manage-haifeng2026';
  ctx.config.sessionSecret = 'test-session-secret-32-characters-long';
  const publicDir = path.join(ctx.config.rootDir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'admin.html'), '<main>admin shell</main>', 'utf8');

  initializeSchema(ctx.db, ctx.config);
  const server = http.createServer(createApp(ctx));

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const hidden = await requestText(port, '/manage-haifeng2026');
    const common = await requestText(port, '/admin');

    assert.equal(hidden.status, 200);
    assert.equal(hidden.body, '<main>admin shell</main>');
    assert.equal(common.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.cleanup();
  }
});

function requestText(port, requestPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: requestPath,
      agent: false,
      headers: { Connection: 'close' },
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
  });
}
