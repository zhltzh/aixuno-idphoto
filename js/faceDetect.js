/**
 * YuNet 人脸检测（opencv_zoo face_detection_yunet_2023mar，232KB）
 *
 * 用途：
 *  1. 拦截非人物照片：抠图完成后检测，无脸则明确报错（而不是静默无反应）
 *  2. 提供真实人脸锚点（双眼坐标 + 脸框），替代 face.js 的轮廓几何猜测
 *     —— 全身照也能自动按脸部定位构图，不再把整个人塞进照片框
 *
 * 复用 remover.js 的 onnxruntime 加载（同一 WASM 路径，只初始化一次）。
 * 模型自托管，与 u2netp 同目录策略。
 *
 * YuNet 输出为 12 个头（cls/obj/bbox/kps × stride 8/16/32），
 * 后处理照抄 OpenCV FaceDetectorYN 官方 C++ 实现（face_detect.cpp）：
 *   score = sqrt(clamp01(cls) × clamp01(obj))；
 *   中心 = (格坐标 + d) × stride，宽高 = exp(·) × stride；
 *   关键点 = (偏移 + 格坐标) × stride（右眼/左眼/鼻尖/右嘴角/左嘴角）。
 * 取 score 最高的一个检测结果（证件照场景通常单人脸）。
 */

import { ensureOrt, AI_DL } from './remover.js';

const MODEL_URL = new URL('../public/models/yunet/yunet-v2.onnx', import.meta.url).href;
const SCORE_THRESHOLD = 0.1; // 内部粗筛：低于此丢弃。放行/拦截与锚点采用由 app.js 三档决策
const ACCEPT_SCORE = 0.5;   // ≥此值建议直接采用锚点（app.js 侧决策线，双处保持一致）
const INPUT_SIZE = 640; // 2023mar 导出为固定 640×640 输入（运行时报 Got 192 Expected: 640 证实）

let sessionPromise = null;

async function ensureSession(onStatus) {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const ort = await ensureOrt(onStatus);
    onStatus?.('正在下载人脸检测模型（约 230KB，仅首次）');
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`人脸检测模型下载失败（HTTP ${res.status}）`);
    const buffer = await res.arrayBuffer();
    AI_DL.done += buffer.byteLength;
    const session = await ort.InferenceSession.create(buffer, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: 2,
    });
    return { ort, session };
  })();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null; // 失败允许重试（下次上传重新拉）
    throw err;
  }
}

/** 抠图（透明背景）压到中性灰底：YuNet 对纯色背景的人脸检测最稳 */
function flattenToGray(cutout) {
  const w = cutout.width;
  const h = cutout.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(cutout, 0, 0);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * 检测全部人脸（先检后抠/多人识别的正式入口）。
 * 双尺度（640 常规 + 1280 小脸/远景）合并去重后按分数降序。
 * @returns {Promise<Array<{box,score,rightEye,leftEye}>>} 空数组 = 无脸
 * @throws 模型/运行库加载或推理失败——调用方必须拦截提示重试，不得放行
 */
export async function detectFaces(cutout, onStatus) {
  const { ort, session } = await ensureSession(onStatus);
  // 两尺度检测并合并：640 覆盖常规自拍/半身；1280 网格加密救回
  // 合影/远景/小脸（模型为动态尺寸输入，代价约 0.3s）。
  // 任一尺度推理异常时降级用另一尺度结果（防止单尺度异常丢有效检测）。
  let a = [], b = [];
  let errA = null, errB = null;
  try { a = await runInference(ort, session, cutout, INPUT_SIZE); } catch (e) { errA = e; a = []; }
  try { b = await runInference(ort, session, cutout, INPUT_SIZE * 2); } catch (e) { errB = e; b = []; }
  // A05（FIX-007）：双尺度全部异常=推理失败，必须上抛（调用方提示
  // "检测失败请重试"）——此前吞掉后返回 [] 会被误报为"未检测到人脸"
  if (errA && errB) throw errA;
  if (!a.length && !b.length) return [];
  // 合并 + 按分数取优（NMS 跨尺度去重）
  const all = [...a, ...b].sort((x, y) => y.score - x.score);
  const iou = (p, q) => {
    const x1 = Math.max(p.box.x, q.box.x), y1 = Math.max(p.box.y, q.box.y);
    const x2 = Math.min(p.box.x + p.box.w, q.box.x + q.box.w);
    const y2 = Math.min(p.box.y + p.box.h, q.box.y + q.box.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (p.box.w * p.box.h + q.box.w * q.box.h - inter);
  };
  const kept = [];
  for (const f of all) {
    if (kept.some((k) => iou(k, f) > 0.45)) continue;
    kept.push(f);
  }
  // 多脸判定只统计高置信人脸（≥0.55 与决策线一致）：
  // 低分候选（0.1~0.5）多为背景纹理/镜面/模糊残影的假阳性，
  // 计入人数会把单人照误判为多人（Lenna 实测 7 框中 6 个为噪声）
  return kept.filter((f) => f.score >= 0.55);
}

/**
 * 低置信人脸检测（HOTFIX-009 A01）：返回 ≥0.30 的所有人脸。
 * 用途：高置信（0.55）无结果时的二次检测——非标准正面但肉眼
 * 可见的人脸（侧转/小脸/特殊光照）常落在 0.30-0.55 区间。
 * 调用方应将结果标记为"低置信度"并允许处理+提示。
 */
export async function detectFacesLow(cutout, onStatus) {
  const { ort, session } = await ensureSession(onStatus);
  let a = [], b = [];
  let errA = null, errB = null;
  try { a = await runInference(ort, session, cutout, INPUT_SIZE); } catch (e) { errA = e; a = []; }
  try { b = await runInference(ort, session, cutout, INPUT_SIZE * 2); } catch (e) { errB = e; b = []; }
  if (errA && errB) throw errA;
  if (!a.length && !b.length) return [];
  const all = [...a, ...b].sort((x, y) => y.score - x.score);
  const iou = (p, q) => {
    const x1 = Math.max(p.box.x, q.box.x), y1 = Math.max(p.box.y, q.box.y);
    const x2 = Math.min(p.box.x + p.box.w, q.box.x + q.box.w);
    const y2 = Math.min(p.box.y + p.box.h, q.box.y + q.box.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (p.box.w * p.box.h + q.box.w * q.box.h - inter);
  };
  const kept = [];
  for (const f of all) {
    if (kept.some((k) => iou(k, f) > 0.45)) continue;
    kept.push(f);
  }
  return kept.filter((f) => f.score >= 0.30);
}

/** 兼容旧调用：仅返回最高分单脸（或 null） */
export async function detectFace(cutout, onStatus) {
  const faces = await detectFaces(cutout, onStatus);
  return faces[0] ?? null;
}

async function runInference(ort, session, cutout, size) {
  const src = flattenToGray(cutout);
  const srcW = src.width;
  const srcH = src.height;

  // letterbox：等比缩放居中到 size×size 灰底画布，两侧/上下补灰。
  // 坐标反算用同一映射（scale + offset），保证检测框落回原图坐标系。
  const detW = size;
  const detH = size;
  const scale = Math.min(detW / srcW, detH / srcH);
  const pasteX = Math.floor((detW - srcW * scale) / 2);
  const pasteY = Math.floor((detH - srcH * scale) / 2);

  // 预处理：letterbox → BGR 通道序（opencv_zoo 官方 blobFromImage 默认：BGR、0-255、无 mean）。NCHW
  const board = document.createElement('canvas');
  board.width = detW;
  board.height = detH;
  const bctx = board.getContext('2d', { willReadFrequently: true });
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, detW, detH);
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(cutout, pasteX, pasteY, Math.round(srcW * scale), Math.round(srcH * scale));
  const base = bctx.getImageData(0, 0, detW, detH).data;

  const plane = detW * detH;
  const bChan = new Float32Array(plane);
  const gChan = new Float32Array(plane);
  const rChan = new Float32Array(plane);
  for (let i = 0; i < plane; i++) {
    bChan[i] = base[i * 4 + 2]; // B
    gChan[i] = base[i * 4 + 1]; // G
    rChan[i] = base[i * 4 + 0]; // R
  }
  const input = new Float32Array(3 * plane);
  input.set(bChan, 0);
  input.set(gChan, plane);
  input.set(rChan, plane * 2);

  const inputName = session.inputNames[0];
  const tensor = new ort.Tensor('float32', input, [1, 3, detH, detW]);
  const feeds = {};
  feeds[inputName] = tensor;
  const output = await session.run(feeds);

  // ===== 后处理（照抄 OpenCV FaceDetectorYN 官方 C++ 实现 face_detect.cpp）=====
  // 12 输出头：cls_8/16/32, obj_8/16/32, bbox_8/16/32, kps_8/16/32
  // 每头 [1, A, 1|4|10]，A = (size/stride)²；score = sqrt(clamp01(cls)×clamp01(obj))
  // bbox 每格 [dxc, dyc, logw, logh]：中心=(格坐标+d)×stride，宽高=exp(·)×stride
  // 口径核验（2026-12-18）：OpenCV 官方 FaceDetectorYN 在 Lenna 上检出
  // score 0.909 / box[207,182,145,206] / 双眼坐标精确——模型输出即概率
  // （本仓自托管 yunet-v2.onnx 与官方 2026may 二进制一致），直接 sqrt 相乘。
  // 之前误加 sigmoid 是基于严重退化的老照片测试图（官方接口亦检不出）误判。
  const STRIDES = [8, 16, 32];
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const faces = [];

  for (const stride of STRIDES) {
    const cols = detW / stride;
    const rows = detH / stride;
    const clsData = output['cls_' + stride].data;
    const objData = output['obj_' + stride].data;
    const bboxData = output['bbox_' + stride].data;
    const kpsData = output['kps_' + stride].data;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const score = Math.sqrt(clamp01(clsData[idx]) * clamp01(objData[idx]));
        if (score < SCORE_THRESHOLD) continue;
        // letterbox 空间的 decode
        const cx = (c + bboxData[idx * 4 + 0]) * stride;
        const cy = (r + bboxData[idx * 4 + 1]) * stride;
        const w = Math.exp(bboxData[idx * 4 + 2]) * stride;
        const h = Math.exp(bboxData[idx * 4 + 3]) * stride;
        const x1 = cx - w / 2;
        const y1 = cy - h / 2;
        // 5 个关键点：右眼、左眼、鼻尖、右嘴角、左嘴角
        const kx = (i2) => (kpsData[idx * 10 + i2 * 2] + c) * stride;
        const ky = (i2) => (kpsData[idx * 10 + i2 * 2 + 1] + r) * stride;
        faces.push({
          box: { x: x1, y: y1, w, h },
          score,
          rightEye: { x: kx(0), y: ky(0) },
          leftEye: { x: kx(1), y: ky(1) },
        });
      }
    }
  }

  // letterbox 逆映射回源图坐标系
  const map = (p) => ({ x: (p.x - pasteX) / scale, y: (p.y - pasteY) / scale });
  for (const f of faces) {
    const b = map(f.box);
    f.box = { x: b.x, y: b.y, w: f.box.w / scale, h: f.box.h / scale };
    f.rightEye = map(f.rightEye);
    f.leftEye = map(f.leftEye);
  }

  // NMS（IoU>0.5 合并同脸）+ 按分数排序
  faces.sort((a, b) => b.score - a.score);
  const iou = (a, b) => {
    const x1 = Math.max(a.box.x, b.box.x), y1 = Math.max(a.box.y, b.box.y);
    const x2 = Math.min(a.box.x + a.box.w, b.box.x + b.box.w);
    const y2 = Math.min(a.box.y + a.box.h, b.box.y + b.box.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a.box.w * a.box.h + b.box.w * b.box.h - inter);
  };
  const kept = [];
  for (const f of faces) {
    if (kept.some((k) => iou(k, f) > 0.5)) continue;
    kept.push(f);
  }
  return kept;
}

/**
 * YuNet 检测结果 → compose 所需人脸锚点（与 estimateFace 返回结构兼容）。
 * compose 只消费 eyeY / chinY / centerX：
 *  - eyeY/centerX 用双眼中点（比脸框中心更稳，侧脸也不偏）
 *  - chinY 取脸框底部（YuNet 的脸框底边≈下巴）
 *  - headTop 估算头顶（额头上缘 + 0.55×脸框高），仅供记录
 */
export function toFaceAnchor(det) {
  const eyeY = (det.rightEye.y + det.leftEye.y) / 2;
  const centerX = (det.rightEye.x + det.leftEye.x) / 2;
  const chinY = det.box.y + det.box.h * 0.97;
  const headTop = det.box.y - det.box.h * 0.55;
  const faceHeight = chinY - eyeY;
  if (!(faceHeight > 4)) return null;
  return { eyeY, chinY, centerX, headTop, faceHeight, score: det.score };
}
