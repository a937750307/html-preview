// 共享文件类型检测
// 二进制文件扩展名（存储为 base64，不可文本编辑）
export const BINARY_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico',
  'woff', 'woff2', 'ttf', 'eot', 'otf',
  'mp3', 'mp4', 'wav', 'ogg', 'webm', 'avi', 'mov',
  'pdf', 'zip', 'gz', 'tar', 'rar', '7z',
]);

// 图片文件扩展名（二进制文件的子集，编辑器显示图片预览）
export const IMG_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico',
]);

// MIME 类型映射
export const MIME_MAP = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  bmp: 'image/bmp', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
  mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav',
};

export function getExt(path) {
  return (path.split('.').pop() || '').toLowerCase();
}

export function isBinaryFile(path) {
  return BINARY_EXTS.has(getExt(path));
}

export function isImageFile(path) {
  return IMG_EXTS.has(getExt(path));
}

export function getMime(path) {
  return MIME_MAP[getExt(path)] || 'application/octet-stream';
}

// 标准化 base64：去空白、补填充
export function normalizeBase64(str) {
  let s = str.replace(/\s/g, '');
  const rem = s.length % 4;
  if (rem) {
    s += '='.repeat(4 - rem);
  }
  return s;
}
