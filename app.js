import { segment, friendlyMessage } from './js/remover.js';
import {
  SIZES,
  BG_COLORS,
  compose,
  composeLayout,
  canvasToBlob,
  downloadBlob,
} from './js/idphoto.js';

const MAX_FILE_MB = 20;
const MIN_CUSTOM = 100;
const MAX_CUSTOM = 1500;

const state = {
  cutout: null,
  sizeKey: 'one_inch',
  custom: { width: 295, height: 413 },
  bg: 'white',
  customBg: '#438edb',
  result: null,
  layout: null,
  busy: false,
};

const el = {
  upload: document.getElementById('upload-panel'),
  drop: document.getElementById('dropzone'),
  file: document.getElementById('file-input'),
  progress: document.getElementById('progress-panel'),
  progressText: document.getElementById('progress-text'),
  progressIcon: document.getElementById('progress-icon'),
  result: document.getElementById('result-panel'),
  preview: document.getElementById('preview'),
  meta: document.getElementById('result-meta'),
  sizeList: document.getElementById('size-list'),
  customRow: document.getElementById('custom-size-row'),
  customW: document.getElementById('custom-width'),
  customH: document.getElementById('custom-height'),
  bgList: document.getElementById('bg-list'),
  bgCustom: document.getElementById('bg-custom'),
  downloadSingle: document.getElementById('download-single'),
  downloadLayout: document.getElementById('download-layout'),
  restart: document.getElementById('restart'),
};

/* ---------- 规格 ---------- */
function buildSizeChips() {
  const chips = Object.entries(SIZES).map(([key, size]) => ({
    key,
    label: size.label,
    sub: `${size.width}×${size.height}`,
  }));
  chips.push({ key: 'custom', label: '自定义', sub: '自定像素' });

  for (const chip of chips) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.size = chip.key;
    btn.setAttribute('aria-pressed', String(chip.key === state.sizeKey));
    btn.innerHTML = `<strong>${chip.label}</strong><span>${chip.sub}</span>`;
    btn.addEventListener('click', () => {
      state.sizeKey = chip.key;
      for (const other of el.sizeList.querySelectorAll('.chip')) {
        other.setAttribute('aria-pressed', String(other.dataset.size === chip.key));
      }
      el.customRow.hidden = chip.key !== 'custom';
      scheduleRender();
    });
    el.sizeList.appendChild(btn);
  }
}

/* ---------- 底色 ---------- */
function buildBgChips() {
  const items = [
    ...Object.entries(BG_COLORS).map(([key, bg]) => ({
      key,
      label: bg.label,
      swatch: `rgb(${bg.rgb.join(',')})`,
    })),
    { key: 'transparent', label: '透明', swatch: 'transparent' },
    { key: 'custom', label: '自定义', swatch: state.customBg },
  ];

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.bg = item.key;
    btn.setAttribute('aria-pressed', String(item.key === state.bg));
    btn.innerHTML = `<i style="background:${item.swatch}"></i><span>${item.label}</span>`;
    btn.addEventListener('click', () => {
      if (item.key === 'custom') {
        el.bgCustom.click();
        return;
      }
      state.bg = item.key;
      syncBgSelection();
      scheduleRender();
    });
    el.bgList.appendChild(btn);
  }

  el.bgCustom.addEventListener('input', () => {
    state.customBg = el.bgCustom.value;
    state.bg = 'custom';
    const custom = el.bgList.querySelector('[data-bg="custom"] i');
    if (custom) custom.style.background = state.customBg;
    syncBgSelection();
    scheduleRender();
  });
}

function syncBgSelection() {
  for (const node of el.bgList.querySelectorAll('.swatch')) {
    node.setAttribute('aria-pressed', String(node.dataset.bg === state.bg));
  }
}

/* ---------- 尺寸 / 底色解析 ---------- */
function currentSize() {
  if (state.sizeKey === 'custom') {
    const clamp = (v) => Math.min(MAX_CUSTOM, Math.max(MIN_CUSTOM, Math.round(v) || MIN_CUSTOM));
    return {
      width: clamp(state.custom.width),
      height: clamp(state.custom.height),
      label: '自定义',
      mm: '',
    };
  }
  const size = SIZES[state.sizeKey] || SIZES.one_inch;
  return { ...size };
}

function currentBg() {
  if (state.bg === 'transparent') return { rgb: null, label: '透明' };
  if (state.bg === 'custom') {
    const hex = state.customBg.replace('#', '');
    const num = parseInt(hex, 16);
    return {
      rgb: [(num >> 16) & 255, (num >> 8) & 255, num & 255],
      label: '自定义底色',
    };
  }
  const bg = BG_COLORS[state.bg] || BG_COLORS.white;
  return { rgb: bg.rgb, label: bg.label };
}

/* ---------- 合成与预览 ---------- */
let renderToken = 0;

function scheduleRender() {
  if (!state.cutout) return;
  const token = ++renderToken;
  requestAnimationFrame(() => {
    if (token !== renderToken) return;
    render();
  });
}

function render() {
  if (!state.cutout) return;
  const size = currentSize();
  const bg = currentBg();

  let canvas;
  try {
    canvas = compose(state.cutout, size, bg.rgb);
  } catch (err) {
    showStatus('error', err.message || '合成失败，请换一张照片重试');
    return;
  }

  state.result = canvas;
  state.layout = null;

  el.preview.width = canvas.width;
  el.preview.height = canvas.height;
  const pctx = el.preview.getContext('2d');
  pctx.clearRect(0, 0, canvas.width, canvas.height);
  pctx.drawImage(canvas, 0, 0);
  el.preview.classList.toggle('is-transparent', !bg.rgb);

  const mmText = size.mm ? ` · ${size.mm}` : '';
  el.meta.textContent = `${size.width} × ${size.height} px${mmText} · ${bg.label}`;
  el.downloadSingle.disabled = false;
  el.downloadLayout.disabled = false;
}

function showStatus(kind, text) {
  el.progress.hidden = false;
  el.progress.dataset.state = kind;
  el.progressText.textContent = text;
  el.progressIcon.hidden = kind === 'error';
}

/* ---------- 上传与处理 ---------- */
async function handleFile(file) {
  if (!file) return;

  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    showStatus('error', '请上传 JPG、PNG 或 WebP 格式的照片');
    return;
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    showStatus('error', `照片不能超过 ${MAX_FILE_MB}MB，请压缩后再上传`);
    return;
  }
  if (state.busy) return;

  state.busy = true;
  state.cutout = null;
  el.upload.hidden = true;
  el.result.hidden = true;
  el.progress.hidden = false;
  el.progress.dataset.state = 'busy';
  showStatus('busy', '正在准备…');

  try {
    const cutout = await segment(file, (text) => showStatus('busy', text));
    state.cutout = cutout;

    showStatus('busy', '正在生成证件照…');
    el.progress.hidden = true;
    el.result.hidden = false;
    render();
  } catch (err) {
    state.cutout = null;
    showStatus('error', friendlyMessage(err) || '处理失败，请换一张照片重试');
    el.upload.hidden = false;
  } finally {
    state.busy = false;
  }
}

function resetAll() {
  renderToken++;
  state.cutout = null;
  state.result = null;
  state.layout = null;
  state.busy = false;
  el.file.value = '';
  el.result.hidden = true;
  el.progress.hidden = true;
  el.upload.hidden = false;
  el.downloadSingle.disabled = true;
  el.downloadLayout.disabled = true;
}

/* ---------- 下载 ---------- */
function baseName() {
  const size = currentSize();
  const bg = currentBg();
  const bgPart = state.bg === 'custom' ? '自定义底色' : bg.label;
  return `证件照-${size.label}-${bgPart}`;
}

async function downloadSingle() {
  if (!state.result) return;
  const type = currentBg().rgb ? 'image/jpeg' : 'image/png';
  const ext = type === 'image/png' ? 'png' : 'jpg';
  const blob = await canvasToBlob(state.result, type, 0.95);
  downloadBlob(blob, `${baseName()}.${ext}`);
}

async function downloadLayout() {
  if (!state.result) return;
  if (!state.layout) state.layout = composeLayout(state.result);
  const blob = await canvasToBlob(state.layout, 'image/jpeg', 0.95);
  downloadBlob(blob, `${baseName()}-6寸相纸8张.jpg`);
}

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  el.drop.addEventListener('click', () => el.file.click());
  el.drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.file.click();
    }
  });

  el.file.addEventListener('change', () => {
    const file = el.file.files?.[0];
    if (file) handleFile(file);
  });

  for (const type of ['dragenter', 'dragover']) {
    el.drop.addEventListener(type, (e) => {
      e.preventDefault();
      el.drop.classList.add('is-over');
    });
  }
  for (const type of ['dragleave', 'dragend']) {
    el.drop.addEventListener(type, () => el.drop.classList.remove('is-over'));
  }
  el.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    el.drop.classList.remove('is-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  // 防止整页误拖入文件时浏览器直接打开图片
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  el.customW.addEventListener('input', () => {
    state.custom.width = Number(el.customW.value);
    if (state.sizeKey === 'custom') scheduleRender();
  });
  el.customH.addEventListener('input', () => {
    state.custom.height = Number(el.customH.value);
    if (state.sizeKey === 'custom') scheduleRender();
  });

  el.downloadSingle.addEventListener('click', downloadSingle);
  el.downloadLayout.addEventListener('click', downloadLayout);
  el.restart.addEventListener('click', resetAll);
}

buildSizeChips();
buildBgChips();
bindEvents();
el.downloadSingle.disabled = true;
el.downloadLayout.disabled = true;
