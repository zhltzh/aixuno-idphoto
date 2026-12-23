import { segment, friendlyMessage } from './js/remover.js';
import { estimateFace } from './js/face.js';
import { detectFaces, detectFacesLow, detectFace, toFaceAnchor } from './js/faceDetect.js';
import {
  SIZES,
  SIZE_GROUPS,
  BG_COLORS,
  PAPERS,
  compose,
  composeLayout,
  layoutInfo,
  beautify,
  findAlphaBounds,
  canvasToBlob,
  downloadBlob,
} from './js/idphoto.js';
const idphotoExports = { layoutInfo };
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
  lastFile: null,
  singleBlob: null,   // D01：单张下载预生成缓存（render 后异步生成）
  singleBlobKey: null, // 缓存键（规格+背景+微调+美颜 变化即失效）
  layoutBlob: null,    // D02：排版下载预生成缓存
  layoutBlobKey: null,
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

/* ---------- 排版纸张（HOTFIX-009：动态计算行列+实时预览） ---------- */
function paperCount(paper) {
  // B02：不再用固定 cols/rows，改为按当前照片尺寸动态计算
  if (!state.result) return 0;
  const info = layoutInfo(state.result, paper);
  return info.count;
}

function buildPaperChips() {
  for (const paper of Object.values(PAPERS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.paper = paper.key;
    btn.setAttribute('aria-pressed', String(paper.key === state.paper));
    // B01：显示真实行列（基于当前照片尺寸动态计算）
    const sub = state.result
      ? `${paper.width}×${paper.height} · ${getLayoutInfo(paper).cols}列×${getLayoutInfo(paper).rows}行`
      : `${paper.width}×${paper.height}`;
    btn.innerHTML = `<strong>${T.papers[paper.key] ?? paper.label}</strong><span>${sub}</span>`;
    btn.addEventListener('click', () => {
      state.paper = paper.key;
      for (const other of el.paperList.querySelectorAll('.chip')) {
        other.setAttribute('aria-pressed', String(other.dataset.paper === paper.key));
      }
      state.layout = null;
      state.layoutBlob = null; // D02：纸张变化，排版缓存失效
      updatePaperChips();
      el.downloadLayout.textContent = layoutLabel();
      // HOTFIX-005：点纸张自动切到排版预览（选纸=想看排版效果）
      const layoutRadio = document.querySelector('input[name="preview-mode"][value="layout"]');
      if (layoutRadio && !layoutRadio.checked) {
        layoutRadio.checked = true;
        layoutRadio.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        updateLayoutPreview();
      }
    });
    el.paperList.appendChild(btn);
  }
}

/** 获取当前排版信息（缓存） */
function getLayoutInfo(paper) {
  if (!state.result) return { cols: 0, rows: 0, count: 0 };
  const { layoutInfo } = idphotoExports;
  return layoutInfo(state.result, paper || PAPERS[state.paper]);
}

/** 更新纸张 chips 的行列文字（照片/规格切换后调用） */
function updatePaperChips() {
  if (!state.result) return;
  for (const chip of el.paperList.querySelectorAll('.chip')) {
    const paper = PAPERS[chip.dataset.paper];
    if (!paper) continue;
    const info = getLayoutInfo(paper);
    const sub = chip.querySelector('span');
    if (sub) sub.textContent = `${paper.width}×${paper.height} · ${info.cols}列×${info.rows}行 · ${info.count}${T.ui.sheets ?? '张'}`;
  }
}

function layoutLabel() {
  const paper = PAPERS[state.paper] || PAPERS.six;
  if (!state.result) return LANG === 'zh' ? '下载打印版' : 'Download print sheet';
  const info = getLayoutInfo(paper);
  return info.count
    ? (LANG === 'zh' ? `下载 ${T.papers[state.paper] ?? paper.label} ${info.count}张` : `Download ${T.papers[state.paper] ?? paper.label} (${info.count})`)
    : (LANG === 'zh' ? `下载${paper.label.replace('纸', '')}排版` : `Download ${T.papers[state.paper] ?? paper.label}`);
}

/** B01（HOTFIX-009）：排版实时预览——在照片预览区切换单张/排版视图 */
function updateLayoutPreview() {
  const previewMode = document.querySelector('input[name="preview-mode"]:checked')?.value || 'single';
  const canvas = document.getElementById('preview');
  if (!canvas || !state.result) return;

  if (previewMode === 'layout') {
    const paper = PAPERS[state.paper] || PAPERS.six;
    if (!state.layout) state.layout = composeLayout(state.result, paper);
    const layout = state.layout;
    // 显示排版（等比缩放到预览区域）
    const maxWidth = canvas.parentElement?.clientWidth || 320;
    const scale = Math.min(maxWidth / layout.width, 480 / layout.height, 1);
    canvas.width = Math.round(layout.width * scale);
    canvas.height = Math.round(layout.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(layout, 0, 0, canvas.width, canvas.height);
    // 更新 meta
    const info = state.layout.__layoutInfo || getLayoutInfo(paper);
    el.meta.textContent = `${info.cols}列 × ${info.rows}行 · ${info.count}${T.ui.sheets ?? '张'} · ${T.papers[state.paper] ?? paper.label}`;
    pregenLayoutBlob(); // D02：排版预览打开时预生成排版下载 blob
  } else {
    // 单张模式（原有逻辑）
    render();
  }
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
    btn.innerHTML = `<i style="background:${item.swatch}"></i>`;
    btn.title = item.label;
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
  // C03 肩部覆盖（FIX-004）：特写自拍按国标头高放大后下巴以下为纯背景
// （视觉"只剩头"）——特写自拍的 bodyBottom <0.5 提示换半身照；
// 含帽/高发照头顶保护压缩后 ≈0.78 属正常构图，不提示
state.bodyWarn = canvas.__meta ? canvas.__meta.bodyBottom < 0.72 : false;

  el.preview.width = canvas.width;
  el.preview.height = canvas.height;
  const pctx = el.preview.getContext('2d');
  pctx.clearRect(0, 0, canvas.width, canvas.height);
  pctx.drawImage(canvas, 0, 0);
  el.preview.classList.toggle('is-transparent', !bg.rgb);

  const mmText = size.mm ? ` · ${size.mm}` : '';
  el.meta.textContent = `${size.width} × ${size.height} px${mmText} · ${bg.label}`
    + (state.faceWarn ? ` · ${T.ui.face_warn}` : '')
    + (state.bodyWarn ? ` · ${T.ui.body_warn ?? '肩部/上身不足，建议使用半身照'}` : '');
  el.downloadSingle.disabled = false;
  el.downloadLayout.disabled = false;
  if (el.batchExport) el.batchExport.disabled = false;
  const shareBtn = document.getElementById('share-photo');
  if (shareBtn) shareBtn.disabled = false;
  el.downloadLayout.textContent = layoutLabel();
  updatePaperChips(); // B01：规格/背景变化后更新纸张行列文字
  pregenSingleBlob(); // D01：出片/参数变化后异步预生成下载 blob
}

function showStatus(kind, text) {
  el.progress.hidden = false;
  el.progress.dataset.state = kind;
  el.progressText.textContent = text;
  el.progressIcon.hidden = kind === 'error';
  // B 组（FIX-005）：错误走独立 ErrorDialog（先关 Loading 停动画/计时器）
  if (kind === 'busy') modelStatusGate(text);
  else if (kind === 'error') {
    showErrorDialog(shortErrTitle(text), text);
  }
}

/** 错误标题提炼（ErrorDialog 独立标题） */
function shortErrTitle(msg) {
  if (/人脸|face|多张|Multiple/i.test(msg)) return LANG === 'zh' ? '未检测到人脸' : 'No face detected';
  if (/清晰|clear|正脸|front|单人|single/i.test(msg)) return LANG === 'zh' ? '照片不合适' : 'Photo not suitable';
  if (/格式|format|解码|decode/i.test(msg)) return LANG === 'zh' ? '文件格式不支持' : 'Unsupported format';
  if (/体积|size|大/i.test(msg)) return LANG === 'zh' ? '文件体积超限' : 'File too large';
  if (/网络|network|下载|download|HTTP/i.test(msg)) return LANG === 'zh' ? '模型下载失败' : 'Model download failed';
  if (/加载|初始化|initializ|wasm|引擎/i.test(msg)) return LANG === 'zh' ? '模型加载失败' : 'Model failed to load';
  return LANG === 'zh' ? '处理失败' : 'Processing failed';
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
  state.lastFile = file; // B06：失败重试复用已选照片
  el.upload.hidden = true;
  el.result.hidden = true;
  el.progress.hidden = false;
  el.progress.dataset.state = 'busy';
  showStatus('busy', '正在准备…');

  try {
    // ===== C02 处理顺序：先人脸检测（原图）→ 确认单人像 → 再人像分割 =====
    // 决策矩阵（C03/C04，杜绝一切放行分支）：
    //   模型加载/推理失败 → 拦截"人脸检测失败，请重试"（重传即重试）
    //   无脸            → 拦截"未检测到人脸，请上传清晰的正面人像照片"
    //   多人（≥2 置信脸） → 拦截"检测到多张人脸，请上传单人照片"
    //   单脸低置信（<0.55）→ 拦截"无法确认清晰人脸，请更换照片"
    //   单脸 ≥0.55       → 继续：抠图 → 真实锚点构图（estimateFace 仅作
    //                      anchor 失效时的构图兜底，绝不用作"是不是人"的判据）
    showStatus('busy', '正在检测人脸…');
    let origCanvas;
    {
      const bmp = await createImageBitmap(file);
      origCanvas = document.createElement('canvas');
      origCanvas.width = bmp.width;
      origCanvas.height = bmp.height;
      origCanvas.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();
    }
    let faces;
    let isLowConfidence = false;
    try {
      faces = await detectFaces(origCanvas, (text) => { showStatus('busy', text); modelStatusGate(text); });
    } catch (err) {
      // C04.4/5：模型加载或推理失败——拦截提示重试（重传即重试），不放行
      console.error('[faceDetect]', err);
      modelStatusGate('done');
      const loadFail = /加载|下载|网络|fetch|network|HTTP/i.test(String(err?.message || err));
      throw new Error(loadFail
        ? (T.ui.face_load_fail ?? '人脸检测模型加载失败，请重试')
        : (T.ui.face_detect_fail ?? '人脸检测失败，请重试'));
    }
    if (faces.length === 0) {
      // HOTFIX-009 A01：高置信无结果 → 低置信二次检测
      // 非标准正面但肉眼可见的人脸（侧转/特殊角度/光照）常在 0.30-0.55
      try {
        showStatus('busy', '正在二次检测人脸…');
        const lowFaces = await detectFacesLow(origCanvas, (text) => { showStatus('busy', text); modelStatusGate(text); });
        if (lowFaces.length >= 1 && lowFaces[0].score >= 0.30) {
          faces = [lowFaces[0]];
          isLowConfidence = true;
        }
      } catch (e) {
        // 二次检测也失败——保持"无人脸"结果
      }
    }
    if (faces.length === 0) {
      modelStatusGate('done');
      throw new Error(T.ui.no_face ?? '未检测到人脸：请上传包含人脸的清晰正面照片');
    }
    if (faces.length >= 2) {
      const dominant = faces[0].score >= faces[1].score * 1.35;
      if (dominant && faces[0].score >= 0.80) {
        // HOTFIX-009-A01 实测修复：一张高分真脸（≥0.80）+ 一张低分假阳性
        // （大框误检身体/衣服图案，用户照片实测 0.943 真脸 + 0.565 假阳性
        // 540×697px 巨框）→ 保留真脸继续处理，不拦截
        faces = [faces[0]];
      } else if (dominant) {
        modelStatusGate('done');
        throw new Error(T.ui.unclear_face ?? '无法确认清晰人脸，请更换照片');
      } else {
        // 真多人（分数接近）→ 提示选择单人照片
        modelStatusGate('done');
        throw new Error(T.ui.multi_face ?? '检测到多张人脸，请上传单人照片');
      }
    }
    const det = faces[0];
    if (!isLowConfidence && det.score < 0.55) {
      modelStatusGate('done');
      throw new Error(T.ui.unclear_face ?? '无法确认清晰人脸，请更换照片');
    }
    // 脸框合理性（拦海报/贴图/极端比例误检）
    const faceArea = det.box.w * det.box.h;
    const areaRatio = faceArea / (origCanvas.width * origCanvas.height);
    const faceAR = det.box.w / Math.max(1, det.box.h);
    if (areaRatio < 0.008 || areaRatio > 0.92 || faceAR < 0.45 || faceAR > 2.4) {
      modelStatusGate('done');
      throw new Error(T.ui.unclear_face ?? '无法确认清晰人脸，请更换照片');
    }

    // ===== 人像确认后：分割与构图 =====
    const cutout = await segment(file, (text) => { showStatus('busy', text); modelStatusGate(text); });
    state.cutout = cutout;
    state.bounds = findAlphaBounds(cutout);
    // 原图坐标 → cutout 坐标（等比缩放）
    const k = cutout.width / origCanvas.width;
    const detInCutout = {
      ...det,
      box: { x: det.box.x * k, y: det.box.y * k, w: det.box.w * k, h: det.box.h * k },
      rightEye: { x: det.rightEye.x * k, y: det.rightEye.y * k },
      leftEye: { x: det.leftEye.x * k, y: det.leftEye.y * k },
    };
    state.face = toFaceAnchor(detInCutout) ?? estimateFace(cutout, state.bounds);
    // HOTFIX-006：补脸框水平中心（cutout 坐标）——compose 居中用检测框
    // 中心（不随身体偏移/不受侧脸眼距影响），anchor 结构无 box 需单独带
    if (state.face && detInCutout.box) state.face.faceBoxCenterX = detInCutout.box.x + detInCutout.box.w / 2;
    state.faceWarn = false;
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
    // D 组（FIX-004）编辑工作台态：收起 hero/营销区，紧凑一屏编辑
    document.body.classList.add('editing');
    // 生成后把结果面板滚入视野：控制面板（规格/底色/微调）就在结果旁，不再"藏"着
    el.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    el.backToBatch.hidden = state.batch.length === 0;
    render();
  } catch (err) {
    console.error('[handleFile]', err);
    state.cutout = null;
    // A 组（FIX-004）：全部错误统一居中浮窗（showStatus error → 浮窗+按钮）
    showStatus('error', friendlyMessage(err) || '处理失败，请换一张照片重试');
    el.upload.hidden = false;
  } finally {
    state.busy = false;
  }
}

function resetAll() {
  renderToken++;
  document.body.classList.remove('editing'); // 退出编辑工作台态
  state.cutout = null;
  state.cutoutBeautified = null;
  state.bounds = null;
  state.singleBlob = null; // D01：换照片清缓存
  state.singleBlobKey = null;
  state.layoutBlob = null; // D02
  state.layoutBlobKey = null;
  state.layout = null;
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
  if (el.batchExport) el.batchExport.disabled = true;
  const sb = document.getElementById('share-photo');
  if (sb) sb.disabled = true;
  syncAdjustUi();
  syncBeautyUi();
}

/* ---------- 下载（D01/D02：blob 预生成缓存，点击即时下载 P95<200ms） ---------- */
function baseName() {
  const size = currentSize();
  const bg = currentBg();
  const bgPart = state.bg === 'custom' ? (T.bgs.custom ?? 'Custom') : bg.label;
  const prefix = LANG === 'zh' ? '证件照' : 'idphoto';
  return `${prefix}-${size.label}-${bgPart}`;
}

/** 当前成品状态的缓存键（任何影响输出的参数变化都会使缓存失效） */
function singleBlobKey() {
  const size = currentSize();
  return [size.key ?? state.sizeKey, state.bg, state.customBg, JSON.stringify(state.adjust), state.beautify, state.beautifyLevel].join('|');
}

/** D01：render 后异步预生成单张 blob（不阻塞 UI；失败静默——点击时兜底现生成） */
function pregenSingleBlob() {
  if (!state.result) return;
  const key = singleBlobKey();
  if (state.singleBlobKey === key && state.singleBlob) return;
  state.singleBlobKey = key;
  state.singleBlob = null;
  const type = currentBg().rgb ? 'image/jpeg' : 'image/png';
  // 让出主线程一帧再编码（预览渲染优先）
  setTimeout(async () => {
    try {
      if (singleBlobKey() !== key) return; // 参数又变了，丢弃本次
      state.singleBlob = await canvasToBlob(state.result, type, 0.95);
    } catch { state.singleBlob = null; }
  }, 50);
}

/** D02：排版预览打开时预生成排版 blob */
function pregenLayoutBlob() {
  if (!state.result) return;
  const key = [singleBlobKey(), state.paper].join('|');
  if (state.layoutBlobKey === key && state.layoutBlob) return;
  state.layoutBlobKey = key;
  state.layoutBlob = null;
  const paper = PAPERS[state.paper] || PAPERS.six;
  setTimeout(async () => {
    try {
      if ([singleBlobKey(), state.paper].join('|') !== key) return;
      if (!state.layout) state.layout = composeLayout(state.result, paper);
      state.layoutBlob = await canvasToBlob(state.layout, 'image/jpeg', 0.95);
    } catch { state.layoutBlob = null; }
  }, 50);
}

async function downloadSingle() {
  if (!state.result) return;
  const ext = currentBg().rgb ? 'jpg' : 'png';
  const name = `${baseName()}.${ext}`;
  // D01：预生成缓存命中 → 直接触发下载（无编码等待）
  if (state.singleBlob && state.singleBlobKey === singleBlobKey()) {
    downloadBlob(state.singleBlob, name);
    pulseDone();
    return;
  }
  // 兜底：缓存未命中（快速连点/刚出片）——现生成并即时反馈
  pulseDone();
  const type = ext === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await canvasToBlob(state.result, type, 0.95);
  downloadBlob(blob, name);
}

async function downloadLayout() {
  if (!state.result) return;
  const paper = PAPERS[state.paper] || PAPERS.six;
  const count = paperCount(paper);
  const paperName = T.papers[state.paper] ?? paper.label;
  const suffix = count ? `${paperName}-${count}p` : `${paperName}-sheet`;
  const name = `${baseName()}-${suffix}.jpg`;
  // D02：预生成缓存命中 → 直接下载
  if (state.layoutBlob && state.layoutBlobKey === [singleBlobKey(), state.paper].join('|')) {
    downloadBlob(state.layoutBlob, name);
    pulseDone();
    return;
  }
  pulseDone();
  if (!state.layout) state.layout = composeLayout(state.result, paper);
  const blob = await canvasToBlob(state.layout, 'image/jpeg', 0.95);
  downloadBlob(blob, name);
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

/** 全程状态浮层 + A 组（FIX-005）独立百分比数字元素：
 *  pct 数字实时显示 AI_DL 真实下载百分比（0→100，100% 有完成分支），
 *  数字与状态文案分离（禁止被覆盖）；无 Content-Length 时字节照常累计。
 *  'error:...' 已改走独立 ErrorDialog（B 组），不再复用本浮窗。 */
function modelStatusGate(text) {
  if (!el.modelOverlay) return;
  const s = String(text);
  if (s === 'done') {
    el.modelOverlay.hidden = true;
    modelStatusGate._on = false;
    if (modelStatusGate._watch) { clearInterval(modelStatusGate._watch); modelStatusGate._watch = null; }
    hideErrorDialog();
    const bar = el.modelOverlay.querySelector('.model-overlay__bar');
    const pctEl = document.getElementById('model-overlay-pct');
    if (bar) {
      bar.classList.remove('model-overlay__bar--indeterminate');
      const fill = bar.firstElementChild;
      if (fill) fill.style.width = '0%';
    }
    if (pctEl) pctEl.textContent = '';
    return;
  }
  el.modelOverlay.hidden = false;
  if (el.modelOverlayText) el.modelOverlayText.textContent = s;
  modelStatusGate._on = true;
  modelStatusGate._last = Date.now();
  modelStatusGate._timeoutShown = false;
  if (!modelStatusGate._watch) {
    modelStatusGate._watch = setInterval(async () => {
      if (!modelStatusGate._on) { clearInterval(modelStatusGate._watch); modelStatusGate._watch = null; return; }
      try {
        const { AI_DL } = await import('./js/remover.js');
        // HOTFIX-006：进度行写独立 #model-overlay-sub-dl——固定"请耐心等待"
        // 文案（.model-overlay__note）永不被覆盖（任务书 B02 固定提示要求）
        const sub = document.getElementById('model-overlay-sub-dl') || el.modelOverlay.querySelector('.model-overlay__sub');
        if (sub && AI_DL.total && AI_DL.done < AI_DL.total && /下载/.test(el.modelOverlayText?.textContent || '')) {
          const mb = (nn) => (nn / 1024 / 1024).toFixed(1);
          sub.textContent = LANG === 'zh'
            ? `已下载 ${mb(AI_DL.done)} / ${mb(AI_DL.total)} MB`
            : `Downloaded ${mb(AI_DL.done)} / ${mb(AI_DL.total)} MB`;
        }
      } catch (e) {}
      const idle = Date.now() - (modelStatusGate._last || Date.now());
      if (idle > 60000 && !modelStatusGate._timeoutShown) {
        modelStatusGate._timeoutShown = true;
        modelStatusGate('done');
        showErrorDialog(
          LANG === 'zh' ? '加载超时' : 'Timed out',
          LANG === 'zh' ? '网络连接可能不稳定，请重新尝试。您的照片无需重复选择。' : 'Your network may be unstable. Please retry — no need to re-pick your photo.',
          { retry: 'reload' }
        );
      }
    }, 500);
  }
  // 文本驱动：百分比数字+进度条（与状态文案一致口径）
  const bar = el.modelOverlay.querySelector('.model-overlay__bar');
  const pctEl = document.getElementById('model-overlay-pct');
  if (bar || pctEl) {
    const pctMatch = s.match(/(\d{1,3})\s*%/);
    const fill = bar?.firstElementChild;
    if (pctMatch) {
      const pct = Math.min(100, Number(pctMatch[1]));
      if (pctEl) pctEl.textContent = pct + '%';
      if (bar && fill) {
        bar.classList.remove('model-overlay__bar--indeterminate');
        fill.style.width = pct + '%';
      }
    } else if (fill) {
      bar.classList.add('model-overlay__bar--indeterminate');
      if (pctEl) pctEl.textContent = '';
    }
  }
}

/** B 组（FIX-005）：独立 ErrorDialog——与加载浮窗彻底分离。
 *  错误发生时先关 Loading（含动画/计时器/看门狗），再显示独立浮窗
 *  （独立标题/图标/正文/操作按钮，可视窗口居中，不自动消失）。 */
function showErrorDialog(title, text, opts = {}) {
  modelStatusGate('done'); // 关 Loading + 停计时器 + 看门狗
  const dlg = document.getElementById('error-dialog');
  if (!dlg) { showStatus('error', text); return; }
  document.getElementById('error-dialog-title').textContent = title;
  document.getElementById('error-dialog-text').textContent = text;
  const retryBtn = document.getElementById('error-dialog-retry');
  const cancelBtn = document.getElementById('error-dialog-cancel');
  const isFaceProblem = /人脸|face|多张|Multiple|清晰|clear|正脸|front|单人|single/i.test(text);
  retryBtn.textContent = isFaceProblem
    ? (LANG === 'zh' ? '重新选择照片' : 'Choose another photo')
    : (LANG === 'zh' ? '重新尝试' : 'Retry');
  cancelBtn.textContent = LANG === 'zh' ? '取消' : 'Cancel';
  retryBtn.onclick = () => {
    hideErrorDialog();
    if (isFaceProblem || opts.retry === 'pick') {
      resetAll();
      el.file.click();
    } else if (opts.retry === 'reload' || !state.lastFile) {
      if (state.lastFile) handleFile(state.lastFile);
      else location.reload();
    } else {
      handleFile(state.lastFile); // 模型加载失败：复用照片重试
    }
  };
  cancelBtn.onclick = () => { hideErrorDialog(); resetAll(); };
  dlg.hidden = false;
}
function hideErrorDialog() {
  const dlg = document.getElementById('error-dialog');
  if (dlg) dlg.hidden = true;
}

/* showGateError/clearGateError 已删除（FIX-005 B 组：独立 ErrorDialog 替代） */
/* clearGateError 已删除（FIX-005 B 组） */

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
      // 批量与单张同一决策矩阵（C03.5）：先人脸检测（原图）→ 五态拦截 → 分割
      const bmp = await createImageBitmap(item.file);
      const oc = document.createElement('canvas');
      oc.width = bmp.width;
      oc.height = bmp.height;
      oc.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();
      let faces = [];
      try {
        faces = await detectFaces(oc);
      } catch (e) {
        console.error('[batch faceDetect]', e);
        const loadFail = /加载|下载|网络|fetch|network|HTTP/i.test(String(e?.message || e));
        throw new Error(loadFail
          ? (T.ui.face_load_fail ?? '人脸检测模型加载失败，请重试')
          : (T.ui.face_detect_fail ?? '人脸检测失败，请重试'));
      }
      if (faces.length === 0) throw new Error(T.ui.no_face ?? '未检测到人脸：请上传包含人脸的清晰正面照片');
      if (faces.length >= 2) {
        const dominant = faces[0].score >= faces[1].score * 1.35;
        throw new Error(dominant
          ? (T.ui.unclear_face ?? '无法确认清晰人脸，请更换照片')
          : (T.ui.multi_face ?? '检测到多张人脸，请上传单人照片'));
      }
      const bd = faces[0];
      if (bd.score < 0.55) throw new Error(T.ui.unclear_face ?? '无法确认清晰人脸，请更换照片');

      item.cutout = await segment(item.file);
      item.bounds = findAlphaBounds(item.cutout);
      if (!item.bounds) throw new Error(T.ui.no_face);
      const k = item.cutout.width / oc.width;
      const det = {
        ...bd,
        box: { x: bd.box.x * k, y: bd.box.y * k, w: bd.box.w * k, h: bd.box.h * k },
        rightEye: { x: bd.rightEye.x * k, y: bd.rightEye.y * k },
        leftEye: { x: bd.leftEye.x * k, y: bd.leftEye.y * k },
      };
      item.face = toFaceAnchor(det) ?? estimateFace(item.cutout, item.bounds);
      if (item.face && det.box) item.face.faceBoxCenterX = det.box.x + det.box.w / 2;
      item.faceWarn = false;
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

/* ---------- 批量导出多规格（fflate 本地自托管 + 异步打包） ---------- */
let fflatePromise = null;

/** fflate 本地化（D03：外部 CDN 依赖移除——jsdelivr 偶发限流会让
 *  多规格导出静默失败）；ESM 动态 import 本地 UMD */
async function loadFflate() {
  if (fflatePromise) return fflatePromise;
  fflatePromise = (async () => {
    const mod = await import(new URL('./public/vendor/fflate.min.js', import.meta.url));
    const lib = mod?.zipSync ? mod : (mod?.default?.zipSync ? mod.default : null);
    if (lib) return lib;
    if (window.fflate && typeof window.fflate.zipSync === 'function') return window.fflate;
    throw new Error('ZIP 组件加载失败，请重试');
  })();
  try {
    return await fflatePromise;
  } catch (err) {
    fflatePromise = null;
    throw err;
  }
}

function buildBatchOptions() {
  // C01（HOTFIX-009）：默认不再全选几十种规格——只勾选当前规格，
  // 用户按需自行勾选（任务书"默认不要勾选几十种规格"）
  for (const [key, size] of Object.entries(SIZES)) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = key;
    input.checked = key === state.sizeKey;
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

  el.batchStatus.textContent = T.ui.zip_generating ?? '正在生成…';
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
      const name = `${LANG === 'zh' ? '证件照' : 'idphoto'}-${size.label.replace(/\//g, '')}-${bgPart}.${ext}`;
      files[name] = new Uint8Array(await blob.arrayBuffer());
      el.batchStatus.textContent = `${T.ui.zip_generating ?? '正在生成…'} ${Object.keys(files).length}/${keys.length}`;
    }
    // D03：zipSync 是同步 CPU 密集操作——先让出主线程让"正在打包"渲染出来
    el.batchStatus.textContent = T.ui.zip_packing ?? '正在打包…';
    await new Promise((r) => setTimeout(r, 30));
    const zipped = fflate.zipSync(files, { level: 6 });
    downloadBlob(new Blob([zipped], { type: 'application/zip' }), LANG === 'zh' ? '证件照-多规格.zip' : 'idphoto-multi-size.zip');
    el.batchStatus.textContent = T.ui.zip_done ? T.ui.zip_done.replace('{n}', keys.length) : `已生成 ${keys.length} 个文件`;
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
  if (el.batchExport) el.batchExport.addEventListener('click', () => {
    el.batchStatus.textContent = '';
    el.batchDialog.showModal();
  });
  el.batchCancel.addEventListener('click', () => el.batchDialog.close());
  el.batchConfirm.addEventListener('click', runBatchExport);
}

buildSizeSelect();

/* ---------- A 组布局重组（FIX-003 原型）：高频直接展示 ----------
 *  背景色 → 照片预览下方（一次点击切换）；常用规格 → 平铺 chips
 *  （点击即切）+ select 收纳为"更多规格"；微调/美颜/纸张 → 常开直接展示。
 *  DOM 级重组在 6 语言页同样生效（统一模板语义，无字符串截取）。 */
(function relayoutPanel() {
  const controls = document.querySelector('.result__controls');
  const preview = document.querySelector('.result__preview');
  if (!controls || !preview) return;

  // 1. 背景色 control 移到预览列（重传按钮之前）
  const bgControl = [...controls.children].find((x) => x.querySelector?.('#bg-list'));
  if (bgControl && !preview.contains(bgControl)) {
    const reupload = document.getElementById('restart-top');
    if (reupload) preview.insertBefore(bgControl, reupload);
    else preview.appendChild(bgControl);
    bgControl.classList.add('panel-below-photo');
  }

  // 2. 常用规格平铺 chips（当前语言可见组前 4 项）
  const sel = document.getElementById('size-select');
  const sizeControl = [...controls.children].find((x) => x.contains?.(sel));
  if (sel && sizeControl && !document.getElementById('size-quick')) {
    const quick = document.createElement('div');
    quick.className = 'size-quick';
    quick.id = 'size-quick';
    const opts = [...sel.options].filter((o) => o.value !== 'custom').slice(0, 4);
    for (const o of opts) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip size-quick__chip';
      chip.dataset.size = o.value;
      const label = o.textContent.split('—')[0].trim();
      const sub = (o.textContent.match(/\d+×\d+/) || [''])[0];
      chip.innerHTML = `<strong>${label}</strong><span>${sub}</span>`;
      chip.addEventListener('click', () => {
        state.sizeKey = o.value;
        sel.value = o.value;
        el.customRow.hidden = o.value !== 'custom';
        try { if (o.value !== 'custom') localStorage.setItem('idphoto-size', o.value); } catch (e) {}
        for (const other of quick.querySelectorAll('.size-quick__chip')) {
          other.setAttribute('aria-pressed', String(other.dataset.size === o.value));
        }
        scheduleRender();
      });
      chip.setAttribute('aria-pressed', String(o.value === state.sizeKey));
      quick.appendChild(chip);
    }
    sel.parentElement.insertBefore(quick, sel);
    const more = document.createElement('p');
    more.className = 'size-more-label';
    more.textContent = LANG === 'zh' ? '更多规格' : 'More sizes';
    sel.parentElement.insertBefore(more, sel);
  }

  // 3. 全部折叠组常开 + summary 转平铺小节标题
  for (const det of controls.querySelectorAll('.control--fold')) {
    det.open = true;
    det.querySelector('summary')?.classList.add('control__title--flat');
  }

  // ===== HOTFIX-005 按钮重组 =====
  // 4. actions 只留三个主操作：下载照片 / 复制照片 / 分享照片
  //    （"下载打印版"+"批量下载不同尺寸"+"Re-upload" 移出）
  const actions = controls.querySelector('.actions');
  if (actions) {
    // 4a. 下载打印版 → 移到 Print sheet control 内（纸张选择下方）
    const paperControl = [...controls.querySelectorAll('.control')].find((x) => x.querySelector?.('#paper-list'));
    const dlLayout = document.getElementById('download-layout');
    if (paperControl && dlLayout && dlLayout.closest('.actions')) {
      dlLayout.classList.remove('button--secondary');
      dlLayout.classList.add('button--primary', 'layout-download-btn');
      paperControl.appendChild(dlLayout);
    }
    // 4b. 批量下载不同规格 → 移到 Size control 内（更多规格 select 之后）
    const sizeCtrl = [...controls.querySelectorAll('.control')].find((x) => x.contains?.(sel));
    const batchExport = document.getElementById('batch-export');
    if (sizeCtrl && batchExport && batchExport.closest('.actions')) {
      batchExport.classList.add('batch-export-inline');
      sizeCtrl.appendChild(batchExport);
    } else if (batchExport) {
      batchExport.remove();
    }
    // 4c. Re-upload（actions 里的）→ 移到照片底下（预览列末尾）
    const restart = document.getElementById('restart');
    if (restart && restart.closest('.actions')) {
      restart.classList.add('restart-below');
      preview.appendChild(restart);
    }
    // 4d. 新增"分享照片"按钮（Web Share API，失败退回复制）
    if (!document.getElementById('share-photo')) {
      const copyBtn = document.getElementById('copy-photo');
      if (copyBtn) {
        const share = document.createElement('button');
        share.type = 'button';
        share.className = 'button button--secondary';
        share.id = 'share-photo';
        share.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>
          <span></span>`;
        share.querySelector('span').textContent = LANG === 'zh' ? '分享照片' : LANG === 'ja' ? '写真を共有' : LANG === 'ko' ? '사진 공유' : LANG === 'fr' ? 'Partager' : LANG === 'de' ? 'Teilen' : 'Share photo';
        share.addEventListener('click', sharePhoto);
        copyBtn.insertAdjacentElement('afterend', share);
      }
    }
  }
})();

/** 分享照片：Web Share API（可附图片文件），环境不支持退回复制 */
async function sharePhoto() {
  if (!state.result) return;
  const name = `${baseName()}.png`;
  try {
    if (navigator.canShare && state.singleBlob) {
      const file = new File([state.singleBlob], name, { type: state.singleBlob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: document.title });
        pulseDone(document.getElementById('share-photo'));
        return;
      }
    }
    if (navigator.share) {
      await navigator.share({ title: document.title, url: location.href });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return; // 用户取消
  }
  // 退回：复制到剪贴板
  copyPhotoToClipboard();
}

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
  for (const chip of document.querySelectorAll('.size-quick__chip')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.size === key));
  }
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
// B01：预览模式切换（单张/排版）
document.querySelectorAll('input[name="preview-mode"]').forEach((radio) => {
  radio.addEventListener('change', () => updateLayoutPreview());
});
el.downloadLayout.textContent = layoutLabel();
el.downloadSingle.disabled = true;
el.downloadLayout.disabled = true;
if (el.batchExport) el.batchExport.disabled = true;
  const sb = document.getElementById('share-photo');
  if (sb) sb.disabled = true;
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
