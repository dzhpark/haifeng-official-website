const path = require('node:path');

function normalizeAdminPath(value) {
  const adminPath = String(value || '').trim();

  if (!adminPath.startsWith('/')) {
    throw new Error('ADMIN_PATH must start with /');
  }

  const normalized = adminPath.replace(/\/+$/g, '') || '/';

  if (normalized === '/') {
    throw new Error('ADMIN_PATH cannot be /');
  }

  if (normalized.includes('..')) {
    throw new Error('ADMIN_PATH cannot contain ..');
  }

  return normalized;
}

function normalizeBaseUrl(value) {
  const url = String(value || '').trim();

  if (!url) {
    throw new Error('base URL is required');
  }

  return url.replace(/\/+$/g, '');
}

function toAbsolutePath(rootDir, value) {
  const candidate = String(value || '').trim();
  return path.isAbsolute(candidate) ? candidate : path.resolve(rootDir, candidate);
}

function parseIntegerEnv(name, value, defaultValue, options = {}) {
  const rawValue = value === undefined || value === null || value === '' ? defaultValue : value;
  const parsed = Number(rawValue);

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    throw new Error(`${name} must be a finite integer`);
  }

  if (options.min !== undefined && parsed < options.min) {
    throw new Error(`${name} must be at least ${options.min}`);
  }

  if (options.max !== undefined && parsed > options.max) {
    throw new Error(`${name} must be at most ${options.max}`);
  }

  return parsed;
}

function loadConfig(env = process.env, rootDir = process.cwd()) {
  const resolvedRootDir = path.resolve(rootDir);
  const sessionSecret = env.SESSION_SECRET || '';

  if (sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters');
  }

  return {
    rootDir: resolvedRootDir,
    port: parseIntegerEnv('PORT', env.PORT, 8080, { min: 1, max: 65535 }),
    host: env.HOST || '0.0.0.0',
    publicOrigin: env.PUBLIC_ORIGIN || 'http://127.0.0.1:8080',
    adminPath: normalizeAdminPath(env.ADMIN_PATH || '/manage-haifeng2026'),
    sessionSecret,
    superAdmin: {
      phone: env.SUPER_ADMIN_PHONE || '13800000000',
      nickname: env.SUPER_ADMIN_NICKNAME || 'SuperAdmin',
      password: env.SUPER_ADMIN_PASSWORD || '',
    },
    dify: {
      apiBaseUrl: normalizeBaseUrl(env.DIFY_API_BASE_URL || 'https://api.dify.ai/v1'),
      apiKey: env.DIFY_API_KEY || '',
      userPrefix: env.DIFY_USER_PREFIX || 'haifeng-web',
    },
    databasePath: toAbsolutePath(resolvedRootDir, env.DATABASE_PATH || './data/site.db'),
    uploadDir: toAbsolutePath(resolvedRootDir, env.UPLOAD_DIR || './uploads'),
    maxUploadBytes: parseIntegerEnv('MAX_UPLOAD_BYTES', env.MAX_UPLOAD_BYTES, 629145600, { min: 1 }),
  };
}

module.exports = {
  loadConfig,
  normalizeAdminPath,
  normalizeBaseUrl,
};
