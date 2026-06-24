const { createUser } = require('./services/users');
const { ensureDefaultContent } = require('./services/content');

function createTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
      status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
    CREATE INDEX IF NOT EXISTS idx_users_status ON users (status);

    CREATE TABLE IF NOT EXISTS site_content (
      id TEXT PRIMARY KEY,
      content_json TEXT NOT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assets_created_at ON assets (created_at);

    CREATE TABLE IF NOT EXISTS feedback_tickets (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      contact TEXT NOT NULL,
      description TEXT NOT NULL,
      ip TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'handled')),
      handled_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      handled_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_tickets_status_created_at
      ON feedback_tickets (status, created_at);
    CREATE INDEX IF NOT EXISTS idx_feedback_tickets_ip_created_at
      ON feedback_tickets (ip, created_at);

    CREATE TABLE IF NOT EXISTS chat_logs (
      id TEXT PRIMARY KEY,
      ip TEXT NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      dify_conversation_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('answered', 'failed')),
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_logs_ip_created_at ON chat_logs (ip, created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_logs_created_at ON chat_logs (created_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      metadata_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user_id ON audit_logs (actor_user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs (target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at);
  `);
}

function initializeSchema(db, config) {
  const run = db.transaction(() => {
    createTables(db);

    // Migration: add version_number column if missing (for existing databases)
    try {
      const columns = db.prepare("PRAGMA table_info('site_content')").all();
      if (!columns.some((col) => col.name === 'version_number')) {
        db.exec("ALTER TABLE site_content ADD COLUMN version_number INTEGER NOT NULL DEFAULT 1");
      }
    } catch {
      // Table might not exist yet (first run), createTables already has it
    }

    const existingSuperAdmin = db
      .prepare('SELECT id FROM users WHERE role = ? LIMIT 1')
      .get('super_admin');

    if (!existingSuperAdmin) {
      createUser(db, {
        ...config.superAdmin,
        role: 'super_admin',
        status: 'active',
      });
    }

    ensureDefaultContent(db);
  });

  run();
}

module.exports = {
  initializeSchema,
};
