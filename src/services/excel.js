const xlsx = require('xlsx');

function buildWorkbookBuffer(sheetName, rows) {
  const workbook = xlsx.utils.book_new();
  const worksheet = xlsx.utils.json_to_sheet(rows);
  xlsx.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || 'Sheet1');
  return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function writeXlsxResponse(res, filename, buffer) {
  const safeFilename = String(filename || 'export.xlsx').replace(/[^\w.-]+/g, '_');
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${safeFilename}"`,
    'Content-Length': buffer.length,
  });
  res.end(buffer);
}

module.exports = {
  buildWorkbookBuffer,
  writeXlsxResponse,
};
