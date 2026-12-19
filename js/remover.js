/**
 * 浏览器端 AI 抠图（ONNX Runtime Web / u2netp）
 *
 * 移植自 D:\PDF\bg-remover\bg-remover\composables\useBgRemover.ts：
 *  - 保留：模型配置（尺寸 320 / mean 0.502 / std 1.004 / 拉伸预处理）、
 *    mask min-max 归一化、alpha 上采样、3×3 羽化、半透明边缘去白边
 *  - 简化：只走 WASM 后端（兼容性优先，去掉 WebGPU / MaxPool 降级分支）
 *  - 改动：处理尺寸上限 2048 → 1024（证件照成品最长边仅 579px，更省时省内存）
 */

// 版本必须与 public/wasm/ 下的 WASM 文件一致（1.27.0，取自 bg 站已验证可用的产物），
// 否则会报 _OrtGetInputName is not a function 之类的胶水层不匹配错误
const ORT_VERSION = '1.27.0';
// 纯 wasm 轻量构建（ort.wasm.min.mjs 49KB + ort-wasm-simd-threaded.wasm 12.9MB）：
// 此前用的 ort.min.js 是 jsep 全功能版——配套 wasm 高达 26.8MB，慢网络
// 用户"模型一直加载不出来"的直接元凶；本站只用 wasm 后端，砍掉 jsep 后
// AI 资源总下载量从 ~31.5MB 降到 ~13.2MB
const ORT_MJS = new URL('../public/ort/ort.wasm.min.mjs', import.meta.url).href;
// 兜底：mjs 动态 import 失败时回退 UMD 全功能版（需要 jsep wasm 也在位）
const ORT_CDN = new URL('../public/ort/ort.min.js', import.meta.url).href;
// 用 import.meta.url（JS 文件自身位置）解析：语言子页（/zh/ 等）下也解析到站点根，
// 修复 13 个语言页 AI 链路 404（此前用 document.baseURI，子页会解析成
// /zh/public/… 导致"AI 运行库加载失败"）
const MODEL_URL = new URL('../public/models/u2netp/u2netp.onnx', import.meta.url).href;
const WASM_PATH = new URL('../public/wasm/', import.meta.url).href;

// 与 bg 站 types.ts 中 u2netp 配置一致
const MODEL = {
  resolution: 320,
  inputName: 'input.1',
  outputName: '1959',
  mean: [0.502, 0.502, 0.502],
  std: [1.004, 1.004, 1.004],
  timeoutMs: 60000,
};

const MAX_PROCESS_DIM = 1024;

let ortRef = null;
let ortPromise = null;
let sessionPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('AI 运行库加载失败，请检查网络后重试'));
    document.head.appendChild(el);
  });
}

// 导出供 faceDetect.js 复用同一 onnxruntime 运行库（WASM 路径/线程数一致，只加载一次）
export async function ensureOrt(onStatus) {
  if (ortRef) return ortRef;
  if (!ortPromise) {
    ortPromise = (async () => {
      let ort = null;
      if (!window.ort) {
        onStatus?.('正在加载 AI 运行库…');
        // 优先纯 wasm 轻量构建（ESM 动态导入）
        try {
          const mod = await import(/* @vite-ignore */ ORT_MJS);
          ort = mod?.InferenceSession ? mod : (mod?.default ?? null);
        } catch (e) {
          ort = null;
        }
        if (!ort) {
          // 回退 UMD 全功能版（需 jsep wasm 在位）
          await loadScript(ORT_CDN);
          ort = window.ort;
        }
        if (ort) window.ort = ort;
      } else {
        ort = window.ort;
      }
      if (!ort) throw new Error('AI 运行库加载失败，请刷新页面重试');

      // WASM 文件自托管，避免第三方 CDN 不稳定
      ort.env.wasm.wasmPaths = WASM_PATH;
      // 多线程需要 SharedArrayBuffer（要求 COOP/COEP 响应头），否则退回单线程
      const canThread =
        typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated === true;
      ort.env.wasm.numThreads = canThread
        ? Math.min(4, navigator.hardwareConcurrency || 1)
        : 1;
      ort.env.logLevel = 'error';

      // 预热下载 WASM（约 12.9MB 的最大资源）：带百分比进度，
      // 让"AI 引擎 42%"实时可见——此前 ort 在 session.create 时才内部
      // 拉 wasm，无任何提示，慢网络下用户只看到浮层卡住（"模型一直没
      // 加载成功"的真实体感）。下载完成后浏览器 HTTP 缓存 + SW 缓存
      // 接管，后续 ort 内部 fetch 秒命中。
      await preloadWasm(onStatus).catch(() => {});
      ortRef = ort;
      return ort;
    })();
  }
  try {
    return await ortPromise;
  } catch (err) {
    ortPromise = null;
    throw err;
  }
}

/** AI 资源统一清单（B04）：全部必要下载资源的字节总量与已下载量。
 *  gate 定时读取该对象渲染总进度（"已下载 12.1/17.7MB（68%）"）——
 *  按真实字节累计，禁止模拟。 */
export const AI_DL = { total: 0, done: 0 };
function __aiAdd(bytes) { AI_DL.done += bytes; }
(function initAIDl() {
  // wasm 12.9MB + u2netp 4.57MB + yunet 0.23MB（与 public/ 实际文件一致）
  AI_DL.total = 13164738 + 4574861 + 229738;
})();

/** 带百分比进度地预热 wasm（读流进 SW CacheStorage，消除 ort 内部
 *  fetch 的第二次网络下载——C07 重复下载修复） */
async function preloadWasm(onStatus) {
  const url = WASM_PATH + 'ort-wasm-simd-threaded.wasm';
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) return;
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body?.getReader();
  if (!reader) return;
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    __aiAdd(value.length);
    onStatus?.(total
      ? `正在下载 AI 引擎 ${Math.min(99, Math.round((received / total) * 100))}%（仅首次）`
      : `正在下载 AI 引擎 ${(received / 1024 / 1024).toFixed(1)}MB（仅首次）`);
  }
  // 写入 SW 缓存：ort 随后的内部 fetch 被 SW cacheFirst 直接命中
  try {
    if ('caches' in self) {
      const keys = await caches.keys();
      const shell = keys.find((k) => k.startsWith('idphoto-shell-'));
      if (shell) {
        const cache = await caches.open(shell);
        const buf = new Uint8Array(received);
        let off = 0;
        for (const c of chunks) { buf.set(c, off); off += c.length; }
        await cache.put(new Request(url), new Response(buf, {
          headers: { 'content-type': 'application/wasm', 'content-length': String(received) },
        }));
      }
    }
  } catch (e) {}
}

async function fetchModelBuffer(onStatus) {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`AI 模型下载失败（HTTP ${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.arrayBuffer();

  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    __aiAdd(value.length);
    onStatus?.(`正在下载 AI 模型 ${Math.min(99, Math.round((received / total) * 100))}%（仅首次）`);
  }
  if (!received) throw new Error('AI 模型下载失败，请刷新页面重试');
  const buf = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    buf.set(chunk, offset);
    offset += chunk.length;
  }
  return buf.buffer;
}

export async function ensureSession(onStatus) {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const ort = await ensureOrt(onStatus);
    onStatus?.('正在下载 AI 模型（约 4.4MB，仅首次）');
    const modelBuffer = await fetchModelBuffer(onStatus);
    onStatus?.('正在初始化 AI 引擎…');
    const session = await ort.InferenceSession.create(modelBuffer, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: 2,
    });
    return { ort, session };
  })();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null;
    throw err;
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AI 处理超时，请换一张尺寸更小的照片重试')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

async function decodeImage(file) {
  try {
    // imageOrientation: 'from-image' 应用手机照片的 EXIF 方向
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      // 图片解码完成后即可释放，Image 本身已持有数据
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  }
}

// 预处理：拉伸到 320×320（与 bg 站官方方案一致）+ 归一化为 CHW
function preprocess(imageData, ort) {
  const S = MODEL.resolution;
  const { width, height } = imageData;

  const src = document.createElement('canvas');
  src.width = width;
  src.height = height;
  src.getContext('2d').putImageData(imageData, 0, 0);

  const dst = document.createElement('canvas');
  dst.width = S;
  dst.height = S;
  const dctx = dst.getContext('2d', { willReadFrequently: true });
  dctx.drawImage(src, 0, 0, S, S);

  const px = dctx.getImageData(0, 0, S, S).data;
  const plane = S * S;
  const data = new Float32Array(plane * 3);
  const [mr, mg, mb] = MODEL.mean;
  const [sr, sg, sb] = MODEL.std;

  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    data[i] = (px[p] / 255 - mr) / sr;
    data[plane + i] = (px[p + 1] / 255 - mg) / sg;
    data[2 * plane + i] = (px[p + 2] / 255 - mb) / sb;
  }
  return new ort.Tensor('float32', data, [1, 3, S, S]);
}

// 后处理：mask → alpha 通道 → 原尺寸 → 羽化 + 去白边 → 透明人像 canvas
function buildCutout(mask, imageData) {
  const S = MODEL.resolution;
  const plane = S * S;

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < plane; i++) {
    const v = mask[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = S;
  maskCanvas.height = S;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  const maskImage = mctx.createImageData(S, S);
  for (let i = 0; i < plane; i++) {
    let a;
    if (range > 1e-6) {
      const v = mask[i];
      a = Number.isFinite(v) ? (v - min) / range : 0;
    } else {
      a = max > 0.5 ? 1 : 0;
    }
    const alpha = Math.round(Math.min(Math.max(a * 255, 0), 255));
    maskImage.data[i * 4] = 255;
    maskImage.data[i * 4 + 1] = 255;
    maskImage.data[i * 4 + 2] = 255;
    maskImage.data[i * 4 + 3] = alpha;
  }
  mctx.putImageData(maskImage, 0, 0);

  const W = imageData.width;
  const H = imageData.height;
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = W;
  alphaCanvas.height = H;
  const actx = alphaCanvas.getContext('2d', { willReadFrequently: true });
  actx.drawImage(maskCanvas, 0, 0, W, H);
  const alphaData = actx.getImageData(0, 0, W, H).data;

  const raw = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) raw[i] = alphaData[i * 4 + 3] / 255;

  // 3×3 均值羽化，柔化锯齿
  const smooth = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = y > 0 ? y - 1 : 0;
    const y1 = y < H - 1 ? y + 1 : H - 1;
    for (let x = 0; x < W; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x1 = x < W - 1 ? x + 1 : W - 1;
      let sum = 0;
      let count = 0;
      for (let ny = y0; ny <= y1; ny++) {
        const base = ny * W;
        for (let nx = x0; nx <= x1; nx++) {
          sum += raw[base + nx];
          count++;
        }
      }
      smooth[y * W + x] = sum / count;
    }
  }

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d');
  const result = octx.createImageData(W, H);
  const src = imageData.data;
  const dst = result.data;

  for (let i = 0; i < W * H; i++) {
    const a = smooth[i];
    const p = i * 4;
    if (a <= 0.001) {
      dst[p] = 0;
      dst[p + 1] = 0;
      dst[p + 2] = 0;
      dst[p + 3] = 0;
      continue;
    }
    let r = src[p];
    let g = src[p + 1];
    let b = src[p + 2];
    // 半透明边缘假设原背景为浅色，unmultiply 掉背景色残留（去白边/光晕）
    if (a < 0.99) {
      const inv = 1 - a;
      r = Math.min(Math.max((r - inv * 255) / a, 0), 255);
      g = Math.min(Math.max((g - inv * 255) / a, 0), 255);
      b = Math.min(Math.max((b - inv * 255) / a, 0), 255);
    }
    dst[p] = r;
    dst[p + 1] = g;
    dst[p + 2] = b;
    dst[p + 3] = Math.round(a * 255);
  }
  octx.putImageData(result, 0, 0);
  return out;
}

/**
 * 抠图：返回带 alpha 通道的 canvas（同时缓存尺寸信息）
 * @param {File|Blob} file
 * @param {(text: string) => void} [onStatus]
 */
export async function segment(file, onStatus) {
  const { ort, session } = await ensureSession(onStatus);

  onStatus?.('正在解析照片…');
  const source = await decodeImage(file);
  const scale = Math.min(1, MAX_PROCESS_DIM / Math.max(source.width, source.height));
  const W = Math.max(1, Math.round(source.width * scale));
  const H = Math.max(1, Math.round(source.height * scale));

  const work = document.createElement('canvas');
  work.width = W;
  work.height = H;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(source, 0, 0, W, H);
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) source.close();

  const imageData = wctx.getImageData(0, 0, W, H);

  onStatus?.('正在 AI 抠图中…');
  const tensor = preprocess(imageData, ort);
  const inputName = session.inputNames.includes(MODEL.inputName)
    ? MODEL.inputName
    : session.inputNames[0];
  const outputName = session.outputNames.includes(MODEL.outputName)
    ? MODEL.outputName
    : session.outputNames[0];

  const results = await withTimeout(
    session.run({ [inputName]: tensor }),
    MODEL.timeoutMs
  );

  onStatus?.('正在优化边缘…');
  return buildCutout(results[outputName].data, imageData);
}

export function isModelReady() {
  return Boolean(sessionPromise);
}

/** 把底层错误翻译成用户能看懂的提示（保留可诊断信息） */
export function friendlyMessage(err) {
  const msg = err?.message || String(err);
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('下载失败')) {
    return '网络异常，AI 模型没能下载完整，请检查网络后重试';
  }
  if (msg.includes('backend') || msg.includes('WebAssembly') || msg.includes('wasm')) {
    return 'AI 引擎初始化失败，请刷新页面重试（若持续出现，可换 Chrome / Edge 新版）';
  }
  if (msg.includes('超时')) return msg;
  if (msg.includes('未检测到人像')) return msg;
  if (msg.includes('解析') || msg.includes('image') || msg.includes('decode')) {
    return '这张图片无法解码，请换一张 JPG / PNG / WebP 照片';
  }
  return msg;
}
