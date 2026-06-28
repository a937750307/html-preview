// 应用入口 - 初始化所有模块
import { store } from './store.js';
import { FileTree } from './fileTree.js';
import { Editor } from './editor.js';
import { Preview } from './preview.js';
import { builder } from './builder.js';
import './style.css';

class App {
  constructor() {
    this.fileTree = null;
    this.editor = null;
    this.preview = null;
    this._init();
  }

  _init() {
    // 1. 初始化 Preview (依赖 store)
    this.preview = new Preview(
      document.getElementById('preview-frame'),
      document.getElementById('preview-status')
    );

    // 2. 初始化文件树
    this.fileTree = new FileTree(document.getElementById('file-tree'));
    this.fileTree.onSelect((path) => this._onFileSelect(path));

    // 3. 初始化编辑器
    this.editor = new Editor(document.getElementById('editor-container'));
    this.editor.onContentChange = (file, content) => {
      this.preview.refresh();
    };

    // 4. 绑定事件
    this._bindToolbarEvents();

    // 5. 初始化分隔条拖拽
    this._initResizers();

    // 6. 默认打开第一个 HTML 文件
    const htmlEntry = store.getHtmlEntry();
    if (htmlEntry) {
      this.fileTree.selectFile(htmlEntry);
    } else {
      const files = store.listFiles();
      if (files.length > 0) {
        this.fileTree.selectFile(files[0]);
      }
    }

    // 7. 初始预览
    this.preview.refresh();
  }

  _onFileSelect(path) {
    if (!path) return;
    this.editor.openFile(path);

    const ext = (path.split('.').pop() || '').toLowerCase();
    // 已知可编辑的文本类型才聚焦编辑器；图片/二进制文件跳过 focus 避免隐藏 Monaco 报错
    const editableExts = ['html', 'css', 'js', 'ts', 'jsx', 'tsx', 'json', 'md', 'xml', 'scss', 'less'];
    if (editableExts.includes(ext)) {
      this.editor.focus();
      if (['html', 'css', 'js', 'ts', 'jsx', 'tsx'].includes(ext)) {
        this.preview.refresh();
      }
    }
  }

  _bindToolbarEvents() {
    // 新建文件
    document.getElementById('btn-new-file').addEventListener('click', () => {
      this.fileTree.createFile();
    });

    // 刷新预览
    document.getElementById('btn-refresh').addEventListener('click', () => {
      this.preview.refresh();
    });

    // 导出项目
    document.getElementById('btn-export').addEventListener('click', async () => {
      try {
        await builder.exportProject();
      } catch (err) {
        console.error('Export error:', err);
      }
    });

    // 导入项目
    const importInput = document.getElementById('import-file-input');
    document.getElementById('btn-import').addEventListener('click', () => {
      importInput.click();
    });
    importInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        await builder.importProject(file);
        this.fileTree.render();
        this.preview.refresh();
        const htmlEntry = store.getHtmlEntry();
        if (htmlEntry) {
          this.fileTree.selectFile(htmlEntry);
        }
        this._log('项目导入成功', 'success');
      } catch (err) {
        this._log('导入失败: ' + err.message, 'error');
      }
      importInput.value = '';
    });

    // 运行 - 在新窗口打开预览 (Live Server)
    document.getElementById('btn-run').addEventListener('click', () => {
      const html = this.preview.buildHtml();
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      if (!win) {
        alert('弹窗被浏览器拦截，请允许本站弹出窗口后重试');
      }
      // 延迟释放 Blob URL，给新窗口时间加载
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    });

    // 构建
    document.getElementById('btn-build').addEventListener('click', async () => {
      const buildOutput = document.getElementById('build-output');
      const buildPanel = document.getElementById('build-panel');

      // 展开构建面板
      buildPanel.classList.remove('collapsed');
      buildOutput.innerHTML = '';

      const log = (msg, type = 'info') => {
        const line = document.createElement('div');
        line.className = `log-line log-${type}`;
        line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
        buildOutput.appendChild(line);
        buildOutput.scrollTop = buildOutput.scrollHeight;
      };

      try {
        const zip = await builder.build(log);
        log('正在下载构建产物...', 'info');
        await builder.downloadBuild(zip);
      } catch (err) {
        log('构建失败: ' + err.message, 'error');
      }
    });

    // 构建面板折叠
    document.getElementById('build-panel-toggle').addEventListener('click', () => {
      document.getElementById('build-panel').classList.toggle('collapsed');
    });

    // 项目名称
    const projectNameInput = document.getElementById('project-name');
    projectNameInput.addEventListener('change', () => {
      const name = projectNameInput.value.trim() || '未命名项目';
      document.title = name + ' - HTML预览工具';
    });

    // 键盘快捷键
    document.addEventListener('keydown', (e) => {
      // Ctrl+S: 刷新预览
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        this.preview.refresh();
      }
    });
  }

  _initResizers() {
    const resizerSidebar = document.getElementById('resizer-sidebar');
    const resizerPreview = document.getElementById('resizer-preview');
    const sidebar = document.getElementById('sidebar');
    const previewPanel = document.getElementById('preview-panel');

    // 侧边栏分隔条
    let startX, startWidth;
    resizerSidebar.addEventListener('mousedown', (e) => {
      startX = e.clientX;
      startWidth = sidebar.offsetWidth;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (e) => {
        const dx = e.clientX - startX;
        const newWidth = Math.max(150, Math.min(500, startWidth + dx));
        sidebar.style.width = newWidth + 'px';
      };

      const onMouseUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        this.editor.layout();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });

    // 预览区分隔条
    resizerPreview.addEventListener('mousedown', (e) => {
      startX = e.clientX;
      startWidth = previewPanel.offsetWidth;

      // 从右侧拖拽，所以用 clientX 的负偏移
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (e) => {
        const dx = startX - e.clientX;
        const newWidth = Math.max(200, Math.min(800, startWidth + dx));
        previewPanel.style.width = newWidth + 'px';
      };

      const onMouseUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        this.editor.layout();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }

  _log(msg, type) {
    const buildOutput = document.getElementById('build-output');
    const buildPanel = document.getElementById('build-panel');
    buildPanel.classList.remove('collapsed');
    const line = document.createElement('div');
    line.className = `log-line log-${type}`;
    line.textContent = msg;
    buildOutput.appendChild(line);
  }
}

// 启动应用
document.addEventListener('DOMContentLoaded', () => {
  new App();
});
