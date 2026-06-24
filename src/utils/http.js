const fs = require('node:fs');
const path = require('node:path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function sendError(res, status, error, message) {
  sendJson(res, status, {
    error,
    message: message || error,
  });
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) {
        return;
      }

      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        reject(new Error('body_too_large'));
        return;
      }

      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });

    req.on('error', (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

async function readJson(req, maxBytes = 1048576) {
  const body = await readBody(req, maxBytes);

  if (!body.trim()) {
    return {};
  }

  try {
    return JSON.parse(body);
  } catch {
    throw new Error('invalid_json');
  }
}

function parseCookies(req) {
  const cookies = {};
  const header = req.headers.cookie || '';

  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) {
      continue;
    }

    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();

    if (!name) {
      continue;
    }

    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }

  return cookies;
}

function requestPathToFilePath(root, requestPath) {
  const rootPath = path.resolve(root);
  let decoded;

  try {
    const pathname = new URL(requestPath, 'http://localhost').pathname;
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const relativePath = decoded.replace(/^[/\\]+/, '');
  const normalizedRelativePath = path.normalize(relativePath);

  if (
    normalizedRelativePath.startsWith('..')
    || path.isAbsolute(normalizedRelativePath)
  ) {
    return null;
  }

  const filePath = path.resolve(rootPath, normalizedRelativePath || 'index.html');
  const relativeFromRoot = path.relative(rootPath, filePath);

  if (relativeFromRoot.startsWith('..') || path.isAbsolute(relativeFromRoot)) {
    return null;
  }

  return filePath;
}

function parseRangeHeader(rangeHeader, size) {
  const match = String(rangeHeader || '').match(/^bytes=(\d*)-(\d*)$/);
  if (!match) {
    return null;
  }

  let start;
  let end;
  const rawStart = match[1];
  const rawEnd = match[2];

  if (!rawStart && !rawEnd) {
    return null;
  }

  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) {
      return null;
    }
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }

  if (
    !Number.isInteger(start)
    || !Number.isInteger(end)
    || start < 0
    || end < start
    || start >= size
  ) {
    return null;
  }

  return {
    start,
    end: Math.min(end, size - 1),
  };
}

function serveFile(res, root, requestPath, req = null) {
  const filePath = requestPathToFilePath(root, requestPath);

  if (!filePath) {
    sendError(res, 403, 'forbidden', '禁止访问');
    return false;
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    sendError(res, 404, 'not_found', '未找到');
    return false;
  }

  if (!stat.isFile()) {
    sendError(res, 404, 'not_found', '未找到');
    return false;
  }

  const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const rangeHeader = req && req.headers ? req.headers.range : '';
  if (rangeHeader) {
    const range = parseRangeHeader(rangeHeader, stat.size);

    if (!range) {
      res.writeHead(416, {
        'Content-Range': `bytes */${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': 0,
      });
      res.end();
      return true;
    }

    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Length': range.end - range.start + 1,
      'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath, { start: range.start, end: range.end }).pipe(res);
    return true;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

module.exports = {
  sendJson,
  sendError,
  readJson,
  readBody,
  parseCookies,
  serveFile,
};
