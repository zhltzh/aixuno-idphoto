/**
 * 人脸对齐锚点估算（零依赖，方案 C）
 *
 * 为什么不用 MediaPipe：实测冷启动 5.6s、缓存后仍 6.1s（CPU delegate 8s），
 * 单次检测 2.2s，额外下载约 3.9MB（wasm 3.5MB + 模型 230KB + bundle 137KB），
 * 超出「>3s 则放弃」的判定线。因此改为从 alpha 轮廓推算五官位置，不引入新资源。
 *
 * 思路（用 MediaPipe FaceLandmarker 在 4 张真实人像上标定）：
 *  1. 头顶 = alpha 上边界
 *  2. 头宽 = 人像上部 12%~42% 高度带内行宽的中位数（避开发顶收窄与肩膀）
 *  3. 眼睛 ≈ 头顶 + 0.75 × 头宽；下巴 ≈ 眼睛 + 0.66 × 头宽
 *     （4 张样本实测中位数 0.745 / 0.655，露肩不再把整个人像压小）
 *  4. 水平中心取同高度带内轮廓中心的中位数
 * 只用于默认摆放；返回 null 时 compose 退回 alpha 边界框方案。
 */

const ALPHA_THRESHOLD = 10;
const SCAN_STEP = 2;
const BAND_TOP = 0.12;
const BAND_BOTTOM = 0.42;
const EYE_PER_HEAD_WIDTH = 0.75;
const FACE_PER_HEAD_WIDTH = 0.66;

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * @param {HTMLCanvasElement} cutout 抠图（透明背景）
 * @param {{x:number,y:number,width:number,height:number}} bounds alpha 边界框
 * @returns {{eyeY:number,chinY:number,centerX:number,headTop:number,faceHeight:number}|null}
 */
export function estimateFace(cutout, bounds) {
  if (!cutout || !bounds || bounds.width < 8 || bounds.height < 8) return null;

  const ctx = cutout.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(bounds.x, bounds.y, bounds.width, bounds.height).data;
  const w = bounds.width;
  const h = bounds.height;

  // 逐行取轮廓左右边界与中心
  const widths = [];
  for (let y = 0; y < h; y += SCAN_STEP) {
    const row = y * w;
    let left = -1;
    let right = -1;
    for (let x = 0; x < w; x += SCAN_STEP) {
      if (data[(row + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (left < 0) left = x;
        right = x;
      }
    }
    if (right < 0) continue;
    widths.push({ y, width: right - left + SCAN_STEP, center: (left + right) / 2 });
  }
  if (!widths.length) return null;

  const bandTop = h * BAND_TOP;
  const bandBottom = h * BAND_BOTTOM;
  const band = widths.filter((row) => row.y >= bandTop && row.y <= bandBottom);
  const sample = band.length ? band : widths;
  const headW = median(sample.map((row) => row.width));
  if (headW <= 0) return null;

  const headTop = bounds.y;
  const centerX = bounds.x + median(sample.map((row) => row.center));

  // 眼睛按头顶 + 头宽比例推算；下巴在其下方 0.66 倍头宽处
  const eyeY = headTop + headW * EYE_PER_HEAD_WIDTH;
  let chinY = eyeY + headW * FACE_PER_HEAD_WIDTH;

  // 下巴不能超出人像边界（否则缩放会把人像整体推出画面）
  const bottom = bounds.y + bounds.height;
  if (chinY > bottom) chinY = bottom;

  const faceHeight = chinY - eyeY;
  if (!(faceHeight > 4)) return null;

  return { eyeY, chinY, centerX, headTop, faceHeight };
}
