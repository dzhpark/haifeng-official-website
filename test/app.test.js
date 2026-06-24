const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { createApp } = require('../src/app');
const { createTestContext } = require('./helpers/test-app');

test('serves nested files from public static path', async () => {
  const ctx = createTestContext();
  const staticDir = path.join(ctx.config.rootDir, 'public', 'static');
  fs.mkdirSync(staticDir, { recursive: true });
  fs.writeFileSync(path.join(staticDir, 'example.js'), 'window.example = true;', 'utf8');

  const server = http.createServer(createApp(ctx));
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const { status, body } = await requestText(port, '/static/example.js');

    assert.equal(status, 200);
    assert.equal(body, 'window.example = true;');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.cleanup();
  }
});

test('serves uploaded material files from upload directory', async () => {
  const ctx = createTestContext();
  fs.mkdirSync(ctx.config.uploadDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.config.uploadDir, 'course.mp4'), 'video-bytes', 'utf8');

  const server = http.createServer(createApp(ctx));
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const { status, body } = await requestText(port, '/uploads/course.mp4');

    assert.equal(status, 200);
    assert.equal(body, 'video-bytes');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.cleanup();
  }
});

test('serves uploaded material files with byte range support', async () => {
  const ctx = createTestContext();
  fs.mkdirSync(ctx.config.uploadDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.config.uploadDir, 'course.mp4'), 'video-bytes', 'utf8');

  const server = http.createServer(createApp(ctx));
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const { status, headers, body } = await requestText(port, '/uploads/course.mp4', {
      Range: 'bytes=0-4',
    });

    assert.equal(status, 206);
    assert.equal(headers['accept-ranges'], 'bytes');
    assert.equal(headers['content-range'], 'bytes 0-4/11');
    assert.equal(headers['content-length'], '5');
    assert.equal(body, 'video');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.cleanup();
  }
});

test('serves 416 for invalid uploaded file byte ranges', async () => {
  const ctx = createTestContext();
  fs.mkdirSync(ctx.config.uploadDir, { recursive: true });
  fs.writeFileSync(path.join(ctx.config.uploadDir, 'course.mp4'), 'video-bytes', 'utf8');

  const server = http.createServer(createApp(ctx));
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const { status, headers } = await requestText(port, '/uploads/course.mp4', {
      Range: 'bytes=99-120',
    });

    assert.equal(status, 416);
    assert.equal(headers['content-range'], 'bytes */11');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.cleanup();
  }
});

function requestText(port, requestPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: requestPath,
      agent: false,
      headers: { Connection: 'close', ...headers },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
  });
}
