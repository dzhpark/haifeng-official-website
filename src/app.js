const path = require('node:path');

const { handleAdminRoute } = require('./routes/admin');
const { handlePublicRoute } = require('./routes/public');
const { sendError, serveFile } = require('./utils/http');

function normalizePathname(pathname) {
  if (pathname === '/') {
    return pathname;
  }

  return pathname.replace(/\/+$/g, '') || '/';
}

function createApp(ctx) {
  const publicDir = path.join(ctx.config.rootDir, 'public');

  return async function app(req, res) {
    let pathname;

    try {
      pathname = normalizePathname(new URL(req.url, ctx.config.publicOrigin || 'http://127.0.0.1').pathname);
    } catch {
      sendError(res, 400, 'bad_request', 'Invalid request URL');
      return;
    }

    if (await handleAdminRoute(ctx, req, res, pathname) !== false) {
      return;
    }

    if (await handlePublicRoute(ctx, req, res, pathname)) {
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
      serveFile(res, ctx.config.uploadDir, pathname.slice('/uploads'.length), req);
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/assets/')) {
      serveFile(res, publicDir, pathname, req);
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/static/')) {
      serveFile(res, publicDir, pathname, req);
      return;
    }

    if (req.method === 'GET' && pathname === '/') {
      serveFile(res, publicDir, '/index.html', req);
      return;
    }

    if (req.method === 'GET' && /^\/[^/]+\.[a-z0-9]+$/i.test(pathname)) {
      serveFile(res, publicDir, pathname, req);
      return;
    }

    sendError(res, 404, 'not_found', 'Not found');
  };
}

module.exports = {
  createApp,
  normalizePathname,
};
