// 实时预览模块
import { store } from './store.js';
import { isBinaryFile, getMime as sharedGetMime, getExt as sharedGetExt, normalizeBase64 as sharedNormalize, MIME_MAP } from './fileTypes.js';

// 规范化文件路径：去除 ./ 前缀，处理 ../ 等
function resolvePath(refPath, baseDir) {
  if (!refPath) return refPath;
  if (refPath.startsWith('/') || refPath.startsWith('http://') || refPath.startsWith('https://') || refPath.startsWith('data:') || refPath.startsWith('blob:')) {
    return refPath;
  }
  const base = baseDir ? baseDir.substring(0, baseDir.lastIndexOf('/') + 1) : '';
  const combined = base + refPath;
  const parts = combined.split('/');
  const resolved = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  return resolved.join('/');
}

// 提取标签中除了指定属性外的所有属性字符串
function getOtherAttrs(tagStr, excludeAttrs) {
  const attrs = [];
  const attrRegex = /([\w-]+)\s*=\s*(["'][^"']*["']|[^\s>]+)/g;
  let m;
  while ((m = attrRegex.exec(tagStr)) !== null) {
    if (!excludeAttrs.includes(m[1].toLowerCase())) {
      attrs.push(m[0]);
    }
  }
  return attrs.length > 0 ? ' ' + attrs.join(' ') : '';
}

// 提取标签中指定属性的值
function getAttrValue(tagStr, attrName) {
  const regex = new RegExp(`${attrName}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tagStr.match(regex);
  return m ? m[1] : null;
}

// 替换标签中的指定属性值
function replaceAttrValue(tagStr, attrName, newValue) {
  const regex = new RegExp(`(${attrName}\\s*=\\s*["'])([^"']*)(["'])`, 'i');
  return tagStr.replace(regex, (_m, prefix, _oldVal, suffix) => prefix + newValue + suffix);
}

// MIME 类型（来自 fileTypes 共享模块）
function getMime(path) { return sharedGetMime(path); }
function getExt(path) { return sharedGetExt(path); }
function isBinaryExt(ext) { return isBinaryFile(pathFromExt(ext)); }
function pathFromExt(ext) { return 'x.' + ext; }

class Preview {
  constructor(iframe, statusEl) {
    this.iframe = iframe;
    this.statusEl = statusEl;
    this._blobUrl = null;
    this._imageBlobUrls = [];
  }

  // 标准化 base64（委托给共享模块）
  _normalizeBase64(str) {
    return sharedNormalize(str);
  }

  // 将 base64 字符串转换为 Blob URL
  _base64ToBlobUrl(base64, mime) {
    try {
      const normalized = this._normalizeBase64(base64);
      const binaryStr = atob(normalized);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      this._imageBlobUrls.push(url);
      return url;
    } catch (e) {
      console.warn('创建 Blob URL 失败:', e);
      return null;
    }
  }

  // 将文本内容转换为 Blob URL
  _textToBlobUrl(text, mime) {
    try {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      this._imageBlobUrls.push(url);
      return url;
    } catch (e) {
      console.warn('创建文本 Blob URL 失败:', e);
      return null;
    }
  }

  // 从存储的文件内容创建 Blob URL
  _createBlobUrl(content, resolvedPath) {
    if (!content) return null;
    const mime = getMime(resolvedPath);
    const ext = getExt(resolvedPath);

    if (content.startsWith('data:')) {
      const commaIdx = content.indexOf(',');
      if (commaIdx === -1) return null;
      return this._base64ToBlobUrl(content.substring(commaIdx + 1), mime);
    }

    if (ext === 'svg') {
      return this._textToBlobUrl(content, mime);
    }

    return this._base64ToBlobUrl(content, mime);
  }

  // 清理所有图片 Blob URL
  _cleanupImageBlobs() {
    for (const url of this._imageBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this._imageBlobUrls = [];
  }

  // 生成 CSS `url()` 引用的 Blob URL（用于构建时 CSS 内联）
  _resolveCssUrl(urlPath, baseFilePath) {
    const resolved = resolvePath(urlPath, baseFilePath);
    if (resolved.startsWith('data:') || resolved.startsWith('blob:')) return resolved;
    const content = store.getFile(resolved);
    if (!content) return null;
    if (content.startsWith('data:')) return content;
    return this._createBlobUrl(content, resolved);
  }

  // 生成内联 CSS 内容（处理 @import 和 url()）
  _inlineCssContent(cssContent, cssFilePath) {
    if (!cssContent) return cssContent;

    // 处理 @import "file.css"
    cssContent = cssContent.replace(/@import\s+["']([^"']+\.css)["']\s*;?/gi, (match, importPath) => {
      const resolved = resolvePath(importPath, cssFilePath);
      const imported = store.getFile(resolved);
      if (imported) {
        return this._inlineCssContent(imported, resolved);
      }
      return match;
    });

    // 处理 url("...") — 构建时替换为 Blob URL
    cssContent = cssContent.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/gi, (match, urlPath) => {
      const blobUrl = this._resolveCssUrl(urlPath, cssFilePath);
      if (blobUrl) {
        return `url(${blobUrl})`;
      }
      return match;
    });

    return cssContent;
  }

  // 收集所有二进制文件数据，序列化为 JSON 注入到拦截脚本中
  _buildFileDataJson() {
    const files = store.listFiles();
    const data = {};
    for (const file of files) {
      const ext = getExt(file);
      // 只收集二进制文件和 SVG
      if (isBinaryExt(ext) || ext === 'svg') {
        const content = store.getFile(file);
        if (content) {
          data[file] = content;
        }
      }
    }
    return JSON.stringify(data);
  }

  // 生成 DOM 拦截脚本（"虚拟 Service Worker"）
  _buildInterceptorScript() {
    const fileDataJson = this._buildFileDataJson();

    // 用函数构造避免字符串拼接中的转义问题
    const interceptorCode = `(function() {
  var __vfsData = ${fileDataJson};
  var __vfsBlobs = {};
  var __mimeMap = ${JSON.stringify(MIME_MAP)};

  function getMime(path) {
    var ext = path.split('.').pop().toLowerCase();
    return __mimeMap[ext] || 'image/png';
  }

  function base64ToBytes(base64) {
    var s = base64.replace(/\\s/g, '');
    var rem = s.length % 4;
    if (rem) s += '='.repeat(4 - rem);
    var binary = atob(s);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // 预先为所有文件创建 Blob URL
  for (var path in __vfsData) {
    if (!__vfsData.hasOwnProperty(path)) continue;
    var content = __vfsData[path];
    var ext = path.split('.').pop().toLowerCase();
    var mime = getMime(path);
    try {
      if (ext === 'svg') {
        __vfsBlobs[path] = URL.createObjectURL(new Blob([content], { type: mime }));
      } else {
        __vfsBlobs[path] = URL.createObjectURL(new Blob([base64ToBytes(content)], { type: mime }));
      }
    } catch(e) {}
  }

  // 解析路径并查找对应的 Blob URL
  function resolveSrc(val) {
    if (!val || typeof val !== 'string') return null;
    // 跳过外部 URL、data:、blob:、绝对路径
    if (val.indexOf('://') > -1 || val.indexOf('data:') === 0 || val.indexOf('blob:') === 0 || val.charAt(0) === '/') return null;
    // 去掉 ./ 前缀
    var key = val;
    if (key.indexOf('./') === 0) key = key.substring(2);
    return __vfsBlobs[key] || null;
  }

  // 补丁：拦截 HTMLImageElement.prototype.src
  var imgProto = HTMLImageElement.prototype;
  var imgSrcDesc = Object.getOwnPropertyDescriptor(imgProto, 'src');
  if (imgSrcDesc && imgSrcDesc.set) {
    Object.defineProperty(imgProto, 'src', {
      get: imgSrcDesc.get,
      set: function(val) {
        var blob = resolveSrc(val);
        imgSrcDesc.set.call(this, blob || val);
      },
      configurable: true
    });
  }

  // 补丁：拦截 HTMLLinkElement.prototype.href (favicon)
  var linkProto = HTMLLinkElement.prototype;
  var linkHrefDesc = Object.getOwnPropertyDescriptor(linkProto, 'href');
  if (linkHrefDesc && linkHrefDesc.set) {
    Object.defineProperty(linkProto, 'href', {
      get: linkHrefDesc.get,
      set: function(val) {
        var blob = resolveSrc(val);
        linkHrefDesc.set.call(this, blob || val);
      },
      configurable: true
    });
  }

  // 补丁：拦截 HTMLSourceElement.prototype.src
  if (typeof HTMLSourceElement !== 'undefined') {
    var srcProto = HTMLSourceElement.prototype;
    var srcSrcDesc = Object.getOwnPropertyDescriptor(srcProto, 'src');
    if (srcSrcDesc && srcSrcDesc.set) {
      Object.defineProperty(srcProto, 'src', {
        get: srcSrcDesc.get,
        set: function(val) {
          var blob = resolveSrc(val);
          srcSrcDesc.set.call(this, blob || val);
        },
        configurable: true
      });
    }
  }

  // 补丁：拦截 HTMLMediaElement.prototype.src (video/audio)
  var mediaProto = HTMLMediaElement.prototype;
  var mediaSrcDesc = Object.getOwnPropertyDescriptor(mediaProto, 'src');
  if (mediaSrcDesc && mediaSrcDesc.set) {
    Object.defineProperty(mediaProto, 'src', {
      get: mediaSrcDesc.get,
      set: function(val) {
        var blob = resolveSrc(val);
        mediaSrcDesc.set.call(this, blob || val);
      },
      configurable: true
    });
  }

  // 补丁：拦截 HTMLEmbedElement.prototype.src
  if (typeof HTMLEmbedElement !== 'undefined') {
    var embedProto = HTMLEmbedElement.prototype;
    var embedSrcDesc = Object.getOwnPropertyDescriptor(embedProto, 'src');
    if (embedSrcDesc && embedSrcDesc.set) {
      Object.defineProperty(embedProto, 'src', {
        get: embedSrcDesc.get,
        set: function(val) {
          var blob = resolveSrc(val);
          embedSrcDesc.set.call(this, blob || val);
        },
        configurable: true
      });
    }
  }

  // 使用 MutationObserver 处理已存在于 HTML 中的元素
  // （脚本在 <head> 首部执行，body 中的元素尚未解析，但 head 中可能已有 <link>）
  function patchExisting() {
    var links = document.querySelectorAll('link[href]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href');
      var blob = resolveSrc(href);
      if (blob) links[i].href = blob;
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', patchExisting);
  } else {
    patchExisting();
  }
})();`;

    return interceptorCode;
  }

  // 生成预览用的 HTML
  _buildPreviewHtml() {
    this._cleanupImageBlobs();

    const htmlEntry = store.getHtmlEntry();
    if (!htmlEntry) {
      return '<html><body><p style="color:#999;text-align:center;padding-top:40px">没有 HTML 文件</p></body></html>';
    }

    let html = store.getFile(htmlEntry);
    if (!html) {
      return '<html><body><p style="color:#999;text-align:center;padding-top:40px">HTML 文件内容为空</p></body></html>';
    }

    // ---- 1. 处理 <link href="..."> 标签 - 内联 CSS（含 url() Blob URL 替换）----
    html = html.replace(/<link\b[^>]*\/?>/gi, (match) => {
      const href = getAttrValue(match, 'href');
      if (!href) return match;
      const resolved = resolvePath(href, htmlEntry);
      if (!resolved.toLowerCase().endsWith('.css')) return match;
      const cssContent = store.getFile(resolved);
      if (!cssContent) return match;
      const inlinedCss = this._inlineCssContent(cssContent, resolved);
      const media = getAttrValue(match, 'media');
      const mediaAttr = media ? ` media="${media}"` : '';
      return `<style${mediaAttr}>${inlinedCss}</style>`;
    });

    // ---- 2. 处理 <script src="..."> 标签 - 内联 JS ----
    html = html.replace(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi, (match, src) => {
      const resolved = resolvePath(src, htmlEntry);
      const jsContent = store.getFile(resolved);
      if (!jsContent) return match;
      const openingTag = match.substring(0, match.indexOf('>') + 1);
      const otherAttrs = getOtherAttrs(openingTag, ['src']);
      return `<script${otherAttrs}>${jsContent}<\/script>`;
    });

    // ---- 3. 构建时替换 <img src> 为 Blob URL ----
    html = html.replace(/<img\b[^>]*\/?>/gi, (match) => {
      const src = getAttrValue(match, 'src');
      if (!src) return match;
      const resolved = resolvePath(src, htmlEntry);
      if (resolved.startsWith('data:') || resolved.startsWith('blob:') || resolved.startsWith('http')) return match;
      const content = store.getFile(resolved);
      if (!content) return match;
      const blobUrl = this._createBlobUrl(content, resolved);
      if (!blobUrl) return match;
      return replaceAttrValue(match, 'src', blobUrl);
    });

    // ---- 4. 构建时替换 <link rel="icon"> href 为 Blob URL ----
    html = html.replace(/<link\b[^>]*\brel\s*=\s*["'](?:shortcut\s+)?icon["'][^>]*\/?>/gi, (match) => {
      const href = getAttrValue(match, 'href');
      if (!href) return match;
      const resolved = resolvePath(href, htmlEntry);
      if (resolved.startsWith('data:') || resolved.startsWith('blob:') || resolved.startsWith('http')) return match;
      const content = store.getFile(resolved);
      if (!content) return match;
      const blobUrl = this._createBlobUrl(content, resolved);
      if (!blobUrl) return match;
      return replaceAttrValue(match, 'href', blobUrl);
    });

    // ---- 5. 构建时替换 <source>/<video>/<audio> src 为 Blob URL ----
    html = html.replace(/<(?:source|video|audio)\b[^>]*\/?>/gi, (match) => {
      const src = getAttrValue(match, 'src');
      if (!src) return match;
      const resolved = resolvePath(src, htmlEntry);
      if (resolved.startsWith('data:') || resolved.startsWith('blob:') || resolved.startsWith('http')) return match;
      const content = store.getFile(resolved);
      if (!content) return match;
      const blobUrl = this._createBlobUrl(content, resolved);
      if (!blobUrl) return match;
      return replaceAttrValue(match, 'src', blobUrl);
    });

    // ---- 6. 注入拦截脚本（处理 JS 动态创建的图片等边缘场景）----
    const interceptorScript = `<script>${this._buildInterceptorScript()}<\/script>`;
    html = html.replace(/<head\b[^>]*>/i, (match) => match + interceptorScript);

    // ---- 7. 处理内联 style 属性中的 url() ----
    html = html.replace(/style\s*=\s*"([^"]*)"/gi, (match, styleContent) => {
      const resolved = this._inlineCssContent(styleContent, htmlEntry);
      if (resolved !== styleContent) {
        return `style="${resolved}"`;
      }
      return match;
    });

    return html;
  }

  refresh() {
    const html = this.buildHtml();
    this._setContent(html);
    this._setStatus('已刷新');
    return html;
  }

  buildHtml() {
    return this._buildPreviewHtml();
  }

  _setContent(html) {
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }
    const blob = new Blob([html], { type: 'text/html' });
    this._blobUrl = URL.createObjectURL(blob);
    this.iframe.src = this._blobUrl;
  }

  _setStatus(msg) {
    if (this.statusEl) {
      this.statusEl.textContent = msg;
      this.statusEl.className = 'preview-status';
      setTimeout(() => {
        if (this.statusEl.textContent === msg) {
          this.statusEl.textContent = '就绪';
        }
      }, 1500);
    }
  }

  showError(error) {
    if (this.statusEl) {
      this.statusEl.textContent = '错误';
      this.statusEl.className = 'preview-status error';
    }
  }

  destroy() {
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }
    this._cleanupImageBlobs();
  }
}

export { Preview };
