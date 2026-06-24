const state = {
  user: null,
  site: null,
  assets: [],
  basePath: window.location.pathname.replace(/\/+$/, ''),
  feedbackStatus: 'pending',
  chatPage: 1,
  chatPageSize: 10,
  chatTotal: 0,
  resourceTarget: null,
  videoCounter: 0,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

async function api(path, options = {}) {
  const response = await fetch(`${state.basePath}/api${path}`, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || data.message || '请求失败');
    if (data.currentContent) {
      error.currentContent = data.currentContent;
      error.currentVersion = data.currentVersion;
    }
    throw error;
  }
  return data;
}

async function downloadApi(path, body) {
  const response = await fetch(`${state.basePath}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const blob = await response.blob();
  if (!response.ok) throw new Error(await blob.text() || '导出失败');
  const match = (response.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = match ? match[1] : 'export.xlsx';
  link.click();
  URL.revokeObjectURL(url);
}

async function confirmSuccess(message, refresh) {
  showToast(message, 'success');
  if (refresh) await refresh();
}

function confirmFailure(prefix, error) {
  showToast(`${prefix}：${error.message}`, 'error', 5000);
}

// Toast notification system (macOS style)
function showToast(message, type = 'success', duration = 3000) {
  const existing = $('#toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'toast';
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('toast-visible'));

  setTimeout(() => {
    toast.classList.remove('toast-visible');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

async function init() {
  bindEvents();
  try {
    const { user } = await api('/me');
    await enterDashboard(user);
  } catch {
    $('#loginView').classList.remove('hidden');
  }
}

function bindEvents() {
  $('#loginForm').addEventListener('submit', handleLogin);
  $('#logoutButton').addEventListener('click', handleLogout);
  $('#saveContentButton').addEventListener('click', saveContent);
  $('#uploadForm').addEventListener('submit', uploadAsset);
  $('#refreshAssetsButton').addEventListener('click', loadAssets);
  $('#createUserForm').addEventListener('submit', createUser);
  $('#changePasswordForm').addEventListener('submit', changeOwnPassword);
  $('#handleFeedbackButton').addEventListener('click', handleFeedback);
  $('#exportFeedbackButton').addEventListener('click', exportFeedback);
  $('#deleteFeedbackButton').addEventListener('click', deleteFeedback);
  $('#loadChatButton').addEventListener('click', () => {
    state.chatPage = 1;
    loadChatLogs();
  });
  $('#exportChatButton').addEventListener('click', exportChatLogs);
  $('#deleteChatButton').addEventListener('click', deleteChatLogs);
  $('#prevChatPage').addEventListener('click', () => changeChatPage(-1));
  $('#nextChatPage').addEventListener('click', () => changeChatPage(1));
  $('#chatPageSize').addEventListener('change', () => {
    state.chatPageSize = Number($('#chatPageSize').value) || 10;
    state.chatPage = 1;
    loadChatLogs();
  });
  $('#selectAllChat').addEventListener('change', (event) => {
    $$('#chatLogList input[type="checkbox"]').forEach((box) => { box.checked = event.target.checked; });
  });
  $$('[data-close-resource]').forEach((item) => item.addEventListener('click', closeResourceModal));
  $$('.nav-button[data-view]').forEach((button) => {
    button.addEventListener('click', () => switchView(button.dataset.view));
  });
  $$('[data-feedback-status]').forEach((button) => {
    button.addEventListener('click', () => {
      state.feedbackStatus = button.dataset.feedbackStatus;
      loadFeedback();
    });
  });
  document.addEventListener('click', handleDynamicClick);
  $('#addVideoButton')?.addEventListener('click', addVideoItem);
}

function handleDynamicClick(event) {
  const resourceButton = event.target.closest('[data-resource-target]');
  if (resourceButton) {
    openResourceModal(resourceButton.dataset.resourceTarget, resourceButton.dataset.resourceKind || 'all');
    return;
  }

  const addCourse = event.target.closest('[data-add-course]');
  if (addCourse) {
    persistCourseEditorToState();
    const grade = findGrade(addCourse.dataset.addCourse);
    if (!grade) return;
    grade.courses.push({ title: '新课程', summary: '', description: '', video: '', sort: grade.courses.length + 1 });
    renderCourseEditor(state.site.courseProgram.grades, { openGradeId: grade.id });
    return;
  }

  const courseAction = event.target.closest('[data-course-action]');
  if (courseAction) {
    mutateCourse(courseAction.dataset.gradeId, Number(courseAction.dataset.courseIndex), courseAction.dataset.courseAction);
    return;
  }

  const assetAction = event.target.closest('[data-asset-action]');
  if (assetAction) {
    if (assetAction.dataset.assetAction === 'rename') {
      renameAsset(assetAction.dataset.assetId);
      return;
    }
    if (assetAction.dataset.assetAction === 'delete') {
      deleteAsset(assetAction.dataset.assetId);
    }
    return;
  }

  const videoDelete = event.target.closest('[data-video-action="delete"]');
  if (videoDelete) {
    const index = Number(videoDelete.dataset.videoIndex);
    const videos = state.site.videos || [];
    videos.splice(index, 1);
    renderVideoConfig();
    return;
  }

  const videoResourceSelect = event.target.closest('[data-select-video-resource]');
  if (videoResourceSelect) {
    const index = Number(videoResourceSelect.dataset.selectVideoResource);
    openResourceModalForVideo(index);
    return;
  }
}

async function handleLogin(event) {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    const { user } = await api('/login', { method: 'POST', body });
    await enterDashboard(user);
  } catch (error) {
    $('#loginMessage').textContent = error.message;
    confirmFailure('登录失败', error);
  }
}

async function handleLogout() {
  await api('/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  $('#dashboard').classList.add('hidden');
  $('#loginView').classList.remove('hidden');
}

async function enterDashboard(user) {
  state.user = user;
  $('#currentUser').textContent = `${user.nickname} / ${user.role === 'super_admin' ? '最高权限管理员' : '管理员'}`;
  $('#loginView').classList.add('hidden');
  $('#dashboard').classList.remove('hidden');
  $('#accountNav').classList.toggle('hidden', user.role !== 'super_admin');
  $('#chatNav').classList.toggle('hidden', user.role !== 'super_admin');
  $('#deleteFeedbackButton').classList.toggle('hidden', user.role !== 'super_admin');
  await refreshDashboard();
}

async function refreshDashboard() {
  await Promise.all([loadAssets(), loadContent(), loadFeedback()]);
  if (state.user?.role === 'super_admin') {
    await loadUsers();
    await loadChatLogs();
  }
}

function switchView(viewId) {
  $$('.view').forEach((view) => view.classList.toggle('hidden', view.id !== viewId));
  $$('.nav-button[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === viewId));
  $('#saveContentButton').classList.toggle('hidden', viewId !== 'contentView');
  $('#viewTitle').textContent = {
    contentView: '内容管理',
    assetView: '媒体上传',
    feedbackView: '问题反馈',
    chatView: '咨询记录',
    accountView: '账户管理',
    profileView: '当前账号',
  }[viewId] || '后台';
}

async function loadAssets() {
  const { assets } = await api('/assets');
  state.assets = assets || [];
  renderAssetList();
}

async function loadContent() {
  const { site } = await api('/content');
  state.site = site;
  fillContentForm(site);
}

function fillContentForm(site) {
  const form = $('#contentForm');
  setValue(form, 'hero.title', site.hero.title);
  setValue(form, 'hero.subtitle', site.hero.subtitle);
  setValue(form, 'hero.description', site.hero.description);
  setValue(form, 'hero.image', site.hero.image);
  setValue(form, 'hero.video', site.hero.video || '');
  setValue(form, 'hero.primaryButton', site.hero.primaryButton);
  setValue(form, 'hero.secondaryButton', site.hero.secondaryButton);
  setValue(form, 'about.title', site.about.title);
  setValue(form, 'about.body', site.about.body);
  setValue(form, 'statsText', (site.stats || []).map((item) => `${item.label} | ${item.value}`).join('\n'));
  setValue(form, 'featuresText', (site.features || []).map((item) => `${item.title} | ${item.description || item.body || ''}`).join('\n'));
  setValue(form, 'contact.phone', site.contact.phone);
  setValue(form, 'contact.address', site.contact.address);
  setValue(form, 'contact.hours', site.contact.hours);
  setValue(form, 'contact.traffic', site.contact.traffic);
  setValue(form, 'contact.mapImage', site.contact.mapImage || '');
  renderCourseEditor(site.courseProgram?.grades || []);
  renderVideoConfig();
}

function setValue(form, name, value) {
  if (form.elements[name]) form.elements[name].value = value || '';
}

// Video configuration
function renderVideoConfig() {
  const list = $('#videoList');
  if (!list) return;
  const videos = state.site.videos || [];
  list.innerHTML = videos.map((video, index) => `
    <div class="video-config-item">
      <div class="video-config-preview">
        <span class="video-indicator">${video.url ? '视频' : '未选择'}</span>
      </div>
      <div class="video-config-fields">
        <div class="resource-field">
          <input name="videos.${index}.url" value="${escapeHtml(video.url || '')}" readonly placeholder="选择视频资源">
          <button class="button" type="button" data-select-video-resource="${index}">选择</button>
        </div>
        <label class="inline-label">
          <span>视频名称</span>
          <input name="videos.${index}.title" value="${escapeHtml(video.title || '')}" placeholder="视频底部显示的名称">
        </label>
      </div>
      <button class="button danger video-remove-btn" type="button" data-video-action="delete" data-video-index="${index}">删除</button>
    </div>
  `).join('') || '<p class="muted" style="margin:0;padding:8px 0;">暂无视频，点击下方按钮添加</p>';
}

function addVideoItem() {
  const videos = state.site.videos || [];
  videos.push({ url: '', title: '' });
  state.site.videos = videos;
  renderVideoConfig();
}

function openResourceModalForVideo(index) {
  state.resourceTarget = `videos.${index}.url`;
  const allowed = state.assets.filter((asset) => asset.mime_type.startsWith('video/'));
  $('#resourceList').innerHTML = allowed.map((asset) => `
    <button class="resource-option" type="button" data-resource-url="${escapeHtml(asset.url)}">
      ${asset.mime_type.startsWith('image/') ? `<img src="${escapeHtml(asset.url)}" alt="">` : '<span class="resource-video">视频</span>'}
      <strong>${escapeHtml(asset.original_name)}</strong>
      <em>${escapeHtml(asset.url)}</em>
    </button>
  `).join('') || '<p class="muted">暂无可选视频，请先上传。</p>';
  $('#resourceList').querySelectorAll('[data-resource-url]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = $('#contentForm').elements[state.resourceTarget];
      if (input) input.value = button.dataset.resourceUrl;
      closeResourceModal();
      // Refresh video config to update preview
      const index = Number(state.resourceTarget.match(/videos\.(\d+)\.url/)?.[1] || 0);
      const videos = state.site.videos || [];
      if (videos[index]) {
        videos[index].url = button.dataset.resourceUrl;
        renderVideoConfig();
      }
    });
  });
  $('#resourceModal').classList.remove('hidden');
}

function collectVideosFromForm() {
  const form = $('#contentForm');
  const videos = [];
  let index = 0;
  while (form.elements[`videos.${index}.url`]) {
    const url = form.elements[`videos.${index}.url`].value.trim();
    const title = form.elements[`videos.${index}.title`]?.value.trim() || '';
    if (url) {
      videos.push({ url, title, sort: index + 1 });
    }
    index++;
  }
  return videos;
}

function renderCourseEditor(grades, options = {}) {
  const openGradeIds = new Set(options.openGradeIds || getOpenGradeIds());
  if (options.openGradeId) openGradeIds.add(options.openGradeId);

  $('#courseEditor').innerHTML = grades.map((grade) => {
    const isOpen = openGradeIds.has(grade.id);
    return `
    <details class="grade-editor" ${isOpen ? 'open' : ''}>
      <summary>${escapeHtml(grade.label)} / ${escapeHtml(grade.theme || '')}</summary>
      <label><span>年级课程主题</span><input name="grade.${grade.id}.theme" value="${escapeHtml(grade.theme || '')}"></label>
      <label><span>总介绍文段</span><textarea name="grade.${grade.id}.overview">${escapeHtml(grade.overview || '')}</textarea></label>
      <label><span>总介绍视频</span><div class="resource-field"><input name="grade.${grade.id}.overviewVideo" value="${escapeHtml(grade.overviewVideo || '')}" readonly><button class="button" type="button" data-resource-target="grade.${grade.id}.overviewVideo" data-resource-kind="video">选择</button></div></label>
      <div class="course-list">
        ${(grade.courses || []).map((course, index) => renderCourseItem(grade.id, course, index)).join('')}
      </div>
      <button class="button" type="button" data-add-course="${grade.id}">添加课程</button>
    </details>
  `;
  }).join('');
}

function getOpenGradeIds() {
  return $$('#courseEditor .grade-editor[open]')
    .map((details) => details.querySelector('[data-add-course]')?.dataset.addCourse)
    .filter(Boolean);
}

function renderCourseItem(gradeId, course, index) {
  const prefix = `grade.${gradeId}.course.${index}`;
  return `
    <article class="course-editor-item">
      <header>
        <strong>课程 ${index + 1}</strong>
        <div class="row-actions">
          <button type="button" data-grade-id="${gradeId}" data-course-index="${index}" data-course-action="up">上移</button>
          <button type="button" data-grade-id="${gradeId}" data-course-index="${index}" data-course-action="down">下移</button>
          <button type="button" data-grade-id="${gradeId}" data-course-index="${index}" data-course-action="delete">删除</button>
        </div>
      </header>
      <label><span>课程标题</span><input name="${prefix}.title" value="${escapeHtml(course.title || '')}"></label>
      <label><span>卡片简介</span><input name="${prefix}.summary" value="${escapeHtml(course.summary || '')}"></label>
      <label><span>课程介绍</span><textarea name="${prefix}.description">${escapeHtml(course.description || '')}</textarea></label>
      <label><span>课程视频</span><div class="resource-field"><input name="${prefix}.video" value="${escapeHtml(course.video || '')}" readonly><button class="button" type="button" data-resource-target="${prefix}.video" data-resource-kind="video">选择</button></div></label>
    </article>
  `;
}

function findGrade(gradeId) {
  return state.site.courseProgram.grades.find((grade) => grade.id === gradeId);
}

function persistCourseEditorToState() {
  const form = $('#contentForm');
  state.site.courseProgram.grades.forEach((grade) => {
    grade.theme = form.elements[`grade.${grade.id}.theme`]?.value.trim() || '';
    grade.overview = form.elements[`grade.${grade.id}.overview`]?.value.trim() || '';
    grade.overviewVideo = form.elements[`grade.${grade.id}.overviewVideo`]?.value.trim() || '';
    grade.courses = (grade.courses || []).map((course, index) => {
      const prefix = `grade.${grade.id}.course.${index}`;
      return {
        title: form.elements[`${prefix}.title`]?.value.trim() || course.title || '',
        summary: form.elements[`${prefix}.summary`]?.value.trim() || '',
        description: form.elements[`${prefix}.description`]?.value.trim() || '',
        video: form.elements[`${prefix}.video`]?.value.trim() || '',
        sort: index + 1,
      };
    });
  });
}

function mutateCourse(gradeId, index, action) {
  persistCourseEditorToState();
  const grade = findGrade(gradeId);
  if (!grade) return;
  if (action === 'delete') grade.courses.splice(index, 1);
  if (action === 'up' && index > 0) [grade.courses[index - 1], grade.courses[index]] = [grade.courses[index], grade.courses[index - 1]];
  if (action === 'down' && index < grade.courses.length - 1) [grade.courses[index], grade.courses[index + 1]] = [grade.courses[index + 1], grade.courses[index]];
  renderCourseEditor(state.site.courseProgram.grades, { openGradeId: grade.id });
}

function readContentForm() {
  persistCourseEditorToState();
  const form = $('#contentForm');
  return {
    ...state.site,
    hero: {
      title: form.elements['hero.title'].value.trim(),
      subtitle: form.elements['hero.subtitle'].value.trim(),
      description: form.elements['hero.description'].value.trim(),
      image: form.elements['hero.image'].value.trim(),
      video: form.elements['hero.video'].value.trim(),
      primaryButton: form.elements['hero.primaryButton'].value.trim(),
      secondaryButton: form.elements['hero.secondaryButton'].value.trim(),
    },
    stats: parseLines(form.elements.statsText.value, ([label, value]) => ({ label, value })),
    about: {
      title: form.elements['about.title'].value.trim(),
      body: form.elements['about.body'].value.trim(),
    },
    features: parseLines(form.elements.featuresText.value, ([title, description]) => ({ title, description })),
    videos: collectVideosFromForm(),
    courseProgram: {
      grades: state.site.courseProgram.grades.map((grade) => ({
        ...grade,
        courses: (grade.courses || []).map((course, index) => ({ ...course, sort: index + 1 })),
      })),
    },
    contact: {
      phone: form.elements['contact.phone'].value.trim(),
      address: form.elements['contact.address'].value.trim(),
      hours: form.elements['contact.hours'].value.trim(),
      traffic: form.elements['contact.traffic'].value.trim(),
      mapImage: form.elements['contact.mapImage'].value.trim(),
    },
  };
}

function parseLines(value, map) {
  return value.split('\n').map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts[0]).map(map);
}

async function saveContent() {
  try {
    const { site } = await api('/content', {
      method: 'PUT',
      body: {
        site: readContentForm(),
        version: state.site.version_number,
      },
    });
    state.site = site;
    await confirmSuccess('保存成功。', loadContent);
  } catch (error) {
    if (error.message === 'version_conflict') {
      showConflictResolutionUI(error.currentContent, error.currentVersion);
      return;
    }
    confirmFailure('保存失败', error);
  }
}

async function uploadAsset(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const file = form.elements.asset.files[0];
  if (!file) return;
  const button = form.querySelector('button[type="submit"]');

  try {
    button.disabled = true;
    await uploadFileWithProgress(file);
    form.reset();
    setUploadProgress(100, '上传完成，正在刷新资源列表。', 'success');
    await loadAssets();
  } catch (error) {
    setUploadProgress(null, `上传失败：${formatUploadError(error.message)}`, 'error');
  } finally {
    button.disabled = false;
  }
}

function uploadFileWithProgress(file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${state.basePath}/api/upload/raw`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'upload'));

    xhr.upload.addEventListener('progress', (event) => {
      if (!event.lengthComputable) {
        setUploadProgress(null, '正在上传，请稍候...', '');
        return;
      }

      const percent = Math.max(1, Math.min(99, Math.round((event.loaded / event.total) * 100)));
      setUploadProgress(percent, `正在上传 ${percent}%`, '');
    });

    xhr.addEventListener('load', () => {
      let data = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        data = {};
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
        return;
      }

      reject(new Error(data.message || data.error || `http_${xhr.status}`));
    });

    xhr.addEventListener('error', () => reject(new Error('network_error')));
    xhr.addEventListener('abort', () => reject(new Error('upload_aborted')));

    setUploadProgress(0, '开始上传...', '');
    xhr.send(file);
  });
}

function setUploadProgress(percent, message, type) {
  const wrap = $('#uploadProgress');
  const bar = $('#uploadProgressBar');
  const text = $('#uploadProgressText');
  if (!wrap || !bar || !text) return;

  wrap.classList.remove('hidden');
  wrap.classList.toggle('error', type === 'error');
  wrap.classList.toggle('success', type === 'success');
  if (typeof percent === 'number') {
    bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  }
  text.textContent = message;
}

function formatUploadError(message) {
  const text = String(message || '');
  if (text.includes('file_too_large') || text.includes('body_too_large')) {
    return '文件过大，请压缩视频或联系管理员调整 MAX_UPLOAD_BYTES 上传上限。';
  }
  if (text.includes('unsupported_file_type')) {
    return '文件类型不支持，请上传图片、MP4 或 MOV 视频。';
  }
  if (text.includes('network_error')) {
    return '网络连接中断，请检查网络后重试。';
  }
  if (text.includes('upload_aborted')) {
    return '上传已取消。';
  }
  return text || '服务器未返回具体原因，请稍后重试。';
}

function renderAssetList() {
  const list = $('#assetList');
  if (!list) return;

  list.innerHTML = (state.assets || []).map((asset) => {
    const isUpload = asset.source === 'upload';
    return `
      <article class="table-row asset-row">
        <div>
          ${asset.mime_type.startsWith('image/') ? `<img class="asset-thumb" src="${escapeHtml(asset.url)}" alt="">` : '<span class="asset-thumb resource-video">视频</span>'}
        </div>
        <div>
          <strong>${escapeHtml(asset.original_name)}</strong>
          <p>${escapeHtml(asset.url)}</p>
          <span>${escapeHtml(asset.mime_type)} / ${formatBytes(asset.size)}${asset.source === 'default' ? ' / 内置资源' : ''}</span>
          ${isUpload ? `
            <div class="row-actions asset-actions">
              <button type="button" data-asset-action="rename" data-asset-id="${escapeHtml(asset.id)}">重命名</button>
              <button type="button" data-asset-action="delete" data-asset-id="${escapeHtml(asset.id)}">删除</button>
            </div>
          ` : ''}
        </div>
      </article>
    `;
  }).join('') || '<p class="muted">暂无资源</p>';
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function renameAsset(assetId) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset || asset.source !== 'upload') return;

  const originalName = window.prompt('请输入新的物料名称', asset.original_name);
  if (!originalName) return;

  try {
    await api(`/assets/${encodeURIComponent(assetId)}`, { method: 'PATCH', body: { originalName } });
    await confirmSuccess('重命名成功。', loadAssets);
  } catch (error) {
    confirmFailure('重命名失败', error);
  }
}

async function deleteAsset(assetId) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset || asset.source !== 'upload') return;
  if (!window.confirm(`确认删除物料“${asset.original_name}”？已使用该资源的页面内容可能需要重新选择。`)) return;

  try {
    await api(`/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' });
    await confirmSuccess('删除成功。', loadAssets);
  } catch (error) {
    confirmFailure('删除失败', error);
  }
}

function openResourceModal(targetName, kind) {
  state.resourceTarget = targetName;
  const allowed = state.assets.filter((asset) => (
    kind === 'all'
    || (kind === 'image' && asset.mime_type.startsWith('image/'))
    || (kind === 'video' && asset.mime_type.startsWith('video/'))
  ));
  $('#resourceList').innerHTML = allowed.map((asset) => `
    <button class="resource-option" type="button" data-resource-url="${escapeHtml(asset.url)}">
      ${asset.mime_type.startsWith('image/') ? `<img src="${escapeHtml(asset.url)}" alt="">` : '<span class="resource-video">视频</span>'}
      <strong>${escapeHtml(asset.original_name)}</strong>
      <em>${escapeHtml(asset.url)}</em>
    </button>
  `).join('') || '<p class="muted">暂无可选资源，请先上传。</p>';
  $('#resourceList').querySelectorAll('[data-resource-url]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = $('#contentForm').elements[state.resourceTarget];
      if (input) input.value = button.dataset.resourceUrl;
      closeResourceModal();
    });
  });
  $('#resourceModal').classList.remove('hidden');
}

function closeResourceModal() {
  $('#resourceModal').classList.add('hidden');
}

async function loadFeedback() {
  const { feedback } = await api(`/feedback?status=${encodeURIComponent(state.feedbackStatus)}&limit=100`);
  $('#feedbackList').innerHTML = feedback.rows.map((item) => `
    <article class="table-row">
      <label class="check-line"><input type="checkbox" value="${escapeHtml(item.id)}"> ${escapeHtml(item.type)}</label>
      <div>
        <strong>${escapeHtml(item.contact)}</strong>
        <p>${escapeHtml(item.description)}</p>
        <span>${escapeHtml(item.ip)} / ${escapeHtml(item.created_at)}${item.handled_by_nickname ? ` / ${escapeHtml(item.handled_by_nickname)}处理` : ''}</span>
      </div>
    </article>
  `).join('') || '<p class="muted">暂无数据</p>';
}

function selectedValues(selector) {
  return $$(selector).map((box) => box.value);
}

async function exportFeedback() {
  const ids = selectedValues('#feedbackList input[type="checkbox"]:checked');
  if (!ids.length) return window.alert('请选择要导出的反馈。');
  try {
    await downloadApi('/feedback/export', { ids });
    await confirmSuccess('导出成功，所选未处理反馈已归档。', loadFeedback);
  } catch (error) {
    confirmFailure('导出失败', error);
  }
}

async function handleFeedback() {
  const ids = selectedValues('#feedbackList input[type="checkbox"]:checked');
  if (!ids.length) return window.alert('请选择要标记已处理的反馈。');
  try {
    await api('/feedback/handled', { method: 'POST', body: { ids } });
    state.feedbackStatus = 'pending';
    await confirmSuccess('所选反馈已标记为已处理。', loadFeedback);
  } catch (error) {
    confirmFailure('标记失败', error);
  }
}

async function deleteFeedback() {
  const ids = selectedValues('#feedbackList input[type="checkbox"]:checked');
  if (!ids.length) return window.alert('请选择要删除的反馈。');
  if (!window.confirm('确认删除所选问题反馈？此操作不可恢复。')) return;
  try {
    await api('/feedback', { method: 'DELETE', body: { ids } });
    await confirmSuccess('删除成功。', loadFeedback);
  } catch (error) {
    confirmFailure('删除失败', error);
  }
}

async function loadChatLogs() {
  if (state.user?.role !== 'super_admin') return;
  const params = new URLSearchParams({ page: String(state.chatPage), pageSize: String(state.chatPageSize) });
  if ($('#chatFrom').value) params.set('from', $('#chatFrom').value);
  if ($('#chatTo').value) params.set('to', $('#chatTo').value);
  const { chatLogs } = await api(`/chat-logs?${params.toString()}`);
  state.chatTotal = chatLogs.total;
  $('#selectAllChat').checked = false;
  $('#chatLogList').innerHTML = chatLogs.rows.map((item) => `
    <article class="table-row chat-row">
      <label class="check-line"><input type="checkbox" value="${escapeHtml(item.id)}"> ${escapeHtml(item.ip)}</label>
      <div>
        <strong>问：${escapeHtml(item.question)}</strong>
        <p>答：${escapeHtml(item.answer || item.error_message || '')}</p>
        <span>${escapeHtml(item.created_at)} / ${escapeHtml(item.status)}</span>
      </div>
    </article>
  `).join('') || '<p class="muted">暂无数据</p>';
  const pages = Math.max(1, Math.ceil(state.chatTotal / state.chatPageSize));
  $('#chatPagerText').textContent = `第 ${state.chatPage} / ${pages} 页，共 ${state.chatTotal} 条`;
}

function changeChatPage(delta) {
  const pages = Math.max(1, Math.ceil(state.chatTotal / state.chatPageSize));
  state.chatPage = Math.min(pages, Math.max(1, state.chatPage + delta));
  loadChatLogs();
}

async function exportChatLogs() {
  const ids = selectedValues('#chatLogList input[type="checkbox"]:checked');
  if (!ids.length) return window.alert('请选择要导出的咨询记录。');
  try {
    await downloadApi('/chat-logs/export', { ids });
    await confirmSuccess('导出成功。', loadChatLogs);
  } catch (error) {
    confirmFailure('导出失败', error);
  }
}

async function deleteChatLogs() {
  const ids = selectedValues('#chatLogList input[type="checkbox"]:checked');
  if (!ids.length) return window.alert('请选择要删除的咨询记录。');
  if (!window.confirm('确认删除所选咨询记录？此操作不可恢复。')) return;
  try {
    await api('/chat-logs', { method: 'DELETE', body: { ids } });
    await confirmSuccess('删除成功。', loadChatLogs);
  } catch (error) {
    confirmFailure('删除失败', error);
  }
}

async function loadUsers() {
  const { users } = await api('/users');
  $('#userList').innerHTML = users.map((user) => `
    <article class="table-row">
      <div>
        <strong>${escapeHtml(user.nickname)}</strong>
        <span>${escapeHtml(user.phone)} / ${escapeHtml(user.role)} / ${escapeHtml(user.status)}</span>
      </div>
      <div class="row-actions">
        ${user.role === 'admin' ? `<button data-action="toggle" data-id="${user.id}" data-status="${user.status === 'active' ? 'disabled' : 'active'}">${user.status === 'active' ? '禁用' : '启用'}</button>
        <button data-action="reset" data-id="${user.id}">重置密码</button>
        <button data-action="delete" data-id="${user.id}">删除账号</button>` : '<span class="muted">最高权限账号</span>'}
      </div>
    </article>
  `).join('');
  $('#userList').querySelectorAll('button').forEach((button) => button.addEventListener('click', () => handleUserAction(button)));
}

async function createUser(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    await api('/users', { method: 'POST', body });
    form.reset();
    await confirmSuccess('创建成功。', loadUsers);
  } catch (error) {
    confirmFailure('创建失败', error);
  }
}

async function changeOwnPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    await api('/me/password', { method: 'POST', body });
    form.reset();
    await confirmSuccess('密码修改成功。', refreshDashboard);
  } catch (error) {
    confirmFailure('密码修改失败', error);
  }
}

async function handleUserAction(button) {
  try {
    if (button.dataset.action === 'toggle') {
      await api(`/users/${encodeURIComponent(button.dataset.id)}`, { method: 'PATCH', body: { status: button.dataset.status } });
      await confirmSuccess('账号状态已更新。', loadUsers);
      return;
    }
    if (button.dataset.action === 'delete') {
      if (!window.confirm('确认删除该管理员账号？此操作不可恢复。')) return;
      await api(`/users/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE' });
      await confirmSuccess('账号已删除。', loadUsers);
      return;
    }
    const password = window.prompt('请输入新密码');
    if (!password) return;
    await api(`/users/${encodeURIComponent(button.dataset.id)}/reset-password`, { method: 'POST', body: { password } });
    await confirmSuccess('密码已重置。', loadUsers);
  } catch (error) {
    confirmFailure('操作失败', error);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Conflict resolution UI
function showConflictResolutionUI(serverContent, serverVersion) {
  closeConflictUI();
  const overlay = document.createElement('div');
  overlay.id = 'conflictOverlay';
  overlay.className = 'conflict-overlay';
  overlay.innerHTML = `
    <div class="conflict-dialog">
      <h2>内容冲突</h2>
      <p>内容已被其他管理员修改。请选择处理方式：</p>
      <div class="conflict-actions">
        <button class="button primary" id="conflictRefresh" type="button">加载最新内容</button>
        <button class="button danger" id="conflictOverride" type="button">强制覆盖</button>
        <button class="button" id="conflictCancel" type="button">取消</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  $('#conflictRefresh')?.addEventListener('click', () => {
    state.site = serverContent;
    fillContentForm(serverContent);
    closeConflictUI();
    showToast('已加载最新内容，请检查后重新保存。', 'success');
  });

  $('#conflictOverride')?.addEventListener('click', async () => {
    closeConflictUI();
    try {
      const { site } = await api('/content', {
        method: 'PUT',
        body: {
          site: readContentForm(),
          version: serverVersion,
          force: true,
        },
      });
      state.site = site;
      await confirmSuccess('强制覆盖成功。', loadContent);
    } catch (err) {
      confirmFailure('覆盖失败', err);
    }
  });

  $('#conflictCancel')?.addEventListener('click', closeConflictUI);
}

function closeConflictUI() {
  const overlay = $('#conflictOverlay');
  if (overlay) overlay.remove();
}

init();
