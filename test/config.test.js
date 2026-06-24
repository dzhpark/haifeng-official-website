const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const { loadConfig, normalizeAdminPath, normalizeBaseUrl } = require('../src/config');

const validEnv = {
  PORT: '9090',
  HOST: '127.0.0.1',
  PUBLIC_ORIGIN: 'http://localhost:9090',
  ADMIN_PATH: '/manage-haifeng2026/',
  SESSION_SECRET: 'local-test-secret-value-at-least-32-chars',
  SUPER_ADMIN_PHONE: '13800000000',
  SUPER_ADMIN_NICKNAME: 'Admin',
  SUPER_ADMIN_PASSWORD: 'strong-password',
  DATABASE_PATH: './data/site.db',
  UPLOAD_DIR: './uploads',
  MAX_UPLOAD_BYTES: '1024',
  DIFY_API_BASE_URL: 'https://example.com/v1/',
  DIFY_API_KEY: 'dify-key',
  DIFY_USER_PREFIX: 'haifeng-test',
};

test('normalizes admin paths', () => {
  assert.equal(normalizeAdminPath('/manage/'), '/manage');
  assert.equal(normalizeAdminPath('/manage///'), '/manage');
});

test('rejects invalid admin paths', () => {
  assert.throws(() => normalizeAdminPath('manage'), /ADMIN_PATH must start with/);
  assert.throws(() => normalizeAdminPath('/'), /ADMIN_PATH cannot be/);
  assert.throws(() => normalizeAdminPath('/../manage'), /ADMIN_PATH cannot contain/);
});

test('loads config with normalized values and absolute paths', () => {
  const rootDir = path.resolve(__dirname, '..');
  const config = loadConfig(validEnv, rootDir);

  assert.equal(config.rootDir, rootDir);
  assert.equal(config.port, 9090);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.publicOrigin, 'http://localhost:9090');
  assert.equal(config.adminPath, '/manage-haifeng2026');
  assert.equal(config.sessionSecret, validEnv.SESSION_SECRET);
  assert.deepEqual(config.superAdmin, {
    phone: '13800000000',
    nickname: 'Admin',
    password: 'strong-password',
  });
  assert.equal(config.databasePath, path.join(rootDir, 'data', 'site.db'));
  assert.equal(config.uploadDir, path.join(rootDir, 'uploads'));
  assert.equal(config.maxUploadBytes, 1024);
  assert.deepEqual(config.dify, {
    apiBaseUrl: 'https://example.com/v1',
    apiKey: 'dify-key',
    userPrefix: 'haifeng-test',
  });
});

test('default upload limit is large enough for course videos', () => {
  const env = { ...validEnv };
  delete env.MAX_UPLOAD_BYTES;

  assert.equal(loadConfig(env, __dirname).maxUploadBytes, 629145600);
});

test('defaults super admin nickname', () => {
  const env = { ...validEnv };
  delete env.SUPER_ADMIN_NICKNAME;

  assert.equal(loadConfig(env, __dirname).superAdmin.nickname, 'SuperAdmin');
});

test('normalizes Dify base URL', () => {
  assert.equal(normalizeBaseUrl('https://api.dify.ai/v1///'), 'https://api.dify.ai/v1');
});

test('requires a session secret of at least 32 characters', () => {
  const env = { ...validEnv, SESSION_SECRET: 'too-short' };

  assert.throws(
    () => loadConfig(env, __dirname),
    new Error('SESSION_SECRET must be at least 32 characters'),
  );
});

test('rejects invalid port values', () => {
  assert.throws(() => loadConfig({ ...validEnv, PORT: 'abc' }, __dirname), /PORT/);
  assert.throws(() => loadConfig({ ...validEnv, PORT: '0' }, __dirname), /PORT/);
  assert.throws(() => loadConfig({ ...validEnv, PORT: '70000' }, __dirname), /PORT/);
});

test('rejects invalid max upload byte values', () => {
  assert.throws(() => loadConfig({ ...validEnv, MAX_UPLOAD_BYTES: 'abc' }, __dirname), /MAX_UPLOAD_BYTES/);
  assert.throws(() => loadConfig({ ...validEnv, MAX_UPLOAD_BYTES: '0' }, __dirname), /MAX_UPLOAD_BYTES/);
});
