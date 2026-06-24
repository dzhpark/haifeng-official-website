const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const { initializeSchema } = require('../src/schema');
const {
  getSiteContent,
  saveSiteContent,
} = require('../src/services/content');
const { createTestContext } = require('./helpers/test-app');

test('getSiteContent returns default site content after schema initialization', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);

    const site = getSiteContent(ctx.db);

    assert.equal(site.hero.title, '海丰基地');
    assert.match(site.hero.subtitle, /综合实践/);
    assert.ok(site.features.some((feature) => /安全/.test(`${feature.title}${feature.description || feature.body || ''}`)));
    assert.ok(Array.isArray(site.features));
    assert.equal(site.courseProgram.grades.length, 11);
    assert.equal(site.courseProgram.grades[0].id, 'g1');
    assert.equal(site.courseProgram.grades[10].label, '高二年级');
    assert.ok(site.courseProgram.grades.every((grade) => Array.isArray(grade.courses)));
  } finally {
    ctx.cleanup();
  }
});

test('saveSiteContent persists updated content', () => {
  const ctx = createTestContext();
  try {
    initializeSchema(ctx.db, ctx.config);
    const initial = getSiteContent(ctx.db);
    const updated = {
      ...initial,
      hero: {
        ...initial.hero,
        title: 'Updated Haifeng',
      },
      contact: {
        ...initial.contact,
        phone: '13900000000',
      },
    };
    const user = ctx.db.prepare('SELECT id FROM users WHERE role = ?').get('super_admin');

    const saved = saveSiteContent(ctx.db, updated, user.id);
    const found = getSiteContent(ctx.db);

    assert.equal(saved.hero.title, 'Updated Haifeng');
    assert.equal(saved.contact.phone, '13900000000');
    assert.deepEqual(found, saved);
  } finally {
    ctx.cleanup();
  }
});

test('public frontend hides empty media placeholders and shows chat shortcut', () => {
  const script = fs.readFileSync('public/app.js', 'utf8');

  assert.match(script, /href="#activities"[\s\S]*href="#chat"[\s\S]*href="#contact"/);
  assert.doesNotMatch(script, /每个 IP 每天最多提交 3 次问题反馈。/);
  assert.match(script, /反馈次数已达上限，基地正快马加鞭为您处理之前的问题，请明天再试试提交别的吧~/);
  assert.doesNotMatch(script, /后台可配置基地介绍视频/);
  assert.doesNotMatch(script, /年级介绍视频可在后台配置/);
});

test('public frontend renders selected uploaded media material', () => {
  const script = fs.readFileSync('public/app.js', 'utf8');

  assert.match(script, /function hasDisplayableMedia/);
  assert.match(script, /return Boolean\(url\)/);
  assert.match(script, /const mapImage = hasDisplayableMedia\(site\.contact\.mapImage\)/);
  assert.match(script, /<img class="contact-map"/);
});

test('public frontend keeps configured default hero image visible', () => {
  const script = fs.readFileSync('public/app.js', 'utf8');

  assert.match(script, /image: '\/assets\/default-hero\.jpg'/);
  assert.doesNotMatch(script, /!url\.startsWith\('\/assets\/default-'\)/);
  assert.match(script, /const heroImage = hasDisplayableMedia\(hero\.image\)/);
});

test('public videos adapt display frame to media orientation', () => {
  const script = fs.readFileSync('public/app.js', 'utf8');
  const styles = fs.readFileSync('public/styles.css', 'utf8');

  assert.match(script, /function bindResponsiveVideos/);
  assert.match(script, /video\.videoWidth/);
  assert.match(script, /video\.videoHeight/);
  assert.match(script, /media-orientation/);
  assert.match(styles, /\.media-frame\[data-orientation="portrait"\]/);
  assert.match(styles, /\.media-frame\[data-orientation="landscape"\]/);
  assert.match(styles, /\.responsive-video/);
});

test('public videos load on demand with visible loading states', () => {
  const script = fs.readFileSync('public/app.js', 'utf8');
  const styles = fs.readFileSync('public/styles.css', 'utf8');

  assert.match(script, /function renderLazyVideo/);
  assert.match(script, /data-video-src=/);
  assert.match(script, /function bindLazyVideos/);
  assert.match(script, /video\.src = source/);
  assert.match(script, /video\.load\(\)/);
  assert.match(script, /video\.play\(\)\.catch/);
  assert.match(script, /frame\.dataset\.videoState = state/);
  assert.match(script, /setState\('loading'/);
  assert.match(script, /setState\('error'/);
  assert.match(styles, /\.lazy-video-overlay/);
  assert.match(styles, /\.media-frame\[data-video-state="loading"\]/);
});

test('admin course add keeps the current grade editor open', () => {
  const script = fs.readFileSync('public/admin.js', 'utf8');

  assert.match(script, /renderCourseEditor\(state\.site\.courseProgram\.grades,\s*\{\s*openGradeId:/);
  assert.match(script, /<details class="grade-editor"\s+\$\{isOpen \? 'open' : ''\}>/);
});

test('admin upload UI exposes progress and asset management actions', () => {
  const html = fs.readFileSync('public/admin.html', 'utf8');
  const script = fs.readFileSync('public/admin.js', 'utf8');

  assert.match(html, /id="uploadProgress"/);
  assert.match(script, /XMLHttpRequest/);
  assert.match(script, /xhr\.upload\.addEventListener\('progress'/);
  assert.match(script, /function renameAsset/);
  assert.match(script, /function deleteAsset/);
  assert.match(script, /data-asset-action="rename"/);
  assert.match(script, /data-asset-action="delete"/);
  assert.match(script, /formatUploadError/);
});
