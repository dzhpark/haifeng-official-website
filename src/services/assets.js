const fs = require('node:fs');
const path = require('node:path');

const { createId } = require('../security');

const ALLOWED_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['video/mp4', '.mp4'],
  ['video/quicktime', '.mov'],
]);

function parseBase64Data(input) {
  const rawData = String(input.data || '').trim();
  const match = rawData.match(/^data:([^;,]+);base64,(.*)$/s);

  return {
    dataMimeType: match ? match[1].toLowerCase() : null,
    base64: (match ? match[2] : rawData).replace(/\s/g, ''),
  };
}

function assertValidBase64(base64) {
  if (!base64) {
    throw new Error('file_too_large');
  }

  if (
    base64.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw new Error('invalid_base64');
  }
}

function cleanOriginalName(filename, ext) {
  const raw = String(filename || `upload${ext}`).replace(/[/\\]+/g, path.sep);
  const original = path.basename(raw).normalize('NFC');
  const cleaned = original
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');

  return cleaned || `upload${ext}`;
}

function ensureAllowedType(mimeType) {
  const normalized = String(mimeType || '').toLowerCase();
  const ext = ALLOWED_TYPES.get(normalized);

  if (!ext) {
    throw new Error('unsupported_file_type');
  }

  return { mimeType: normalized, ext };
}

function insertAssetRecord(db, config, asset, finalPath, tempPath, options = {}) {
  try {
    return db.transaction(() => {
      db.prepare(`
        INSERT INTO assets (
          id,
          original_name,
          stored_name,
          url,
          mime_type,
          size,
          uploaded_by,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        asset.id,
        asset.originalName,
        asset.storedName,
        asset.url,
        asset.mimeType,
        asset.size,
        asset.uploadedBy || null,
        asset.createdAt,
      );

      const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(asset.id);
      if (options.afterInsert) {
        options.afterInsert(row);
      }

      fs.renameSync(tempPath, finalPath);
      return row;
    })();
  } catch (error) {
    for (const filePath of [tempPath, finalPath]) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Best-effort cleanup. Preserve the original failure for callers.
      }
    }
    throw error;
  }
}

function createAssetPaths(config, ext) {
  fs.mkdirSync(config.uploadDir, { recursive: true });

  const id = createId('asset');
  const storedName = `${id}${ext}`;
  const finalPath = path.join(config.uploadDir, storedName);

  return {
    id,
    storedName,
    url: `/uploads/${storedName}`,
    finalPath,
    tempPath: `${finalPath}.tmp`,
  };
}

function saveBase64Asset(db, config, input, uploadedBy, options = {}) {
  const mimeType = String(input && input.mimeType ? input.mimeType : '').toLowerCase();
  const allowed = ensureAllowedType(mimeType);

  const parsed = parseBase64Data(input || {});
  if (parsed.dataMimeType && parsed.dataMimeType !== allowed.mimeType) {
    throw new Error('unsupported_file_type');
  }

  assertValidBase64(parsed.base64);
  const buffer = Buffer.from(parsed.base64, 'base64');
  if (!buffer.length || buffer.length > config.maxUploadBytes) {
    throw new Error('file_too_large');
  }

  const paths = createAssetPaths(config, allowed.ext);
  const now = new Date().toISOString();
  const originalName = cleanOriginalName(input.filename, allowed.ext);

  fs.writeFileSync(paths.tempPath, buffer);

  return insertAssetRecord(db, config, {
    id: paths.id,
    originalName,
    storedName: paths.storedName,
    url: paths.url,
    mimeType: allowed.mimeType,
    size: buffer.length,
    uploadedBy,
    createdAt: now,
  }, paths.finalPath, paths.tempPath, options);
}

function saveStreamAsset(db, config, input, uploadedBy, options = {}) {
  const allowed = ensureAllowedType(input && input.mimeType);
  const paths = createAssetPaths(config, allowed.ext);
  const originalName = cleanOriginalName(input.filename, allowed.ext);
  const now = new Date().toISOString();
  let totalBytes = 0;
  let settled = false;

  return new Promise((resolve, reject) => {
    const fail = (error) => {
      if (settled) return;
      settled = true;
      input.stream.destroy();
      writer.destroy();
      try {
        if (fs.existsSync(paths.tempPath)) fs.unlinkSync(paths.tempPath);
      } catch {
        // Best-effort cleanup. Preserve the original failure for callers.
      }
      reject(error);
    };

    const writer = fs.createWriteStream(paths.tempPath);

    input.stream.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > config.maxUploadBytes) {
        fail(new Error('file_too_large'));
      }
    });

    input.stream.on('error', fail);
    writer.on('error', fail);

    writer.on('finish', () => {
      if (settled) return;
      if (!totalBytes) {
        fail(new Error('file_too_large'));
        return;
      }

      try {
        const row = insertAssetRecord(db, config, {
          id: paths.id,
          originalName,
          storedName: paths.storedName,
          url: paths.url,
          mimeType: allowed.mimeType,
          size: totalBytes,
          uploadedBy,
          createdAt: now,
        }, paths.finalPath, paths.tempPath, options);
        settled = true;
        resolve(row);
      } catch (error) {
        fail(error);
      }
    });

    input.stream.pipe(writer);
  });
}

function listAssets(db, config) {
  const uploaded = db.prepare(`
    SELECT
      id,
      original_name,
      url,
      mime_type,
      size,
      created_at
    FROM assets
    ORDER BY created_at DESC
  `).all();

  const defaults = [
    ['asset_default_logo', 'logo.png', '/assets/logo.png', 'image/png'],
    ['asset_default_hero', 'default-hero.jpg', '/assets/default-hero.jpg', 'image/jpeg'],
    ['asset_default_campus', 'default-campus.jpg', '/assets/default-campus.jpg', 'image/jpeg'],
    ['asset_default_building', 'default-building.jpg', '/assets/default-building.jpg', 'image/jpeg'],
  ].map(([id, originalName, url, mimeType]) => ({
    id,
    original_name: originalName,
    url,
    mime_type: mimeType,
    size: 0,
    created_at: '',
    source: 'default',
  }));

  return [
    ...uploaded.map((asset) => ({ ...asset, source: 'upload' })),
    ...defaults,
  ].filter((asset) => asset.url && (!config || asset.url.startsWith('/')));
}

function findUploadedAsset(db, id) {
  return db.prepare('SELECT * FROM assets WHERE id = ?').get(String(id || '').trim());
}

function renameAsset(db, id, originalName) {
  const asset = findUploadedAsset(db, id);
  if (!asset) {
    throw new Error('asset_not_found');
  }

  const ext = path.extname(asset.stored_name) || ALLOWED_TYPES.get(asset.mime_type) || '';
  const cleaned = cleanOriginalName(originalName, ext);

  db.prepare('UPDATE assets SET original_name = ? WHERE id = ?').run(cleaned, asset.id);
  return findUploadedAsset(db, asset.id);
}

function deleteAsset(db, config, id) {
  const asset = findUploadedAsset(db, id);
  if (!asset) {
    throw new Error('asset_not_found');
  }

  const result = db.prepare('DELETE FROM assets WHERE id = ?').run(asset.id);
  const filePath = path.join(config.uploadDir, asset.stored_name);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (error) {
    throw new Error(`asset_file_delete_failed:${error.message}`);
  }

  return result.changes;
}

module.exports = {
  deleteAsset,
  findUploadedAsset,
  listAssets,
  renameAsset,
  saveBase64Asset,
  saveStreamAsset,
};
