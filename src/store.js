// 虚拟文件系统 - 基于内存的文件管理
const initialState = {
  'index.html': `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>我的页面</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div id="app">
    <h1>你好，世界！</h1>
    <p>开始编辑吧...</p>
    <button id="my-btn">点击我</button>
  </div>
  <script src="app.js"><\/script>
</body>
</html>`,
  'style.css': `* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: #f0f2f5;
  color: #333;
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
}

#app {
  text-align: center;
  padding: 2rem;
  background: white;
  border-radius: 12px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  max-width: 500px;
  width: 90%;
}

h1 {
  color: #2196f3;
  margin-bottom: 1rem;
  font-size: 1.8rem;
}

p {
  color: #666;
  margin-bottom: 1.5rem;
  font-size: 1rem;
}

button {
  padding: 10px 24px;
  background: #2196f3;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 1rem;
  transition: background 0.2s;
}

button:hover {
  background: #1976d2;
}

button:active {
  transform: scale(0.97);
}
`,
  'app.js': `// 应用入口
document.getElementById('my-btn').addEventListener('click', () => {
  const now = new Date();
  const msg = '现在时间是: ' + now.toLocaleTimeString('zh-CN');
  alert(msg);
  console.log(msg);
});
`
};

class FileStore {
  constructor() {
    this.files = new Map();
    this.listeners = new Set();
    this._loadFromCache();
  }

  // 尝试从 localStorage 恢复
  _loadFromCache() {
    try {
      const cached = localStorage.getItem('html-preview-files');
      if (cached) {
        const data = JSON.parse(cached);
        if (data && typeof data === 'object') {
          for (const [key, value] of Object.entries(data)) {
            this.files.set(key, value);
          }
          return;
        }
      }
    } catch (e) {
      // ignore
    }
    // 使用初始数据
    for (const [key, value] of Object.entries(initialState)) {
      this.files.set(key, value);
    }
  }

  _saveToCache() {
    try {
      const obj = Object.fromEntries(this.files);
      localStorage.setItem('html-preview-files', JSON.stringify(obj));
    } catch (e) {
      // ignore
    }
  }

  // 事件订阅
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    this._saveToCache();
    for (const fn of this.listeners) {
      fn();
    }
  }

  // 获取所有文件路径，按字母排序
  listFiles() {
    return Array.from(this.files.keys()).sort();
  }

  // 获取文件内容
  getFile(path) {
    if (!this.files.has(path)) return undefined;
    return this.files.get(path);
  }

  // 检查文件是否存在
  hasFile(path) {
    return this.files.has(path);
  }

  // 创建文件
  createFile(path) {
    if (this.files.has(path)) {
      return false;
    }
    let content = '';
    const ext = path.split('.').pop().toLowerCase();
    if (ext === 'html') {
      content = '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n  <meta charset="UTF-8">\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>';
    } else if (ext === 'css') {
      content = '/* 样式文件 */\n';
    } else if (ext === 'js' || ext === 'ts' || ext === 'jsx' || ext === 'tsx') {
      content = '// JavaScript 文件\n';
    } else if (ext === 'json') {
      content = '{\n  \n}';
    }
    this.files.set(path, content);
    this._emit();
    return true;
  }

  // 更新文件内容
  updateFile(path, content) {
    if (!this.files.has(path)) {
      return false;
    }
    this.files.set(path, content);
    this._emit();
    return true;
  }

  // 重命名文件
  renameFile(oldPath, newPath) {
    if (!this.files.has(oldPath) || this.files.has(newPath)) {
      return false;
    }
    const content = this.files.get(oldPath);
    this.files.delete(oldPath);
    this.files.set(newPath, content);
    this._emit();
    return true;
  }

  // 删除文件
  deleteFile(path) {
    if (!this.files.has(path)) {
      return false;
    }
    this.files.delete(path);
    this._emit();
    return true;
  }

  // 获取文件类型后缀
  getFileType(path) {
    const ext = path.split('.').pop().toLowerCase();
    return ext;
  }

  // 获取 HTML 入口文件，按优先级：根级 index.html > 任意 index.html > 根级其它 HTML > 首字母序
  getHtmlEntry() {
    const htmlFiles = this.listFiles().filter(f => f.endsWith('.html'));
    if (htmlFiles.length === 0) return null;

    // 1. 优先根级 index.html
    if (htmlFiles.includes('index.html')) return 'index.html';

    // 2. 查找任意目录下的 index.html（按 basename 匹配）
    const anyIndex = htmlFiles.find(f => f.endsWith('/index.html') || f === 'index.html');
    if (anyIndex) return anyIndex;

    // 3. 优先根级 HTML（不含 / 的）
    const rootHtml = htmlFiles.filter(f => !f.includes('/'));
    if (rootHtml.length > 0) return rootHtml[0];

    // 4. 首字母序第一个
    return htmlFiles[0];
  }

  // 导出为纯数据对象
  exportData() {
    return Object.fromEntries(this.files);
  }

  // 从数据对象导入
  importData(data) {
    this.files.clear();
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string') {
        this.files.set(key, value);
      }
    }
    this._emit();
  }

  // 清空并重置
  reset() {
    this.files.clear();
    for (const [key, value] of Object.entries(initialState)) {
      this.files.set(key, value);
    }
    this._emit();
  }
}

export const store = new FileStore();
