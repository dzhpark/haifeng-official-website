const { createId } = require('../security');

const MAX_DAILY_FEEDBACK_PER_IP = 3;
const VALID_STATUSES = new Set(['pending', 'handled']);

function normalizeIp(ip) {
  return String(ip || 'unknown').split(',')[0].trim() || 'unknown';
}

function startOfUtcDay(date) {
  const value = new Date(date);
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function nextUtcDay(date) {
  return new Date(startOfUtcDay(date).getTime() + 86400000);
}

function validateFeedbackInput(input = {}) {
  const type = String(input.type || '').trim();
  const contact = String(input.contact || '').trim();
  const description = String(input.description || '').trim();

  if (!type) {
    throw new Error('feedback_type_required');
  }

  if (!contact) {
    throw new Error('feedback_contact_required');
  }

  if (!description) {
    throw new Error('feedback_description_required');
  }

  if (type.length > 80) {
    throw new Error('feedback_type_too_long');
  }

  if (contact.length > 120) {
    throw new Error('feedback_contact_too_long');
  }

  if (description.length > 2000) {
    throw new Error('feedback_description_too_long');
  }

  return { type, contact, description };
}

function countDailyFeedbackByIp(db, ip, now = new Date()) {
  const dayStart = startOfUtcDay(now).toISOString();
  const dayEnd = nextUtcDay(now).toISOString();

  return db.prepare(`
    SELECT COUNT(*) AS count
    FROM feedback_tickets
    WHERE ip = ?
      AND created_at >= ?
      AND created_at < ?
  `).get(normalizeIp(ip), dayStart, dayEnd).count;
}

function createFeedback(db, input, ip, now = new Date()) {
  const normalizedIp = normalizeIp(ip);
  const count = countDailyFeedbackByIp(db, normalizedIp, now);

  if (count >= MAX_DAILY_FEEDBACK_PER_IP) {
    throw new Error('feedback_daily_limit_reached');
  }

  const values = validateFeedbackInput(input);
  const ticket = {
    id: createId('feedback'),
    ...values,
    ip: normalizedIp,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: now.toISOString(),
  };

  db.prepare(`
    INSERT INTO feedback_tickets (
      id,
      type,
      contact,
      description,
      ip,
      status,
      handled_by,
      handled_at,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ticket.id,
    ticket.type,
    ticket.contact,
    ticket.description,
    ticket.ip,
    ticket.status,
    ticket.handled_by,
    ticket.handled_at,
    ticket.created_at,
  );

  return ticket;
}

function listFeedback(db, options = {}) {
  const status = VALID_STATUSES.has(options.status) ? options.status : 'pending';
  const limit = Math.max(1, Math.min(Number(options.limit) || 50, 200));
  const offset = Math.max(0, Number(options.offset) || 0);

  const rows = db.prepare(`
    SELECT
      feedback_tickets.*,
      users.nickname AS handled_by_nickname
    FROM feedback_tickets
    LEFT JOIN users ON users.id = feedback_tickets.handled_by
    WHERE feedback_tickets.status = ?
    ORDER BY feedback_tickets.created_at DESC
    LIMIT ? OFFSET ?
  `).all(status, limit, offset);

  const total = db.prepare('SELECT COUNT(*) AS count FROM feedback_tickets WHERE status = ?')
    .get(status).count;

  return { rows, total, limit, offset, status };
}

function listFeedbackByIds(db, ids) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) {
    throw new Error('ids_required');
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  return db.prepare(`
    SELECT
      feedback_tickets.*,
      users.nickname AS handled_by_nickname
    FROM feedback_tickets
    LEFT JOIN users ON users.id = feedback_tickets.handled_by
    WHERE feedback_tickets.id IN (${placeholders})
    ORDER BY feedback_tickets.created_at DESC
  `).all(...uniqueIds);
}

function markFeedbackHandled(db, ids, handlerUserId, now = new Date()) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) {
    throw new Error('ids_required');
  }

  const run = db.transaction(() => {
    const rows = listFeedbackByIds(db, uniqueIds).filter((row) => row.status === 'pending');

    const update = db.prepare(`
      UPDATE feedback_tickets
      SET status = 'handled',
          handled_by = ?,
          handled_at = ?
      WHERE id = ?
        AND status = 'pending'
    `);

    for (const row of rows) {
      update.run(handlerUserId, now.toISOString(), row.id);
      row.status = 'handled';
      row.handled_by = handlerUserId;
      row.handled_at = now.toISOString();
    }

    return rows;
  });

  return run();
}

function markFeedbackHandledForExport(db, ids, handlerUserId, now = new Date()) {
  return markFeedbackHandled(db, ids, handlerUserId, now);
}

function deleteFeedbackByIds(db, ids) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) {
    throw new Error('ids_required');
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const result = db.prepare(`DELETE FROM feedback_tickets WHERE id IN (${placeholders})`).run(...uniqueIds);
  return result.changes;
}

module.exports = {
  MAX_DAILY_FEEDBACK_PER_IP,
  countDailyFeedbackByIp,
  createFeedback,
  deleteFeedbackByIds,
  listFeedback,
  listFeedbackByIds,
  markFeedbackHandled,
  markFeedbackHandledForExport,
  normalizeIp,
  validateFeedbackInput,
};
