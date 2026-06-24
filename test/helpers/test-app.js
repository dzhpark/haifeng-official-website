const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { openDatabase } = require('../../src/db');

function createTestContext(options = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baseip-website-'));
  const databasePath = path.join(tempDir, 'data', 'site.db');
  const uploadDir = path.join(tempDir, 'uploads');
  const config = {
    rootDir: tempDir,
    databasePath,
    uploadDir,
    publicOrigin: 'http://127.0.0.1:8080',
    adminPath: '/manage-haifeng2026',
    sessionSecret: 'local-development-secret-change-me-123456',
    maxUploadBytes: 20971520,
    superAdmin: {
      phone: '13800000000',
      nickname: 'SuperAdmin',
      password: 'initial-password',
      ...options.superAdmin,
    },
    dify: {
      apiBaseUrl: 'https://api.dify.ai/v1',
      apiKey: '',
      userPrefix: 'haifeng-web',
      ...options.dify,
    },
  };

  fs.mkdirSync(uploadDir, { recursive: true });

  const db = openDatabase(databasePath);

  return {
    tempDir,
    databasePath,
    uploadDir,
    config,
    db,
    cleanup() {
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

module.exports = {
  createTestContext,
};
