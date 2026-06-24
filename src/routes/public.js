const { getSiteContent } = require('../services/content');
const { createFeedback } = require('../services/feedback');
const { sendDifyChat } = require('../services/chat');
const { readJson, sendError, sendJson } = require('../utils/http');

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
    .split(',')[0]
    .trim() || 'unknown';
}

function publicErrorStatus(error) {
  switch (error.message) {
    case 'dify_not_configured':
      return 503;
    case 'feedback_daily_limit_reached':
      return 429;
    case 'chat_question_required':
    case 'feedback_type_required':
    case 'feedback_contact_required':
    case 'feedback_description_required':
      return 400;
    default:
      return 400;
  }
}

async function handlePublicRoute(ctx, req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/public/site') {
    sendJson(res, 200, {
      site: getSiteContent(ctx.db),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/public/feedback') {
    try {
      const body = await readJson(req);
      const ticket = createFeedback(ctx.db, body, clientIp(req));
      sendJson(res, 201, {
        ok: true,
        ticket: {
          id: ticket.id,
          status: ticket.status,
          created_at: ticket.created_at,
        },
      });
    } catch (error) {
      sendError(res, publicErrorStatus(error), error.message || 'bad_request');
    }
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/public/chat') {
    try {
      const body = await readJson(req);
      const result = await sendDifyChat({
        db: ctx.db,
        config: ctx.config,
        question: body.question,
        conversationId: body.conversationId,
        ip: clientIp(req),
        fetchImpl: ctx.fetch || globalThis.fetch,
      });
      sendJson(res, 200, {
        answer: result.answer,
        conversationId: result.conversationId,
      });
    } catch (error) {
      sendError(res, publicErrorStatus(error), error.message || 'chat_failed');
    }
    return true;
  }

  return false;
}

module.exports = {
  handlePublicRoute,
};
