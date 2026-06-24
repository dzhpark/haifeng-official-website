const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const test = require('node:test');

const {
  parseCookies,
  readBody,
  serveFile,
} = require('../src/utils/http');

function createResponse() {
  return {
    status: undefined,
    headers: undefined,
    body: '',
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(chunk = '') {
      this.body += chunk;
    },
  };
}

test('parseCookies decodes values and keeps malformed values without throwing', () => {
  const req = {
    headers: {
      cookie: 'plain=value; encoded=%E4%B8%AD%E6%96%87; malformed=%E0%A4%A',
    },
  };

  assert.deepEqual(parseCookies(req), {
    plain: 'value',
    encoded: '中文',
    malformed: '%E0%A4%A',
  });
});

test('readBody rejects body_too_large without destroying the request', async () => {
  const req = new PassThrough();
  let destroyCalled = false;
  req.destroy = () => {
    destroyCalled = true;
    return req;
  };

  const body = readBody(req, 2);
  req.write(Buffer.from('abc'));
  req.end(Buffer.from('def'));

  await assert.rejects(body, /body_too_large/);
  assert.equal(destroyCalled, false);
});

test('serveFile blocks path traversal attempts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baseip-http-'));
  const res = createResponse();
  try {
    const served = serveFile(res, root, '/..%2fsecret.txt');

    assert.equal(served, false);
    assert.equal(res.status, 403);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('serveFile handles malformed percent encoding without throwing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baseip-http-'));
  const res = createResponse();
  try {
    let served;
    assert.doesNotThrow(() => {
      served = serveFile(res, root, '/%E0%A4%A');
    });

    assert.equal(served, false);
    assert.ok(res.status === 400 || res.status === 403);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
