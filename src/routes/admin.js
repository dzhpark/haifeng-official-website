const path = require('node:path');

const { COOKIE_NAME, sessionCookie, signSession, verifySession } = require('../sessions');
const { loginWithPassword, sanitizeUser } = require('../services/auth');
const {
  deleteAsset,
  listAssets,
  renameAsset,
  saveBase64Asset,
  saveStreamAsset,
} = require('../services/assets');
const { getSiteContent, saveSiteContentWithVersion } = require('../services/content');
const {
  deleteFeedbackByIds,
  listFeedback,
  markFeedbackHandled,
  markFeedbackHandledForExport,
} = require('../services/feedback');
const {
  deleteChatLogsByIds,
  listChatLogs,
  listChatLogsByIds,
} = require('../services/chat');
const {
  buildWorkbookBuffer,
  writeXlsxResponse,
} = require('../services/excel');
const { writeAuditLog } = require('../services/audit');
const {
  createUser,
  deleteUser,
  findUserById,
  listUsersForAdmin,
  resetUserPassword,
  updateOwnPassword,
  updateUserStatus,
} = require('../services/users');
const {
  parseCookies,
  readJson,
  sendError,
  sendJson,
  serveFile,
} = require('../utils/http');

function adminPath(ctx) {
  return (ctx.config.adminPath || '/manage-haifeng2026').replace(/\/+$/g, '') || '/manage-haifeng2026';
}

function routeError(message) {
  return new Error(message);
}

function requireSuperAdmin(user) {
  if (!user || user.role !== 'super_admin') {
    throw routeError('forbidden');
  }
}

function errorStatus(error) {
  switch (error.message) {
    case 'unauthorized':
      return 401;
    case 'forbidden':
    case 'account_disabled':
      return 403;
    case 'invalid_credentials':
      return 401;
    case 'user_not_found':
    case 'asset_not_found':
      return 404;
    case 'file_too_large':
    case 'unsupported_file_type':
      return 400;
    default:
      return 400;
  }
}

function sendRouteError(res, error) {
  sendError(res, errorStatus(error), error.message || 'bad_request');
}

async function requireSessionUser(ctx, req) {
  const cookies = parseCookies(req);
  const payload = verifySession(cookies[COOKIE_NAME], ctx.config.sessionSecret);

  if (!payload || !payload.userId) {
    throw routeError('unauthorized');
  }

  const user = findUserById(ctx.db, payload.userId);

  if (!user) {
    throw routeError('unauthorized');
  }

  if (user.status !== 'active') {
    throw routeError('account_disabled');
  }

  return user;
}

function stripApiBase(pathname, base) {
  return pathname.slice(`${base}/api`.length) || '/';
}

function parseUserIdFromPath(apiPath, suffix = '') {
  const escapedSuffix = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = apiPath.match(new RegExp(`^/users/([^/]+)${escapedSuffix}$`));
  return match ? decodeURIComponent(match[1]) : null;
}

function parseAssetIdFromPath(apiPath) {
  const match = apiPath.match(/^\/assets\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function queryParams(req) {
  return new URL(req.url, 'http://localhost').searchParams;
}

function feedbackExportRows(rows) {
  return rows.map((row) => ({
    编号: row.id,
    问题类型: row.type,
    联系方式: row.contact,
    问题描述: row.description,
    IP: row.ip,
    状态: row.status === 'handled' ? '已处理' : '未处理',
    处理账号: row.handled_by_nickname || row.handled_by || '',
    处理时间: row.handled_at || '',
    提交时间: row.created_at,
  }));
}

function chatExportRows(rows) {
  return rows.map((row) => ({
    编号: row.id,
    IP: row.ip,
    用户问题: row.question,
    Dify回答: row.answer,
    会话ID: row.dify_conversation_id || '',
    状态: row.status,
    错误信息: row.error_message || '',
    时间: row.created_at,
  }));
}

async function handleLogin(ctx, req, res) {
  const body = await readJson(req);
  const result = loginWithPassword(ctx.db, body.phone, body.password);
  const token = signSession(result.user.id, ctx.config.sessionSecret);

  writeAuditLog(ctx.db, result.user.id, 'admin.login', 'user', result.user.id, {
    phone: result.user.phone,
  });

  sendJson(res, 200, result, {
    'Set-Cookie': sessionCookie(token),
  });
}

function handleLogout(res) {
  sendJson(res, 200, { ok: true }, {
    'Set-Cookie': sessionCookie('', { maxAge: 0 }),
  });
}

async function handleAuthenticatedRoute(ctx, req, res, apiPath) {
  const user = await requireSessionUser(ctx, req);

  if (req.method === 'GET' && apiPath === '/me') {
    sendJson(res, 200, { user: sanitizeUser(user) });
    return true;
  }

  if (req.method === 'POST' && apiPath === '/me/password') {
    const body = await readJson(req);
    const updated = updateOwnPassword(ctx.db, user.id, body.oldPassword, body.password);
    writeAuditLog(ctx.db, user.id, 'user.password.update', 'user', updated.id, {});
    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  if (req.method === 'GET' && apiPath === '/content') {
    sendJson(res, 200, { site: getSiteContent(ctx.db) });
    return true;
  }

  if (req.method === 'PUT' && apiPath === '/content') {
    const body = await readJson(req);

    try {
      const canForce = body.force === true && user.role === 'super_admin';
      const site = saveSiteContentWithVersion(ctx.db, body.site, user.id, body.version, canForce);
      writeAuditLog(ctx.db, user.id, 'content.update', 'site_content', null, {});
      sendJson(res, 200, { site });
    } catch (error) {
      if (error.message === 'version_conflict') {
        sendJson(res, 409, {
          error: 'version_conflict',
          message: '内容已被其他管理员修改，请刷新后重试',
          currentContent: error.currentContent,
          currentVersion: error.currentVersion,
          expectedVersion: error.expectedVersion,
        });
        return true;
      }
      throw error;
    }
    return true;
  }

  if (req.method === 'POST' && apiPath === '/upload') {
    const body = await readJson(req, ctx.config.maxUploadBytes + 1048576);
    const asset = saveBase64Asset(ctx.db, ctx.config, body, user.id, {
      afterInsert(createdAsset) {
        writeAuditLog(ctx.db, user.id, 'asset.upload', 'assets', createdAsset.id, {
          mimeType: createdAsset.mime_type,
          size: createdAsset.size,
        });
      },
    });
    sendJson(res, 201, { asset, url: asset.url });
    return true;
  }

  if (req.method === 'POST' && apiPath === '/upload/raw') {
    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > ctx.config.maxUploadBytes) {
      req.resume();
      throw routeError('file_too_large');
    }

    const filename = req.headers['x-file-name']
      ? decodeURIComponent(String(req.headers['x-file-name']))
      : 'upload';
    const mimeType = String(req.headers['content-type'] || '').split(';')[0].trim();
    const asset = await saveStreamAsset(ctx.db, ctx.config, {
      filename,
      mimeType,
      stream: req,
    }, user.id, {
      afterInsert(createdAsset) {
        writeAuditLog(ctx.db, user.id, 'asset.upload', 'assets', createdAsset.id, {
          mimeType: createdAsset.mime_type,
          size: createdAsset.size,
        });
      },
    });
    sendJson(res, 201, { asset, url: asset.url });
    return true;
  }

  if (req.method === 'GET' && apiPath === '/assets') {
    sendJson(res, 200, { assets: listAssets(ctx.db, ctx.config) });
    return true;
  }

  const assetId = parseAssetIdFromPath(apiPath);
  if (req.method === 'PATCH' && assetId) {
    const body = await readJson(req);
    const asset = renameAsset(ctx.db, assetId, body.originalName);
    writeAuditLog(ctx.db, user.id, 'asset.rename', 'assets', asset.id, {
      originalName: asset.original_name,
    });
    sendJson(res, 200, { asset });
    return true;
  }

  if (req.method === 'DELETE' && assetId) {
    const deleted = deleteAsset(ctx.db, ctx.config, assetId);
    writeAuditLog(ctx.db, user.id, 'asset.delete', 'assets', assetId, { count: deleted });
    sendJson(res, 200, { ok: true, deleted });
    return true;
  }

  if (req.method === 'GET' && apiPath === '/feedback') {
    const params = queryParams(req);
    sendJson(res, 200, {
      feedback: listFeedback(ctx.db, {
        status: params.get('status') || 'pending',
        limit: params.get('limit') || 50,
        offset: params.get('offset') || 0,
      }),
    });
    return true;
  }

  if (req.method === 'POST' && apiPath === '/feedback/export') {
    const body = await readJson(req);
    const rows = markFeedbackHandledForExport(ctx.db, body.ids, user.id);
    const buffer = buildWorkbookBuffer('问题反馈', feedbackExportRows(rows));
    writeAuditLog(ctx.db, user.id, 'feedback.export', 'feedback_tickets', null, {
      count: rows.length,
    });
    writeXlsxResponse(res, `feedback-${Date.now()}.xlsx`, buffer);
    return true;
  }

  if (req.method === 'POST' && apiPath === '/feedback/handled') {
    const body = await readJson(req);
    const rows = markFeedbackHandled(ctx.db, body.ids, user.id);
    writeAuditLog(ctx.db, user.id, 'feedback.status.handled', 'feedback_tickets', null, {
      count: rows.length,
    });
    sendJson(res, 200, { ok: true, updated: rows.length, rows });
    return true;
  }

  if (req.method === 'DELETE' && apiPath === '/feedback') {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const deleted = deleteFeedbackByIds(ctx.db, body.ids);
    writeAuditLog(ctx.db, user.id, 'feedback.delete', 'feedback_tickets', null, {
      count: deleted,
    });
    sendJson(res, 200, { ok: true, deleted });
    return true;
  }

  if (req.method === 'GET' && apiPath === '/chat-logs') {
    requireSuperAdmin(user);
    const params = queryParams(req);
    sendJson(res, 200, {
      chatLogs: listChatLogs(ctx.db, {
        from: params.get('from') || '',
        to: params.get('to') || '',
        page: params.get('page') || 1,
        pageSize: params.get('pageSize') || 10,
      }),
    });
    return true;
  }

  if (req.method === 'POST' && apiPath === '/chat-logs/export') {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const rows = listChatLogsByIds(ctx.db, body.ids);
    const buffer = buildWorkbookBuffer('咨询记录', chatExportRows(rows));
    writeAuditLog(ctx.db, user.id, 'chat_logs.export', 'chat_logs', null, {
      count: rows.length,
    });
    writeXlsxResponse(res, `chat-logs-${Date.now()}.xlsx`, buffer);
    return true;
  }

  if (req.method === 'DELETE' && apiPath === '/chat-logs') {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const deleted = deleteChatLogsByIds(ctx.db, body.ids);
    writeAuditLog(ctx.db, user.id, 'chat_logs.delete', 'chat_logs', null, {
      count: deleted,
    });
    sendJson(res, 200, { ok: true, deleted });
    return true;
  }

  if (req.method === 'GET' && apiPath === '/users') {
    requireSuperAdmin(user);
    sendJson(res, 200, { users: listUsersForAdmin(ctx.db) });
    return true;
  }

  if (req.method === 'POST' && apiPath === '/users') {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const created = createUser(ctx.db, {
      phone: body.phone,
      nickname: body.nickname,
      password: body.password,
      role: 'admin',
      status: 'active',
    });

    writeAuditLog(ctx.db, user.id, 'user.create', 'user', created.id, {
      role: created.role,
      status: created.status,
    });
    sendJson(res, 201, { user: sanitizeUser(created) });
    return true;
  }

  const userStatusId = parseUserIdFromPath(apiPath);
  if (req.method === 'PATCH' && userStatusId) {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const updated = updateUserStatus(ctx.db, userStatusId, body.status);

    writeAuditLog(ctx.db, user.id, 'user.status.update', 'user', updated.id, {
      status: updated.status,
    });
    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  const resetPasswordId = parseUserIdFromPath(apiPath, '/reset-password');
  if (req.method === 'POST' && resetPasswordId) {
    requireSuperAdmin(user);
    const body = await readJson(req);
    const updated = resetUserPassword(ctx.db, resetPasswordId, body.password);

    writeAuditLog(ctx.db, user.id, 'user.password.reset', 'user', updated.id, {});
    sendJson(res, 200, { user: sanitizeUser(updated) });
    return true;
  }

  const deleteUserId = parseUserIdFromPath(apiPath);
  if (req.method === 'DELETE' && deleteUserId) {
    requireSuperAdmin(user);
    const deleted = deleteUser(ctx.db, deleteUserId, user.id);
    writeAuditLog(ctx.db, user.id, 'user.delete', 'user', deleteUserId, { count: deleted });
    sendJson(res, 200, { ok: true, deleted });
    return true;
  }

  sendError(res, 404, 'not_found', 'Not found');
  return true;
}

async function handleAdminRoute(ctx, req, res, pathname) {
  const base = adminPath(ctx);

  if (req.method === 'GET' && pathname === base) {
    return serveFile(res, path.join(ctx.config.rootDir, 'public'), '/admin.html', req) || true;
  }

  if (pathname !== `${base}/api` && !pathname.startsWith(`${base}/api/`)) {
    return false;
  }

  const apiPath = stripApiBase(pathname, base);

  try {
    if (req.method === 'POST' && apiPath === '/login') {
      await handleLogin(ctx, req, res);
      return true;
    }

    if (req.method === 'POST' && apiPath === '/logout') {
      handleLogout(res);
      return true;
    }

    return await handleAuthenticatedRoute(ctx, req, res, apiPath);
  } catch (error) {
    sendRouteError(res, error);
    return true;
  }
}

module.exports = {
  handleAdminRoute,
  requireSuperAdmin,
};
