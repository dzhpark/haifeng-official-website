const { createId } = require('../security');

function writeAuditLog(db, actorUserId, action, targetType, targetId, metadata = {}) {
  const id = createId('audit');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO audit_logs (
      id,
      actor_user_id,
      action,
      target_type,
      target_id,
      metadata_json,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    actorUserId || null,
    action,
    targetType,
    targetId || null,
    JSON.stringify(metadata || {}),
    now,
  );

  return db.prepare('SELECT * FROM audit_logs WHERE id = ?').get(id);
}

module.exports = {
  writeAuditLog,
};
