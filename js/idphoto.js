/**
 * 证件照规格 + canvas 合成 + 排版打印
 *
 * 算法照搬 D:\如意如意\server\idphoto.py：
 *  1. 取 alpha > 10 的边界框裁剪人像
 *  2. 人像高度缩放到目标高度的 75%
 *  3. 贴到纯色背景：水平居中，顶部留 8% 边距
 *  4. 输出 JPEG quality 95
 *  排版：6 寸相纸 1800×1200（300dpi），4 列 × 2 行共 8 张，四周等距留白
 */

export const SIZES = {
  one_inch: { width: 295, height: 413, label: '一寸', mm: '25×35mm' },
  two_inch: { width: 413, height: 579, label: '二寸', mm: '35×49mm' },
  small_one: { width: 260, height: 378, label: '小一寸', mm: '22×32mm' },
  big_one: { width: 390, height: 567, label: '大一寸', mm: '33×48mm' },
  passport: { width: 390, height: 567, label: '护照/签证', mm: '33×48mm' },
};

export const BG_COLORS = {
  white: { rgb: [255, 255, 255], label: '白底' },
  blue: { rgb: [67, 142, 219], label: '蓝底' },
  red: { rgb: [219, 62, 62], label: '红底' },
};

export const LAYOUT = { width: 1800, height: 1200, cols: 4, rows: 2, quality: 0.95 };

const ALPHA_THRESHOLD = 10;
const PERSON_HEIGHT_RATIO = 0.75;
const TOP_MARGIN_RATIO = 0.08;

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
 * 合成单张证件照
 * @param {HTMLCanvasElement} cutout 抠图结果（透明背景）
 * @param {{width:number,height:number}} size 目标像素尺寸
 * @param {[number,number,number]|null} bg 底色，null 表示透明
 */
export function compose(cutout, size, bg) {
  const bounds = findAlphaBounds(cutout);
  if (!bounds) throw new Error('未检测到人像，请上传清晰的正面照片');

  const targetW = size.width;
  const targetH = size.height;

  // 人像高度 = 目标高度 × 0.75
  const newH = targetH * PERSON_HEIGHT_RATIO;
  const scale = newH / bounds.height;
  const newW = bounds.width * scale;

  const canvas = createCanvas(targetW, targetH);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (bg) {
    ctx.fillStyle = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`;
    ctx.fillRect(0, 0, targetW, targetH);
  }

  const pasteX = Math.round((targetW - newW) / 2);
  const pasteY = Math.round(targetH * TOP_MARGIN_RATIO);

  ctx.drawImage(
    cutout,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    pasteX,
    pasteY,
    Math.round(newW),
    Math.round(newH)
  );

  return canvas;
}

/**
 * 排版打印版：6 寸相纸 1800×1200，4 列 × 2 行
 * 自定义尺寸过大时按比例缩小（标准规格不会触发该分支）
 */
export function composeLayout(single) {
  const paperW = LAYOUT.width;
  const paperH = LAYOUT.height;
  const { cols, rows } = LAYOUT;

  let pw = single.width;
  let ph = single.height;
  let marginX = Math.floor((paperW - cols * pw) / (cols + 1));
  let marginY = Math.floor((paperH - rows * ph) / (rows + 1));

  if (marginX < 4 || marginY < 4) {
    const gap = 8;
    const scale = Math.min(
      (paperW - (cols + 1) * gap) / (cols * pw),
      (paperH - (rows + 1) * gap) / (rows * ph)
    );
    pw = Math.floor(pw * scale);
    ph = Math.floor(ph * scale);
    marginX = Math.floor((paperW - cols * pw) / (cols + 1));
    marginY = Math.floor((paperH - rows * ph) / (rows + 1));
  }

  const paper = createCanvas(paperW, paperH);
  const ctx = paper.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, paperW, paperH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = marginX + c * (pw + marginX);
      const y = marginY + r * (ph + marginY);
      ctx.drawImage(single, 0, 0, single.width, single.height, x, y, pw, ph);
    }
  }
  return paper;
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
