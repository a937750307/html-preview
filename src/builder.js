// 构建系统 - esbuild-wasm 编译与 JSZip 打包
import * as esbuild from 'esbuild-wasm';
import JSZip from 'jszip';
import { store } from './store.js';
import { isBinaryFile as isBinary } from './fileTypes.js';

// 尝试用多种编码解码 ZIP 文件名（优先 UTF-8，无中文字符时回退 GBK）
function decodeZipFileName(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    return bytes;
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  // UTF-8 解码结果包含中文字符 → 确认 UTF-8
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(utf8)) return utf8;
  // 尝试 GBK，含中文字符则采用
  try {
    const gbk = new TextDecoder('gbk').decode(bytes);
    if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(gbk)) return gbk;
  } catch (_) {}
  return utf8;
}

// 从 HTML/文本内容的开头检测编码（查找 <meta charset>）
function detectCharsetFromContent(bytes) {
  const head = new TextDecoder('utf-8').decode(bytes.slice(0, 1024));
  // <meta charset="xxx">
  let m = head.match(/<meta\s[^>]*charset\s*=\s*["']?([\w-]+)/i);
  if (m) return m[1].toLowerCase();
  // <meta http-equiv="Content-Type" content="text/html; charset=xxx">
  m = head.match(/charset\s*=\s*([\w-]+)/i);
  if (m) return m[1].toLowerCase();
  return null;
}

// 读取文本文件内容，自动检测编码
async function readTextFile(fileEntry) {
  const bytes = await fileEntry.async('uint8array');
  if (bytes.length === 0) return '';

  // 检查 BOM
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return new TextDecoder('utf-8').decode(bytes.slice(3));
  }
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
    return new TextDecoder('utf-16be').decode(bytes.slice(2));
  }
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return new TextDecoder('utf-16le').decode(bytes.slice(2));
  }

  // 检测 charset 声明
  const charset = detectCharsetFromContent(bytes);
  if (charset) {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch (_) {}
  }

  // 默认 UTF-8，无中文字符时回退 GBK
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(utf8)) return utf8;
  try {
    const gbk = new TextDecoder('gbk').decode(bytes);
    if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(gbk)) return gbk;
  } catch (_) {}
  return utf8;
}

class Builder {
  constructor() {
    this._initialized = false;
    this._initPromise = null;
  }

  // 初始化 esbuild-wasm
  async _ensureInit() {
    if (this._initialized) return;
    if (this._initPromise) return this._initPromise;

    this._initPromise = (async () => {
      try {
        await esbuild.initialize({
          wasmURL: 'https://unpkg.com/esbuild-wasm@0.20.2/esbuild.wasm',
          worker: false,
        });
        this._initialized = true;
      } catch (err) {
        this._initPromise = null;
        throw new Error('esbuild 初始化失败: ' + err.message);
      }
    })();

    return this._initPromise;
  }

  // 创建虚拟文件系统插件
  _createVfsPlugin() {
    return {
      name: 'virtual-fs',
      setup(build) {
        // 拦截所有路径解析
        build.onResolve({ filter: /.*/ }, (args) => {
          // 对相对路径进行解析
          if (args.path.startsWith('./') || args.path.startsWith('../')) {
            const dir = args.importer ? args.importer.substring(0, args.importer.lastIndexOf('/') + 1) : '';
            const resolved = dir + args.path;
            // 规范化路径
            const parts = resolved.split('/');
            const normalized = [];
            for (const part of parts) {
              if (part === '.' || part === '') continue;
              if (part === '..') {
                normalized.pop();
                continue;
              }
              normalized.push(part);
            }
            const fullPath = normalized.join('/');
            return { path: fullPath, namespace: 'vfs' };
          }
          // 其他路径也从 VFS 加载
          return { path: args.path, namespace: 'vfs' };
        });

        // 加载文件内容
        build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => {
          if (store.hasFile(args.path)) {
            const content = store.getFile(args.path);
            // 确定 loader
            const ext = (args.path.split('.').pop() || '').toLowerCase();
            const loaderMap = {
              js: 'js', mjs: 'js', cjs: 'js',
              ts: 'ts', tsx: 'tsx',
              jsx: 'jsx',
              css: 'css',
              json: 'json',
            };
            const loader = loaderMap[ext] || 'js';
            return { contents: content, loader };
          }
          // 文件不存在
          return { errors: [{ text: `文件未找到: ${args.path}` }] };
        });
      }
    };
  }

  // 执行构建
  async build(logCallback) {
    const log = (msg, type = 'info') => {
      if (logCallback) logCallback(msg, type);
    };

    log('正在初始化 esbuild-wasm...', 'info');

    try {
      await this._ensureInit();
    } catch (err) {
      log(err.message, 'error');
      throw err;
    }

    log('esbuild 就绪', 'success');

    // 找到入口文件
    const htmlEntry = store.getHtmlEntry();
    if (!htmlEntry) {
      log('未找到 HTML 入口文件', 'error');
      throw new Error('No HTML entry found');
    }

    // 收集所有 JS/TS 入口文件
    const jsEntries = store.listFiles().filter(f => {
      const ext = (f.split('.').pop() || '').toLowerCase();
      return ['js', 'mjs', 'ts', 'tsx', 'jsx'].includes(ext);
    });

    log(`发现 ${jsEntries.length} 个脚本文件`, 'info');

    if (jsEntries.length === 0) {
      log('没有需要编译的脚本文件，直接打包原始文件', 'info');
      // 直接导出所有文件
      const zip = await this._createZipFromFiles();
      log('打包完成！', 'success');
      return zip;
    }

    // 对每个 JS 入口进行构建
    const buildResults = [];
    for (const entry of jsEntries) {
      log(`编译: ${entry}`, 'info');
      try {
        const result = await esbuild.build({
          entryPoints: [entry],
          bundle: true,
          write: false,
          format: 'esm',
          target: ['es2020'],
          plugins: [this._createVfsPlugin()],
          minify: true,
          // 将 CSS 也内联
          loader: {
            '.css': 'css',
            '.json': 'json',
            '.js': 'jsx',
            '.jsx': 'jsx',
            '.ts': 'ts',
            '.tsx': 'tsx',
          },
        });

        if (result.outputFiles && result.outputFiles.length > 0) {
          for (const out of result.outputFiles) {
            buildResults.push({
              path: out.path,
              content: out.text,
            });
            log(`  输出: ${out.path} (${(out.text.length / 1024).toFixed(1)} KB)`, 'success');
          }
        }

        if (result.warnings && result.warnings.length > 0) {
          for (const w of result.warnings) {
            log(`  警告: ${w.text}`, 'warn');
          }
        }
      } catch (err) {
        log(`编译失败 [${entry}]: ${err.message}`, 'error');
        // 继续处理其他文件
      }
    }

    // 创建 ZIP 包
    const zip = new JSZip();

    // 添加编译后的 JS 文件
    for (const result of buildResults) {
      zip.file(result.path, result.content);
    }

    // 添加 HTML 文件（更新引用）
    let htmlContent = store.getFile(htmlEntry);
    // 替换 script src 为编译后的文件引用
    htmlContent = htmlContent.replace(/<script\s+([^>]*?)src\s*=\s*["']([^"']+)["']([^>]*)>/gi, (match, before, src, after) => {
      const ext = (src.split('.').pop() || '').toLowerCase();
      if (['js', 'mjs', 'ts', 'tsx', 'jsx'].includes(ext)) {
        const baseName = src.replace(/\.(ts|tsx|jsx|mjs)$/, '.js');
        return `<script src="${baseName}"><\/script>`;
      }
      return match;
    });
    zip.file(htmlEntry, htmlContent);

    // 添加 CSS 文件（未编译的）
    for (const file of store.listFiles()) {
      const ext = (file.split('.').pop() || '').toLowerCase();
      if (ext === 'css' && file !== htmlEntry) {
        if (!zip.file(file)) {
          zip.file(file, store.getFile(file));
        }
      }
    }

    // 添加其他非代码文件（JSON、图片等）
    for (const file of store.listFiles()) {
      const ext = (file.split('.').pop() || '').toLowerCase();
      const codeExts = ['js', 'mjs', 'ts', 'tsx', 'jsx', 'css', 'html'];
      if (!codeExts.includes(ext)) {
        const content = store.getFile(file);
        if (isBinary(file)) {
          zip.file(file, content, { base64: true });
        } else {
          zip.file(file, content);
        }
      }
    }

    log('构建完成！', 'success');
    return zip;
  }

  // 直接打包文件（不编译）
  async _createZipFromFiles() {
    const zip = new JSZip();
    for (const file of store.listFiles()) {
      const content = store.getFile(file);
      if (isBinary(file)) {
        zip.file(file, content, { base64: true });
      } else {
        zip.file(file, content);
      }
    }
    return zip;
  }

  // 导出项目 ZIP
  async exportProject() {
    const zip = await this._createZipFromFiles();
    const blob = await zip.generateAsync({ type: 'blob' });
    this._downloadBlob(blob, 'project.zip');
  }

  // 下载构建产物
  async downloadBuild(zip) {
    const blob = await zip.generateAsync({ type: 'blob' });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this._downloadBlob(blob, `build-${timestamp}.zip`);
  }

  _downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // 导入项目 ZIP
  async importProject(file) {
    const zip = await JSZip.loadAsync(file, {
      decodeFileName: decodeZipFileName
    });
    const data = {};
    const promises = [];

    zip.forEach((relativePath, fileEntry) => {
      if (!fileEntry.dir) {
        if (isBinary(relativePath)) {
          // 二进制文件（图片、字体等）读取为 base64，不含 data: 前缀
          promises.push(
            fileEntry.async('base64').then(content => {
              data[relativePath] = content;
            })
          );
        } else {
          // 文本文件：自动检测编码（支持 GBK 等）
          promises.push(
            readTextFile(fileEntry).then(content => {
              data[relativePath] = content;
            })
          );
        }
      }
    });

    await Promise.all(promises);

    if (Object.keys(data).length === 0) {
      throw new Error('ZIP 文件中没有有效文件');
    }

    store.importData(data);
    return data;
  }
}

export const builder = new Builder();
