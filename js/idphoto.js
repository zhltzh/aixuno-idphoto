/**
 * 证件照规格 + canvas 合成 + 排版打印
 *
 * 算法照搬 D:\如意如意\server\idphoto.py：
 *  1. 取 alpha > 10 的边界框裁剪人像
 *  2. 人像高度缩放到目标高度的 75%（乘用户微调缩放）
 *  3. 贴到纯色背景：水平居中，顶部留 8% 边距（叠加用户微调偏移）
 *  4. 输出 JPEG quality 95
 *  排版：6 寸相纸 1800×1200（300dpi），4 列 × 2 行共 8 张，四周等距留白；
 *        另支持 5 寸相纸（2×2）与 A4（按 10mm 边距自动排）
 */

/**
 * 各国构图参数 face: {eye, chin}（照片高度百分比，眼线/下巴位置）
 * 由官方头高（头顶→下巴）范围中值 + 顶部留白换算：
 *   chin = 顶部留白 + 头高；eye = 顶部留白 + 0.42×头高（成人眼线在头内位置）
 * 未标注的规格使用默认构图（眼 38% / 下巴 72%）
 */
export const SIZES = {
  // 常用
  one_inch: { width: 295, height: 413, label: '一寸', mm: '25×35mm' },
  two_inch: { width: 413, height: 579, label: '二寸', mm: '35×49mm' },
  small_one: { width: 260, height: 378, label: '小一寸', mm: '22×32mm' },
  big_one: { width: 390, height: 567, label: '大一寸', mm: '33×48mm' },
  // 证件
  social_security: { width: 358, height: 441, label: '社保卡', mm: '26×32mm' },
  driver_license: { width: 260, height: 378, label: '驾驶证', mm: '22×32mm' },
  teacher_cert: { width: 295, height: 413, label: '教师资格证', mm: '25×35mm' },
  student_id: { width: 260, height: 378, label: '学生证', mm: '22×32mm' },
  // 签证
  passport: { width: 390, height: 567, label: '护照/签证', mm: '33×48mm', face: { eye: 0.37, chin: 0.73 } },
  us_visa: { width: 600, height: 600, label: '美国签证', mm: '51×51mm', face: { eye: 0.32, chin: 0.66 } },
  japan_visa: { width: 413, height: 531, label: '日本签证', mm: '35×45mm', face: { eye: 0.36, chin: 0.77 } },
  schengen_visa: { width: 413, height: 531, label: '申根签证', mm: '35×45mm', face: { eye: 0.37, chin: 0.78 } },
  hk_macau: { width: 413, height: 531, label: '港澳通行证', mm: '33×48mm' },
  // 国际护照/签证（像素按 300dpi 换算）
  dv_lottery: { width: 600, height: 600, label: '绿卡抽签', mm: '600×600px', face: { eye: 0.32, chin: 0.66 } },
  canada: { width: 591, height: 827, label: '加拿大', mm: '50×70mm', face: { eye: 0.32, chin: 0.60 } },
  uk_passport: { width: 413, height: 531, label: '英国护照', mm: '35×45mm', face: { eye: 0.37, chin: 0.78 } },
  india_passport: { width: 413, height: 413, label: '印度护照', mm: '35×35mm', face: { eye: 0.31, chin: 0.60 } },
  japan_passport: { width: 413, height: 531, label: '日本护照', mm: '35×45mm', face: { eye: 0.36, chin: 0.80 } },
  japan_visa_sq: { width: 531, height: 531, label: '日本签证', mm: '45×45mm', face: { eye: 0.36, chin: 0.78 } },
  korea_visa: { width: 413, height: 531, label: '韩国签证', mm: '35×45mm', face: { eye: 0.36, chin: 0.75 } },
  thailand_visa: { width: 472, height: 709, label: '泰国签证', mm: '40×60mm', face: { eye: 0.35, chin: 0.72 } },
  vietnam_visa: { width: 472, height: 709, label: '越南签证', mm: '40×60mm', face: { eye: 0.35, chin: 0.72 } },
  australia: { width: 413, height: 531, label: '澳大利亚', mm: '35×45mm', face: { eye: 0.37, chin: 0.78 } },
  philippines: { width: 300, height: 300, label: '菲律宾', mm: '25×25mm', face: { eye: 0.36, chin: 0.76 } },

  // 国际特型规格（300dpi 换算；face 参数：眼睛/下巴占画面高度比例）
  it_ci: { width: 531, height: 591, label: '意大利CI', mm: '45×50mm', face: { eye: 0.36, chin: 0.74 } },
  es_dni: { width: 378, height: 307, label: '西班牙DNI', mm: '32×26mm', face: { eye: 0.40, chin: 0.78 } },
  at_sq: { width: 531, height: 531, label: '奥地利', mm: '45×45mm', face: { eye: 0.36, chin: 0.76 } },
  gr_id: { width: 472, height: 709, label: '希腊', mm: '40×60mm', face: { eye: 0.35, chin: 0.72 } },
  co_45: { width: 472, height: 591, label: '哥伦比亚', mm: '40×50mm', face: { eye: 0.36, chin: 0.74 } },
  my_kad: { width: 295, height: 378, label: '马来MyKad', mm: '25×32mm', face: { eye: 0.37, chin: 0.76 } },
  bd_nid: { width: 295, height: 378, label: '孟加拉NID', mm: '25×32mm', face: { eye: 0.37, chin: 0.76 } },
  tr_bio: { width: 591, height: 709, label: '土耳其', mm: '50×60mm', face: { eye: 0.35, chin: 0.72 } },
  india_oci: { width: 600, height: 600, label: '印度OCI卡', mm: '51×51mm', face: { eye: 0.32, chin: 0.66 } },
  india_visa_digital: { width: 600, height: 600, label: '印度电子签', mm: 'Digital 600×600', face: { eye: 0.32, chin: 0.66 } },
  mexico_carnet: { width: 472, height: 472, label: '墨西哥证件4×4', mm: '4×4cm', face: { eye: 0.34, chin: 0.70 } },
  brazil_3x4: { width: 354, height: 472, label: '巴西3×4', mm: '3×4cm', face: { eye: 0.36, chin: 0.75 } },
  russia_3x4: { width: 354, height: 472, label: '俄罗斯3.5×4.5', mm: '35×45mm', face: { eye: 0.36, chin: 0.76 } },};

/** 规格分组，UI 按组渲染 chips，避免 13 个规格挤成一片 */
export const SIZE_GROUPS = [
  { key: 'common', label: '常用', items: ['one_inch', 'two_inch', 'small_one', 'big_one'] },
  { key: 'cert', label: '证件', items: ['social_security', 'driver_license', 'teacher_cert', 'student_id'] },
  { key: 'visa', label: '签证', items: ['passport', 'us_visa', 'japan_visa', 'schengen_visa', 'hk_macau'] },
  { key: 'intl', label: '国际护照/签证', items: [
    'us_visa', 'dv_lottery', 'schengen_visa', 'uk_passport', 'canada',
    'japan_passport', 'japan_visa_sq', 'korea_visa', 'india_passport',
    'thailand_visa', 'vietnam_visa', 'australia', 'philippines',
  ] },
  { key: 'latam', label: '拉美/俄罗斯', items: ['mexico_carnet', 'brazil_3x4', 'russia_3x4'] },
  { key: 'eu', label: '欧洲特型', items: ['it_ci', 'es_dni', 'at_sq', 'gr_id', 'co_45'] },
  { key: 'seasia', label: '东南亚/中东', items: ['my_kad', 'bd_nid', 'tr_bio', 'india_oci', 'india_visa_digital'] },];

export const BG_COLORS = {
  white: { rgb: [255, 255, 255], label: '白底' },
  blue: { rgb: [67, 142, 219], label: '蓝底' },
  red: { rgb: [219, 62, 62], label: '红底' },
};

/** 排版纸张：cols/rows 为 0 时按纸张尺寸自动排（A4） */
export const PAPERS = {
  six: { key: 'six', label: '6寸相纸', width: 1800, height: 1200 },
  five: { key: 'five', label: '5寸相纸', width: 1500, height: 1050 },
  a4: { key: 'a4', label: 'A4纸', width: 2480, height: 3508, margin: 118 },
};

const ALPHA_THRESHOLD = 10;
const PERSON_HEIGHT_RATIO = 0.75;
const TOP_MARGIN_RATIO = 0.08;
// 证件照国标比例：眼睛在画面 38% 高度，下巴在 72% 高度
const FACE_EYE_RATIO = 0.38;
const FACE_CHIN_RATIO = 0.72;

/** 扫描 alpha 边界框（alpha > 10） */
export function findAlphaBounds(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;

  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (data[(row + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }

  if (x1 < 0 || y1 < 0) return null;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * 轻度美颜：磨皮 + 提亮，只作用于抠图的不透明区域
 * 缩小到 1/2 后模糊再放大回来，与原图按强度混合；最后还原原始 alpha，避免轮廓发虚
 * @param {HTMLCanvasElement} cutout 原始抠图（透明背景）
 * @param {number} strength 0-100
 * @returns {HTMLCanvasElement|null} 强度为 0 时返回 null
 */
export function beautify(cutout, strength) {
  const s = Math.max(0, Math.min(100, Number(strength) || 0));
  if (!s) return null;

  const k = s / 100;
  const W = cutout.width;
  const H = cutout.height;

  // 1. 半分辨率副本 → 高斯模糊（滤镜在降采样图上更快，放大后更柔和）
  const halfW = Math.max(1, Math.round(W / 2));
  const halfH = Math.max(1, Math.round(H / 2));
  const small = createCanvas(halfW, halfH);
  const sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(cutout, 0, 0, halfW, halfH);

  const blurred = createCanvas(halfW, halfH);
  const bctx = blurred.getContext('2d');
  bctx.filter = 'blur(2px)';
  bctx.drawImage(small, 0, 0);
  bctx.filter = 'none';

  // 2. 底图做提亮 / 对比 / 饱和，再叠模糊层
  const out = createCanvas(W, H);
  const octx = out.getContext('2d', { willReadFrequently: true });
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.filter = `brightness(${1 + k * 0.06}) contrast(${1 + k * 0.03}) saturate(${1 + k * 0.02})`;
  octx.drawImage(cutout, 0, 0);
  octx.filter = 'none';

  octx.globalAlpha = k * 0.6;
  octx.drawImage(blurred, 0, 0, W, H);
  octx.globalAlpha = 1;

  // 3. 还原原始 alpha：模糊会让边缘变宽、发灰，证件照轮廓必须干净
  const srcAlpha = cutout
    .getContext('2d', { willReadFrequently: true })
    .getImageData(0, 0, W, H).data;
  const img = octx.getImageData(0, 0, W, H);
  const dst = img.data;
  for (let i = 0; i < W * H; i++) {
    dst[i * 4 + 3] = srcAlpha[i * 4 + 3];
  }
  octx.putImageData(img, 0, 0);
  return out;
}

/**
 * 合成单张证件照
 * @param {HTMLCanvasElement} cutout 抠图结果（透明背景）
 * @param {{width:number,height:number}} size 目标像素尺寸
 * @param {[number,number,number]|null} bg 底色，null 表示透明
 * @param {{offsetY?:number,offsetX?:number,scale?:number}} [adjust] 微调：偏移为画面比例，scale 为缩放倍数
 * @param {{x:number,y:number,width:number,height:number}} [bounds] 缓存的 alpha 边界框（不传则现算）
 * @param {{eyeY:number,chinY:number,centerX:number}|null} [face] 人脸锚点（眼睛/下巴/头中心），传入则按国标比例摆放
 */
export function compose(cutout, size, bg, adjust = {}, bounds, face) {
  const box = bounds || findAlphaBounds(cutout);
  if (!box) throw new Error('未检测到人像，请上传清晰的正面照片');

  const offsetX = Number(adjust.offsetX) || 0;
  const offsetY = Number(adjust.offsetY) || 0;
  const zoom = Number(adjust.scale) || 1;

  const targetW = size.width;
  const targetH = size.height;

  // 构图比例：各规格可带 face: {eye, chin}（照片高度百分比），
  // 按各国官方头高范围换算（头顶留白 + 头高 ⇒ 眼线/下巴位置）；
  // 未定义的规格沿用默认（眼 38% / 下巴 72%，等效头高约 62%）
  const eyeRatio = (size.face && size.face.eye) || FACE_EYE_RATIO;

  // 人脸对齐（FIX-005 D03 重建）：
  // 旧算法按眼线国标（眼 38%/下巴 72%）放大——对含帽/高发/大额头照
  // 会导致头顶出画（触发 maxScale 压缩后）或人像只占画布上半（实测
  // bodyBottom 0.36-0.65，下半大片背景="只剩脸"观感）。
  // 新约束（按优先级）：
  //   1. 人像总高（bounds）铺满画布 98%，顶留 2%——完整人像语义
  //   2. 水平按人像中心居中
  //   3. 眼位软校验：眼线应在画布 28%~50%（正常半身照 30-42%，
  //      含帽照 45-50%）；偏离则按 face 参数微调 ±8%
  //   4. 微调滑块叠加
  const useFace = face && face.chinY > face.eyeY + 1;
  let scale;
  let pasteX;
  let pasteY;

  if (useFace) {
    // 主约束：人像满高
    scale = (targetH * 0.98) / box.height * zoom;
    pasteX = Math.round(targetW / 2 - (box.x + box.width / 2) * scale + targetW * offsetX);
    pasteY = Math.round(targetH * 0.02 + targetH * offsetY);
    // 眼位软校验（微调 ±8% 拉回合理区间）
    const eyePos = pasteY + (face.eyeY - box.y) * scale;
    const eyeRatioNow = eyePos / targetH;
    const wantLow = (size.face && size.face.eye) || 0.36;
    if (eyeRatioNow > wantLow + 0.14) {
      // 眼位过低（人像头占比大）：放大人像让眼位上移（头顶允许贴 1%）
      const scaleUp = (targetH * (wantLow + 0.10) - pasteY) / (face.eyeY - box.y);
      if (scaleUp > scale && isFinite(scaleUp)) {
        scale = Math.min(scale * 1.08, scaleUp);
        pasteY = Math.max(Math.round(targetH * 0.01), Math.round(targetH * (wantLow + 0.10) - (face.eyeY - box.y) * scale));
      }
    } else if (eyeRatioNow < 0.24) {
      // 眼位过高（人像过长/腿身）：缩小人像
      scale *= 0.94;
      pasteY = Math.round(targetH * 0.03);
    }
    pasteX = Math.round(targetW / 2 - (box.x + box.width / 2) * scale + targetW * offsetX);
  } else {
    // 回退：人像高度 = 目标高度 × 0.75 × 缩放，水平居中，顶部留 8%
    const newH = targetH * PERSON_HEIGHT_RATIO * zoom;
    scale = newH / box.height;
    pasteX = Math.round((targetW - box.width * scale) / 2 + targetW * offsetX);
    pasteY = Math.round(targetH * TOP_MARGIN_RATIO + targetH * offsetY);
  }

  const newW = box.width * scale;
  const newH = box.height * scale;

  const canvas = createCanvas(targetW, targetH);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (bg) {
    ctx.fillStyle = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`;
    ctx.fillRect(0, 0, targetW, targetH);
  }

  ctx.drawImage(
    cutout,
    box.x,
    box.y,
    box.width,
    box.height,
    pasteX,
    pasteY,
    Math.round(newW),
    Math.round(newH)
  );

  // C03 肩部覆盖分析（FIX-004）：返回成品元数据（供调用方提示
  // "照片中肩部/上身不足"——特写自拍按国标头高放大后下巴以下
  // 会有大片纯背景，视觉呈"只剩头"；不伪造身体，仅提示换半身照）
  // 口径：白/彩底比较背景色差（>14），透明底用 alpha——纯 alpha 口径
  // 在不透明背景下恒为满画布（测量 bug 实锤于 FIX-004 排查）
  let bodyBottom = 1;
  {
    const img = ctx.getImageData(0, 0, targetW, targetH).data;
    let bottom = -1;
    for (let y = targetH - 1; y >= 0 && bottom < 0; y--) {
      for (let x = 0; x < targetW; x++) {
        const i = (y * targetW + x) * 4;
        const isPerson = bg
          ? (Math.abs(img[i] - bg[0]) > 14 || Math.abs(img[i + 1] - bg[1]) > 14 || Math.abs(img[i + 2] - bg[2]) > 14)
          : img[i + 3] > 10;
        if (isPerson) { bottom = y; break; }
      }
    }
    bodyBottom = bottom < 0 ? 1 : bottom / targetH;
  }
  canvas.__meta = { bodyBottom, scale, pasteY, newH };

  return canvas;
}

/**
 * 排版打印版
 * 固定格的纸张（6 寸 4×2、5 寸 2×2）四周等距留白；
 * A4 自动按纸张尺寸排，四周留 margin 边距，多余空间平均分成间距
 * @param {HTMLCanvasElement} single 单张证件照
 * @param {typeof PAPERS.six} [paper] 纸张定义
 */
export function composeLayout(single, paper = PAPERS.six) {
  const paperW = paper.width;
  const paperH = paper.height;
  const gap = 8;

  let pw = single.width;
  let ph = single.height;

  // 单张比纸张还大时等比缩小兜底（自定义尺寸过大时才会触发）
  if (pw > paperW - gap * 2 || ph > paperH - gap * 2) {
    const shrink = Math.min((paperW - gap * 2) / pw, (paperH - gap * 2) / ph);
    pw = Math.floor(pw * shrink);
    ph = Math.floor(ph * shrink);
  }

  // B02（HOTFIX-009）：全部纸张动态计算行列——禁止固定 cols/rows
  // 6寸 600px 照片：4×600=2400>1800 溢出——固定 4 列是 bug
  const outer = paper.margin || 30;
  const innerW = paperW - outer * 2;
  const innerH = paperH - outer * 2;
  const cols = Math.max(1, Math.floor((innerW + gap) / (pw + gap)));
  const rows = Math.max(1, Math.floor((innerH + gap) / (ph + gap)));
  const spaceX = cols > 1 ? Math.floor((innerW - cols * pw) / (cols - 1)) : 0;
  const spaceY = rows > 1 ? Math.floor((innerH - rows * ph) / (rows - 1)) : 0;
  const startX = outer + (cols === 1 ? Math.floor((innerW - pw) / 2) : 0);
  const startY = outer + (rows === 1 ? Math.floor((innerH - ph) / 2) : 0);
  const stepX = pw + spaceX;
  const stepY = ph + spaceY;

  const output = createCanvas(paperW, paperH);
  const ctx = output.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, paperW, paperH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let count = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = startX + c * stepX;
      const y = startY + r * stepY;
      ctx.drawImage(single, 0, 0, single.width, single.height, x, y, pw, ph);
      count++;
    }
  }
  output.__layoutInfo = { cols, rows, count, pw, ph, paperW, paperH };
  return output;
}

/** B01（HOTFIX-009）：计算排版信息（不生成画布，用于实时预览标签） */
export function layoutInfo(single, paper = PAPERS.six) {
  const paperW = paper.width;
  const paperH = paper.height;
  const gap = 8;
  let pw = single.width;
  let ph = single.height;
  if (pw > paperW - gap * 2 || ph > paperH - gap * 2) {
    const shrink = Math.min((paperW - gap * 2) / pw, (paperH - gap * 2) / ph);
    pw = Math.floor(pw * shrink);
    ph = Math.floor(ph * shrink);
  }
  const outer = paper.margin || 30;
  const innerW = paperW - outer * 2;
  const innerH = paperH - outer * 2;
  const cols = Math.max(1, Math.floor((innerW + gap) / (pw + gap)));
  const rows = Math.max(1, Math.floor((innerH + gap) / (ph + gap)));
  return { cols, rows, count: cols * rows, pw, ph, paperW, paperH };
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.95) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片导出失败，请重试'))),
      type,
      quality
    );
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
