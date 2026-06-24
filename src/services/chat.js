const { createId } = require('../security');
const { normalizeIp } = require('./feedback');

const VALID_PAGE_SIZES = new Set([10, 30, 50]);

function sanitizeQuestion(value) {
  const question = String(value || '').trim();

  if (!question) {
    throw new Error('chat_question_required');
  }

  if (question.length > 2000) {
    throw new Error('chat_question_too_long');
  }

  return question;
}

function difyConfigured(config) {
  return Boolean(config && config.dify && config.dify.apiBaseUrl && config.dify.apiKey);
}

function stripThinkTags(answer) {
  return String(answer || '')
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
    .replace(/<think\b[^>]*>[\s\S]*$/gi, '')
    .trim();
}

function insertChatLog(db, log) {
  db.prepare(`
    INSERT INTO chat_logs (
      id,
      ip,
      question,
      answer,
      dify_conversation_id,
      status,
      error_message,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    log.id,
    log.ip,
    log.question,
    log.answer,
    log.dify_conversation_id || null,
    log.status,
    log.error_message || null,
    log.created_at,
  );

  return log;
}

async function sendDifyChat({
  db,
  config,
  question,
  ip,
  conversationId = '',
  fetchImpl = globalThis.fetch,
  now = new Date(),
}) {
  const cleanQuestion = sanitizeQuestion(question);
  const cleanIp = normalizeIp(ip);

  if (!difyConfigured(config)) {
    throw new Error('dify_not_configured');
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch_unavailable');
  }

  const baseUrl = config.dify.apiBaseUrl.replace(/\/+$/g, '');
  const user = `${config.dify.userPrefix || 'haifeng-web'}-${cleanIp}`.replace(/[^a-zA-Z0-9._-]/g, '-');

  try {
    const response = await fetchImpl(`${baseUrl}/chat-messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.dify.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: {},
        query: cleanQuestion,
        response_mode: 'blocking',
        conversation_id: String(conversationId || ''),
        user,
      }),
    });

    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }

    if (!response.ok) {
      throw new Error(payload.message || payload.error || `dify_http_${response.status}`);
    }

    const answer = String(payload.answer || '').trim();
    if (!answer) {
      throw new Error('dify_empty_answer');
    }
    const publicAnswer = stripThinkTags(answer);

    const log = insertChatLog(db, {
      id: createId('chat'),
      ip: cleanIp,
      question: cleanQuestion,
      answer,
      dify_conversation_id: payload.conversation_id || conversationId || null,
      status: 'answered',
      error_message: null,
      created_at: now.toISOString(),
    });

    return {
      answer: publicAnswer || '已收到您的问题，建议提交问题反馈以便工作人员进一步跟进。',
      conversationId: log.dify_conversation_id || '',
      log,
    };
  } catch (error) {
    insertChatLog(db, {
      id: createId('chat'),
      ip: cleanIp,
      question: cleanQuestion,
      answer: '',
      dify_conversation_id: conversationId || null,
      status: 'failed',
      error_message: error.message || 'dify_request_failed',
      created_at: now.toISOString(),
    });
    throw error;
  }
}

function parsePageSize(value) {
  const pageSize = Number(value) || 10;
  return VALID_PAGE_SIZES.has(pageSize) ? pageSize : 10;
}

function listChatLogs(db, options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = parsePageSize(options.pageSize);
  const where = [];
  const params = [];

  if (options.from) {
    where.push('created_at >= ?');
    params.push(new Date(options.from).toISOString());
  }

  if (options.to) {
    const end = new Date(options.to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(options.to))) {
      end.setUTCDate(end.getUTCDate() + 1);
    }
    where.push('created_at < ?');
    params.push(end.toISOString());
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const offset = (page - 1) * pageSize;
  const rows = db.prepare(`
    SELECT *
    FROM chat_logs
    ${whereSql}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, pageSize, offset);
  const total = db.prepare(`SELECT COUNT(*) AS count FROM chat_logs ${whereSql}`).get(...params).count;

  return { rows, total, page, pageSize };
}

function listChatLogsByIds(db, ids) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) {
    throw new Error('ids_required');
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  return db.prepare(`
    SELECT *
    FROM chat_logs
    WHERE id IN (${placeholders})
    ORDER BY created_at DESC
  `).all(...uniqueIds);
}

function deleteChatLogsByIds(db, ids) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) {
    throw new Error('ids_required');
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const result = db.prepare(`DELETE FROM chat_logs WHERE id IN (${placeholders})`).run(...uniqueIds);
  return result.changes;
}

module.exports = {
  deleteChatLogsByIds,
  difyConfigured,
  insertChatLog,
  listChatLogs,
  listChatLogsByIds,
  parsePageSize,
  sanitizeQuestion,
  sendDifyChat,
  stripThinkTags,
};
