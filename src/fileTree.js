// 文件目录树 UI 组件
import { store } from './store.js';

class FileTree {
  constructor(container) {
    this.container = container;
    this.selectedFile = null;
    this.onSelectCallbacks = [];
    this.render();
    this._bindEvents();
    store.onChange(() => this.render());
  }

  render() {
    const files = store.listFiles();
    const folderMap = this._buildFolderTree(files);
    this.container.innerHTML = this._renderTree(folderMap);
    if (this.selectedFile) {
      const el = this.container.querySelector(`[data-path="${this._escapeAttr(this.selectedFile)}"]`);
      if (el) el.classList.add('active');
    }
  }

  _escapeAttr(str) {
    return str.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  _buildFolderTree(files) {
    const root = {};
    for (const file of files) {
      const parts = file.split('/');
      let current = root;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (i === parts.length - 1) {
          if (!current._files) current._files = [];
          current._files.push(part);
        } else {
          if (!current[part]) current[part] = {};
          current = current[part];
        }
      }
    }
    return root;
  }

  _renderTree(node, depth = 0, prefix = '') {
    let html = '';
    const folders = Object.keys(node).filter(k => k !== '_files').sort();
    const files = (node._files || []).sort();

    for (const folder of folders) {
      const indent = depth * 14;
      html += `<div class="tree-folder" style="padding-left:${indent}px">
        <span class="tree-folder-arrow">&#9654;</span>
        <span class="tree-folder-name">${this._escHtml(folder)}</span>
      </div>`;
      const subPrefix = prefix ? prefix + '/' + folder : folder;
      html += this._renderTree(node[folder], depth + 1, subPrefix);
    }

    for (const file of files) {
      const fullPath = prefix ? prefix + '/' + file : file;
      const indent = depth * 14;
      const iconClass = this._getFileClass(file);
      const iconLabel = this._getFileLabel(file);
      const activeClass = (fullPath === this.selectedFile) ? ' active' : '';
      html += `<div class="tree-file${activeClass}" data-path="${this._escapeAttr(fullPath)}" style="padding-left:${indent + 16}px" title="${this._escHtml(fullPath)}">
        <span class="tree-file-icon ft-icon ${iconClass}">${iconLabel}</span>
        <span class="tree-file-name">${this._escHtml(file)}</span>
        <span class="tree-file-actions">
          <button class="tree-action-btn" data-action="rename" data-path="${this._escapeAttr(fullPath)}" title="重命名">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 2l3 3-9 9H2v-3z"/></svg>
          </button>
          <button class="tree-action-btn" data-action="delete" data-path="${this._escapeAttr(fullPath)}" title="删除">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2" y1="2" x2="14" y2="14"/><line x1="14" y1="2" x2="2" y2="14"/></svg>
          </button>
        </span>
      </div>`;
    }
    return html;
  }

  _getFileClass(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    const map = {
      html: 'ft-html', htm: 'ft-html',
      css: 'ft-css', scss: 'ft-css', less: 'ft-css',
      js: 'ft-js', mjs: 'ft-js', cjs: 'ft-js',
      ts: 'ft-ts', tsx: 'ft-ts',
      jsx: 'ft-jsx',
      json: 'ft-json',
      png: 'ft-img', jpg: 'ft-img', jpeg: 'ft-img', gif: 'ft-img', svg: 'ft-img', webp: 'ft-img', bmp: 'ft-img', ico: 'ft-img',
      md: 'ft-md',
    };
    return map[ext] || 'ft-other';
  }

  _getFileLabel(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    const map = {
      html: 'H', htm: 'H',
      css: 'C', scss: 'C', less: 'C',
      js: 'J', mjs: 'J', cjs: 'J',
      ts: 'T', tsx: 'T',
      jsx: 'X',
      json: '{}',
      png: 'I', jpg: 'I', jpeg: 'I', gif: 'I', svg: 'I', webp: 'I', bmp: 'I', ico: 'I',
      md: 'M',
    };
    return map[ext] || '?';
  }

  _escHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  _bindEvents() {
    this.container.addEventListener('click', (e) => {
      const fileEl = e.target.closest('.tree-file');
      if (!fileEl) return;

      const path = fileEl.dataset.path;

      // 处理操作按钮
      const actionBtn = e.target.closest('.tree-action-btn');
      if (actionBtn) {
        e.stopPropagation();
        const action = actionBtn.dataset.action;
        if (action === 'rename') {
          this._handleRename(path);
        } else if (action === 'delete') {
          this._handleDelete(path);
        }
        return;
      }

      // 选择文件
      this.selectFile(path);
    });
  }

  selectFile(path) {
    this.selectedFile = path;
    this.container.querySelectorAll('.tree-file').forEach(el => el.classList.remove('active'));
    const el = this.container.querySelector(`[data-path="${this._escapeAttr(path)}"]`);
    if (el) el.classList.add('active');
    for (const cb of this.onSelectCallbacks) {
      cb(path);
    }
  }

  onSelect(callback) {
    this.onSelectCallbacks.push(callback);
  }

  _handleRename(path) {
    const oldName = path.split('/').pop();
    const dir = path.includes('/') ? path.substring(0, path.lastIndexOf('/') + 1) : '';
    const ext = oldName.includes('.') ? '.' + oldName.split('.').pop() : '';

    const newBaseName = prompt('重命名文件:', oldName);
    if (!newBaseName || newBaseName === oldName) return;

    let newName = newBaseName;
    if (ext && !newBaseName.endsWith(ext)) {
      newName = newBaseName + ext;
    }
    const newPath = dir + newName;

    const success = store.renameFile(path, newPath);
    if (!success) {
      alert('重命名失败：文件已存在或路径无效');
      return;
    }
    if (this.selectedFile === path) {
      this.selectedFile = newPath;
    }
    this.render();
  }

  _handleDelete(path) {
    if (!confirm(`确定要删除 "${path}" 吗？`)) return;
    store.deleteFile(path);
    if (this.selectedFile === path) {
      // 选择下一个文件
      const files = store.listFiles();
      if (files.length > 0) {
        this.selectFile(files[0]);
      } else {
        this.selectedFile = null;
        for (const cb of this.onSelectCallbacks) {
          cb(null);
        }
      }
    }
    this.render();
  }

  // 新建文件
  createFile() {
    const name = prompt('请输入文件名（支持路径，如 src/app.js）:');
    if (!name) return;

    const cleanName = name.trim();
    if (!cleanName) return;

    const success = store.createFile(cleanName);
    if (!success) {
      alert('创建失败：文件已存在');
      return;
    }
    this.render();
    this.selectFile(cleanName);
  }
}

export { FileTree };
