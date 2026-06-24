const { createId } = require('../security');

const GRADE_LABELS = [
  ['g1', '一年级', '自然观察与生活启蒙'],
  ['g2', '二年级', '劳动体验与规则意识'],
  ['g3', '三年级', '科学探究与团队协作'],
  ['g4', '四年级', '生态认知与实践表达'],
  ['g5', '五年级', '工程思维与问题解决'],
  ['g6', '六年级', '毕业成长与综合挑战'],
  ['g7', '初一年级', '适应成长与集体建设'],
  ['g8', '初二年级', '社会实践与责任行动'],
  ['g9', '初三年级', '目标管理与考前赋能'],
  ['g10', '高一年级', '生涯探索与自主学习'],
  ['g11', '高二年级', '学科融合与领导力实践'],
];

function defaultCourseProgram() {
  return {
    grades: GRADE_LABELS.map(([id, label, theme], index) => ({
      id,
      label,
      theme,
      overview: `${label}课程围绕“${theme}”展开，结合基地真实场景设计实践任务，帮助学生在体验中形成观察、协作、表达和反思能力。`,
      overviewVideo: '',
      courses: [
        {
          title: `${label}综合实践示范课`,
          summary: '围绕年级特点设计的基地实践课程。',
          description: '课程通过任务驱动、小组协作和现场复盘，让学生在真实情境中完成学习挑战，并把体验转化为可表达、可迁移的成长收获。',
          video: '',
          sort: index + 1,
        },
      ],
    })),
  };
}

function defaultSiteContent() {
  return {
    hero: {
      title: '海丰基地',
      subtitle: '综合实践与研学教育基地',
      description: '面向学校、家长和学生，提供安全、系统、富有体验感的综合实践课程与基地活动服务。',
      image: '/assets/default-hero.jpg',
      video: '',
      primaryButton: '了解课程',
      secondaryButton: '联系基地',
    },
    stats: [
      { label: '覆盖年级', value: '一年级至高二' },
      { label: '课程主题', value: '11个年级体系' },
      { label: '实践场景', value: '多元基地空间' },
    ],
    about: {
      title: '基地简介',
      body: '海丰基地围绕综合实践、劳动教育、研学活动和团队成长，建设适合学校组织开展活动的课程与场地服务。',
    },
    features: [
      {
        title: '课程体系',
        description: '围绕年级特点设计活动主题，兼顾知识、体验与协作。',
      },
      {
        title: '安全管理',
        description: '活动组织、场地动线和应急预案形成完整保障。',
      },
      {
        title: '真实场景',
        description: '依托基地空间开展沉浸式实践，提升参与感。',
      },
    ],
    activities: [],
    videos: [],
    courseProgram: defaultCourseProgram(),
    contact: {
      phone: '0660-0000000',
      address: '广东省海丰基地',
      hours: '周一至周五 09:00-18:00',
      traffic: '团队来访请提前预约',
      mapImage: '',
    },
  };
}

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeCourse(course = {}, index = 0) {
  return {
    title: normalizeText(course.title),
    summary: normalizeText(course.summary || course.description).slice(0, 200),
    description: normalizeText(course.description || course.summary),
    video: normalizeText(course.video),
    sort: Number.isInteger(Number(course.sort)) ? Number(course.sort) : index + 1,
  };
}

function normalizeCourseProgram(courseProgram = {}) {
  const incomingGrades = Array.isArray(courseProgram.grades) ? courseProgram.grades : [];
  const defaults = defaultCourseProgram().grades;

  return {
    grades: defaults.map((defaultGrade) => {
      const incoming = incomingGrades.find((grade) => grade && grade.id === defaultGrade.id) || {};
      const courses = Array.isArray(incoming.courses) ? incoming.courses : defaultGrade.courses;

      return {
        id: defaultGrade.id,
        label: defaultGrade.label,
        theme: normalizeText(incoming.theme) || defaultGrade.theme,
        overview: normalizeText(incoming.overview) || defaultGrade.overview,
        overviewVideo: normalizeText(incoming.overviewVideo),
        courses: courses
          .map(normalizeCourse)
          .filter((course) => course.title && course.description),
      };
    }),
  };
}

function normalizeSiteContent(content = {}) {
  const defaults = defaultSiteContent();
  return {
    ...defaults,
    ...content,
    hero: { ...defaults.hero, ...(content.hero || {}) },
    about: { ...defaults.about, ...(content.about || {}) },
    contact: { ...defaults.contact, ...(content.contact || {}) },
    stats: Array.isArray(content.stats) ? content.stats : defaults.stats,
    features: Array.isArray(content.features) ? content.features : defaults.features,
    activities: Array.isArray(content.activities) ? content.activities : [],
    videos: Array.isArray(content.videos) ? content.videos : [],
    courseProgram: normalizeCourseProgram(content.courseProgram),
  };
}

function validateContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error('content must be an object');
  }

  if (!content.hero || typeof content.hero.title !== 'string' || !content.hero.title.trim()) {
    throw new Error('content.hero.title is required');
  }

  if (
    !content.contact
    || typeof content.contact.phone !== 'string'
    || !content.contact.phone.trim()
  ) {
    throw new Error('content.contact.phone is required');
  }

  if (!Array.isArray(content.features)) {
    throw new Error('content.features must be an array');
  }

  const courseProgram = normalizeCourseProgram(content.courseProgram);
  if (courseProgram.grades.length !== GRADE_LABELS.length) {
    throw new Error('content.courseProgram.grades is invalid');
  }
}

function findContentRow(db) {
  return db
    .prepare('SELECT * FROM site_content ORDER BY updated_at DESC, created_at DESC LIMIT 1')
    .get();
}

function parseContentRow(row) {
  if (!row) {
    return { ...defaultSiteContent(), version_number: 1 };
  }

  return {
    ...normalizeSiteContent(JSON.parse(row.content_json)),
    version_number: row.version_number || 1,
  };
}

function ensureDefaultContent(db) {
  const existing = db.prepare('SELECT id FROM site_content LIMIT 1').get();

  if (existing) {
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO site_content (
      id,
      content_json,
      updated_by,
      created_at,
      updated_at
    ) VALUES (?, ?, ?, ?, ?)
  `).run(
    createId('content'),
    JSON.stringify(defaultSiteContent()),
    null,
    now,
    now,
  );
}

function getSiteContent(db) {
  return parseContentRow(findContentRow(db));
}

function saveSiteContent(db, content, userId) {
  const normalizedContent = normalizeSiteContent(content);
  validateContent(normalizedContent);

  const existing = findContentRow(db);
  const now = new Date().toISOString();
  const contentJson = JSON.stringify(normalizedContent);

  if (existing) {
    db.prepare(`
      UPDATE site_content
      SET content_json = ?,
          updated_by = ?,
          updated_at = ?
      WHERE id = ?
    `).run(contentJson, userId || null, now, existing.id);
  } else {
    db.prepare(`
      INSERT INTO site_content (
        id,
        content_json,
        updated_by,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?)
    `).run(createId('content'), contentJson, userId || null, now, now);
  }

  return getSiteContent(db);
}

/**
 * Save site content with optimistic locking.
 * Throws a version_conflict error with currentContent and currentVersion if the
 * version doesn't match, unless force=true.
 */
function saveSiteContentWithVersion(db, content, userId, expectedVersion, force = false) {
  const normalizedContent = normalizeSiteContent(content);
  validateContent(normalizedContent);

  const existing = findContentRow(db);
  const now = new Date().toISOString();
  const contentJson = JSON.stringify(normalizedContent);

  if (existing) {
    const currentVersion = existing.version_number || 1;

    if (!force && expectedVersion !== undefined && currentVersion !== expectedVersion) {
      const error = new Error('version_conflict');
      error.statusCode = 409;
      error.currentContent = parseContentRow(existing);
      error.currentVersion = currentVersion;
      error.expectedVersion = expectedVersion;
      throw error;
    }

    // Atomic compare-and-swap via WHERE clause
    const result = db.prepare(`
      UPDATE site_content
      SET content_json = ?,
          version_number = version_number + 1,
          updated_by = ?,
          updated_at = ?
      WHERE id = ? AND version_number = ?
    `).run(contentJson, userId || null, now, existing.id, currentVersion);

    if (result.changes === 0) {
      // Concurrent write happened between our read and write
      const refreshed = findContentRow(db);
      const error = new Error('version_conflict');
      error.statusCode = 409;
      error.currentContent = parseContentRow(refreshed);
      error.currentVersion = refreshed.version_number || 1;
      error.expectedVersion = expectedVersion;
      throw error;
    }
  } else {
    // First insert: version_number defaults to 1
    db.prepare(`
      INSERT INTO site_content (
        id,
        content_json,
        version_number,
        updated_by,
        created_at,
        updated_at
      ) VALUES (?, ?, 1, ?, ?, ?)
    `).run(createId('content'), contentJson, userId || null, now, now);
  }

  return getSiteContent(db);
}

module.exports = {
  GRADE_LABELS,
  defaultCourseProgram,
  defaultSiteContent,
  ensureDefaultContent,
  getSiteContent,
  normalizeCourseProgram,
  normalizeSiteContent,
  saveSiteContent,
  saveSiteContentWithVersion,
  validateContent,
};
