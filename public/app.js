const app = document.querySelector('#app');

const gradeLabels = [
  ['g1', '一年级'],
  ['g2', '二年级'],
  ['g3', '三年级'],
  ['g4', '四年级'],
  ['g5', '五年级'],
  ['g6', '六年级'],
  ['g7', '初一年级'],
  ['g8', '初二年级'],
  ['g9', '初三年级'],
  ['g10', '高一年级'],
  ['g11', '高二年级'],
];

const fallbackSite = {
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
    { label: '课程体系', value: '11个年级主题' },
    { label: '实践场景', value: '多元基地空间' },
  ],
  about: {
    title: '基地简介',
    body: '海丰基地围绕综合实践、劳动教育、研学活动和团队成长，建设适合学校组织开展活动的课程与场地服务。',
  },
  features: [
    { title: '课程体系', description: '围绕年级特点设计活动主题，兼顾知识、体验与协作。' },
    { title: '安全管理', description: '活动组织、场地动线和应急预案形成完整保障。' },
    { title: '真实场景', description: '依托基地空间开展沉浸式实践，提升参与感。' },
  ],
  courseProgram: {
    grades: gradeLabels.map(([id, label]) => ({
      id,
      label,
      theme: `${label}综合实践课程`,
      overview: '课程结合基地真实场景，以任务驱动、小组协作和现场复盘帮助学生完成实践学习。',
      overviewVideo: '',
      courses: [
        {
          title: `${label}示范课程`,
          summary: '适合年级特点的实践活动。',
          description: '课程通过观察、体验、协作和表达，让学生在真实情境中完成学习挑战。',
          video: '',
        },
      ],
    })),
  },
  contact: {
    phone: 'service@example.com',
    address: '广东省海丰基地',
    hours: '周一至周五 09:00-18:00',
    traffic: '活动安排、商业合作等请提前联系。',
    mapImage: '',
  },
};

const state = {
  site: null,
  activeGrade: 'g1',
  conversationId: '',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function hasDisplayableMedia(value) {
  const url = String(value || '').trim();
  return Boolean(url);
}

function renderLazyVideo(url, frameClass = '') {
  return `
    <div class="media-frame lazy-video-frame ${frameClass}" data-video-src="${escapeHtml(url)}" data-video-state="idle">
      <video class="responsive-video" controls preload="metadata"></video>
      <div class="lazy-video-overlay">
        <button class="button primary lazy-video-load" type="button">点击加载视频</button>
        <p class="lazy-video-status">视频较大，点击后开始加载</p>
      </div>
    </div>
  `;
}

function mergeSite(site = {}) {
  return {
    ...fallbackSite,
    ...site,
    hero: { ...fallbackSite.hero, ...(site.hero || {}) },
    about: { ...fallbackSite.about, ...(site.about || {}) },
    contact: { ...fallbackSite.contact, ...(site.contact || {}) },
    stats: Array.isArray(site.stats) && site.stats.length ? site.stats : fallbackSite.stats,
    features: Array.isArray(site.features) && site.features.length ? site.features : fallbackSite.features,
    courseProgram: site.courseProgram || fallbackSite.courseProgram,
  };
}

function renderSite(site) {
  state.site = mergeSite(site);
  state.activeGrade = state.site.courseProgram.grades[0]?.id || 'g1';
  app.innerHTML = `
    ${renderHero(state.site)}
    ${renderHeroVideo(state.site)}
    ${renderAbout(state.site)}
    ${renderFeatures(state.site)}
    ${renderCourses(state.site)}
    ${renderChatSection()}
    ${renderContact(state.site)}
    <div id="courseModal" class="modal hidden" role="dialog" aria-modal="true"></div>
  `;
  bindPublicEvents();
  bindLazyVideos(app);
  bindResponsiveVideos(app);
}

function renderHero(site) {
  const hero = site.hero;
  const heroImage = hasDisplayableMedia(hero.image) ? hero.image : '';
  return `
    <section class="hero ${heroImage ? '' : 'no-media'}">
      <div class="hero-copy">
        <p class="eyebrow">${escapeHtml(hero.subtitle)}</p>
        <h1>${escapeHtml(hero.title)}</h1>
        <p class="hero-desc">${escapeHtml(hero.description)}</p>
        <div class="hero-actions">
          <a class="button primary" href="#activities">${escapeHtml(hero.primaryButton)}</a>
          <a class="button" href="#chat">智能咨询</a>
          <a class="button secondary" href="#contact">${escapeHtml(hero.secondaryButton)}</a>
        </div>
      </div>
      ${heroImage ? `<div class="hero-media">
        <img src="${escapeHtml(hero.image)}" alt="${escapeHtml(hero.title)}实景">
      </div>` : ''}
      <div class="stats-band">
        ${site.stats.map((stat) => `
          <div>
            <strong>${escapeHtml(stat.value)}</strong>
            <span>${escapeHtml(stat.label)}</span>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

function renderHeroVideo(site) {
  const hero = site.hero || {};
  if (!hasDisplayableMedia(hero.video)) return '';

  return `
    <section class="section hero-video-section" id="intro-video">
      <div class="section-head">
        <div>
          <p class="section-kicker">Video</p>
          <h2>基地介绍视频</h2>
        </div>
      </div>
      ${renderLazyVideo(hero.video, 'wide-video')}
    </section>
  `;
}

function renderAbout(site) {
  const videos = Array.isArray(site.videos) ? site.videos : [];
  const colCount = Math.min(Math.max(videos.length, 0), 3);
  const videoGridHtml = videos.length > 0 ? `
    <div class="about-video-section">
      <div class="video-grid" data-cols="${colCount}">
        ${videos.map((video) => `
          <div class="video-grid-item">
            ${renderLazyVideo(video.url, 'about-video-frame')}
            ${video.title ? `<p class="video-grid-title">${escapeHtml(video.title)}</p>` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  ` : '';

  return `
    <section class="section split-section" id="about">
      <div>
        <p class="section-kicker">About</p>
        <h2>${escapeHtml(site.about.title)}</h2>
      </div>
      <div>
        <p>${escapeHtml(site.about.body)}</p>
        ${videoGridHtml}
      </div>
    </section>
  `;
}

function renderFeatures(site) {
  return `
    <section class="section">
      <div class="section-head">
        <p class="section-kicker">Strengths</p>
        <h2>基地特色</h2>
      </div>
      <div class="feature-grid">
        ${site.features.map((feature, index) => `
          <article class="feature-item">
            <span>${String(index + 1).padStart(2, '0')}</span>
            <h3>${escapeHtml(feature.title)}</h3>
            <p>${escapeHtml(feature.description || feature.body || '')}</p>
          </article>
        `).join('')}
      </div>
    </section>
  `;
}

function renderCourses(site) {
  const grades = site.courseProgram.grades || [];
  return `
    <section class="section course-section" id="activities">
      <div class="section-head">
        <p class="section-kicker">Courses</p>
        <h2>课程活动</h2>
      </div>
      <div class="grade-tabs" role="tablist">
        ${grades.map((grade, index) => `
          <button class="grade-tab ${index === 0 ? 'active' : ''}" data-grade-id="${escapeHtml(grade.id)}" type="button">
            ${escapeHtml(grade.label)}
          </button>
        `).join('')}
      </div>
      <div id="gradePanel" class="grade-panel"></div>
    </section>
  `;
}

function renderGradePanel() {
  const grade = state.site.courseProgram.grades.find((item) => item.id === state.activeGrade)
    || state.site.courseProgram.grades[0];
  const panel = document.querySelector('#gradePanel');
  if (!grade || !panel) return;

  panel.innerHTML = `
    <div class="grade-intro">
      <div>
        <p class="section-kicker">${escapeHtml(grade.label)}</p>
        <h3>${escapeHtml(grade.theme)}</h3>
        <p>${escapeHtml(grade.overview)}</p>
      </div>
      ${hasDisplayableMedia(grade.overviewVideo) ? renderLazyVideo(grade.overviewVideo, 'grade-video-frame') : ''}
    </div>
    <div class="course-grid">
      ${(grade.courses || []).map((course, index) => `
        <button class="course-card" type="button" data-course-index="${index}">
          <span>${String(index + 1).padStart(2, '0')}</span>
          <strong>${escapeHtml(course.title)}</strong>
          <em>${escapeHtml(course.summary || course.description || '')}</em>
        </button>
      `).join('')}
    </div>
  `;

  panel.querySelectorAll('.course-card').forEach((card) => {
    card.addEventListener('click', () => openCourseModal(grade.courses[Number(card.dataset.courseIndex)]));
  });
  bindLazyVideos(panel);
  bindResponsiveVideos(panel);
}

function renderChatSection() {
  return `
    <section class="section chat-section" id="chat">
      <div class="section-head">
        <div>
          <p class="section-kicker">AI Consultation</p>
          <h2>智能咨询</h2>
        </div>
        <p>在线了解课程、预约安排和基地服务，历史对话可在窗口内滑动查看。</p>
      </div>
      <article class="chat-panel">
        <div id="chatMessages" class="chat-messages">
          <p class="assistant-message">您好，请输入您想了解的课程、预约或基地服务问题。</p>
        </div>
        <form id="chatForm" class="inline-form">
          <input name="question" placeholder="请输入咨询问题" autocomplete="off" required>
          <button class="button primary" type="submit">发送</button>
        </form>
        <p id="chatMessage" class="form-message"></p>
      </article>
    </section>
  `;
}

function renderContact(site) {
  const mapImage = hasDisplayableMedia(site.contact.mapImage) ? site.contact.mapImage : '';

  return `
    <section class="section contact-section" id="contact">
      <div class="contact-info">
        <p class="section-kicker">Contact</p>
        <h2>联系我们</h2>
        <p>${escapeHtml(site.contact.traffic)}</p>
        <dl class="contact-list">
          <div><dt>邮箱</dt><dd>${escapeHtml(site.contact.phone)}</dd></div>
          <div><dt>地址</dt><dd>${escapeHtml(site.contact.address)}</dd></div>
          <div><dt>开放时间</dt><dd>${escapeHtml(site.contact.hours)}</dd></div>
        </dl>
        ${mapImage ? `<img class="contact-map" src="${escapeHtml(mapImage)}" alt="基地位置图片">` : ''}
      </div>
      <article class="feedback-panel">
        <h3>问题反馈</h3>
        <form id="feedbackForm" class="stack-form">
          <label><span>问题类型</span><input name="type" placeholder="例如：课程咨询、投诉建议、预约问题" required></label>
          <label><span>联系方式</span><input name="contact" placeholder="手机号或微信" required></label>
          <label><span>问题描述</span><textarea name="description" rows="4" required></textarea></label>
          <button class="button secondary" type="submit">提交反馈</button>
        </form>
        <p id="feedbackMessage" class="form-message"></p>
      </article>
    </section>
  `;
}

function bindPublicEvents() {
  renderGradePanel();

  document.querySelectorAll('.grade-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.activeGrade = tab.dataset.gradeId;
      document.querySelectorAll('.grade-tab').forEach((item) => item.classList.toggle('active', item === tab));
      renderGradePanel();
    });
  });

  document.querySelector('#chatForm')?.addEventListener('submit', handleChatSubmit);
  document.querySelector('#feedbackForm')?.addEventListener('submit', handleFeedbackSubmit);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeCourseModal();
  });
}

function bindResponsiveVideos(root = document) {
  root.querySelectorAll('video.responsive-video').forEach((video) => {
    const applyOrientation = () => {
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      if (!width || !height) return;

      const orientation = height > width * 1.08
        ? 'portrait'
        : width > height * 1.08
          ? 'landscape'
          : 'square';
      const frame = video.closest('.media-frame') || video;
      frame.dataset.orientation = orientation;
      video.dataset.mediaOrientation = orientation;
      video.setAttribute('data-media-orientation', orientation);
    };

    if (video.readyState >= 1) {
      applyOrientation();
    } else {
      video.addEventListener('loadedmetadata', applyOrientation, { once: true });
    }
  });
}

function bindLazyVideos(root = document) {
  root.querySelectorAll('.media-frame[data-video-src]').forEach((frame) => {
    if (frame.dataset.lazyVideoBound === 'true') return;
    frame.dataset.lazyVideoBound = 'true';

    const video = frame.querySelector('video.responsive-video');
    const button = frame.querySelector('.lazy-video-load');
    const status = frame.querySelector('.lazy-video-status');
    const source = frame.dataset.videoSrc || '';
    if (!video || !button || !source) return;

    const setState = (state, message) => {
      frame.dataset.videoState = state;
      if (status) status.textContent = message;
    };

    button.addEventListener('click', () => {
      if (video.src) {
        video.play().catch(() => {});
        return;
      }

      setState('loading', '正在加载视频，请稍候...');
      video.src = source;
      video.load();
      video.play().catch(() => {});
    });

    video.addEventListener('loadedmetadata', () => {
      setState('ready', '视频已准备播放');
    });
    video.addEventListener('canplay', () => {
      setState('ready', '视频已准备播放');
    });
    video.addEventListener('waiting', () => {
      setState('loading', '网络较慢，正在缓冲...');
    });
    video.addEventListener('error', () => {
      setState('error', '视频加载失败，请稍后重试');
    });
  });
}

function openCourseModal(course) {
  const modal = document.querySelector('#courseModal');
  if (!course || !modal) return;

  modal.innerHTML = `
    <div class="modal-backdrop" data-close-modal></div>
    <article class="modal-card">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭">x</button>
      <p class="section-kicker">Course</p>
      <h3>${escapeHtml(course.title)}</h3>
      <p class="course-summary">${escapeHtml(course.summary || '')}</p>
      <p>${escapeHtml(course.description || '')}</p>
      ${hasDisplayableMedia(course.video) ? renderLazyVideo(course.video, 'modal-video-frame') : ''}
    </article>
  `;
  modal.classList.remove('hidden');
  modal.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', closeCourseModal));
  bindLazyVideos(modal);
  bindResponsiveVideos(modal);
}

function closeCourseModal() {
  document.querySelector('#courseModal')?.classList.add('hidden');
}

async function handleChatSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const question = form.elements.question.value.trim();
  if (!question) return;

  appendChat('user', question);
  form.elements.question.value = '';
  showMessage('#chatMessage', '正在咨询知识库...', '');

  try {
    const response = await fetch('/api/public/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, conversationId: state.conversationId }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || data.error || '咨询失败');
    state.conversationId = data.conversationId || state.conversationId;
    appendChat('assistant', data.answer);
    showMessage('#chatMessage', '', '');
  } catch (error) {
    appendChat('assistant', '当前智能咨询暂不可用，请稍后再试，或提交问题反馈。');
    showMessage('#chatMessage', error.message, 'error');
  }
}

function appendChat(role, text) {
  const messages = document.querySelector('#chatMessages');
  const item = document.createElement('p');
  item.className = role === 'user' ? 'user-message' : 'assistant-message';
  item.textContent = text;
  messages.appendChild(item);
  messages.scrollTop = messages.scrollHeight;
}

async function handleFeedbackSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const body = Object.fromEntries(new FormData(form).entries());

  try {
    const response = await fetch('/api/public/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (response.status === 429 && data.error === 'feedback_daily_limit_reached') {
      throw new Error('反馈次数已达上限，基地正快马加鞭为您处理之前的问题，请明天再试试提交别的吧~');
    }
    if (!response.ok) throw new Error(data.message || data.error || '提交失败');
    form.reset();
    window.alert('反馈已提交，工作人员会根据联系方式跟进。');
  } catch (error) {
    window.alert(`提交失败：${error.message}`);
  }
}

function showMessage(selector, message, type) {
  const element = document.querySelector(selector);
  if (!element) return;
  element.textContent = message;
  element.className = `form-message ${type || ''}`;
}

async function init() {
  try {
    const response = await fetch('/api/public/site');
    if (!response.ok) throw new Error('load_failed');
    const data = await response.json();
    renderSite(data.site || fallbackSite);
  } catch {
    renderSite(fallbackSite);
  }
}

init();
