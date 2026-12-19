import { segment, friendlyMessage } from './js/remover.js';
import { estimateFace } from './js/face.js';
import { detectFace, toFaceAnchor } from './js/faceDetect.js';
import {
  SIZES,
  SIZE_GROUPS,
  BG_COLORS,
  PAPERS,
  compose,
  composeLayout,
  beautify,
  findAlphaBounds,
  canvasToBlob,
  downloadBlob,
} from './js/idphoto.js';
import { dict, COUNTRY_PRESET, COUNTRY_NAME } from './js/i18n.js';

// 版本自检标记：值取自本脚本 URL 的 ?v=N（HTML 里引用 app.js?v=12）。
// 页面尾部内联脚本 4 秒后核对 window.__APP_VER 是否与 HTML 内联常量一致，
// 不一致（说明拿到的是被缓存/混合的旧脚本）就自动带随机参数重载一次自愈。
window.__APP_VER = new URL(import.meta.url).searchParams.get('v') || '';

const MAX_FILE_MB = 20;

const LANG = (document.documentElement.lang || 'zh').toLowerCase().startsWith('zh')
  ? 'zh'
  : (document.documentElement.lang || 'en').toLowerCase().split('-')[0];
const T = dict(LANG);
const MIN_CUSTOM = 100;
const MAX_CUSTOM = 1500;

const state = {
  cutout: null,
  cutoutBeautified: null,
  bounds: null,
  face: null,
  faceWarn: false,
  faceAlign: true,
  adjust: { offsetY: 0, offsetX: 0, scale: 1 },
  beauty: { enabled: false, strength: 0 },
  paper: 'six',
  sizeKey: 'one_inch',
  custom: { width: 295, height: 413 },
  bg: 'white',
  customBg: '#438edb',
  result: null,
  layout: null,
  busy: false,
  batch: [],
  batchBusy: false,
};

let batchSeq = 0;

const el = {
  upload: document.getElementById('upload-panel'),
  drop: document.getElementById('dropzone'),
  file: document.getElementById('file-input'),
  batchPick: document.getElementById('batch-pick'),
  batchFile: document.getElementById('batch-file-input'),
  batchPanel: document.getElementById('batch-panel'),
  batchList: document.getElementById('batch-list'),
  batchDownload: document.getElementById('batch-download'),
  batchClear: document.getElementById('batch-clear'),
  batchBack: document.getElementById('batch-back'),
  batchNote: document.getElementById('batch-note'),
  backToBatch: document.getElementById('back-to-batch'),
  faceAlign: document.getElementById('face-align'),
  progress: document.getElementById('progress-panel'),
  progressText: document.getElementById('progress-text'),
  progressIcon: document.getElementById('progress-icon'),
  result: document.getElementById('result-panel'),
  preview: document.getElementById('preview'),
  meta: document.getElementById('result-meta'),
  sizeSelect: document.getElementById('size-select'),
  copyPhoto: document.getElementById('copy-photo'),
  resultDone: document.getElementById('result-done'),
  modelOverlay: document.getElementById('model-overlay'),
  modelOverlayText: document.getElementById('model-overlay-text'),
  customRow: document.getElementById('custom-size-row'),
  customW: document.getElementById('custom-width'),
  customH: document.getElementById('custom-height'),
  bgList: document.getElementById('bg-list'),
  bgCustom: document.getElementById('bg-custom'),
  adjustY: document.getElementById('adjust-offset-y'),
  adjustX: document.getElementById('adjust-offset-x'),
  adjustScale: document.getElementById('adjust-scale'),
  adjustYValue: document.getElementById('adjust-offset-y-value'),
  adjustXValue: document.getElementById('adjust-offset-x-value'),
  adjustScaleValue: document.getElementById('adjust-scale-value'),
  adjustReset: document.getElementById('adjust-reset'),
  beautyToggle: document.getElementById('beauty-toggle'),
  beautyStrength: document.getElementById('beauty-strength'),
  beautyStrengthValue: document.getElementById('beauty-strength-value'),
  paperList: document.getElementById('paper-list'),
  downloadSingle: document.getElementById('download-single'),
  downloadLayout: document.getElementById('download-layout'),
  batchExport: document.getElementById('batch-export'),
  batchDialog: document.getElementById('batch-dialog'),
  batchOptions: document.getElementById('batch-options'),
  batchStatus: document.getElementById('batch-status'),
  batchConfirm: document.getElementById('batch-confirm'),
  batchCancel: document.getElementById('batch-cancel'),
  restart: document.getElementById('restart'),
};

/* ---------- 规格（select 下拉 + 语言/国家分组过滤） ---------- */
/** 语言可见分组：zh 保留中国规格；en/其他语言只显示国际组——
 *  英文页不再出现一寸/二寸/社保卡（用户反馈"英语还放中国身份证干什么"） */
const SIZE_FILTER = {
  zh: ['common', 'cert', 'visa', 'intl'],
  ja: ['visa', 'intl'],
  ko: ['visa', 'intl'],
};
const VISIBLE_GROUPS = SIZE_FILTER[LANG] || ['intl', 'latam', 'eu', 'seasia'];

function makeOption(key, parent) {
  const isCustom = key === 'custom';
  const size = SIZES[key];
  const opt = document.createElement('option');
  opt.value = key;
  const label = isCustom ? T.sizes.custom : (T.sizes[key] ?? size.label);
  const sub = isCustom ? T.sizes.custom_sub : `${size.width}×${size.height}`;
  opt.textContent = `${label} — ${sub}`;
  parent.appendChild(opt);
  return opt;
}

function buildSizeSelect() {
  if (!el.sizeSelect) return;
  el.sizeSelect.textContent = '';
  for (const group of SIZE_GROUPS) {
    if (!VISIBLE_GROUPS.includes(group.key)) continue;
    const og = document.createElement('optgroup');
    og.label = T.groups[group.key] ?? group.label;
    for (const key of group.items) makeOption(key, og);
    el.sizeSelect.appendChild(og);
  }
  const customOg = document.createElement('optgroup');
  customOg.label = T.sizes.custom ?? 'Custom';
  makeOption('custom', customOg);
  el.sizeSelect.appendChild(customOg);
  el.sizeSelect.value = state.sizeKey;
  el.sizeSelect.addEventListener('change', () => {
    state.sizeKey = el.sizeSelect.value;
    try { if (state.sizeKey !== 'custom') localStorage.setItem('idphoto-size', state.sizeKey); } catch (e) {}
    el.customRow.hidden = state.sizeKey !== 'custom';
    scheduleRender();
  });
}

/* ---------- 排版纸张 ---------- */
function paperCount(paper) {
  return paper.cols && paper.rows ? paper.cols * paper.rows : 0;
}

function buildPaperChips() {
  for (const paper of Object.values(PAPERS)) {
    const count = paperCount(paper);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.paper = paper.key;
    btn.setAttribute('aria-pressed', String(paper.key === state.paper));
    const sub = count ? `${paper.width}×${paper.height} · ${count}${T.ui.sheets ?? '张'}` : `${paper.width}×${paper.height} · ${T.ui.auto_layout ?? '自动排布'}`;
    btn.innerHTML = `<strong>${T.papers[paper.key] ?? paper.label}</strong><span>${sub}</span>`;
    btn.addEventListener('click', () => {
      state.paper = paper.key;
      for (const other of el.paperList.querySelectorAll('.chip')) {
        other.setAttribute('aria-pressed', String(other.dataset.paper === paper.key));
      }
      state.layout = null;
      el.downloadLayout.textContent = layoutLabel();
    });
    el.paperList.appendChild(btn);
  }
}

function layoutLabel() {
  const paper = PAPERS[state.paper] || PAPERS.six;
  const count = paperCount(paper);
  return count
    ? (LANG === 'zh' ? `下载 ${paper.label} ${count}张` : `Download ${T.papers[state.paper] ?? paper.label} (${count})`)
    : (LANG === 'zh' ? `下载${paper.label.replace('纸', '')}排版` : `Download ${T.papers[state.paper] ?? paper.label}`);
}

/* ---------- 底色 ---------- */
function buildBgChips() {
  const items = [
    ...Object.entries(BG_COLORS).map(([key, bg]) => ({
      key,
      label: T.bgs[key] ?? bg.label,
      swatch: `rgb(${bg.rgb.join(',')})`,
    })),
    { key: 'transparent', label: LANG === 'zh' ? '透明' : LANG === 'ja' ? '透過' : LANG === 'ko' ? '투명' : LANG === 'fr' ? 'Transparent' : LANG === 'de' ? 'Transparent' : 'Transparent', swatch: 'transparent' },
    { key: 'custom', label: T.bgs.custom, swatch: state.customBg },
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
  if (state.bg === 'transparent') return { rgb: null, label: T.bgs.transparent ?? 'Transparent' };
  if (state.bg === 'custom') {
    const hex = state.customBg.replace('#', '');
    const num = parseInt(hex, 16);
    return {
      rgb: [(num >> 16) & 255, (num >> 8) & 255, num & 255],
      label: T.bgs.custom ?? 'Custom color',
    };
  }
  const bg = BG_COLORS[state.bg] || BG_COLORS.white;
  return { rgb: bg.rgb, label: T.bgs[state.bg] ?? bg.label };
}

/* ---------- 美颜与微调 ---------- */
/** 当前用于合成的抠图：开启美颜时用缓存的美颜版本 */
function activeCutout() {
  return state.beauty.enabled && state.cutoutBeautified ? state.cutoutBeautified : state.cutout;
}

/** 美颜参数变化后重算缓存（每次都从原始抠图算，不叠加） */
function invalidateBeauty() {
  state.cutoutBeautified = null;
  if (state.cutout && state.beauty.enabled && state.beauty.strength > 0) {
    state.cutoutBeautified = beautify(state.cutout, state.beauty.strength);
  }
}

function syncAdjustUi() {
  el.adjustY.value = String(Math.round(state.adjust.offsetY * 100));
  el.adjustX.value = String(Math.round(state.adjust.offsetX * 100));
  el.adjustScale.value = String(Math.round(state.adjust.scale * 100));
  el.adjustYValue.textContent = `${el.adjustY.value}%`;
  el.adjustXValue.textContent = `${el.adjustX.value}%`;
  el.adjustScaleValue.textContent = `${el.adjustScale.value}%`;
}

function syncBeautyUi() {
  el.beautyToggle.checked = state.beauty.enabled;
  el.beautyStrength.value = String(state.beauty.strength);
  el.beautyStrengthValue.textContent = String(state.beauty.strength);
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
    canvas = compose(
      activeCutout(),
      size,
      bg.rgb,
      state.adjust,
      state.bounds,
      state.faceAlign ? state.face : null
    );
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
  el.meta.textContent = `${size.width} × ${size.height} px${mmText} · ${bg.label}` + (state.faceWarn ? ` · ${T.ui.face_warn}` : '');
  el.downloadSingle.disabled = false;
  el.downloadLayout.disabled = false;
  el.batchExport.disabled = false;
  el.downloadLayout.textContent = layoutLabel();
}

function showStatus(kind, text) {
  el.progress.hidden = false;
  el.progress.dataset.state = kind;
  el.progressText.textContent = text;
  el.progressIcon.hidden = kind === 'error';
  // 处理全程反馈：busy 状态驱动全屏浮层（含"正在处理照片"等推理阶段），
  // error 时关闭浮层让错误信息可见
  if (kind === 'busy') modelStatusGate(text);
  else if (kind === 'error') modelStatusGate('done');
}

/* ---------- 上传与处理 ---------- */
async function handleFile(file) {
  if (!file) return;

  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    showStatus('error', T.ui.e_format);
    return;
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    showStatus('error', T.ui.e_size.replace('{max}', String(MAX_FILE_MB)));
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
    const cutout = await segment(file, (text) => { showStatus('busy', text); modelStatusGate(text); });
    state.cutout = cutout;
    // 边界框只算一次，之后拖动滑块直接复用
    state.bounds = findAlphaBounds(cutout);
    // 人脸锚点：优先 YuNet 真实检测。**在原图上检测**（非抠图）——抠图可能吃掉
    // 脸缘/把帽子与脸粘连，原图上下文完整、检出率高得多；结果按
    // cutout/原图 缩放比映射到合成坐标系。
    // 三档决策（修复正常照片被误拦）：
    //   score ≥ 0.5  → 用真实锚点（双眼+脸框）
    //   0.25 ≤ score < 0.5 → 检测不确定：回退轮廓估算（老行为），不拦截
    //   score < 0.25 或模型无结果 → 判定非人物照片，明确提示
    // 模型/运行库加载失败（网络）→ 放行轮廓估算；模型正常跑通但无脸 → 拦截
    let detection = null;
    let detectorRanOk = false;
    try {
      showStatus('busy', '正在检测人脸…');
      const bmp = await createImageBitmap(file);
      const origCanvas = document.createElement('canvas');
      origCanvas.width = bmp.width;
      origCanvas.height = bmp.height;
      origCanvas.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();
      detection = await detectFace(origCanvas, (text) => { showStatus('busy', text); modelStatusGate(text); });
      detectorRanOk = true; // 正常返回（含 null=模型跑了没检出）
      if (detection) {
        // 原图坐标 → cutout 坐标（两者等比）
        const k = cutout.width / origCanvas.width;
        detection = {
          ...detection,
          box: { x: detection.box.x * k, y: detection.box.y * k, w: detection.box.w * k, h: detection.box.h * k },
          rightEye: { x: detection.rightEye.x * k, y: detection.rightEye.y * k },
          leftEye: { x: detection.leftEye.x * k, y: detection.leftEye.y * k },
        };
      }
    } catch (err) {
      // 模型加载/推理失败（网络/内存）→ 放行，绝不因网络问题拦死
      detectorRanOk = false;
    }
    // 脸框合理性校验：检出的人脸需占画面合理比例（拦截海报脸/贴图脸/
    // 小图标误检），正常自拍人脸占 5%~80% 面积、宽高比 0.5~2.2
    function plausibleFace(det, srcW, srcH) {
      if (!det) return false;
      const area = det.box.w * det.box.h;
      const ratio = area / (srcW * srcH);
      if (ratio < 0.01 || ratio > 0.9) return false;
      const ar = det.box.w / Math.max(1, det.box.h);
      if (ar < 0.45 || ar > 2.4) return false;
      return true;
    }
    const srcW = cutout.width;
    const srcH = cutout.height;
    if (detection && detection.score >= 0.55 && plausibleFace(detection, srcW, srcH)) {
      state.face = toFaceAnchor(detection);
      state.faceWarn = false;
    } else if (detection && detection.score >= 0.55 && detectorRanOk && !plausibleFace(detection, srcW, srcH)) {
      // 高分但脸框不合理（贴海报/非真人）——拦截
      modelStatusGate('done');
      throw new Error(T.ui.no_face);
    } else if (detection && detection.score >= 0.15) {
      // 低置信候选：回退轮廓估算正常出片，不拦截
      state.face = estimateFace(cutout, state.bounds);
      state.faceWarn = false;
    } else if (detectorRanOk) {
      // 模型正常推理但未检出人脸（风景/物体/非人物照片）——明确拦截：
      // 证件照工具必须拦非人物（用户需求"识别是不是人"）
      modelStatusGate('done');
      throw new Error(T.ui.no_face);
    } else {
      state.face = estimateFace(cutout, state.bounds);
      state.faceWarn = true;
    }
    // 换新照片重置微调与美颜
    state.adjust = { offsetY: 0, offsetX: 0, scale: 1 };
    state.beauty = { enabled: false, strength: 0 };
    syncAdjustUi();
    syncBeautyUi();
    invalidateBeauty();

    showStatus('busy', '正在生成证件照…');
    modelStatusGate('done');
    el.progress.hidden = true;
    el.result.hidden = false;
    // 生成后把结果面板滚入视野：控制面板（规格/底色/微调）就在结果旁，不再"藏"着
    el.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    el.backToBatch.hidden = state.batch.length === 0;
    render();
  } catch (err) {
    console.error('[handleFile]', err);
    state.cutout = null;
    modelStatusGate('done');
    showStatus('error', friendlyMessage(err) || '处理失败，请换一张照片重试');
    el.upload.hidden = false;
  } finally {
    state.busy = false;
  }
}

function resetAll() {
  renderToken++;
  state.cutout = null;
  state.cutoutBeautified = null;
  state.bounds = null;
  state.face = null;
  state.faceWarn = false;
  state.adjust = { offsetY: 0, offsetX: 0, scale: 1 };
  state.beauty = { enabled: false, strength: 0 };
  state.result = null;
  state.layout = null;
  state.busy = false;
  state.batch = [];
  el.file.value = '';
  el.batchFile.value = '';
  el.batchList.textContent = '';
  el.batchPanel.hidden = true;
  el.batchDownload.disabled = true;
  el.result.hidden = true;
  el.progress.hidden = true;
  el.upload.hidden = false;
  el.downloadSingle.disabled = true;
  el.downloadLayout.disabled = true;
  el.batchExport.disabled = true;
  syncAdjustUi();
  syncBeautyUi();
}

/* ---------- 下载 ---------- */
function baseName() {
  const size = currentSize();
  const bg = currentBg();
  const bgPart = state.bg === 'custom' ? (T.bgs.custom ?? 'Custom') : bg.label;
  const prefix = LANG === 'zh' ? '证件照' : 'idphoto';
  return `${prefix}-${size.label}-${bgPart}`;
}

async function downloadSingle() {
  if (!state.result) return;
  const type = currentBg().rgb ? 'image/jpeg' : 'image/png';
  const ext = type === 'image/png' ? 'png' : 'jpg';
  const blob = await canvasToBlob(state.result, type, 0.95);
  downloadBlob(blob, `${baseName()}.${ext}`);
  pulseDone();
}

async function downloadLayout() {
  if (!state.result) return;
  const paper = PAPERS[state.paper] || PAPERS.six;
  if (!state.layout) state.layout = composeLayout(state.result, paper);
  const blob = await canvasToBlob(state.layout, 'image/jpeg', 0.95);
  const count = paperCount(paper);
  const paperName = T.papers[state.paper] ?? paper.label;
  const suffix = count ? `${paperName}-${count}p` : `${paperName}-sheet`;
  downloadBlob(blob, `${baseName()}-${suffix}.jpg`);
  pulseDone();
}

/** 复制成品照片到剪贴板（PNG 兼容性最好） */
async function copyPhotoToClipboard() {
  if (!state.result) return;
  try {
    const blob = await canvasToBlob(state.result, 'image/png');
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }
    pulseDone(el.copyPhoto, T.ui.copied ?? 'Copied');
  } catch (err) {
    // 剪贴板不可用（权限/环境）：退回下载
    downloadSingle();
  }
}

/** 完成/复制反馈：按钮脉冲动画 + 预览下小字提示（数秒后淡出） */
function pulseDone(btn, hintText) {
  const target = btn || el.downloadSingle;
  if (target) {
    target.classList.remove('button--pulse');
    void target.offsetWidth;
    target.classList.add('button--pulse');
    setTimeout(() => target.classList.remove('button--pulse'), 900);
  }
  if (el.resultDone) {
    el.resultDone.hidden = false;
    el.resultDone.classList.remove('result__done--fade');
    clearTimeout(pulseDone._t);
    pulseDone._t = setTimeout(() => {
      el.resultDone.classList.add('result__done--fade');
      setTimeout(() => { el.resultDone.hidden = true; el.resultDone.classList.remove('result__done--fade'); }, 1200);
    }, 2600);
  }
}

/** 全程状态浮层：处理/加载/下载/初始化任何阶段 → 全屏浮层（带进度条）；
 *  'done' 信号 → 关闭。百分比从状态文本的 N% 解析（模型下载），
 *  无百分比显示流动条纹（处理中）。模型已缓存时同样显示处理进度，
 *  用户全程有反馈。
 *  C13：阶段停滞看门狗——浮层开启时若 60 秒状态无变化（下载卡死/引擎
 *  挂起），浮层切换为超时提示并给出"刷新重试"指引。 */
function modelStatusGate(text) {
  if (!el.modelOverlay) return;
  const s = String(text);
  if (s === 'done') {
    el.modelOverlay.hidden = true;
    modelStatusGate._on = false;
    if (modelStatusGate._watch) { clearInterval(modelStatusGate._watch); modelStatusGate._watch = null; }
    const bar = el.modelOverlay.querySelector('.model-overlay__bar');
    if (bar) {
      bar.classList.remove('model-overlay__bar--indeterminate');
      const fill = bar.firstElementChild;
      if (fill) fill.style.width = '0%';
    }
    return;
  }
  el.modelOverlay.hidden = false;
  if (el.modelOverlayText) el.modelOverlayText.textContent = s;
  modelStatusGate._on = true;
  modelStatusGate._last = Date.now();
  modelStatusGate._lastText = s;
  modelStatusGate._timeoutShown = false; // 新状态到达=有进展，清超时标记
  if (!modelStatusGate._watch) {
    modelStatusGate._watch = setInterval(() => {
      if (!modelStatusGate._on) { clearInterval(modelStatusGate._watch); modelStatusGate._watch = null; return; }
      const idle = Date.now() - (modelStatusGate._last || Date.now());
      if (idle > 60000 && !modelStatusGate._timeoutShown) {
        modelStatusGate._timeoutShown = true;
        if (el.modelOverlayText) {
          el.modelOverlayText.textContent = LANG === 'zh'
            ? '加载超时：请检查网络后，刷新页面重试'
            : 'Timed out. Please check your network and reload the page.';
        }
        const bar = el.modelOverlay.querySelector('.model-overlay__bar');
        if (bar) bar.classList.add('model-overlay__bar--indeterminate');
      }
    }, 10000);
  }
  const bar = el.modelOverlay.querySelector('.model-overlay__bar');
  if (bar) {
    const pct = s.match(/(\d{1,3})\s*%/);
    const fill = bar.firstElementChild;
    if (pct && fill) {
      bar.classList.remove('model-overlay__bar--indeterminate');
      fill.style.width = `${Math.min(100, Number(pct[1]))}%`;
    } else if (fill) {
      bar.classList.add('model-overlay__bar--indeterminate');
    }
  }
}

/* ---------- 批量模式（多人各自一张，串行处理） ---------- */
function formatFileSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

function stripExt(name) {
  return String(name || '照片').replace(/\.[^.]+$/, '') || '照片';
}

function batchStatusText(item) {
  if (item.status === 'processing') return '抠图中…';
  if (item.status === 'done') return '完成';
  if (item.status === 'error') return '失败';
  return '等待';
}

function createBatchItem(item) {
  const li = document.createElement('li');
  li.className = 'batch-item';
  li.dataset.id = String(item.id);

  const name = document.createElement('span');
  name.className = 'batch-item__name';
  name.textContent = item.name;
  name.title = item.name;

  const size = document.createElement('span');
  size.className = 'batch-item__size';
  size.textContent = formatFileSize(item.file.size);

  const status = document.createElement('span');
  status.className = 'batch-item__status';

  li.append(name, size, status);
  li.addEventListener('click', () => {
    if (item.status === 'done') openBatchItem(item);
  });
  el.batchList.appendChild(li);
  updateBatchUi(item);
}

function updateBatchUi(item) {
  const li = el.batchList.querySelector(`[data-id="${item.id}"]`);
  if (!li) return;
  const status = li.querySelector('.batch-item__status');
  status.textContent = batchStatusText(item);
  status.dataset.state = item.status;
  li.classList.toggle('is-done', item.status === 'done');
  li.classList.toggle('is-error', item.status === 'error');
  li.title = item.status === 'error' ? item.error : '';

  const oldRetry = li.querySelector('.batch-item__retry');
  if (oldRetry) oldRetry.remove();
  if (item.status === 'error') {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'link-button batch-item__retry';
    retry.textContent = '重试';
    retry.addEventListener('click', (e) => {
      e.stopPropagation();
      item.status = 'pending';
      item.error = '';
      updateBatchUi(item);
      processBatch();
    });
    li.appendChild(retry);
  }
}

function showBatchPanel() {
  el.upload.hidden = true;
  el.result.hidden = true;
  el.batchPanel.hidden = false;
}

function addBatchFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;

  for (const file of files) {
    const item = {
      id: ++batchSeq,
      file,
      name: file.name || `照片-${batchSeq}`,
      status: 'pending',
      cutout: null,
      bounds: null,
      face: null,
      error: '',
    };
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      item.status = 'error';
      item.error = '仅支持 JPG / PNG / WebP';
    } else if (file.size > MAX_FILE_MB * 1024 * 1024) {
      item.status = 'error';
      item.error = `照片不能超过 ${MAX_FILE_MB}MB`;
    }
    state.batch.push(item);
    createBatchItem(item);
  }

  showBatchPanel();
  el.batchNote.textContent = '按当前规格、底色与微调逐张生成，串行处理避免内存占用过高。';
  processBatch();
}

/** 串行处理队列：ONNX 推理并发会撑爆内存 */
async function processBatch() {
  if (state.batchBusy) return;
  const queue = state.batch.filter((item) => item.status === 'pending');
  if (!queue.length) {
    syncBatchActions();
    return;
  }

  state.batchBusy = true;
  for (const item of queue) {
    item.status = 'processing';
    updateBatchUi(item);
    try {
      item.cutout = await segment(item.file);
      item.bounds = findAlphaBounds(item.cutout);
      if (!item.bounds) throw new Error(T.ui.no_face);
      // 批量同样在原图上做真实人脸检测 + 三档决策（单张同款逻辑）
      let det = null;
      let detOk = true;
      try {
        const bmp = await createImageBitmap(item.file);
        const oc = document.createElement('canvas');
        oc.width = bmp.width;
        oc.height = bmp.height;
        oc.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close();
        det = await detectFace(oc);
        if (det) {
          const k = item.cutout.width / oc.width;
          det = {
            ...det,
            box: { x: det.box.x * k, y: det.box.y * k, w: det.box.w * k, h: det.box.h * k },
            rightEye: { x: det.rightEye.x * k, y: det.rightEye.y * k },
            leftEye: { x: det.leftEye.x * k, y: det.leftEye.y * k },
          };
        }
      } catch (e) {
        detOk = false;
      }
      if (det && det.score >= 0.5) item.face = toFaceAnchor(det);
      else if (det && det.score >= 0.15) item.face = estimateFace(item.cutout, item.bounds);
      else if (detOk) {
        // 模型跑通但未检出人脸（非人物照片）——拦截（与单张同款）
        throw new Error(T.ui.no_face);
      } else {
        // 模型加载失败（网络）——放行轮廓估算
        item.face = estimateFace(item.cutout, item.bounds);
        item.faceWarn = true;
      }
      item.status = 'done';
    } catch (err) {
      item.status = 'error';
      item.error = friendlyMessage(err) || '处理失败，请重试';
    }
    updateBatchUi(item);
  }
  state.batchBusy = false;
  // 处理期间用户可能给失败项点了「重试」，这里再跑一轮
  if (state.batch.some((item) => item.status === 'pending')) {
    processBatch();
    return;
  }
  syncBatchActions();
}

function syncBatchActions() {
  const done = state.batch.filter((item) => item.status === 'done').length;
  const failed = state.batch.filter((item) => item.status === 'error').length;
  const pending = state.batch.filter((item) => item.status === 'pending' || item.status === 'processing').length;
  el.batchDownload.disabled = done === 0 || state.batchBusy;
  el.batchDownload.textContent = done ? `打包下载 ZIP（${done} 张）` : '打包下载 ZIP';
  if (state.batchBusy) {
    el.batchNote.textContent = `正在处理… 已完成 ${done} / ${state.batch.length}`;
  } else if (!pending) {
    el.batchNote.textContent = failed
      ? `完成 ${done} 张，失败 ${failed} 张，失败的可点「重试」。`
      : `全部完成，共 ${done} 张，可按当前设置打包下载。`;
  }
}

/** 点列表里已完成的一项，切到单张模式继续微调 */
function openBatchItem(item) {
  state.cutout = item.cutout;
  state.bounds = item.bounds;
  state.face = item.face;
  state.cutoutBeautified = null;
  state.layout = null;
  invalidateBeauty();
  el.batchPanel.hidden = true;
  el.upload.hidden = true;
  el.result.hidden = false;
  el.backToBatch.hidden = false;
  el.batchNote.textContent = '按当前规格、底色与微调逐张生成，串行处理避免内存占用过高。';
  render();
}

function backToBatch() {
  if (!state.batch.length) return;
  showBatchPanel();
  syncBatchActions();
}

/** 批量导出：每张用当前规格/底色/微调/美颜独立合成，再打包 ZIP */
async function downloadBatchZip() {
  const items = state.batch.filter((item) => item.status === 'done');
  if (!items.length) return;

  const size = currentSize();
  const bg = currentBg();
  const bgPart = state.bg === 'custom' ? '自定义底色' : bg.label;
  const type = bg.rgb ? 'image/jpeg' : 'image/png';
  const ext = bg.rgb ? 'jpg' : 'png';

  el.batchDownload.disabled = true;
  el.batchNote.textContent = '正在打包…';
  try {
    const fflate = await loadFflate();
    const files = {};
    const used = new Set();
    for (const item of items) {
      const source =
        state.beauty.enabled && state.beauty.strength > 0
          ? beautify(item.cutout, state.beauty.strength)
          : item.cutout;
      const canvas = compose(
        source,
        size,
        bg.rgb,
        state.adjust,
        item.bounds,
        state.faceAlign ? item.face : null
      );
      const blob = await canvasToBlob(canvas, type, 0.95);
      let name = `${stripExt(item.name)}-证件照.${ext}`;
      let n = 2;
      while (used.has(name)) name = `${stripExt(item.name)}-${n++}-证件照.${ext}`;
      used.add(name);
      files[name] = new Uint8Array(await blob.arrayBuffer());
    }
    const zipped = fflate.zipSync(files, { level: 6 });
    downloadBlob(new Blob([zipped], { type: 'application/zip' }), `证件照-批量-${size.label}-${bgPart}.zip`);
    el.batchNote.textContent = `已打包 ${items.length} 张`;
  } catch (err) {
    el.batchNote.textContent = friendlyMessage(err) || '打包失败，请重试';
  } finally {
    el.batchDownload.disabled = false;
  }
}

/* ---------- 批量导出多规格（fflate 打包 ZIP） ---------- */
let fflatePromise = null;

/** 优先 ESM import，失败回退 UMD 全局变量 */
async function loadFflate() {
  if (fflatePromise) return fflatePromise;
  fflatePromise = (async () => {
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js');
      if (mod && typeof mod.zipSync === 'function') return mod;
    } catch {
      // ESM 加载失败，走 UMD 回退
    }
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('ZIP 组件加载失败，请检查网络后重试'));
      document.head.appendChild(script);
    });
    if (!window.fflate || typeof window.fflate.zipSync !== 'function') {
      throw new Error('ZIP 组件加载失败，请检查网络后重试');
    }
    return window.fflate;
  })();
  try {
    return await fflatePromise;
  } catch (err) {
    fflatePromise = null;
    throw err;
  }
}

function buildBatchOptions() {
  for (const [key, size] of Object.entries(SIZES)) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = key;
    input.checked = true;
    const text = document.createElement('span');
    text.textContent = `${size.label}（${size.width}×${size.height}）`;
    label.append(input, text);
    el.batchOptions.appendChild(label);
  }
}

async function runBatchExport() {
  if (!state.cutout) return;
  const keys = [...el.batchOptions.querySelectorAll('input:checked')].map((i) => i.value);
  if (!keys.length) {
    el.batchStatus.textContent = '请至少选择一个规格';
    return;
  }

  const bg = currentBg();
  const bgPart = state.bg === 'custom' ? '自定义底色' : bg.label;
  const type = bg.rgb ? 'image/jpeg' : 'image/png';
  const ext = bg.rgb ? 'jpg' : 'png';

  el.batchStatus.textContent = '正在生成…';
  el.batchConfirm.disabled = true;
  try {
    const fflate = await loadFflate();
    const files = {};
    for (const key of keys) {
      const size = SIZES[key];
      const canvas = compose(
        activeCutout(),
        size,
        bg.rgb,
        state.adjust,
        state.bounds,
        state.faceAlign ? state.face : null
      );
      const blob = await canvasToBlob(canvas, type, 0.95);
      const name = `证件照-${size.label.replace(/\//g, '')}-${bgPart}.${ext}`;
      files[name] = new Uint8Array(await blob.arrayBuffer());
    }
    const zipped = fflate.zipSync(files, { level: 6 });
    downloadBlob(new Blob([zipped], { type: 'application/zip' }), '证件照-多规格.zip');
    el.batchStatus.textContent = `已生成 ${keys.length} 个文件`;
    setTimeout(() => el.batchDialog.close(), 600);
  } catch (err) {
    el.batchStatus.textContent = friendlyMessage(err) || '打包失败，请重试';
  } finally {
    el.batchConfirm.disabled = false;
  }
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
    // 处理后立即清空 value：失败后重选"同一个文件"才能再次触发
    // change（浏览器对相同 value 不派发事件——C09 故障恢复实测踩到）
    el.file.value = '';
    if (file) handleFile(file);
  });

  // 批量上传：多次选择会累积到队列
  el.batchPick.addEventListener('click', () => el.batchFile.click());
  el.batchFile.addEventListener('change', () => {
    addBatchFiles(el.batchFile.files || []);
    el.batchFile.value = '';
  });
  el.batchDownload.addEventListener('click', downloadBatchZip);
  el.batchBack.addEventListener('click', resetAll);
  el.batchClear.addEventListener('click', () => {
    if (state.batchBusy) return;
    state.batch = [];
    el.batchList.textContent = '';
    el.batchDownload.disabled = true;
    el.batchNote.textContent = '队列已清空。';
  });
  el.backToBatch.addEventListener('click', backToBatch);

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
  if (el.copyPhoto) el.copyPhoto.addEventListener('click', copyPhotoToClipboard);
  // 重传 = 重置并直接打开文件选择器（预览旁 + actions 里两处入口）
  const reupload = () => { resetAll(); el.file.click(); };
  el.restart.addEventListener('click', reupload);
  const restartTop = document.getElementById('restart-top');
  if (restartTop) restartTop.addEventListener('click', reupload);
  const heroCta = document.getElementById('hero-cta');
  if (heroCta) heroCta.addEventListener('click', () => {
    document.getElementById('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // 微调滑块：拖动实时预览
  el.faceAlign.addEventListener('change', () => {
    state.faceAlign = el.faceAlign.checked;
    scheduleRender();
  });
  el.adjustY.addEventListener('input', () => {
    state.adjust.offsetY = Number(el.adjustY.value) / 100;
    el.adjustYValue.textContent = `${el.adjustY.value}%`;
    scheduleRender();
  });
  el.adjustX.addEventListener('input', () => {
    state.adjust.offsetX = Number(el.adjustX.value) / 100;
    el.adjustXValue.textContent = `${el.adjustX.value}%`;
    scheduleRender();
  });
  el.adjustScale.addEventListener('input', () => {
    state.adjust.scale = Number(el.adjustScale.value) / 100;
    el.adjustScaleValue.textContent = `${el.adjustScale.value}%`;
    scheduleRender();
  });
  el.adjustReset.addEventListener('click', () => {
    state.adjust = { offsetY: 0, offsetX: 0, scale: 1 };
    syncAdjustUi();
    scheduleRender();
  });

  // 美颜
  el.beautyToggle.addEventListener('change', () => {
    state.beauty.enabled = el.beautyToggle.checked;
    // 打开时若强度为 0，给一个轻度的默认值，避免「开了没效果」
    if (state.beauty.enabled && state.beauty.strength === 0) {
      state.beauty.strength = 50;
      syncBeautyUi();
    }
    invalidateBeauty();
    scheduleRender();
  });
  el.beautyStrength.addEventListener('input', () => {
    state.beauty.strength = Number(el.beautyStrength.value);
    el.beautyStrengthValue.textContent = el.beautyStrength.value;
    if (!state.beauty.enabled) return;
    invalidateBeauty();
    scheduleRender();
  });

  // 批量导出
  el.batchExport.addEventListener('click', () => {
    el.batchStatus.textContent = '';
    el.batchDialog.showModal();
  });
  el.batchCancel.addEventListener('click', () => el.batchDialog.close());
  el.batchConfirm.addEventListener('click', runBatchExport);
}

buildSizeSelect();

/* ---------- 右侧面板折叠收纳：默认只展开"操作按钮 + 尺寸"，
   微调/背景/美颜/打印纸收起为可点开的小节（解决面板全摊开的"一团乱"） ---------- */
(function foldControls() {
  const controls = document.querySelector('.result__controls');
  if (!controls) return;
  const kids = [...controls.children];
  // 结构顺序：actions(0) + Size(1) + Adjust(2) + Background(3) + Touch-up(4) + Print(5)
  for (const el of kids.slice(2)) {
    if (!el.classList.contains('control') || el.querySelector('.control__title') === null) continue;
    if (el.classList.contains('control--fold')) continue;
    const h = el.querySelector('.control__title');
    // B02 修复：summary 必须是 <details> 的直接首个子元素——浏览器折叠
    // 交互（点击切换/键盘/默认标题渲染）只认这种结构；此前 summary 被
    // 包进 control__body，四个折叠全部失效
    const det = document.createElement('details');
    det.className = 'control control--fold';
    const sum = document.createElement('summary');
    sum.className = 'control__title';
    sum.textContent = h.textContent;
    h.remove();
    const body = document.createElement('div');
    body.className = 'control__body';
    while (el.firstChild) body.appendChild(el.firstChild);
    det.append(sum, body);
    el.replaceWith(det);
  }
})();

/* ---------- URL ?size= 参数预选（着陆页 CTA 直达） ---------- */
(function presetFromUrl() {
  try {
    const m = location.search.match(/[?&]size=([a-z0-9_]+)/i);
    if (m && SIZES[m[1]]) {
      state.sizeKey = m[1];
      syncChips(m[1]);
      try { localStorage.setItem('idphoto-size', m[1]); } catch (e) {}
    }
  } catch (e) {}
})();

/* ---------- 启动预选：localStorage > GeoIP > 语言默认 ---------- */
(function presetOnBoot() {
  try {
    const saved = localStorage.getItem('idphoto-size');
    // 校验：localStorage 记忆的规格必须在当前语言可见组内（如英文页存过
    // 社保卡/一寸 → 不应复活为当前规格，否则出片规格莫名其妙）
    if (saved && SIZES[saved] && VISIBLE_GROUPS.some((g) => SIZE_GROUPS.find((x) => x.key === g)?.items.includes(saved))) {
      state.sizeKey = saved;
      syncChips(saved);
      return;
    }
  } catch (e) {}
  // 无记忆：按语言默认（英文站默认 US Passport/Visa，中文站默认一寸）
  const langDefault = LANG === 'zh' ? 'one_inch' : LANG === 'ja' ? 'japan_passport' : LANG === 'ko' ? 'korea_visa' : 'us_visa';
  state.sizeKey = langDefault;
  syncChips(langDefault);
  // GeoIP 异步校正（用户无记忆且未手动操作时才提示）
  const via = fetch('https://ipwho.is/?fields=country_code')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const geoApplied = { v: false };
  via.then((d) => {
    if (!d || !d.country_code || geoApplied.v) return;
    const preset = COUNTRY_PRESET[d.country_code];
    if (!preset || preset === state.sizeKey) return;
    state.sizeKey = preset;
    syncChips(preset);
    const name = COUNTRY_NAME[d.country_code] || d.country_code;
    const hint = T.geo.hint(name);
    if (window.__geoHint) window.__geoHint(hint);
  });
})();

function syncChips(key) {
  if (el.sizeSelect) {
    el.sizeSelect.value = key;
    // 规格不在可见组（如 GeoIP/旧代码塞入的中文规格出现在英文页）：
    // 以 select 实际能选中的值为准，避免"显示 A 输出 B"
    if (el.sizeSelect.value !== key && el.sizeSelect.selectedOptions[0]) {
      state.sizeKey = el.sizeSelect.value;
    }
  }
  el.customRow.hidden = state.sizeKey !== 'custom';
  scheduleRender();
}
buildBgChips();
buildPaperChips();
buildBatchOptions();
syncAdjustUi();
syncBeautyUi();
bindEvents();
el.downloadLayout.textContent = layoutLabel();
el.downloadSingle.disabled = true;
el.downloadLayout.disabled = true;
el.batchExport.disabled = true;
el.faceAlign.checked = state.faceAlign;

// 注册 Service Worker，实现离线可用（路径用相对地址，兼容子目录部署）
// updateViaCache:'none' —— SW 自身更新检查绕过 HTTP 缓存：
// 否则 GitHub Pages 10 分钟 HTTP 缓存窗口内浏览器不重新拉 sw.js，
// 用户会被旧 SW + 旧缓存锁在老版本上（新 HTML 配旧 JS → 初始化崩）。
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url), { updateViaCache: 'none' }).catch(() => {
      // 注册失败（如用 file:// 打开）不影响工具本身
    });
  });
}

/* ---------- 首访 3 秒自动滚到工具区（用户未手动操作时不打断） ---------- */
(function autoRevealTool() {
  try {
    if (sessionStorage.getItem('idphoto-revealed')) return;
    if (location.hash || /[?&]size=/.test(location.search)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    sessionStorage.setItem('idphoto-revealed', '1');
    let userActed = false;
    const mark = () => { userActed = true; };
    for (const ev of ['wheel', 'touchmove', 'keydown']) {
      addEventListener(ev, mark, { once: true, passive: true });
    }
    setTimeout(() => {
      if (userActed || scrollY > 80) return;
      const tool = document.getElementById('tool');
      if (tool) tool.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 3000);
  } catch (e) {}
})();
