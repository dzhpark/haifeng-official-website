const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const xlsx = require('xlsx');

const { createApp } = require('../src/app');
const { initializeSchema } = require('../src/schema');
const { createFeedback, markFeedbackHandled } = require('../src/services/feedback');
const { insertChatLog, listChatLogs, listChatLogsByIds, sendDifyChat, stripThinkTags } = require('../src/services/chat');
const { buildWorkbookBuffer } = require('../src/services/excel');
const { createUser } = require('../src/services/users');
const { sessionCookie, signSession } = require('../src/sessions');
const { createTestContext } = require('./helpers/test-app');

async function withContext(run, options = {}) {
  const ctx = createTestContext(options);
  ctx.config.adminPath = '/manage-test';
  ctx.config.sessionSecret = 'test-session-secret-32-characters-long';

  try {
    initializeSchema(ctx.db, ctx.config);
    return await run(ctx);
  } finally {
    ctx.cleanup();
  }
}

async function withServer(ctx, run) {
  const server = http.createServer(createApp(ctx));

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return await run(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function request(port, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const serializedBody = options.body ? JSON.stringify(options.body) : '';
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: options.method || 'GET',
      agent: false,
      headers: {
        Connection: 'close',
        'X-Forwarded-For': options.ip || '203.0.113.7',
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.body ? { 'Content-Length': Buffer.byteLength(serializedBody) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const rawBody = Buffer.concat(chunks);
        const contentType = res.headers['content-type'] || '';
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: contentType.includes('application/json') && rawBody.length
            ? JSON.parse(rawBody.toString('utf8'))
            : rawBody,
        });
      });
    });

    req.on('error', reject);
    if (options.body) {
      req.end(serializedBody);
    } else {
      req.end();
    }
  });
}

function signedCookieFor(ctx, userId) {
  return sessionCookie(signSession(userId, ctx.config.sessionSecret));
}

test('feedback service enforces required fields and daily IP limit', () => {
  return withContext(({ db }) => {
    assert.throws(() => createFeedback(db, { contact: 'a', description: 'b' }, '1.1.1.1'), /feedback_type_required/);

    for (let index = 0; index < 3; index += 1) {
      const ticket = createFeedback(db, {
        type: '课程咨询',
        contact: `phone-${index}`,
        description: '需要进一步联系',
      }, '1.1.1.1');
      assert.equal(ticket.status, 'pending');
    }

    assert.throws(() => createFeedback(db, {
      type: '课程咨询',
      contact: 'phone-4',
      description: '第四条',
    }, '1.1.1.1'), /feedback_daily_limit_reached/);
  });
});

test('public feedback endpoint rejects the fourth same-IP submission in one day', async () => {
  await withContext(async (ctx) => {
    await withServer(ctx, async (port) => {
      for (let index = 0; index < 3; index += 1) {
        const response = await request(port, '/api/public/feedback', {
          method: 'POST',
          ip: '198.51.100.9',
          body: {
            type: '投诉建议',
            contact: `1390000000${index}`,
            description: '问题描述',
          },
        });
        assert.equal(response.status, 201);
      }

      const limited = await request(port, '/api/public/feedback', {
        method: 'POST',
        ip: '198.51.100.9',
        body: {
          type: '投诉建议',
          contact: '13900000004',
          description: '问题描述',
        },
      });

      assert.equal(limited.status, 429);
      assert.equal(limited.body.error, 'feedback_daily_limit_reached');
    });
  });
});

test('sendDifyChat records successful answer and failed attempt', async () => {
  await withContext(async (ctx) => {
    ctx.config.dify.apiKey = 'test-dify-key';
    const successFetch = async (url, options) => {
      assert.equal(url, 'https://api.dify.ai/v1/chat-messages');
      assert.equal(options.headers.Authorization, 'Bearer test-dify-key');
      return {
        ok: true,
        status: 200,
        async json() {
          return { answer: '<think>内部推理</think>这是回答', conversation_id: 'conv-1' };
        },
      };
    };

    const success = await sendDifyChat({
      db: ctx.db,
      config: ctx.config,
      question: '怎么预约？',
      ip: '203.0.113.8',
      fetchImpl: successFetch,
    });

    assert.equal(success.answer, '这是回答');
    assert.equal(success.conversationId, 'conv-1');

    const failedFetch = async () => ({
      ok: false,
      status: 500,
      async json() {
        return { message: 'Dify failed' };
      },
    });

    await assert.rejects(() => sendDifyChat({
      db: ctx.db,
      config: ctx.config,
      question: '失败问题',
      ip: '203.0.113.8',
      fetchImpl: failedFetch,
    }), /Dify failed/);

    const logs = ctx.db.prepare('SELECT * FROM chat_logs ORDER BY created_at').all();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, 'answered');
    assert.equal(logs[0].answer, '<think>内部推理</think>这是回答');
    assert.equal(logs[1].status, 'failed');
  }, { dify: { apiKey: 'test-dify-key' } });
});

test('stripThinkTags removes private thinking from public answer', () => {
  assert.equal(stripThinkTags('<think>hidden</think>公开回答'), '公开回答');
  assert.equal(stripThinkTags('前文<think>hidden</think>后文'), '前文后文');
});

test('Excel helper creates readable xlsx buffer', () => {
  const buffer = buildWorkbookBuffer('测试', [{ 编号: '1', 内容: '导出内容' }]);
  const workbook = xlsx.read(buffer, { type: 'buffer' });
  const rows = xlsx.utils.sheet_to_json(workbook.Sheets['测试']);

  assert.equal(rows[0].编号, '1');
  assert.equal(rows[0].内容, '导出内容');
});

test('feedback export marks pending rows handled by current admin', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000021',
      nickname: 'Feedback Admin',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const ticket = createFeedback(ctx.db, {
      type: '课程咨询',
      contact: '13900000000',
      description: '请联系我',
    }, '198.51.100.21');

    await withServer(ctx, async (port) => {
      const response = await request(port, '/manage-test/api/feedback/export', {
        method: 'POST',
        cookie: signedCookieFor(ctx, admin.id),
        body: { ids: [ticket.id] },
      });

      assert.equal(response.status, 200);
      assert.match(response.headers['content-type'], /spreadsheetml/);
      const updated = ctx.db.prepare('SELECT * FROM feedback_tickets WHERE id = ?').get(ticket.id);
      assert.equal(updated.status, 'handled');
      assert.equal(updated.handled_by, admin.id);
      assert.ok(updated.handled_at);
    });
  });
});

test('ordinary admin can mark selected feedback handled without exporting', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000024',
      nickname: 'Feedback Handler',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const ticket = createFeedback(ctx.db, {
      type: '鎶曡瘔寤鸿',
      contact: '13900000000',
      description: '璇峰鐞?',
    }, '198.51.100.24');

    await withServer(ctx, async (port) => {
      const response = await request(port, '/manage-test/api/feedback/handled', {
        method: 'POST',
        cookie: signedCookieFor(ctx, admin.id),
        body: { ids: [ticket.id] },
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.updated, 1);
      const updated = ctx.db.prepare('SELECT * FROM feedback_tickets WHERE id = ?').get(ticket.id);
      assert.equal(updated.status, 'handled');
      assert.equal(updated.handled_by, admin.id);
      assert.ok(updated.handled_at);
    });
  });
});

test('feedback handler ignores already handled rows', () => {
  return withContext(({ db }) => {
    const firstAdmin = createUser(db, {
      phone: '13900000026',
      nickname: 'First Handler',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const secondAdmin = createUser(db, {
      phone: '13900000027',
      nickname: 'Second Handler',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const first = createFeedback(db, {
      type: '鎶曡瘔寤鸿',
      contact: '13900000001',
      description: 'one',
    }, '198.51.100.26');
    const second = createFeedback(db, {
      type: '鎶曡瘔寤鸿',
      contact: '13900000002',
      description: 'two',
    }, '198.51.100.27');

    markFeedbackHandled(db, [first.id], firstAdmin.id, new Date('2026-06-22T00:00:00Z'));
    const rows = markFeedbackHandled(db, [first.id, second.id], secondAdmin.id, new Date('2026-06-22T01:00:00Z'));

    assert.deepEqual(rows.map((row) => row.id), [second.id]);
    const unchanged = db.prepare('SELECT * FROM feedback_tickets WHERE id = ?').get(first.id);
    assert.equal(unchanged.handled_by, firstAdmin.id);
  });
});

test('chat log listings are newest first across all IPs', () => {
  return withContext(({ db }) => {
    insertChatLog(db, {
      id: 'chat_old_b',
      ip: '203.0.113.2',
      question: 'old',
      answer: 'old answer',
      status: 'answered',
      created_at: '2026-06-22T01:00:00.000Z',
    });
    insertChatLog(db, {
      id: 'chat_new_a',
      ip: '203.0.113.1',
      question: 'new',
      answer: 'new answer',
      status: 'answered',
      created_at: '2026-06-22T02:00:00.000Z',
    });
    insertChatLog(db, {
      id: 'chat_mid_c',
      ip: '203.0.113.3',
      question: 'mid',
      answer: 'mid answer',
      status: 'answered',
      created_at: '2026-06-22T01:30:00.000Z',
    });

    assert.deepEqual(listChatLogs(db, { pageSize: 10 }).rows.map((row) => row.id), [
      'chat_new_a',
      'chat_mid_c',
      'chat_old_b',
    ]);
    assert.deepEqual(listChatLogsByIds(db, ['chat_old_b', 'chat_new_a', 'chat_mid_c']).map((row) => row.id), [
      'chat_new_a',
      'chat_mid_c',
      'chat_old_b',
    ]);
  });
});

test('super admin can delete feedback while ordinary admin cannot', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000031',
      nickname: 'Regular Admin',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const superAdmin = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const ticket = createFeedback(ctx.db, {
      type: '投诉建议',
      contact: '13900000000',
      description: '需要删除',
    }, '198.51.100.31');

    await withServer(ctx, async (port) => {
      const forbidden = await request(port, '/manage-test/api/feedback', {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, admin.id),
        body: { ids: [ticket.id] },
      });
      assert.equal(forbidden.status, 403, JSON.stringify(forbidden.body));

      const deleted = await request(port, '/manage-test/api/feedback', {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, superAdmin.id),
        body: { ids: [ticket.id] },
      });
      assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM feedback_tickets WHERE id = ?').get(ticket.id).count, 0);
    });
  });
});

test('chat logs APIs are super-admin only and export xlsx', async () => {
  await withContext(async (ctx) => {
    const admin = createUser(ctx.db, {
      phone: '13900000022',
      nickname: 'Regular Admin',
      password: 'admin-password',
      role: 'admin',
      status: 'active',
    });
    const superAdmin = ctx.db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('super_admin');
    const log = insertChatLog(ctx.db, {
      id: 'chat_test_1',
      ip: '203.0.113.22',
      question: '问题',
      answer: '回答',
      dify_conversation_id: 'conv-test',
      status: 'answered',
      error_message: null,
      created_at: new Date().toISOString(),
    });

    await withServer(ctx, async (port) => {
      const forbidden = await request(port, '/manage-test/api/chat-logs', {
        cookie: signedCookieFor(ctx, admin.id),
      });
      assert.equal(forbidden.status, 403);

      const listed = await request(port, '/manage-test/api/chat-logs?pageSize=10', {
        cookie: signedCookieFor(ctx, superAdmin.id),
      });
      assert.equal(listed.status, 200);
      assert.equal(listed.body.chatLogs.rows[0].id, log.id);

      const exported = await request(port, '/manage-test/api/chat-logs/export', {
        method: 'POST',
        cookie: signedCookieFor(ctx, superAdmin.id),
        body: { ids: [log.id] },
      });
      assert.equal(exported.status, 200);
      assert.match(exported.headers['content-type'], /spreadsheetml/);

      const deleted = await request(port, '/manage-test/api/chat-logs', {
        method: 'DELETE',
        cookie: signedCookieFor(ctx, superAdmin.id),
        body: { ids: [log.id] },
      });
      assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM chat_logs WHERE id = ?').get(log.id).count, 0);
    });
  });
});
