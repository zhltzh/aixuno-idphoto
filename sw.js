/**
 * Service Worker：PWA 离线缓存
 *
 * 路径处理：站点既可能部署在自定义域名根路径 `/`，也可能在 CNAME 生效前用
 * `zhltzh.github.io/aixuno-idphoto/` 子目录访问，所以不能写死 `/xxx`。
 * 全部用 `new URL('./xxx', self.registration.scope)` 解析，scope 会随注册位置变化。
 *
 * 策略：
 *  - 导航请求（HTML）：network-first，保证发版后能拿到新页面，离线回退缓存
 *  - 同源静态资源（css/js/图标/模型/wasm）：cache-first，二次访问秒开
 *  - CDN 运行库（onnxruntime-web、fflate）：cache-first，离线可抠图
 */

const CACHE_VERSION = 'v10';
const SHELL_CACHE = `idphoto-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `idphoto-runtime-${CACHE_VERSION}`;

const scope = self.registration.scope;
const abs = (path) => new URL(path, scope).href;

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './js/idphoto.js',
  './js/faceDetect.js',
  './js/remover.js',
  './js/face.js',
  './js/i18n.js',
  './js/remover.js',
  './js/face.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

/** CDN 上的运行库：命中才做运行时缓存，避免把无关请求都塞进缓存 */
function isCdnAsset(url) {
  return (
    url.hostname === 'cdn.jsdelivr.net' &&
    (url.pathname.includes('/npm/onnxruntime-web') || url.pathname.includes('/npm/fflate'))
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // 逐个 add：单个资源 404 不该让整次安装失败
      await Promise.all(
        SHELL_ASSETS.map((asset) => cache.add(abs(asset)).catch(() => {}))
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    // cache:'no-store' 强制绕过浏览器 HTTP 缓存（GitHub Pages 对 HTML 有
    // max-age=600，SW 里普通 fetch(request) 仍会命中 HTTP 缓存拿到旧 HTML）
    const fresh = await fetch(request, { cache: 'no-store' });
    if (fresh && fresh.ok) {
      await cache.put(abs('./index.html'), fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    const cached =
      (await cache.match(abs('./index.html'))) || (await cache.match(abs('./')));
    return cached || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    // 等写入完成再返回，否则大文件（wasm/模型）可能还没落盘 SW 就被回收了
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

/**
 * 同源静态资源：network-first——每次都走网络拿最新版本，缓存仅离线兜底。
 * 此前对 JS/CSS 用 cacheFirst，配合 HTTP 缓存窗口会出现"新 HTML 引旧 JS"
 * 的混合版本（旧 JS 找不到新元素直接崩、面板塌乱），用户端反复看到旧版。
 * 模型/wasm 等大文件（内容不变）仍走 cacheFirst 省流量。
 */
async function staticNetFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    // no-store：永远从网络取最新（绕开 HTTP 缓存窗口）
    const fresh = await fetch(request, { cache: 'no-store' });
    if (fresh && fresh.ok) {
      await cache.put(request, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    const cached = await cache.match(request);
    return cached || Response.error();
  }
}

/** 大体积且内容不变的资源（模型/wasm）才允许缓存优先 */
function isImmutableAsset(url) {
  return /\.(onnx|wasm)$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    if (isImmutableAsset(url)) {
      event.respondWith(cacheFirst(request, SHELL_CACHE));
    } else {
      event.respondWith(staticNetFirst(request));
    }
    return;
  }

  if (isCdnAsset(url)) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
  }
});
