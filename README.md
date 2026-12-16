# Aixuno ID Photo — 证件照制作（aixuno.com）

> **Live: https://aixuno.com/** — Free AI passport and visa photo maker: compliant photos for US 2x2, DV Lottery 600x600, Schengen 35x45 and 29 more formats, in your browser. Part of the Aixuno tool family.

纯静态证件照工具：上传人像照片 → 浏览器本地 AI 抠图 → 选规格与底色 → canvas 合成 → 下载。全部本地处理，照片不上传服务器。

线上地址：<https://aixuno.com/>

## 技术栈

- 纯 HTML + CSS + 原生 JavaScript（ES Module），无框架、无构建步骤
- [onnxruntime-web 1.27.0](https://github.com/microsoft/onnxruntime)（CDN 加载 `ort.min.js`，WASM 文件自托管）运行 u2netp 人像分割模型
  - 注意：`js/remover.js` 的 `ORT_VERSION` 必须与 `public/wasm/` 下的 WASM 文件同版本，否则会报 `_OrtGetInputName is not a function`
- 部署：GitHub Pages（`main` 分支推送即自动部署，见 `.github/workflows/deploy.yml`）

## 目录

```
index.html            主页面（工具 + 规格对照 + 底色说明 + 拍摄要点 + 隐私 + FAQ）
styles.css            样式
app.js                UI 逻辑（上传、规格、底色、下载）
js/remover.js         ONNX 抠图封装（移植自 bg-remover 的 useBgRemover.ts）
js/idphoto.js         规格定义 + canvas 合成 + 6 寸相纸排版
public/models/u2netp/u2netp.onnx   人像分割模型（4.4MB）
public/wasm/          onnxruntime-web 的 WASM 运行文件（自托管）
CNAME                 idphoto.aixuno.com
robots.txt / sitemap.xml / llms.txt / 404.html
.nojekyll             防止 GitHub Pages 走 Jekyll
```

## 本地预览

需要一个能返回正确 MIME 的静态服务器（`.wasm` → `application/wasm`）：

```bash
npx serve . -l 4321
# 或
python -m http.server 4321
```

然后打开 <http://127.0.0.1:4321/>。注意：直接双击 `index.html`（`file://`）无法加载模型与 WASM，必须走 HTTP。

## 关键实现

### 抠图（js/remover.js）

- 模型 u2netp：输入 320×320，input 名 `input.1`，输出取 `outputNames[0]`（等价 `1959`）
- 归一化：`(pixel/255 - 0.502) / 1.004`（与 bg 站一致）
- 预处理直接拉伸到 320×320（不做等比留白）
- 后处理：mask min-max 归一化 → 放大到原图尺寸 → 3×3 均值羽化 → 半透明边缘 unmultiply 去白边
- 输入图最长边限制 1024px（证件照成品最长边仅 579px，足够且更快）
- 只启用 WASM 后端：多线程需 COOP/COEP 响应头，GitHub Pages 无法设置，因此非隔离环境自动退化为单线程

### 合成（js/idphoto.js，照搬 server/idphoto.py）

1. 扫描 alpha > 10 的边界框并裁剪
2. 人像高度 = 目标高度 × 0.75 等比缩放
3. 贴到纯色底：水平居中，顶部留 8%
4. 单张输出 JPEG quality 0.95（透明底色输出 PNG）
5. 排版：6 寸相纸 1800×1200，4 列 × 2 行，四周等距留白

## 维护说明

- 换模型：改 `js/remover.js` 顶部的 `MODEL_URL` 与 `MODEL` 配置，并把 onnx 放到 `public/models/`。
- 升级 onnxruntime-web：同时替换 `ORT_VERSION` 与 `public/wasm/` 下的文件。`ort.min.js` 是 jsep 版打包，运行时实际请求 `ort-wasm-simd-threaded.jsep.mjs` + `.jsep.wasm`，从 npm 包 `dist/` 取这两个文件即可（约 26MB）。


